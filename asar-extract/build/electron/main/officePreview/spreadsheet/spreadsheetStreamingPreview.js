"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectSpreadsheetZip = inspectSpreadsheetZip;
exports.inspectSpreadsheetZipForPreview = inspectSpreadsheetZipForPreview;
exports.shouldUseStreamingSpreadsheetPreview = shouldUseStreamingSpreadsheetPreview;
exports.getSpreadsheetPreviewRouteReason = getSpreadsheetPreviewRouteReason;
exports.parseStreamingSpreadsheetWorkbook = parseStreamingSpreadsheetWorkbook;
const yauzl_1 = __importDefault(require("yauzl"));
const spreadsheetCellNormalizer_1 = require("./spreadsheetCellNormalizer");
const spreadsheetFormulaBudget_1 = require("./spreadsheetFormulaBudget");
const spreadsheetManifestParser_1 = require("./spreadsheetManifestParser");
const spreadsheetRowHeight_1 = require("./spreadsheetRowHeight");
const spreadsheetStreamingObjectParser_1 = require("./spreadsheetStreamingObjectParser");
const spreadsheetTargetWorksheetReader_1 = require("./spreadsheetTargetWorksheetReader");
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
const MEBIBYTE = 1024 * 1024;
const STREAMING_PAYLOAD_HEADROOM_RATIO = 0.75;
const FAST_STRUCTURE_SCAN_WORKSHEET_BYTES = 64 * MEBIBYTE;
const MAX_SPREADSHEET_ZIP_ENTRIES = 10_000;
const MAX_SPREADSHEET_UNCOMPRESSED_BYTES = 512 * MEBIBYTE;
const MAX_ORDINARY_OPEN_XML_ENTRY_BYTES = 128 * MEBIBYTE;
const MAX_STREAMING_WORKSHEET_ENTRY_BYTES = 384 * MEBIBYTE;
const MAX_WORKSHEET_DIMENSION_PREFIX_BYTES = 64 * 1024;
class SpreadsheetZipLimitError extends Error {
}
function estimateWorksheetDimensionCells(xml) {
    const normalized = (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespacePrefix)(xml, {
        maskForeignNamespaceElements: true,
    });
    const reference = normalized.match(/<dimension(?=[\s/>])[^>]*\bref=["']([^"']+)["']/i)?.[1];
    const end = reference
        ?.split(':')
        .at(-1)
        ?.match(/^\$?([A-Z]+)\$?(\d+)$/i);
    if (!end)
        return undefined;
    const columns = [...end[1].toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
    const rows = Number(end[2]);
    const cells = rows * columns;
    return Number.isSafeInteger(cells) ? cells : Number.MAX_SAFE_INTEGER;
}
function readWorksheetEstimatedCells(zipFile, entry) {
    return new Promise((resolve, reject) => {
        zipFile.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) {
                reject(streamError || new Error(`Unable to inspect ${entry.fileName}`));
                return;
            }
            const chunks = [];
            let bytes = 0;
            let settled = false;
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                if (error)
                    reject(error);
                else {
                    try {
                        resolve(estimateWorksheetDimensionCells(Buffer.concat(chunks).toString('utf8')));
                    }
                    catch (parseError) {
                        reject(parseError);
                    }
                }
            };
            stream.on('data', (chunk) => {
                if (settled)
                    return;
                const remaining = MAX_WORKSHEET_DIMENSION_PREFIX_BYTES - bytes;
                if (remaining > 0) {
                    const retained = chunk.subarray(0, remaining);
                    chunks.push(retained);
                    bytes += retained.byteLength;
                }
                if (bytes >= MAX_WORKSHEET_DIMENSION_PREFIX_BYTES) {
                    stream.destroy();
                }
            });
            stream.on('end', () => finish());
            stream.on('close', () => finish());
            stream.on('error', finish);
        });
    });
}
function inspectSpreadsheetZip(filePath, options = {}) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { lazyEntries: true }, (error, zipFile) => {
            if (error || !zipFile) {
                reject(error || new Error('Unable to open workbook package'));
                return;
            }
            const profile = {
                worksheetCount: 0,
                worksheetBytes: 0,
                sharedStringBytes: 0,
                maxWorksheetBytes: 0,
                workbookEntryIndex: -1,
                workbookRelationshipsEntryIndex: -1,
                sharedStringsEntryIndex: -1,
                firstWorksheetEntryIndex: -1,
                entryCount: 0,
                totalUncompressedBytes: 0,
                hasContentTypes: false,
                hasWorkbook: false,
                hasComments: false,
                hasDrawings: false,
                hasTables: false,
            };
            let entryIndex = 0;
            let settled = false;
            const finish = (nextError) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                if (nextError)
                    reject(nextError);
                else
                    resolve(profile);
            };
            zipFile.on('entry', entry => {
                const entryCount = (profile.entryCount || 0) + 1;
                const totalUncompressedBytes = (profile.totalUncompressedBytes || 0) + entry.uncompressedSize;
                profile.entryCount = entryCount;
                profile.totalUncompressedBytes = totalUncompressedBytes;
                if (entry.fileName === '[Content_Types].xml')
                    profile.hasContentTypes = true;
                if (entry.fileName === 'xl/workbook.xml')
                    profile.hasWorkbook = true;
                const isWorksheet = /^xl\/worksheets\/[^/]+\.xml$/i.test(entry.fileName);
                const entryLimit = isWorksheet
                    ? options.maxWorksheetEntryBytes
                    : options.maxOrdinaryEntryBytes;
                if (entryCount > (options.maxEntries ?? MAX_SPREADSHEET_ZIP_ENTRIES) ||
                    totalUncompressedBytes > (options.maxUncompressedBytes ?? Number.MAX_SAFE_INTEGER) ||
                    (entryLimit !== undefined && entry.uncompressedSize > entryLimit)) {
                    finish(new SpreadsheetZipLimitError('Spreadsheet package exceeds preview limits'));
                    return;
                }
                if (entry.fileName === 'xl/workbook.xml')
                    profile.workbookEntryIndex = entryIndex;
                if (entry.fileName === 'xl/_rels/workbook.xml.rels') {
                    profile.workbookRelationshipsEntryIndex = entryIndex;
                }
                if (/^xl\/worksheets\/[^/]+\.xml$/i.test(entry.fileName)) {
                    if (profile.firstWorksheetEntryIndex < 0)
                        profile.firstWorksheetEntryIndex = entryIndex;
                    profile.worksheetCount += 1;
                    profile.worksheetBytes += entry.uncompressedSize;
                    profile.maxWorksheetBytes = Math.max(profile.maxWorksheetBytes, entry.uncompressedSize);
                }
                else if (entry.fileName === 'xl/sharedStrings.xml') {
                    profile.sharedStringBytes = entry.uncompressedSize;
                    profile.sharedStringsEntryIndex = entryIndex;
                }
                if (/^xl\/(?:comments\d+\.xml|threadedComments\/)/i.test(entry.fileName)) {
                    profile.hasComments = true;
                }
                if (/^xl\/(?:drawings|charts)\//i.test(entry.fileName)) {
                    profile.hasDrawings = true;
                }
                if (/^xl\/tables\/[^/]+\.xml$/i.test(entry.fileName))
                    profile.hasTables = true;
                entryIndex += 1;
                if (isWorksheet) {
                    void readWorksheetEstimatedCells(zipFile, entry).then(cells => {
                        if (cells !== undefined) {
                            profile.estimatedCellCount = Math.min(Number.MAX_SAFE_INTEGER, (profile.estimatedCellCount || 0) + cells);
                            profile.maxEstimatedSheetCells = Math.max(profile.maxEstimatedSheetCells || 0, cells);
                        }
                        zipFile.readEntry();
                    }, () => zipFile.readEntry());
                    return;
                }
                zipFile.readEntry();
            });
            zipFile.on('end', () => finish());
            zipFile.on('error', zipError => finish(zipError));
            zipFile.readEntry();
        });
    });
}
async function inspectSpreadsheetZipForPreview(filePath, limits) {
    try {
        const zipProfile = await inspectSpreadsheetZip(filePath, {
            maxEntries: MAX_SPREADSHEET_ZIP_ENTRIES,
            maxUncompressedBytes: MAX_SPREADSHEET_UNCOMPRESSED_BYTES,
            maxOrdinaryEntryBytes: MAX_ORDINARY_OPEN_XML_ENTRY_BYTES,
            maxWorksheetEntryBytes: MAX_STREAMING_WORKSHEET_ENTRY_BYTES,
        });
        if (!zipProfile.hasContentTypes || !zipProfile.hasWorkbook) {
            return {
                validation: {
                    ok: false,
                    reason: 'invalid_file',
                    messageKey: 'structureIncomplete',
                },
            };
        }
        if (zipProfile.maxWorksheetBytes > MAX_ORDINARY_OPEN_XML_ENTRY_BYTES &&
            !shouldUseStreamingSpreadsheetPreview(zipProfile, limits)) {
            return {
                validation: { ok: false, reason: 'too_large', messageKey: 'decompressedTooLarge' },
            };
        }
        return { validation: { ok: true }, zipProfile };
    }
    catch (error) {
        if (error instanceof SpreadsheetZipLimitError) {
            return {
                validation: { ok: false, reason: 'too_large', messageKey: 'decompressedTooLarge' },
            };
        }
        throw error;
    }
}
function shouldUseStreamingSpreadsheetPreview(profile, limits) {
    return getSpreadsheetPreviewRouteReason(profile, limits) !== null;
}
function getSpreadsheetPreviewRouteReason(profile, limits) {
    const coreExpandedBytes = profile.worksheetBytes + profile.sharedStringBytes;
    const workbookMetadataAvailable = profile.workbookEntryIndex < profile.firstWorksheetEntryIndex;
    const worksheetsDeferredUntilMetadata = profile.workbookRelationshipsEntryIndex > profile.firstWorksheetEntryIndex ||
        profile.sharedStringsEntryIndex < 0 ||
        profile.sharedStringsEntryIndex > profile.firstWorksheetEntryIndex;
    const streamable = profile.worksheetCount > 0 &&
        profile.workbookEntryIndex >= 0 &&
        (workbookMetadataAvailable || worksheetsDeferredUntilMetadata);
    if (!streamable)
        return null;
    if (profile.maxWorksheetBytes > limits.maxFullParseWorksheetXmlBytes) {
        return 'large_worksheet_xml';
    }
    if (coreExpandedBytes > limits.maxFullParseCoreXmlBytes)
        return 'large_core_xml';
    if ((profile.estimatedCellCount || 0) > limits.maxCells ||
        (profile.maxEstimatedSheetCells || 0) > limits.maxStreamingCells) {
        return 'high_cell_count';
    }
    return null;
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
async function parseStreamingSpreadsheetWorkbook(filePath, limits, profile, options = {}) {
    const zipProfile = profile || (await inspectSpreadsheetZip(filePath));
    const sheetCount = Math.max(1, zipProfile.worksheetCount);
    const retainedSheetCount = options.targetSheetId ? 1 : sheetCount;
    const sheetCellBudget = Math.max(1, Math.floor(Math.min(limits.maxCells, limits.maxStreamingCells) / retainedSheetCount));
    const sheetPayloadBudget = Math.max(1_024, Math.floor(Math.min(limits.maxSheetPayloadBytes, limits.maxWorkbookPayloadBytes / retainedSheetCount) *
        STREAMING_PAYLOAD_HEADROOM_RATIO));
    const manifest = options.manifest || (await (0, spreadsheetManifestParser_1.parseStreamingWorkbookManifest)(filePath));
    const selectedSheets = options.targetSheetId
        ? manifest.sheets.filter(sheet => sheet.id === options.targetSheetId)
        : manifest.sheets;
    if (!selectedSheets.length)
        throw new Error('Spreadsheet sheet is not available');
    const worksheetReaders = {
        async *[Symbol.asyncIterator]() {
            for (const sheet of selectedSheets) {
                const reader = await (0, spreadsheetTargetWorksheetReader_1.openTargetWorksheetReader)(filePath, options.worksheetPaths?.[sheet.id] || manifest.worksheetPaths[sheet.id], {
                    drainStructureOnEarlyStop: zipProfile.maxWorksheetBytes <= FAST_STRUCTURE_SCAN_WORKSHEET_BYTES,
                });
                Object.assign(reader, {
                    name: sheet.name,
                    state: sheet.visibility === 'very_hidden' ? 'veryHidden' : sheet.hidden ? 'hidden' : 'visible',
                });
                yield reader;
            }
        },
    };
    const sheets = [];
    let uncachedFormulaCount = 0;
    let worksheetIndex = 0;
    for await (const worksheetReader of worksheetReaders) {
        worksheetIndex += 1;
        const sheetId = selectedSheets[worksheetIndex - 1].id;
        const readerMetadata = worksheetReader;
        const warnings = new Set();
        const truncatedReasons = new Set();
        const cells = {};
        const rows = {};
        const columns = {};
        const defaultRowHeight = (0, spreadsheetRowHeight_1.getSpreadsheetDefaultRowHeight)(15);
        const defaultColumnWidth = 64;
        const manifestSheet = options.manifestSheets?.[sheetId];
        if (manifestSheet) {
            readerMetadata.name = manifestSheet.name;
            readerMetadata.state =
                manifestSheet.visibility === 'very_hidden'
                    ? 'veryHidden'
                    : manifestSheet.hidden
                        ? 'hidden'
                        : 'visible';
        }
        const canStopAfterBudget = Boolean(options.targetSheetId &&
            manifestSheet &&
            options.manifestDimensionsKnown?.[sheetId] !== false);
        let retainedCells = 0;
        let estimatedPayloadBytes = 1_024;
        let retainedRowCount = 0;
        let retainedColumnCount = 1;
        let sourceRowCount = 1;
        let sourceColumnCount = 1;
        let retainingRows = true;
        let sheetUncachedFormulaCount = 0;
        for await (const row of worksheetReader) {
            sourceRowCount = Math.max(sourceRowCount, row.number);
            if (!retainingRows) {
                sourceColumnCount = Math.max(sourceColumnCount, row.cellCount);
                continue;
            }
            const sourceCells = [];
            row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
                sourceColumnCount = Math.max(sourceColumnCount, columnNumber);
                sourceCells.push({ cell, columnNumber });
            });
            if (!sourceCells.length)
                continue;
            const availableCells = Math.max(0, sheetCellBudget - retainedCells);
            if (sourceCells.length > availableCells && retainedCells > 0) {
                truncatedReasons.add('cells');
                truncatedReasons.add('rows');
                retainingRows = false;
                if (canStopAfterBudget)
                    break;
                continue;
            }
            const selectedCells = sourceCells.slice(0, availableCells);
            if (selectedCells.length < sourceCells.length) {
                truncatedReasons.add('cells');
                truncatedReasons.add('columns');
                if (row.number < sourceRowCount)
                    truncatedReasons.add('rows');
            }
            if (!selectedCells.length) {
                truncatedReasons.add('cells');
                truncatedReasons.add('rows');
                retainingRows = false;
                if (canStopAfterBudget)
                    break;
                continue;
            }
            let rowData = {};
            for (const { cell, columnNumber } of selectedCells) {
                rowData[columnNumber - 1] = (0, spreadsheetCellNormalizer_1.normalizeSpreadsheetCell)(cell, warnings);
            }
            const availablePayloadBytes = Math.max(0, sheetPayloadBudget - estimatedPayloadBytes);
            const fittedRowData = fitRowDataToByteBudget(rowData, availablePayloadBytes);
            const fittedCellCount = Object.keys(fittedRowData).length;
            if (fittedCellCount < Object.keys(rowData).length && retainedCells > 0) {
                truncatedReasons.add('json');
                truncatedReasons.add('rows');
                retainingRows = false;
                if (canStopAfterBudget)
                    break;
                continue;
            }
            if (!fittedCellCount) {
                truncatedReasons.add('json');
                truncatedReasons.add('rows');
                retainingRows = false;
                if (canStopAfterBudget)
                    break;
                continue;
            }
            if (fittedCellCount < Object.keys(rowData).length) {
                truncatedReasons.add('json');
                truncatedReasons.add('columns');
                retainingRows = false;
            }
            rowData = fittedRowData;
            const rowIndex = row.number - 1;
            cells[rowIndex] = rowData;
            retainedCells += fittedCellCount;
            retainedRowCount = row.number;
            retainedColumnCount = Math.max(retainedColumnCount, ...Object.keys(rowData).map(columnIndex => Number(columnIndex) + 1));
            estimatedPayloadBytes += Buffer.byteLength(JSON.stringify(rowData)) + 32;
            const rowUncachedFormulaCount = Object.values(rowData).filter(cell => cell.calculationStatus === 'uncached').length;
            uncachedFormulaCount += rowUncachedFormulaCount;
            sheetUncachedFormulaCount += rowUncachedFormulaCount;
            const previewRowHeight = (0, spreadsheetRowHeight_1.resolveSpreadsheetRowHeight)({
                sourceHeightPoints: row.height,
                defaultHeightPixels: defaultRowHeight,
                contentHeightPixels: 0,
            });
            if (row.height || row.hidden || previewRowHeight > defaultRowHeight) {
                rows[rowIndex] = { height: previewRowHeight, hidden: row.hidden || undefined };
            }
            if (fittedCellCount < sourceCells.length) {
                retainingRows = false;
                if (canStopAfterBudget)
                    break;
            }
        }
        sourceRowCount = Math.max(sourceRowCount, manifestSheet?.sourceRowCount || 1);
        sourceColumnCount = Math.max(sourceColumnCount, manifestSheet?.sourceColumnCount || 1);
        if (retainedRowCount < sourceRowCount)
            truncatedReasons.add('rows');
        let previewRowCount = Math.max(1, retainedRowCount || sourceRowCount);
        let previewColumnCount = truncatedReasons.has('columns')
            ? retainedColumnCount
            : sourceColumnCount;
        for (let columnNumber = 1; columnNumber <= previewColumnCount; columnNumber += 1) {
            const column = worksheetReader.getColumn(columnNumber);
            if (column.width || column.hidden) {
                columns[columnNumber - 1] = {
                    width: column.width ? Math.max(20, column.width * 7) : undefined,
                    hidden: column.hidden || undefined,
                };
            }
        }
        const structure = options.worksheetPaths?.[sheetId]
            ? worksheetReader.getPreviewStructure(previewRowCount, previewColumnCount)
            : undefined;
        for (const warning of structure?.warnings || [])
            warnings.add(warning);
        let tables = [];
        let autoFilter;
        let drawings = [];
        const relationshipProfile = options.worksheetPaths?.[sheetId]
            ? await (0, spreadsheetStreamingObjectParser_1.inspectStreamingSpreadsheetObjectRelationships)(filePath, options.worksheetPaths[sheetId]).catch(() => undefined)
            : undefined;
        if (structure &&
            (relationshipProfile?.hasComments ||
                relationshipProfile?.hasDrawing ||
                relationshipProfile?.hasTables ||
                structure.tableRelationshipIds.length > 0 ||
                structure.autoFilterRange)) {
            try {
                const objects = await (0, spreadsheetStreamingObjectParser_1.parseStreamingSpreadsheetObjects)({
                    filePath,
                    worksheetPath: options.worksheetPaths[sheetId],
                    sheetName: readerMetadata.name || sheetId,
                    structure,
                    cells,
                    rows,
                    rowCount: previewRowCount,
                    columnCount: previewColumnCount,
                    defaultRowHeight,
                    defaultColumnWidth,
                    previewTruncated: truncatedReasons.size > 0,
                    limits,
                    relationshipProfile,
                });
                tables = objects.tables;
                autoFilter = objects.autoFilter;
                drawings = objects.drawings;
                previewRowCount = objects.rowCount;
                previewColumnCount = objects.columnCount;
                sourceRowCount = Math.max(sourceRowCount, objects.rowCount);
                sourceColumnCount = Math.max(sourceColumnCount, objects.columnCount);
                for (const warning of objects.warnings)
                    warnings.add(warning);
            }
            catch {
                if (relationshipProfile?.hasComments)
                    warnings.add('commentsMissing');
                if (relationshipProfile?.hasDrawing) {
                    warnings.add('largeImages');
                    warnings.add('chartsMissing');
                }
                if (relationshipProfile?.hasTables || structure.tableRelationshipIds.length) {
                    warnings.add('tablesMissing');
                }
            }
        }
        if (truncatedReasons.size)
            warnings.add('degradedContent');
        const hidden = readerMetadata.state === 'hidden' || readerMetadata.state === 'veryHidden';
        sheets.push({
            metadata: {
                id: sheetId,
                name: readerMetadata.name || sheetId,
                hidden,
                visibility: readerMetadata.state === 'veryHidden' ? 'very_hidden' : hidden ? 'hidden' : 'visible',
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
                rowCount: previewRowCount,
                columnCount: previewColumnCount,
                sourceRowCount,
                sourceColumnCount,
                dateSystem: '1900',
                defaultRowHeight,
                defaultColumnWidth,
                cells,
                rows,
                columns,
                merges: structure?.merges || [],
                showGridLines: structure?.showGridLines ?? true,
                freeze: structure?.freeze,
                tables,
                autoFilter,
                drawings,
                warnings: [...warnings],
            },
        });
        if (options.targetSheetId)
            break;
    }
    if (!sheets.length)
        throw new Error('Workbook has no worksheets');
    const workbookTruncated = sheets.some(sheet => sheet.metadata.truncatedReasons.length > 0);
    const formulaBudgetExceeded = sheets.some(sheet => (sheet.payload.uncachedFormulaCount || 0) > limits.maxUncachedFormulas);
    if (options.targetSheetId || workbookTruncated || formulaBudgetExceeded) {
        uncachedFormulaCount = (0, spreadsheetFormulaBudget_1.applySpreadsheetFormulaBudget)({
            sheets,
            maxUncachedFormulas: limits.maxUncachedFormulas,
            workbookTruncated,
            restrictToCurrentSheet: Boolean(options.targetSheetId),
        });
    }
    const activeSheet = sheets.find(sheet => !sheet.metadata.hidden) || sheets[0];
    return {
        activeSheetId: activeSheet.metadata.id,
        sheets,
        warnings: [],
        uncachedFormulaCount,
    };
}
//# sourceMappingURL=spreadsheetStreamingPreview.js.map