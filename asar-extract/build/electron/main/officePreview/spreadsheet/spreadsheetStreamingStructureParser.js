"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createStreamingWorksheetStructureCollector = createStreamingWorksheetStructureCollector;
exports.parseStreamingWorksheetStructure = parseStreamingWorksheetStructure;
const yauzl_1 = __importDefault(require("yauzl"));
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
const MAX_PREVIEW_MERGES_PER_SHEET = 10_000;
const MAX_PREVIEW_TABLES_PER_SHEET = 256;
function parseCellAddress(address) {
    const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(address.trim());
    if (!match)
        return null;
    const column = [...match[1].toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
    return { row: Number(match[2]), column };
}
function rangeFitsPreview(range, rowCount, columnCount) {
    const [startAddress, endAddress = startAddress] = range.split(':');
    const start = parseCellAddress(startAddress);
    const end = parseCellAddress(endAddress);
    return Boolean(start &&
        end &&
        start.row >= 1 &&
        start.column >= 1 &&
        end.row <= rowCount &&
        end.column <= columnCount);
}
// Collect bounded structural metadata during the same stream used for cell parsing.
// Range clipping is deferred until the retained preview dimensions are known.
function createStreamingWorksheetStructureCollector() {
    const merges = [];
    const warnings = new Set();
    const tableRelationshipIds = [];
    const filterColumns = [];
    let currentFilterColumn;
    let autoFilterRange;
    let freeze;
    let showGridLines = true;
    let inSheetData = false;
    let complete = false;
    return {
        observe(token) {
            if (token.kind === 'text')
                return;
            if (inSheetData) {
                if (token.kind === 'close' && token.name === 'sheetData')
                    inSheetData = false;
                return;
            }
            if (token.kind === 'close') {
                if (token.name === 'worksheet')
                    complete = true;
                if (token.name === 'filterColumn') {
                    if (currentFilterColumn)
                        filterColumns.push(currentFilterColumn);
                    currentFilterColumn = undefined;
                }
                return;
            }
            const a = token.attributes;
            switch (token.name) {
                case 'sheetData':
                    inSheetData = true;
                    break;
                case 'sheetView':
                    if (a.showGridLines === '0')
                        showGridLines = false;
                    break;
                case 'pane':
                    if (a.state === 'frozen' || a.state === 'frozenSplit') {
                        freeze = {
                            rows: Math.max(0, Number(a.ySplit || 0)),
                            columns: Math.max(0, Number(a.xSplit || 0)),
                        };
                    }
                    break;
                case 'autoFilter':
                    autoFilterRange = a.ref;
                    break;
                case 'filterColumn': {
                    const column = Number(a.colId);
                    if (Number.isInteger(column) && column >= 0)
                        currentFilterColumn = { column, values: [], includeBlank: false };
                    break;
                }
                case 'filters':
                    if (currentFilterColumn)
                        currentFilterColumn.includeBlank = a.blank === '1';
                    break;
                case 'filter':
                    if (currentFilterColumn && a.val !== undefined)
                        currentFilterColumn.values.push(a.val);
                    break;
                case 'customFilters':
                case 'dynamicFilter':
                case 'top10':
                case 'colorFilter':
                case 'iconFilter':
                    warnings.add('degradedContent');
                    break;
                case 'tablePart': {
                    const id = a['r:id'] || a.id;
                    if (id && tableRelationshipIds.length < MAX_PREVIEW_TABLES_PER_SHEET)
                        tableRelationshipIds.push(id);
                    else if (id)
                        warnings.add('tablesMissing');
                    break;
                }
                case 'mergeCell':
                    if (a.ref && merges.length < MAX_PREVIEW_MERGES_PER_SHEET)
                        merges.push(a.ref);
                    else
                        warnings.add('degradedContent');
                    break;
            }
        },
        finish(previewRowCount, previewColumnCount) {
            const resultWarnings = new Set(warnings);
            if (!complete)
                resultWarnings.add('degradedContent');
            const retainedMerges = merges.filter(range => rangeFitsPreview(range, previewRowCount, previewColumnCount));
            if (retainedMerges.length < merges.length)
                resultWarnings.add('degradedContent');
            const retainedFreeze = freeze &&
                Number.isFinite(freeze.rows) &&
                Number.isFinite(freeze.columns) &&
                freeze.rows < previewRowCount &&
                freeze.columns < previewColumnCount
                ? freeze
                : undefined;
            if (freeze && !retainedFreeze)
                resultWarnings.add('degradedContent');
            return {
                autoFilterRange,
                filterColumns,
                freeze: retainedFreeze,
                merges: retainedMerges,
                showGridLines,
                tableRelationshipIds,
                warnings: [...resultWarnings],
            };
        },
    };
}
// Standalone entry point retained for focused parser tests. Production uses the
// collector above attached to the cell stream, without reopening the worksheet.
function parseStreamingWorksheetStructure(params) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(params.filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            const collector = createStreamingWorksheetStructureCollector();
            let settled = false;
            let stopped = false;
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                if (error)
                    reject(error);
                else
                    resolve(collector.finish(params.previewRowCount, params.previewColumnCount));
            };
            zipFile.on('entry', entry => {
                if (entry.fileName !== params.worksheetPath) {
                    zipFile.readEntry();
                    return;
                }
                zipFile.openReadStream(entry, (error, source) => {
                    if (error || !source) {
                        finish(error || new Error('Unable to read worksheet'));
                        return;
                    }
                    const normalized = (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceStream)(source, {
                        maskForeignNamespaceElements: true,
                        onToken(token) {
                            if (stopped)
                                return;
                            if (params.stopAfterSheetDataStart &&
                                token.kind === 'open' &&
                                token.name === 'sheetData') {
                                stopped = true;
                                return;
                            }
                            collector.observe(token);
                        },
                    });
                    normalized.on('data', () => {
                        if (stopped) {
                            normalized.destroy();
                            finish();
                        }
                    });
                    normalized.on('end', () => finish());
                    normalized.on('error', error => finish(error));
                });
            });
            zipFile.on('end', () => finish(new Error('Worksheet entry is missing')));
            zipFile.on('error', error => finish(error));
            zipFile.readEntry();
        });
    });
}
//# sourceMappingURL=spreadsheetStreamingStructureParser.js.map