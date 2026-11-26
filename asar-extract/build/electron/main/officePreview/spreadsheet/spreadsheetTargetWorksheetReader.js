"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.openTargetWorksheetReader = openTargetWorksheetReader;
const exceljs_1 = __importDefault(require("exceljs"));
const yauzl_1 = __importDefault(require("yauzl"));
const spreadsheetFormulaCache_1 = require("./spreadsheetFormulaCache");
const spreadsheetStreamingStructureParser_1 = require("./spreadsheetStreamingStructureParser");
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
function consumeZipEntry(filePath, entryName, consume) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            let settled = false;
            const finish = (error, found = false) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                if (error)
                    reject(error);
                else
                    resolve(found);
            };
            zipFile.on('entry', entry => {
                if (entry.fileName !== entryName) {
                    zipFile.readEntry();
                    return;
                }
                zipFile.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) {
                        finish(streamError || new Error(`Unable to read ${entryName}`));
                        return;
                    }
                    void consume(stream).then(() => finish(undefined, true), error => finish(error));
                });
            });
            zipFile.on('end', () => finish(undefined, false));
            zipFile.on('error', error => finish(error));
            zipFile.readEntry();
        });
    });
}
function openZipEntry(filePath, entryName) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            let settled = false;
            const fail = (error) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                reject(error);
            };
            zipFile.on('entry', entry => {
                if (entry.fileName !== entryName) {
                    zipFile.readEntry();
                    return;
                }
                zipFile.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) {
                        fail(streamError || new Error(`Unable to read ${entryName}`));
                        return;
                    }
                    settled = true;
                    const close = () => zipFile.close();
                    stream.once('end', close);
                    stream.once('close', close);
                    stream.once('error', close);
                    resolve(stream);
                });
            });
            zipFile.on('end', () => fail(new Error(`Workbook entry is missing: ${entryName}`)));
            zipFile.on('error', fail);
            zipFile.readEntry();
        });
    });
}
async function openTargetWorksheetReader(filePath, worksheetPath, options = {}) {
    const sheetNumber = worksheetPath.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i)?.[1] || '1';
    const workbookReader = new exceljs_1.default.stream.xlsx.WorkbookReader(filePath, {
        entries: 'ignore',
        sharedStrings: 'cache',
        hyperlinks: 'ignore',
        styles: 'cache',
        worksheets: 'emit',
    });
    for (const method of [
        '_parseWorkbook',
        '_parseRels',
        '_parseStyles',
        '_parseSharedStrings',
        '_parseWorksheet',
    ]) {
        if (typeof workbookReader[method] !== 'function')
            throw new Error(`Unsupported ExcelJS reader contract: ${method}`);
    }
    const normalize = (stream) => (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceStream)(stream, { maskForeignNamespaceElements: true });
    const workbookFound = await consumeZipEntry(filePath, 'xl/workbook.xml', stream => workbookReader._parseWorkbook(normalize(stream)));
    if (!workbookFound)
        throw new Error('Workbook metadata is missing');
    const relationshipsFound = await consumeZipEntry(filePath, 'xl/_rels/workbook.xml.rels', stream => workbookReader._parseRels((0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceStream)(stream, {
        namespaceUris: spreadsheetXmlNamespaceNormalizer_1.PACKAGE_RELATIONSHIP_NAMESPACE_URIS,
        maskForeignNamespaceElements: true,
    })));
    if (!relationshipsFound)
        throw new Error('Workbook relationships are missing');
    await consumeZipEntry(filePath, 'xl/styles.xml', stream => workbookReader._parseStyles(normalize(stream)));
    await consumeZipEntry(filePath, 'xl/sharedStrings.xml', async (stream) => {
        for await (const _item of workbookReader._parseSharedStrings(normalize(stream))) {
            // sharedStrings=cache stores values on the WorkbookReader.
        }
    });
    // Version-pinned utility keeps date-format detection identical to the eager ExcelJS reader.
    // ExcelJS exposes this utility through an internal CommonJS module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isDateFmt } = require('exceljs/lib/utils/utils');
    if (typeof isDateFmt !== 'function')
        throw new Error('Unsupported ExcelJS date-format contract');
    // ExcelJS exposes this utility through an internal CommonJS module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { slideFormula } = require('exceljs/lib/utils/shared-formula');
    if (typeof slideFormula !== 'function')
        throw new Error('Unsupported ExcelJS shared-formula contract');
    const formulaCache = (0, spreadsheetFormulaCache_1.createSpreadsheetFormulaCache)(slideFormula);
    const structure = (0, spreadsheetStreamingStructureParser_1.createStreamingWorksheetStructureCollector)();
    let collectCells = true;
    const worksheetStream = (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceStream)(await openZipEntry(filePath, worksheetPath), {
        maskForeignNamespaceElements: true,
        onToken(token) {
            if (collectCells)
                formulaCache.observe(token);
            structure.observe(token);
        },
    });
    // Keep ownership of the stream when ExcelJS stops yielding rows at the cell
    // budget, so bounded worksheets can finish collecting their trailing structure.
    const input = {
        [Symbol.asyncIterator]: () => worksheetStream.iterator({ destroyOnReturn: false }),
    };
    const worksheetEvent = [...workbookReader._parseWorksheet(input, sheetNumber)][0];
    if (!worksheetEvent)
        throw new Error(`Unable to create worksheet reader: ${worksheetPath}`);
    const reader = worksheetEvent.value;
    const iterate = reader[Symbol.asyncIterator].bind(reader);
    reader[Symbol.asyncIterator] = async function* () {
        let complete = false;
        let failed = false;
        try {
            for await (const row of { [Symbol.asyncIterator]: iterate }) {
                formulaCache.restore(row, Boolean(workbookReader.properties?.model?.date1904), isDateFmt);
                yield row;
            }
            complete = true;
        }
        catch (error) {
            failed = true;
            throw error;
        }
        finally {
            collectCells = false;
            formulaCache.clear();
            try {
                if (!complete &&
                    !failed &&
                    !worksheetStream.destroyed &&
                    options.drainStructureOnEarlyStop !== false) {
                    for await (const _chunk of worksheetStream) {
                        // The existing normalizer forwards only structural metadata now.
                    }
                }
            }
            finally {
                worksheetStream.destroy();
                formulaCache.clear();
            }
        }
    };
    return Object.assign(reader, { getPreviewStructure: structure.finish });
}
//# sourceMappingURL=spreadsheetTargetWorksheetReader.js.map