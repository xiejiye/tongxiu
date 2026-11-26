"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseStreamingWorkbookManifest = parseStreamingWorkbookManifest;
const path_1 = __importDefault(require("path"));
const yauzl_1 = __importDefault(require("yauzl"));
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
const spreadsheetXmlRelationships_1 = require("./spreadsheetXmlRelationships");
const MAX_METADATA_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_WORKSHEET_PREFIX_BYTES = 64 * 1024;
function resolveRelationshipTarget(ownerPath, target) {
    if (target.startsWith('/'))
        return target.slice(1);
    return path_1.default.posix.normalize(path_1.default.posix.join(path_1.default.posix.dirname(ownerPath), target));
}
function columnNumber(columnName) {
    return [...columnName.toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}
function parseDimension(xml) {
    const reference = xml.match(/<dimension(?=[\s/>])[^>]*\bref=["']([^"']+)["']/i)?.[1];
    const end = reference
        ?.split(':')
        .at(-1)
        ?.match(/^\$?([A-Z]+)\$?(\d+)$/i);
    return end
        ? {
            rowCount: Math.max(1, Number(end[2])),
            columnCount: Math.max(1, columnNumber(end[1])),
            known: true,
        }
        : { rowCount: 1, columnCount: 1, known: false };
}
function readZipEntry(filePath, entryName, maxBytes, allowPrefix) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            let settled = false;
            const finish = (error, value = Buffer.alloc(0)) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                if (error)
                    reject(error);
                else
                    resolve(value);
            };
            zipFile.on('entry', entry => {
                if (entry.fileName !== entryName) {
                    zipFile.readEntry();
                    return;
                }
                zipFile.openReadStream(entry, (streamError, entryStream) => {
                    if (streamError || !entryStream) {
                        finish(streamError || new Error(`Unable to read ${entryName}`));
                        return;
                    }
                    const chunks = [];
                    let bytes = 0;
                    entryStream.on('data', (chunk) => {
                        if (settled)
                            return;
                        const remaining = maxBytes - bytes;
                        if (remaining > 0) {
                            const retained = chunk.subarray(0, remaining);
                            chunks.push(retained);
                            bytes += retained.byteLength;
                        }
                        if (chunk.byteLength > remaining || bytes >= maxBytes) {
                            if (!allowPrefix) {
                                entryStream.destroy();
                                finish(new Error(`Workbook metadata entry exceeds ${maxBytes} bytes`));
                                return;
                            }
                            entryStream.destroy();
                            finish(undefined, Buffer.concat(chunks));
                        }
                    });
                    entryStream.on('end', () => finish(undefined, Buffer.concat(chunks)));
                    entryStream.on('error', error => finish(error));
                });
            });
            zipFile.on('end', () => finish(new Error(`Workbook entry is missing: ${entryName}`)));
            zipFile.on('error', error => finish(error));
            zipFile.readEntry();
        });
    });
}
async function parseStreamingWorkbookManifest(filePath) {
    const [workbookBuffer, relationshipsBuffer] = await Promise.all([
        readZipEntry(filePath, 'xl/workbook.xml', MAX_METADATA_ENTRY_BYTES, false),
        readZipEntry(filePath, 'xl/_rels/workbook.xml.rels', MAX_METADATA_ENTRY_BYTES, false),
    ]);
    const workbookXml = (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceText)(workbookBuffer.toString('utf8'), {
        maskForeignNamespaceElements: true,
    });
    const relationships = (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(relationshipsBuffer.toString('utf8'));
    const relationshipById = new Map(relationships.map(relationship => [relationship.id, relationship]));
    const requestedActiveIndex = Math.max(0, Number((0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(workbookXml.match(/<workbookView(?=[\s/>])[^>]*\/?\s*>/i)?.[0] || '', 'activeTab') || 0));
    const sheetDefinitions = [...workbookXml.matchAll(/<sheet(?=[\s/>])[^>]*\/?\s*>/gi)].flatMap((match, index) => {
        const name = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'name');
        const relationshipId = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'r:id') || (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'id');
        const relationship = relationshipId ? relationshipById.get(relationshipId) : undefined;
        if (!name || !relationship?.type.endsWith('/worksheet'))
            return [];
        return [
            {
                id: `sheet-${index + 1}`,
                name,
                state: (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'state') || 'visible',
                worksheetPath: resolveRelationshipTarget('xl/workbook.xml', relationship.target),
            },
        ];
    });
    if (!sheetDefinitions.length)
        throw new Error('Workbook has no worksheets');
    const dimensions = [];
    for (const sheet of sheetDefinitions) {
        const prefix = await readZipEntry(filePath, sheet.worksheetPath, MAX_WORKSHEET_PREFIX_BYTES, true);
        dimensions.push(parseDimension((0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespacePrefix)(prefix.toString('utf8'), {
            maskForeignNamespaceElements: true,
        })));
    }
    const sheets = sheetDefinitions.map((sheet, index) => {
        const hidden = sheet.state === 'hidden' || sheet.state === 'veryHidden';
        return {
            id: sheet.id,
            name: sheet.name,
            hidden,
            visibility: sheet.state === 'veryHidden' ? 'very_hidden' : hidden ? 'hidden' : 'visible',
            rowCount: dimensions[index].rowCount,
            columnCount: dimensions[index].columnCount,
            sourceRowCount: dimensions[index].rowCount,
            sourceColumnCount: dimensions[index].columnCount,
            truncatedReasons: [],
        };
    });
    const activeSheet = sheets[requestedActiveIndex]?.hidden === false
        ? sheets[requestedActiveIndex]
        : sheets.find(sheet => !sheet.hidden) || sheets[0];
    return {
        activeSheetId: activeSheet.id,
        sheets,
        worksheetPaths: Object.fromEntries(sheetDefinitions.map(sheet => [sheet.id, sheet.worksheetPath])),
        worksheetDimensionsKnown: Object.fromEntries(sheetDefinitions.map((sheet, index) => [sheet.id, dimensions[index].known])),
    };
}
//# sourceMappingURL=spreadsheetManifestParser.js.map