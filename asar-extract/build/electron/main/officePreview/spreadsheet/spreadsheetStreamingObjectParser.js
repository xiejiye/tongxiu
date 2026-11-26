"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectStreamingSpreadsheetObjectRelationships = inspectStreamingSpreadsheetObjectRelationships;
exports.parseStreamingSpreadsheetObjects = parseStreamingSpreadsheetObjects;
const path_1 = __importDefault(require("path"));
const jszip_1 = __importDefault(require("jszip"));
const yauzl_1 = __importDefault(require("yauzl"));
const spreadsheetDrawingParser_1 = require("./spreadsheetDrawingParser");
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
const spreadsheetXmlRelationships_1 = require("./spreadsheetXmlRelationships");
const MAX_COMMENT_XML_BYTES = 2 * 1024 * 1024;
const MAX_COMMENTS_PER_SHEET = 1_000;
const MAX_COMMENT_CHARACTERS_PER_SHEET = 256 * 1024;
const MAX_COMMENT_CHARACTERS = 4_096;
const MAX_TABLE_XML_BYTES = 2 * 1024 * 1024;
const MAX_DRAWING_XML_BYTES = 4 * 1024 * 1024;
const MAX_DRAWING_ASSET_BYTES = 20 * 1024 * 1024;
function normalizeXml(xml) {
    return (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceText)(xml, { maskForeignNamespaceElements: true });
}
function resolveRelationshipTarget(ownerPath, target) {
    if (target.startsWith('/'))
        return target.slice(1);
    return path_1.default.posix.normalize(path_1.default.posix.join(path_1.default.posix.dirname(ownerPath), target));
}
function worksheetRelationshipsPath(worksheetPath) {
    return path_1.default.posix.join(path_1.default.posix.dirname(worksheetPath), '_rels', `${path_1.default.posix.basename(worksheetPath)}.rels`);
}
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
function readZipEntryBuffer(filePath, entryName, maxBytes) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            let settled = false;
            const finish = (error, value = null) => {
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
                if (entry.uncompressedSize > maxBytes) {
                    finish(new Error(`Workbook entry exceeds ${maxBytes} bytes: ${entryName}`));
                    return;
                }
                zipFile.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) {
                        finish(streamError || new Error(`Unable to read ${entryName}`));
                        return;
                    }
                    const chunks = [];
                    let bytes = 0;
                    stream.on('data', (chunk) => {
                        bytes += chunk.byteLength;
                        if (bytes > maxBytes) {
                            stream.destroy();
                            finish(new Error(`Workbook entry exceeds ${maxBytes} bytes: ${entryName}`));
                        }
                        else {
                            chunks.push(chunk);
                        }
                    });
                    stream.on('end', () => finish(undefined, Buffer.concat(chunks)));
                    stream.on('error', finish);
                });
            });
            zipFile.on('end', () => finish(undefined, null));
            zipFile.on('error', finish);
            zipFile.readEntry();
        });
    });
}
function openZipEntryIndex(filePath) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(filePath, { autoClose: false, lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                reject(openError || new Error('Unable to open workbook package'));
                return;
            }
            const entries = new Map();
            zipFile.on('entry', entry => {
                entries.set(entry.fileName, entry);
                zipFile.readEntry();
            });
            zipFile.once('end', () => resolve({ entries, zipFile }));
            zipFile.once('error', error => {
                zipFile.close();
                reject(error);
            });
            zipFile.readEntry();
        });
    });
}
function readIndexedZipEntryBuffer(zipFile, entries, entryName, maxBytes) {
    const entry = entries.get(entryName);
    if (!entry)
        return Promise.resolve(null);
    if (entry.uncompressedSize > maxBytes) {
        return Promise.reject(new Error(`Workbook entry exceeds ${maxBytes} bytes: ${entryName}`));
    }
    return new Promise((resolve, reject) => {
        zipFile.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) {
                reject(streamError || new Error(`Unable to read ${entryName}`));
                return;
            }
            const chunks = [];
            let bytes = 0;
            stream.on('data', (chunk) => {
                bytes += chunk.byteLength;
                if (bytes > maxBytes) {
                    stream.destroy();
                    reject(new Error(`Workbook entry exceeds ${maxBytes} bytes: ${entryName}`));
                }
                else {
                    chunks.push(chunk);
                }
            });
            stream.on('end', () => resolve(Buffer.concat(chunks)));
            stream.on('error', reject);
        });
    });
}
async function inspectStreamingSpreadsheetObjectRelationships(filePath, worksheetPath) {
    const relationshipsPath = worksheetRelationshipsPath(worksheetPath);
    const relationshipsBuffer = await readZipEntryBuffer(filePath, relationshipsPath, MAX_TABLE_XML_BYTES);
    const relationships = relationshipsBuffer
        ? (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(relationshipsBuffer.toString('utf8'))
        : [];
    return {
        relationships,
        hasComments: relationships.some(item => item.type.endsWith('/comments')),
        hasDrawing: relationships.some(item => item.type.endsWith('/drawing')),
        hasTables: relationships.some(item => item.type.endsWith('/table')),
    };
}
function relationshipXml(relationships) {
    const escape = (value) => value
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships
        .map(relationship => `<Relationship Id="${escape(relationship.id)}" Type="${escape(relationship.type)}" Target="${escape(relationship.target)}"/>`)
        .join('')}</Relationships>`;
}
async function createTargetDrawingPackage(params) {
    const zip = new jszip_1.default();
    const relationshipsPath = worksheetRelationshipsPath(params.worksheetPath);
    const { entries, zipFile } = await openZipEntryIndex(params.filePath);
    let totalBytes = 0;
    let relationshipCount = 0;
    let truncated = false;
    const retainedPaths = new Set();
    const retain = (entryPath, value) => {
        const bytes = typeof value === 'string' ? Buffer.byteLength(value) : value.byteLength;
        if (retainedPaths.has(entryPath) || totalBytes + bytes > params.limits.maxDrawingPackageBytes) {
            if (!retainedPaths.has(entryPath))
                truncated = true;
            return false;
        }
        retainedPaths.add(entryPath);
        totalBytes += bytes;
        zip.file(entryPath, value);
        return true;
    };
    try {
        const drawingRelationships = params.relationships.filter(item => item.type.endsWith('/drawing'));
        const retainedWorksheetRelationships = drawingRelationships.slice(0, params.limits.maxDrawingRelationships);
        if (retainedWorksheetRelationships.length < drawingRelationships.length)
            truncated = true;
        relationshipCount += retainedWorksheetRelationships.length;
        retain(relationshipsPath, relationshipXml(retainedWorksheetRelationships));
        for (const relationship of retainedWorksheetRelationships) {
            const drawingPath = resolveRelationshipTarget(params.worksheetPath, relationship.target);
            let drawing = null;
            try {
                drawing = await readIndexedZipEntryBuffer(zipFile, entries, drawingPath, MAX_DRAWING_XML_BYTES);
            }
            catch {
                truncated = true;
            }
            if (!drawing || !retain(drawingPath, drawing))
                continue;
            const drawingRelationshipsPath = path_1.default.posix.join(path_1.default.posix.dirname(drawingPath), '_rels', `${path_1.default.posix.basename(drawingPath)}.rels`);
            let drawingRelationshipsBuffer = null;
            try {
                drawingRelationshipsBuffer = await readIndexedZipEntryBuffer(zipFile, entries, drawingRelationshipsPath, MAX_DRAWING_XML_BYTES);
            }
            catch {
                truncated = true;
            }
            if (!drawingRelationshipsBuffer)
                continue;
            const assetRelationships = (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(drawingRelationshipsBuffer.toString('utf8')).filter(item => item.type.endsWith('/image') || item.type.endsWith('/chart'));
            const availableRelationships = Math.max(0, params.limits.maxDrawingRelationships - relationshipCount);
            const retainedAssetRelationships = assetRelationships.slice(0, availableRelationships);
            if (retainedAssetRelationships.length < assetRelationships.length)
                truncated = true;
            relationshipCount += retainedAssetRelationships.length;
            if (!retain(drawingRelationshipsPath, relationshipXml(retainedAssetRelationships)))
                continue;
            for (const assetRelationship of retainedAssetRelationships) {
                const assetPath = resolveRelationshipTarget(drawingPath, assetRelationship.target);
                try {
                    const asset = await readIndexedZipEntryBuffer(zipFile, entries, assetPath, MAX_DRAWING_ASSET_BYTES);
                    if (asset)
                        retain(assetPath, asset);
                }
                catch {
                    truncated = true;
                }
            }
        }
        return {
            buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }),
            truncated,
        };
    }
    finally {
        zipFile.close();
    }
}
function parseComments(xml) {
    return [...normalizeXml(xml).matchAll(/<comment\b([^>]*)>([\s\S]*?)<\/comment>/gi)].flatMap(match => {
        const reference = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[1], 'ref');
        const text = (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)([...match[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)]
            .map(part => part[1].replace(/<[^>]+>/g, ''))
            .join(''));
        return reference && text ? [{ reference, text }] : [];
    });
}
function drawingPreviewBounds(drawing, defaultRowHeight, defaultColumnWidth) {
    return {
        rowCount: drawing.anchor.row +
            Math.ceil((drawing.anchor.rowOffset + drawing.anchor.height) / defaultRowHeight) +
            1,
        columnCount: drawing.anchor.column +
            Math.ceil((drawing.anchor.columnOffset + drawing.anchor.width) / defaultColumnWidth) +
            1,
    };
}
async function parseStreamingSpreadsheetObjects(params) {
    const warnings = new Set();
    const relationshipProfile = params.relationshipProfile ||
        (await inspectStreamingSpreadsheetObjectRelationships(params.filePath, params.worksheetPath));
    const relationships = relationshipProfile.relationships;
    const relationshipById = new Map(relationships.map(relationship => [relationship.id, relationship]));
    const tables = [];
    const tableRelationships = params.structure.tableRelationshipIds.length
        ? params.structure.tableRelationshipIds.map(relationshipId => relationshipById.get(relationshipId))
        : relationships.filter(relationship => relationship.type.endsWith('/table'));
    for (const relationship of tableRelationships) {
        if (!relationship?.type.endsWith('/table')) {
            warnings.add('tablesMissing');
            continue;
        }
        const tablePath = resolveRelationshipTarget(params.worksheetPath, relationship.target);
        const tableBuffer = await readZipEntryBuffer(params.filePath, tablePath, MAX_TABLE_XML_BYTES);
        if (!tableBuffer) {
            warnings.add('tablesMissing');
            continue;
        }
        const tableXml = normalizeXml(tableBuffer.toString('utf8'));
        const tableTag = tableXml.match(/<table\b[^>]*>/i)?.[0] || '';
        const range = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(tableTag, 'ref');
        if (!range || !rangeFitsPreview(range, params.rowCount, params.columnCount)) {
            warnings.add('tablesMissing');
            continue;
        }
        tables.push({
            id: `table-${tables.length + 1}`,
            name: (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(tableTag, 'displayName') ||
                (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(tableTag, 'name') ||
                `Table${tables.length + 1}`,
            range,
            filterEnabled: /<autoFilter\b/i.test(tableXml),
        });
    }
    let autoFilterRange = params.structure.autoFilterRange || tables[0]?.range;
    if (autoFilterRange && !rangeFitsPreview(autoFilterRange, params.rowCount, params.columnCount)) {
        autoFilterRange = undefined;
        warnings.add('degradedContent');
    }
    const autoFilter = autoFilterRange
        ? {
            range: autoFilterRange,
            columns: params.structure.filterColumns,
            filteredOutRows: Object.values(params.rows).flatMap((row, rowIndex) => row.hidden ? [rowIndex] : []),
            tableId: tables.find(table => table.range === autoFilterRange)?.id,
        }
        : undefined;
    for (const relationship of relationships.filter(item => item.type.endsWith('/comments'))) {
        const commentsPath = resolveRelationshipTarget(params.worksheetPath, relationship.target);
        const commentsBuffer = await readZipEntryBuffer(params.filePath, commentsPath, MAX_COMMENT_XML_BYTES);
        if (!commentsBuffer) {
            warnings.add('commentsMissing');
            continue;
        }
        let retainedComments = 0;
        let retainedCharacters = 0;
        for (const comment of parseComments(commentsBuffer.toString('utf8'))) {
            const address = parseCellAddress(comment.reference);
            if (!address ||
                address.row > params.rowCount ||
                address.column > params.columnCount ||
                retainedComments >= MAX_COMMENTS_PER_SHEET ||
                retainedCharacters + comment.text.length > MAX_COMMENT_CHARACTERS_PER_SHEET) {
                warnings.add('commentsMissing');
                continue;
            }
            const text = comment.text.slice(0, MAX_COMMENT_CHARACTERS);
            if (text.length < comment.text.length)
                warnings.add('commentsMissing');
            const rowIndex = address.row - 1;
            const columnIndex = address.column - 1;
            const row = (params.cells[rowIndex] ||= {});
            row[columnIndex] = { ...(row[columnIndex] || { value: null }), comment: text };
            retainedComments += 1;
            retainedCharacters += text.length;
        }
    }
    if (relationships.some(item => item.type.endsWith('/threadedComment'))) {
        warnings.add('commentsMissing');
    }
    let sourceDrawings = [];
    if (relationships.some(item => item.type.endsWith('/drawing'))) {
        const drawingPackage = await createTargetDrawingPackage({
            filePath: params.filePath,
            worksheetPath: params.worksheetPath,
            relationships,
            limits: params.limits,
        });
        if (drawingPackage.truncated) {
            warnings.add('largeImages');
            warnings.add('chartsMissing');
        }
        const extracted = await (0, spreadsheetDrawingParser_1.extractSpreadsheetDrawings)(drawingPackage.buffer, {
            sanitizeWorkbook: false,
            targetWorksheetPath: params.worksheetPath,
            targetWorksheetName: params.sheetName,
        });
        for (const warning of extracted.warningsByWorksheetName.get(params.sheetName) || []) {
            warnings.add(warning);
        }
        sourceDrawings = (0, spreadsheetDrawingParser_1.materializeStreamingSpreadsheetDrawings)({
            sheetName: params.sheetName,
            cells: params.cells,
            rowCount: params.rowCount,
            columnCount: params.columnCount,
        }, extracted.descriptorsByWorksheetName.get(params.sheetName) || [], warnings, params.limits.maxChartDataPoints);
    }
    const drawings = params.previewTruncated
        ? sourceDrawings.filter(drawing => {
            const bounds = drawingPreviewBounds(drawing, params.defaultRowHeight, params.defaultColumnWidth);
            return bounds.rowCount <= params.rowCount && bounds.columnCount <= params.columnCount;
        })
        : sourceDrawings;
    if (drawings.length !== sourceDrawings.length) {
        if (sourceDrawings.some(drawing => drawing.type === 'image'))
            warnings.add('largeImages');
        if (sourceDrawings.some(drawing => drawing.type !== 'image'))
            warnings.add('chartsMissing');
    }
    const previewBounds = drawings.reduce((bounds, drawing) => {
        const drawingBounds = drawingPreviewBounds(drawing, params.defaultRowHeight, params.defaultColumnWidth);
        return {
            rowCount: Math.max(bounds.rowCount, drawingBounds.rowCount),
            columnCount: Math.max(bounds.columnCount, drawingBounds.columnCount),
        };
    }, { rowCount: params.rowCount, columnCount: params.columnCount });
    return { autoFilter, drawings, ...previewBounds, tables, warnings: [...warnings] };
}
//# sourceMappingURL=spreadsheetStreamingObjectParser.js.map