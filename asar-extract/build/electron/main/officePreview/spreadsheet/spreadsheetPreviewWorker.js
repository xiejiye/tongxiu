"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSpreadsheetWorkbook = parseSpreadsheetWorkbook;
exports.persistSpreadsheetWorkbookPreview = persistSpreadsheetWorkbookPreview;
exports.persistStreamingSpreadsheetManifest = persistStreamingSpreadsheetManifest;
exports.persistStreamingSpreadsheetSheet = persistStreamingSpreadsheetSheet;
const crypto_1 = require("crypto");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const worker_threads_1 = require("worker_threads");
const exceljs_1 = __importDefault(require("exceljs"));
const spreadsheetCellNormalizer_1 = require("./spreadsheetCellNormalizer");
const spreadsheetDrawingParser_1 = require("./spreadsheetDrawingParser");
const spreadsheetFormulaBudget_1 = require("./spreadsheetFormulaBudget");
const spreadsheetManifestParser_1 = require("./spreadsheetManifestParser");
const spreadsheetRowHeight_1 = require("./spreadsheetRowHeight");
const spreadsheetStreamingPreview_1 = require("./spreadsheetStreamingPreview");
const officeFileValidation_1 = require("../shared/officeFileValidation");
const types_1 = require("../shared/types");
const MAX_PRECISE_WRAP_HEIGHT_CELLS_PER_SHEET = 10_000;
function normalizeAutoFilterRange(autoFilter) {
    if (!autoFilter)
        return undefined;
    if (typeof autoFilter === 'string')
        return autoFilter;
    const columnName = (column) => {
        let value = column;
        let result = '';
        while (value > 0) {
            value -= 1;
            result = String.fromCharCode(65 + (value % 26)) + result;
            value = Math.floor(value / 26);
        }
        return result;
    };
    const toAddress = (value) => typeof value === 'string' ? value : `${columnName(value.column)}${value.row}`;
    return `${toAddress(autoFilter.from)}:${toAddress(autoFilter.to)}`;
}
function parseCellAddress(address) {
    const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(address.trim());
    if (!match)
        return null;
    let column = 0;
    for (const character of match[1].toUpperCase()) {
        column = column * 26 + character.charCodeAt(0) - 64;
    }
    return { row: Number(match[2]), column };
}
function rangeFitsPreview(range, rowCount, columnCount) {
    const addresses = range.split(':');
    const start = parseCellAddress(addresses[0]);
    const end = parseCellAddress(addresses[1] || addresses[0]);
    return Boolean(start &&
        end &&
        start.row >= 1 &&
        start.column >= 1 &&
        end.row <= rowCount &&
        end.column <= columnCount);
}
function getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth) {
    return {
        rowCount: drawing.anchor.row +
            Math.ceil((drawing.anchor.rowOffset + drawing.anchor.height) / defaultRowHeight) +
            1,
        columnCount: drawing.anchor.column +
            Math.ceil((drawing.anchor.columnOffset + drawing.anchor.width) / defaultColumnWidth) +
            1,
    };
}
function selectSheetBudget(params) {
    if (params.remainingBudget <= 0)
        return 0;
    const fairShare = Math.max(1, Math.floor(params.remainingBudget / params.remainingSheets));
    if (!params.active)
        return fairShare;
    const reservedForOthers = Math.max(0, params.remainingSheets - 1);
    return Math.max(1, Math.min(params.remainingBudget - reservedForOthers, Math.max(fairShare, Math.floor(params.totalBudget / 2))));
}
function fitRowDataToByteBudget(rowData, maxBytes) {
    const indexes = Object.keys(rowData)
        .map(Number)
        .sort((left, right) => left - right);
    if (Buffer.byteLength(JSON.stringify(rowData)) + 32 <= maxBytes)
        return rowData;
    let lower = 0;
    let upper = indexes.length;
    let best = {};
    while (lower <= upper) {
        const count = Math.floor((lower + upper) / 2);
        const candidate = Object.fromEntries(indexes.slice(0, count).map(index => [index, rowData[index]]));
        if (Buffer.byteLength(JSON.stringify(candidate)) + 32 <= maxBytes) {
            best = candidate;
            lower = count + 1;
        }
        else {
            upper = count - 1;
        }
    }
    return best;
}
async function parseSpreadsheetWorkbook(filePath, limits = types_1.STANDARD_SPREADSHEET_PREVIEW_LIMITS) {
    const warnings = new Set();
    const sourceBuffer = await promises_1.default.readFile(filePath);
    const { previewBuffer, descriptorsByWorksheetName, warningsByWorksheetName, cellCachesByWorksheetName, } = await (0, spreadsheetDrawingParser_1.extractSpreadsheetDrawings)(sourceBuffer);
    const workbook = new exceljs_1.default.Workbook();
    await workbook.xlsx.load(Uint8Array.from(previewBuffer).buffer, {
        ignoreNodes: ['dataValidations', 'extLst', 'picture'],
    });
    if (!workbook.worksheets.length)
        throw new Error('Workbook has no worksheets');
    // ExcelJS exposes this utility through an internal CommonJS module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isDateFmt } = require('exceljs/lib/utils/utils');
    if (typeof isDateFmt !== 'function')
        throw new Error('Unsupported ExcelJS date-format contract');
    for (const sheet of workbook.worksheets) {
        const cache = cellCachesByWorksheetName.get(sheet.name);
        if (!cache)
            continue;
        for (const rowNumber of cache.rowNumbers()) {
            cache.restore(sheet.getRow(rowNumber), Boolean(workbook.properties.date1904), isDateFmt);
        }
        cache.clear();
    }
    const requestedActiveIndex = Number(workbook.views?.[0]?.activeTab || 0);
    const effectiveActiveIndex = workbook.worksheets[requestedActiveIndex]?.state === 'visible'
        ? requestedActiveIndex
        : Math.max(0, workbook.worksheets.findIndex(worksheet => worksheet.state === 'visible'));
    const parseOrder = workbook.worksheets
        .map((worksheet, index) => ({ worksheet, index }))
        .sort((left, right) => {
        if (left.index === effectiveActiveIndex)
            return -1;
        if (right.index === effectiveActiveIndex)
            return 1;
        if (left.worksheet.state === 'visible' && right.worksheet.state !== 'visible')
            return -1;
        if (left.worksheet.state !== 'visible' && right.worksheet.state === 'visible')
            return 1;
        return left.index - right.index;
    });
    let remainingCellBudget = limits.maxCells;
    let remainingPayloadBudget = limits.maxWorkbookPayloadBytes;
    let uncachedFormulaCount = 0;
    const sheetsByIndex = new Map();
    parseOrder.forEach(({ worksheet, index }, parseIndex) => {
        const rowCount = Math.max(1, worksheet.rowCount);
        const columnCount = Math.max(1, worksheet.columnCount);
        if (rowCount > types_1.MAX_PREVIEW_SHEET_ROWS || columnCount > types_1.MAX_PREVIEW_SHEET_COLUMNS) {
            const error = new Error('Worksheet exceeds preview dimensions');
            error.code = 'too_large';
            throw error;
        }
        const sheetId = `sheet-${index + 1}`;
        const defaultRowHeight = (0, spreadsheetRowHeight_1.getSpreadsheetDefaultRowHeight)(Number(worksheet.properties.defaultRowHeight || 15));
        const defaultColumnWidth = Math.max(20, Number(worksheet.properties.defaultColWidth || 9) * 7);
        const cells = {};
        const rows = {};
        const columns = {};
        const sheetWarnings = new Set(warningsByWorksheetName.get(worksheet.name) || []);
        const truncatedReasons = new Set();
        const sheetCellBudget = selectSheetBudget({
            remainingBudget: remainingCellBudget,
            remainingSheets: parseOrder.length - parseIndex,
            totalBudget: limits.maxCells,
            active: index === effectiveActiveIndex,
        });
        const sheetPayloadBudget = Math.floor(Math.min(limits.maxSheetPayloadBytes, selectSheetBudget({
            remainingBudget: remainingPayloadBudget,
            remainingSheets: parseOrder.length - parseIndex,
            totalBudget: limits.maxWorkbookPayloadBytes,
            active: index === effectiveActiveIndex,
        })) * 0.75);
        let retainedCells = 0;
        let estimatedPayloadBytes = 1_024;
        let retainedRowCount = 0;
        let retainedColumnCount = columnCount;
        let rowsStopped = false;
        let preciselyMeasuredWrappedCells = 0;
        let sheetUncachedFormulaCount = 0;
        worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowsStopped)
                return;
            const rowIndex = rowNumber - 1;
            const sourceCells = [];
            row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
                sourceCells.push({ cell, columnNumber });
            });
            const availableCells = Math.max(0, sheetCellBudget - retainedCells);
            if (sourceCells.length > availableCells && retainedCells > 0) {
                truncatedReasons.add('cells');
                truncatedReasons.add('rows');
                rowsStopped = true;
                return;
            }
            const selectedCells = sourceCells.slice(0, availableCells);
            if (selectedCells.length < sourceCells.length) {
                truncatedReasons.add('cells');
                truncatedReasons.add('columns');
                if (retainedCells > 0 || rowNumber < rowCount)
                    truncatedReasons.add('rows');
            }
            if (!selectedCells.length) {
                truncatedReasons.add('columns');
                rowsStopped = true;
                return;
            }
            let rowData = {};
            let contentHeightPixels = 0;
            for (const { cell, columnNumber } of selectedCells) {
                const normalized = (0, spreadsheetCellNormalizer_1.normalizeSpreadsheetCell)(cell, sheetWarnings);
                rowData[columnNumber - 1] = normalized;
                const previewText = String(normalized.displayValue ?? normalized.value ?? '');
                const wrapped = Boolean(cell.alignment?.wrapText || previewText.includes('\n'));
                if (wrapped)
                    preciselyMeasuredWrappedCells += 1;
                const column = worksheet.getColumn(columnNumber);
                contentHeightPixels = Math.max(contentHeightPixels, (0, spreadsheetRowHeight_1.estimateSpreadsheetCellHeight)({
                    fontSizePoints: cell.font?.size,
                    text: previewText,
                    wrapText: wrapped,
                    columnWidthPixels: column.width ? Math.max(20, column.width * 7) : defaultColumnWidth,
                    estimateWrappedText: !wrapped || preciselyMeasuredWrappedCells <= MAX_PRECISE_WRAP_HEIGHT_CELLS_PER_SHEET,
                }));
            }
            const availablePayloadBytes = Math.max(0, sheetPayloadBudget - estimatedPayloadBytes);
            const fittedRowData = fitRowDataToByteBudget(rowData, availablePayloadBytes);
            if (Object.keys(fittedRowData).length < Object.keys(rowData).length && retainedCells > 0) {
                truncatedReasons.add('json');
                truncatedReasons.add('rows');
                rowsStopped = true;
                return;
            }
            if (!Object.keys(fittedRowData).length) {
                truncatedReasons.add('json');
                truncatedReasons.add('rows');
                truncatedReasons.add('columns');
                rowsStopped = true;
                return;
            }
            if (Object.keys(fittedRowData).length < Object.keys(rowData).length) {
                truncatedReasons.add('json');
                truncatedReasons.add('columns');
                if (rowNumber < rowCount)
                    truncatedReasons.add('rows');
                rowsStopped = true;
            }
            rowData = fittedRowData;
            const rowPayloadBytes = Buffer.byteLength(JSON.stringify(rowData)) + 32;
            const retainedRowCells = Object.keys(rowData).length;
            const rowUncachedFormulaCount = Object.values(rowData).filter(cell => cell.calculationStatus === 'uncached').length;
            estimatedPayloadBytes += rowPayloadBytes;
            retainedCells += retainedRowCells;
            uncachedFormulaCount += rowUncachedFormulaCount;
            sheetUncachedFormulaCount += rowUncachedFormulaCount;
            retainedRowCount = rowNumber;
            if (retainedRowCells < sourceCells.length) {
                retainedColumnCount = Math.max(1, ...Object.keys(rowData).map(columnIndex => Number(columnIndex) + 1));
                rowsStopped = true;
            }
            if (Object.keys(rowData).length)
                cells[rowIndex] = rowData;
            const previewRowHeight = (0, spreadsheetRowHeight_1.resolveSpreadsheetRowHeight)({
                sourceHeightPoints: row.height,
                defaultHeightPixels: defaultRowHeight,
                contentHeightPixels,
            });
            if (row.height || row.hidden || previewRowHeight > defaultRowHeight) {
                rows[rowIndex] = {
                    height: previewRowHeight,
                    hidden: row.hidden || undefined,
                };
            }
        });
        remainingCellBudget = Math.max(0, remainingCellBudget - retainedCells);
        remainingPayloadBudget = Math.max(0, remainingPayloadBudget - estimatedPayloadBytes);
        const previewBaseRowCount = truncatedReasons.has('rows')
            ? Math.max(1, retainedRowCount)
            : rowCount;
        const previewBaseColumnCount = truncatedReasons.has('columns')
            ? retainedColumnCount
            : columnCount;
        for (let columnNumber = 1; columnNumber <= previewBaseColumnCount; columnNumber += 1) {
            const column = worksheet.getColumn(columnNumber);
            if (column.width || column.hidden) {
                columns[columnNumber - 1] = {
                    width: column.width ? Math.max(20, column.width * 7) : undefined,
                    hidden: column.hidden || undefined,
                };
            }
        }
        const frozenView = (worksheet.views || []).find(view => view.state === 'frozen');
        const sourceFreeze = frozenView
            ? { rows: Number(frozenView.ySplit || 0), columns: Number(frozenView.xSplit || 0) }
            : undefined;
        const sourceMerges = [...(worksheet.model.merges || [])];
        const previewTruncated = truncatedReasons.size > 0;
        const merges = previewTruncated
            ? sourceMerges.filter(range => rangeFitsPreview(range, previewBaseRowCount, previewBaseColumnCount))
            : sourceMerges;
        if (merges.length !== sourceMerges.length)
            sheetWarnings.add('degradedContent');
        const worksheetTables = worksheet.model.tables;
        const sourceTables = (worksheetTables || []).flatMap((table, tableIndex) => {
            const range = table.tableRef || table.autoFilterRef || table.ref;
            return range
                ? [
                    {
                        id: `table-${index + 1}-${tableIndex + 1}`,
                        name: table.displayName || table.name || `Table${tableIndex + 1}`,
                        range,
                        filterEnabled: Boolean(table.autoFilterRef || table.autoFilter !== false),
                    },
                ]
                : [];
        });
        if ((worksheetTables?.length || 0) > sourceTables.length) {
            sheetWarnings.add('tablesMissing');
        }
        const tables = previewTruncated
            ? sourceTables.filter(table => rangeFitsPreview(table.range, previewBaseRowCount, previewBaseColumnCount))
            : sourceTables;
        if (tables.length !== sourceTables.length)
            sheetWarnings.add('degradedContent');
        const autoFilterRange = normalizeAutoFilterRange(worksheet.autoFilter) || worksheetTables?.[0]?.autoFilterRef;
        const autoFilter = autoFilterRange &&
            (!previewTruncated ||
                rangeFitsPreview(autoFilterRange, previewBaseRowCount, previewBaseColumnCount))
            ? {
                range: autoFilterRange,
                columns: [],
                filteredOutRows: Object.values(rows).flatMap((row, rowIndex) => row.hidden ? [rowIndex] : []),
            }
            : undefined;
        if (autoFilterRange && !autoFilter)
            sheetWarnings.add('degradedContent');
        const sourceDrawings = (0, spreadsheetDrawingParser_1.materializeSpreadsheetDrawings)(workbook, descriptorsByWorksheetName.get(worksheet.name) || [], sheetWarnings, limits.maxChartDataPoints);
        const sourceRowCount = sourceDrawings.reduce((maximum, drawing) => Math.max(maximum, getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth).rowCount), rowCount);
        const sourceColumnCount = sourceDrawings.reduce((maximum, drawing) => Math.max(maximum, getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth).columnCount), columnCount);
        const drawings = previewTruncated
            ? sourceDrawings.filter(drawing => {
                const bounds = getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth);
                return (bounds.rowCount <= previewBaseRowCount && bounds.columnCount <= previewBaseColumnCount);
            })
            : sourceDrawings;
        if (drawings.length !== sourceDrawings.length) {
            if (sourceDrawings.some(drawing => drawing.type === 'image')) {
                sheetWarnings.add('largeImages');
            }
            if (sourceDrawings.some(drawing => drawing.type !== 'image')) {
                sheetWarnings.add('chartsMissing');
            }
        }
        const previewRowCount = drawings.reduce((maximum, drawing) => Math.max(maximum, getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth).rowCount), previewBaseRowCount);
        const previewColumnCount = drawings.reduce((maximum, drawing) => Math.max(maximum, getDrawingBounds(drawing, defaultRowHeight, defaultColumnWidth).columnCount), previewBaseColumnCount);
        const freeze = sourceFreeze &&
            (!previewTruncated ||
                (sourceFreeze.rows < previewRowCount && sourceFreeze.columns < previewColumnCount))
            ? sourceFreeze
            : undefined;
        if (sourceFreeze && !freeze)
            sheetWarnings.add('degradedContent');
        if (truncatedReasons.size)
            sheetWarnings.add('degradedContent');
        sheetsByIndex.set(index, {
            metadata: {
                id: sheetId,
                name: worksheet.name,
                hidden: worksheet.state !== 'visible',
                visibility: worksheet.state === 'veryHidden'
                    ? 'very_hidden'
                    : worksheet.state === 'hidden'
                        ? 'hidden'
                        : 'visible',
                rowCount: previewRowCount,
                columnCount: previewColumnCount,
                sourceRowCount,
                sourceColumnCount,
                truncatedReasons: [...truncatedReasons],
            },
            payload: {
                sheetId,
                uncachedFormulaCount: sheetUncachedFormulaCount,
                estimatedPayloadBytes,
                // Date values are normalized above to Univer's 1900 serial system.
                dateSystem: '1900',
                defaultRowHeight,
                defaultColumnWidth,
                cells,
                rows,
                columns,
                merges,
                showGridLines: worksheet.views?.[0]?.showGridLines !== false,
                freeze,
                tables,
                autoFilter,
                drawings,
                warnings: [...sheetWarnings],
            },
        });
    });
    const sheets = workbook.worksheets.map((_, index) => sheetsByIndex.get(index));
    const visibleSheets = sheets.filter(sheet => !sheet.metadata.hidden);
    const workbookTruncated = sheets.some(sheet => sheet.metadata.truncatedReasons.length > 0);
    const formulaBudgetExceeded = sheets.some(sheet => (sheet.payload.uncachedFormulaCount || 0) > limits.maxUncachedFormulas);
    if (workbookTruncated || formulaBudgetExceeded) {
        const originalUncachedFormulaCount = uncachedFormulaCount;
        uncachedFormulaCount = (0, spreadsheetFormulaBudget_1.applySpreadsheetFormulaBudget)({
            sheets,
            maxUncachedFormulas: limits.maxUncachedFormulas,
            workbookTruncated,
        });
        if (workbookTruncated || uncachedFormulaCount < originalUncachedFormulaCount) {
            warnings.add('degradedContent');
        }
    }
    if (!visibleSheets.length)
        warnings.add('noVisibleSheets');
    const activeSheetId = sheets[effectiveActiveIndex].metadata.id;
    return { activeSheetId, sheets, warnings: [...warnings], uncachedFormulaCount };
}
async function persistSpreadsheetWorkbookPreview(input) {
    const limits = input.limits || types_1.STANDARD_SPREADSHEET_PREVIEW_LIMITS;
    const zipProfile = await (0, spreadsheetStreamingPreview_1.inspectSpreadsheetZip)(input.filePath);
    const routeReason = (0, spreadsheetStreamingPreview_1.getSpreadsheetPreviewRouteReason)(zipProfile, limits);
    const useStreaming = routeReason !== null;
    if (!useStreaming && zipProfile.maxWorksheetBytes > officeFileValidation_1.DEFAULT_MAX_OPEN_XML_ENTRY_BYTES) {
        const error = new Error('Oversized worksheet cannot use the streaming preview path');
        error.code = 'too_large';
        throw error;
    }
    const parsed = useStreaming
        ? await (0, spreadsheetStreamingPreview_1.parseStreamingSpreadsheetWorkbook)(input.filePath, limits, zipProfile)
        : await parseSpreadsheetWorkbook(input.filePath, limits);
    const serializedSheets = parsed.sheets.map(sheet => {
        let serialized = JSON.stringify(sheet.payload);
        let bytes = Buffer.byteLength(serialized);
        if (bytes > limits.maxSheetPayloadBytes && sheet.payload.drawings?.length) {
            const omittedWarnings = sheet.payload.drawings.map(drawing => drawing.type === 'image' ? 'largeImages' : 'chartsMissing');
            sheet.payload.drawings = [];
            sheet.payload.warnings = [
                ...new Set([...(sheet.payload.warnings || []), ...omittedWarnings]),
            ];
            serialized = JSON.stringify(sheet.payload);
            bytes = Buffer.byteLength(serialized);
        }
        return { sheet, serialized, bytes };
    });
    const totalPayloadBytes = serializedSheets.reduce((total, item) => total + item.bytes, 0);
    const metadata = {
        sourceExtension: input.sourceExtension,
        activeSheetId: parsed.activeSheetId,
        sheetOrder: parsed.sheets.map(sheet => sheet.metadata.id),
        sheets: serializedSheets.map(({ sheet, bytes }) => ({
            ...sheet.metadata,
            payloadBytes: bytes,
        })),
        warnings: parsed.warnings,
        limits,
        totalPayloadBytes,
        uncachedFormulaCount: parsed.uncachedFormulaCount,
        loadingMode: 'eager',
    };
    await promises_1.default.mkdir(input.outputDirectory, { recursive: true });
    let totalBytes = 0;
    for (const { sheet, serialized, bytes } of serializedSheets) {
        totalBytes += bytes;
        if (bytes > Math.min(types_1.MAX_PREVIEW_SHEET_JSON_BYTES, limits.maxSheetPayloadBytes) ||
            totalBytes > Math.min(types_1.MAX_PREVIEW_WORKBOOK_JSON_BYTES, limits.maxWorkbookPayloadBytes)) {
            const error = new Error('Workbook serialized preview exceeds limit');
            error.code = 'too_large';
            throw error;
        }
        await promises_1.default.writeFile(path_1.default.join(input.outputDirectory, `${sheet.metadata.id}.json`), serialized);
    }
    await promises_1.default.writeFile(path_1.default.join(input.outputDirectory, 'manifest.json'), JSON.stringify({ ...metadata, protocolVersion: input.protocolVersion }));
    return metadata;
}
async function writeJsonAtomically(filePath, serialized) {
    const temporaryPath = `${filePath}.${process.pid}.${(0, crypto_1.randomUUID)()}.tmp`;
    await promises_1.default.writeFile(temporaryPath, serialized);
    try {
        await promises_1.default.rename(temporaryPath, filePath);
    }
    catch (error) {
        if (!['EEXIST', 'EPERM'].includes(error.code || ''))
            throw error;
        await promises_1.default.rm(filePath, { force: true });
        await promises_1.default.rename(temporaryPath, filePath);
    }
    finally {
        await promises_1.default.rm(temporaryPath, { force: true }).catch(() => undefined);
    }
}
async function persistStreamingSpreadsheetManifest(input) {
    const limits = input.limits || types_1.STANDARD_SPREADSHEET_PREVIEW_LIMITS;
    const manifest = await (0, spreadsheetManifestParser_1.parseStreamingWorkbookManifest)(input.filePath);
    const metadata = {
        sourceExtension: input.sourceExtension,
        activeSheetId: manifest.activeSheetId,
        sheetOrder: manifest.sheets.map(sheet => sheet.id),
        sheets: manifest.sheets,
        warnings: [],
        limits,
        totalPayloadBytes: 0,
        uncachedFormulaCount: 0,
        loadingMode: 'lazy',
    };
    await promises_1.default.mkdir(input.outputDirectory, { recursive: true });
    await writeJsonAtomically(path_1.default.join(input.outputDirectory, 'manifest.json'), JSON.stringify({ ...metadata, protocolVersion: input.protocolVersion }));
    return metadata;
}
async function persistStreamingSpreadsheetSheet(input) {
    if (!input.sheetId)
        throw new Error('Streaming sheet id is required');
    const limits = input.limits || types_1.STANDARD_SPREADSHEET_PREVIEW_LIMITS;
    const manifestPath = path_1.default.join(input.outputDirectory, 'manifest.json');
    const cached = JSON.parse(await promises_1.default.readFile(manifestPath, 'utf8'));
    if (!cached.sheets.some(sheet => sheet.id === input.sheetId)) {
        throw new Error('Streaming sheet id is not available');
    }
    const manifest = await (0, spreadsheetManifestParser_1.parseStreamingWorkbookManifest)(input.filePath);
    const zipProfile = await (0, spreadsheetStreamingPreview_1.inspectSpreadsheetZip)(input.filePath);
    const parsed = await (0, spreadsheetStreamingPreview_1.parseStreamingSpreadsheetWorkbook)(input.filePath, limits, zipProfile, {
        manifest,
        targetSheetId: input.sheetId,
        worksheetPaths: manifest.worksheetPaths,
        manifestSheets: Object.fromEntries(manifest.sheets.map(sheet => [sheet.id, sheet])),
        manifestDimensionsKnown: manifest.worksheetDimensionsKnown,
    });
    const parsedSheet = parsed.sheets[0];
    if (!parsedSheet)
        throw new Error('Streaming sheet could not be parsed');
    const serialized = JSON.stringify(parsedSheet.payload);
    const bytes = Buffer.byteLength(serialized);
    if (bytes > Math.min(types_1.MAX_PREVIEW_SHEET_JSON_BYTES, limits.maxSheetPayloadBytes)) {
        const error = new Error('Worksheet serialized preview exceeds limit');
        error.code = 'too_large';
        throw error;
    }
    const existingPayloadBytes = await Promise.all(cached.sheets
        .filter(sheet => sheet.id !== input.sheetId)
        .map(sheet => promises_1.default
        .stat(path_1.default.join(input.outputDirectory, `${sheet.id}.json`))
        .then(stats => (stats.isFile() ? stats.size : 0))
        .catch(() => 0)));
    const totalPayloadBytes = existingPayloadBytes.reduce((total, value) => total + value, bytes);
    if (totalPayloadBytes > Math.min(types_1.MAX_PREVIEW_WORKBOOK_JSON_BYTES, limits.maxWorkbookPayloadBytes)) {
        const error = new Error('Workbook serialized preview exceeds limit');
        error.code = 'too_large';
        throw error;
    }
    const metadata = {
        ...cached,
        sheets: cached.sheets.map(sheet => sheet.id === input.sheetId
            ? {
                ...parsedSheet.metadata,
                name: sheet.name,
                hidden: sheet.hidden,
                visibility: sheet.visibility,
                payloadBytes: bytes,
            }
            : sheet),
        totalPayloadBytes,
        uncachedFormulaCount: Math.max(cached.uncachedFormulaCount || 0, parsed.uncachedFormulaCount),
        loadingMode: 'lazy',
    };
    await writeJsonAtomically(path_1.default.join(input.outputDirectory, `${input.sheetId}.json`), serialized);
    await writeJsonAtomically(manifestPath, JSON.stringify({ ...metadata, protocolVersion: input.protocolVersion }));
    return metadata;
}
async function run(input) {
    try {
        const data = input.operation === 'streaming-manifest'
            ? await persistStreamingSpreadsheetManifest(input)
            : input.operation === 'streaming-sheet'
                ? await persistStreamingSpreadsheetSheet(input)
                : await persistSpreadsheetWorkbookPreview(input);
        return { ok: true, data };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/password|encrypt/i.test(message)) {
            return { ok: false, reason: 'password_required', messageKey: 'workbookPasswordRequired' };
        }
        if (error?.code === 'too_large') {
            return { ok: false, reason: 'too_large', messageKey: 'workbookTooLarge' };
        }
        return { ok: false, reason: 'parse_failed', messageKey: 'workbookParseFailed' };
    }
}
if (!worker_threads_1.isMainThread && worker_threads_1.parentPort) {
    const workerPort = worker_threads_1.parentPort;
    void run(worker_threads_1.workerData).then(result => workerPort.postMessage(result));
}
//# sourceMappingURL=spreadsheetPreviewWorker.js.map