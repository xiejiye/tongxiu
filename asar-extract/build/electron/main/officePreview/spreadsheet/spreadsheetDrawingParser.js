"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractSpreadsheetDrawings = extractSpreadsheetDrawings;
exports.materializeSpreadsheetDrawings = materializeSpreadsheetDrawings;
exports.materializeStreamingSpreadsheetDrawings = materializeStreamingSpreadsheetDrawings;
const path_1 = __importDefault(require("path"));
const jszip_1 = __importDefault(require("jszip"));
const spreadsheetFormulaCache_1 = require("./spreadsheetFormulaCache");
const spreadsheetImageDimensions_1 = require("./spreadsheetImageDimensions");
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
const spreadsheetXmlRelationships_1 = require("./spreadsheetXmlRelationships");
const types_1 = require("../shared/types");
const EMU_PER_PIXEL = 9525;
const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_PREVIEW_IMAGE_DECODE_PIXELS = 16_000_000;
const MAX_PREVIEW_IMAGE_DECODE_PIXELS_PER_SHEET = 32 * 1024 * 1024;
const MAX_PREVIEW_IMAGE_DECODE_PIXELS_PER_WORKBOOK = 128 * 1024 * 1024;
const MAX_PREVIEW_CHART_SERIES = 128;
const MAX_PREVIEW_DRAWINGS_PER_WORKBOOK = 512;
const MAX_PREVIEW_CHARTS_PER_WORKBOOK = 128;
const MAX_PREVIEW_CHART_SERIES_PER_WORKBOOK = 1_024;
const MAX_PREVIEW_DRAWING_PIXELS_PER_WORKBOOK = 128 * 1024 * 1024;
const MAX_EXCEL_ROWS = 1_048_576;
const MAX_EXCEL_COLUMNS = 16_384;
function createDrawingBudget() {
    return { drawings: 0, charts: 0, chartSeries: 0, pixels: 0, decodedImagePixels: 0 };
}
function tryConsumeDrawingBudget(drawing, sheetBudget, workbookBudget) {
    const pixels = Math.ceil(drawing.anchor.width) * Math.ceil(drawing.anchor.height);
    const charts = drawing.type === 'image' ? 0 : 1;
    const chartSeries = drawing.type === 'chart' ? drawing.chartSeries || 0 : 0;
    const decodedImagePixels = drawing.decodedImagePixels || 0;
    if (sheetBudget.drawings + 1 > types_1.MAX_PREVIEW_DRAWINGS_PER_SHEET ||
        sheetBudget.charts + charts > types_1.MAX_PREVIEW_CHARTS_PER_SHEET ||
        sheetBudget.chartSeries + chartSeries > types_1.MAX_PREVIEW_CHART_SERIES_PER_SHEET ||
        sheetBudget.pixels + pixels > types_1.MAX_PREVIEW_DRAWING_PIXELS_PER_SHEET ||
        sheetBudget.decodedImagePixels + decodedImagePixels >
            MAX_PREVIEW_IMAGE_DECODE_PIXELS_PER_SHEET ||
        workbookBudget.drawings + 1 > MAX_PREVIEW_DRAWINGS_PER_WORKBOOK ||
        workbookBudget.charts + charts > MAX_PREVIEW_CHARTS_PER_WORKBOOK ||
        workbookBudget.chartSeries + chartSeries > MAX_PREVIEW_CHART_SERIES_PER_WORKBOOK ||
        workbookBudget.pixels + pixels > MAX_PREVIEW_DRAWING_PIXELS_PER_WORKBOOK ||
        workbookBudget.decodedImagePixels + decodedImagePixels >
            MAX_PREVIEW_IMAGE_DECODE_PIXELS_PER_WORKBOOK) {
        return false;
    }
    sheetBudget.drawings += 1;
    sheetBudget.charts += charts;
    sheetBudget.chartSeries += chartSeries;
    sheetBudget.pixels += pixels;
    sheetBudget.decodedImagePixels += decodedImagePixels;
    workbookBudget.drawings += 1;
    workbookBudget.charts += charts;
    workbookBudget.chartSeries += chartSeries;
    workbookBudget.pixels += pixels;
    workbookBudget.decodedImagePixels += decodedImagePixels;
    return true;
}
function normalizeXml(xml) {
    return (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceText)(xml, {
        namespaceUris: spreadsheetXmlNamespaceNormalizer_1.DRAWING_NAMESPACE_URIS,
        maskForeignNamespaceElements: true,
    });
}
function readTagText(xml, tagName) {
    const content = xml.match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'))?.[1];
    return content ? (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)(content.replace(/<[^>]+>/g, '').trim()) : undefined;
}
function resolveRelationshipTarget(ownerPath, target) {
    if (target.startsWith('/'))
        return target.slice(1);
    return path_1.default.posix.normalize(path_1.default.posix.join(path_1.default.posix.dirname(ownerPath), target));
}
function relationshipOwnerPath(relationshipPath) {
    if (relationshipPath === '_rels/.rels')
        return '';
    const match = relationshipPath.match(/^(.*)\/_rels\/([^/]+)\.rels$/i);
    return match ? path_1.default.posix.join(match[1], match[2]) : null;
}
function normalizeAbsoluteRelationshipTargetsForExcelJs(relationshipPath, xml) {
    const ownerPath = relationshipOwnerPath(relationshipPath);
    if (ownerPath === null)
        return xml;
    return xml.replace(/<Relationship\b[^>]*\/?>/gi, relationship => {
        if ((0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(relationship, 'TargetMode')?.toLowerCase() === 'external') {
            return relationship;
        }
        return relationship.replace(/\bTarget=(["'])([^"']*)\1/i, (targetAttribute, quote, target) => {
            if (!target.startsWith('/') || target.length === 1)
                return targetAttribute;
            const relativeTarget = path_1.default.posix.relative(path_1.default.posix.dirname(ownerPath), target.slice(1));
            return relativeTarget ? `Target=${quote}${relativeTarget}${quote}` : targetAttribute;
        });
    });
}
function numberTag(xml, tagName) {
    return Number(readTagText(xml, tagName) || 0);
}
function parseAnchor(anchorXml) {
    const from = anchorXml.match(/<from\b[^>]*>([\s\S]*?)<\/from>/i)?.[1] || '';
    const to = anchorXml.match(/<to\b[^>]*>([\s\S]*?)<\/to>/i)?.[1] || '';
    const ext = anchorXml.match(/<ext\b[^>]*\/>/i)?.[0] || '';
    const column = numberTag(from, 'col');
    const row = numberTag(from, 'row');
    const columnOffset = numberTag(from, 'colOff') / EMU_PER_PIXEL;
    const rowOffset = numberTag(from, 'rowOff') / EMU_PER_PIXEL;
    const width = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(ext, 'cx')
        ? Number((0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(ext, 'cx')) / EMU_PER_PIXEL
        : Math.max(120, (numberTag(to, 'col') - column) * 88);
    const height = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(ext, 'cy')
        ? Number((0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(ext, 'cy')) / EMU_PER_PIXEL
        : Math.max(80, (numberTag(to, 'row') - row) * 24);
    const values = [column, row, columnOffset, rowOffset, width, height];
    const occupiedColumns = column + Math.ceil((columnOffset + width) / 88) + 1;
    const occupiedRows = row + Math.ceil((rowOffset + height) / 24) + 1;
    if (values.some(value => !Number.isFinite(value) || value < 0) ||
        !Number.isInteger(column) ||
        !Number.isInteger(row) ||
        column >= types_1.MAX_PREVIEW_SHEET_COLUMNS ||
        row >= types_1.MAX_PREVIEW_SHEET_ROWS ||
        width <= 0 ||
        height <= 0 ||
        width > types_1.MAX_PREVIEW_DRAWING_DIMENSION ||
        height > types_1.MAX_PREVIEW_DRAWING_DIMENSION ||
        width * height > types_1.MAX_PREVIEW_DRAWING_PIXELS ||
        occupiedColumns > types_1.MAX_PREVIEW_SHEET_COLUMNS ||
        occupiedRows > types_1.MAX_PREVIEW_SHEET_ROWS) {
        return null;
    }
    return { column, row, columnOffset, rowOffset, width, height };
}
function formulaIn(xml, container) {
    const content = xml.match(new RegExp(`<${container}\\b[^>]*>([\\s\\S]*?)<\\/${container}>`, 'i'))?.[1];
    return content ? readTagText(content, 'f') : undefined;
}
function detectChartType(xml) {
    if (/<barChart\b/i.test(xml)) {
        return /<barDir\b[^>]*val=["']bar["']/i.test(xml) ? 'bar' : 'column';
    }
    if (/<lineChart\b/i.test(xml))
        return 'line';
    if (/<pieChart\b/i.test(xml) || /<doughnutChart\b/i.test(xml))
        return 'pie';
    if (/<areaChart\b/i.test(xml))
        return 'area';
    if (/<scatterChart\b/i.test(xml))
        return 'scatter';
    return null;
}
function tagAttribute(xml, tagName, attributeName) {
    const tag = xml.match(new RegExp(`<${tagName}\\b[^>]*\\/?>`, 'i'))?.[0];
    return tag ? (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(tag, attributeName) : undefined;
}
function booleanTag(xml, tagName) {
    const value = tagAttribute(xml, tagName, 'val');
    return value === undefined ? undefined : value === '1' || value.toLowerCase() === 'true';
}
function parseSeriesFillColor(seriesXml) {
    const shapeProperties = seriesXml.match(/<spPr\b[^>]*>([\s\S]*?)<\/spPr>/i)?.[1];
    if (!shapeProperties)
        return undefined;
    // A series outline can have its own color while the fill still comes from the chart theme.
    const fillProperties = shapeProperties.replace(/<ln\b[^>]*>[\s\S]*?<\/ln>/gi, '');
    const solidFill = fillProperties.match(/<solidFill\b[^>]*>([\s\S]*?)<\/solidFill>/i)?.[1];
    const color = solidFill ? tagAttribute(solidFill, 'srgbClr', 'val') : undefined;
    return color ? `#${color}` : undefined;
}
function parseChartPresentation(xml, chartType) {
    const dataLabelsBlock = xml.match(/<dLbls\b[^>]*>([\s\S]*?)<\/dLbls>/i)?.[1];
    const dataLabels = dataLabelsBlock
        ? {
            showCategory: booleanTag(dataLabelsBlock, 'showCatName') || false,
            showValue: booleanTag(dataLabelsBlock, 'showVal') || false,
            showPercent: booleanTag(dataLabelsBlock, 'showPercent') || false,
            showSeriesName: booleanTag(dataLabelsBlock, 'showSerName') || false,
            position: {
                bestFit: 'bestFit',
                ctr: 'center',
                inBase: 'insideBase',
                inEnd: 'insideEnd',
                outEnd: 'outsideEnd',
            }[tagAttribute(dataLabelsBlock, 'dLblPos', 'val') || ''],
            numberFormat: tagAttribute(dataLabelsBlock, 'numFmt', 'formatCode'),
            separator: readTagText(dataLabelsBlock, 'separator'),
        }
        : undefined;
    const legendBlock = xml.match(/<legend\b[^>]*>([\s\S]*?)<\/legend>/i)?.[1];
    const legendPosition = {
        l: 'left',
        r: 'right',
        t: 'top',
        b: 'bottom',
        tr: 'topRight',
    }[tagAttribute(legendBlock || '', 'legendPos', 'val') || ''];
    const seriesColors = [...xml.matchAll(/<ser\b[^>]*>([\s\S]*?)<\/ser>/gi)].flatMap(match => {
        const color = parseSeriesFillColor(match[1]);
        return color ? [color] : [];
    });
    const pointColors = Object.fromEntries([...xml.matchAll(/<dPt\b[^>]*>([\s\S]*?)<\/dPt>/gi)].flatMap(match => {
        const index = Number(tagAttribute(match[1], 'idx', 'val'));
        const color = parseSeriesFillColor(match[1]);
        return Number.isSafeInteger(index) && index >= 0 && color ? [[index, color]] : [];
    }));
    const varyColors = booleanTag(xml, 'varyColors') ?? chartType === 'pie';
    const gapWidth = tagAttribute(xml, 'gapWidth', 'val');
    const firstSliceAngle = tagAttribute(xml, 'firstSliceAng', 'val');
    return {
        ...(seriesColors.length ? { colors: seriesColors } : {}),
        ...(Object.keys(pointColors).length ? { pointColors } : {}),
        varyColors,
        ...(legendBlock
            ? {
                legend: {
                    visible: booleanTag(legendBlock, 'delete') !== true,
                    position: legendPosition,
                },
            }
            : {}),
        ...(dataLabels ? { dataLabels } : {}),
        ...(gapWidth !== undefined ? { gapWidth: Number(gapWidth) } : {}),
        ...(firstSliceAngle !== undefined ? { firstSliceAngle: Number(firstSliceAngle) } : {}),
    };
}
function parseChartDescriptor(xml, id, anchor) {
    const normalized = normalizeXml(xml);
    const titleBlock = normalized.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    const title = [...titleBlock.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)]
        .map(match => (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)(match[1]))
        .join('') || undefined;
    const chartType = detectChartType(normalized);
    if (!chartType) {
        return { id, type: 'chart-placeholder', title, anchor, reason: 'unsupported_chart_type' };
    }
    const presentation = parseChartPresentation(normalized, chartType);
    const series = [...normalized.matchAll(/<ser\b[^>]*>([\s\S]*?)<\/ser>/gi)].map((match, index) => {
        const block = match[1];
        const nameBlock = block.match(/<tx\b[^>]*>([\s\S]*?)<\/tx>/i)?.[1] || '';
        return {
            name: readTagText(nameBlock, 'v') || `系列 ${index + 1}`,
            nameRef: readTagText(nameBlock, 'f'),
            categoriesRef: formulaIn(block, 'cat'),
            valuesRef: formulaIn(block, chartType === 'scatter' ? 'yVal' : 'val'),
            xValuesRef: chartType === 'scatter' ? formulaIn(block, 'xVal') : undefined,
        };
    });
    if (!series.length) {
        return { id, type: 'chart-placeholder', title, anchor, reason: 'no_numeric_values' };
    }
    if (series.length > MAX_PREVIEW_CHART_SERIES) {
        return {
            id,
            type: 'chart-placeholder',
            title,
            anchor,
            reason: 'chart_series_limit_exceeded',
        };
    }
    return { id, type: 'chart', chartType, title, anchor, series, presentation };
}
function mimeType(fileName) {
    const extension = path_1.default.extname(fileName).toLowerCase();
    if (extension === '.png')
        return 'image/png';
    if (extension === '.jpg' || extension === '.jpeg')
        return 'image/jpeg';
    if (extension === '.gif')
        return 'image/gif';
    if (extension === '.webp')
        return 'image/webp';
    return null;
}
async function extractSpreadsheetDrawings(buffer, options = {}) {
    const zip = await jszip_1.default.loadAsync(buffer);
    // Office package metadata is not used by preview. Exclude it only from the
    // transient archive so ExcelJS's prefix-sensitive metadata parser cannot fail.
    if (options.sanitizeWorkbook !== false) {
        zip.remove('docProps/app.xml');
        zip.remove('docProps/core.xml');
    }
    const fileNames = Object.keys(zip.files);
    const cellCachesByWorksheetPath = new Map();
    // Reuse the existing eager sanitization pass; no separate archive scan or repack.
    // Lazy drawing-only packages are bounded independently by the object parser.
    for (const name of fileNames) {
        if (zip.files[name].dir)
            continue;
        if (name.endsWith('.rels')) {
            const original = await zip.files[name].async('string');
            let normalized = (0, spreadsheetXmlRelationships_1.normalizeRelationshipXml)(original);
            if (options.sanitizeWorkbook !== false && name === '_rels/.rels') {
                normalized = normalized.replace(/<Relationship(?=[\s/>])[^>]*(?:\/>|>[\s\S]*?<\/Relationship>)/g, tag => {
                    const target = path_1.default.posix.normalize(((0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(tag, 'Target') || '').replace(/^\//, ''));
                    return target === 'docProps/app.xml' || target === 'docProps/core.xml' ? '' : tag;
                });
            }
            if (normalized !== original)
                zip.file(name, normalized);
        }
        else if (/^xl\/(?:workbook\.xml|styles\.xml|sharedStrings\.xml|comments\d+\.xml|(?:worksheets|tables|drawings|charts)\/[^/]+\.xml)$/.test(name)) {
            const original = await zip.files[name].async('string');
            const cellCache = /^xl\/worksheets\/[^/]+\.xml$/.test(name) && options.sanitizeWorkbook !== false
                ? (0, spreadsheetFormulaCache_1.createSpreadsheetFormulaCache)(formula => formula, 'eager')
                : undefined;
            if (cellCache)
                cellCachesByWorksheetPath.set(name, cellCache);
            const normalized = (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceText)(original, {
                onToken: cellCache?.observe,
                namespaceUris: /^xl\/(drawings|charts)\//.test(name)
                    ? spreadsheetXmlNamespaceNormalizer_1.DRAWING_NAMESPACE_URIS
                    : spreadsheetXmlNamespaceNormalizer_1.SPREADSHEET_ML_NAMESPACE_URIS,
                maskForeignNamespaceElements: true,
            });
            if (normalized !== original)
                zip.file(name, normalized);
        }
    }
    const chartParts = fileNames.filter(name => name.startsWith('xl/charts/'));
    const descriptorsByWorksheetPath = new Map();
    const warningsByWorksheetPath = new Map();
    const getWorksheetWarnings = (worksheetPath) => {
        const existing = warningsByWorksheetPath.get(worksheetPath);
        if (existing)
            return existing;
        const created = new Set();
        warningsByWorksheetPath.set(worksheetPath, created);
        return created;
    };
    const drawingBudgetByWorksheetPath = new Map();
    const workbookDrawingBudget = createDrawingBudget();
    let totalImageBytes = 0;
    const worksheetRelationshipPaths = fileNames.filter(name => {
        if (!/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/i.test(name))
            return false;
        if (!options.targetWorksheetPath)
            return true;
        return name.replace('/_rels/', '/').replace(/\.rels$/, '') === options.targetWorksheetPath;
    });
    for (const relationshipPath of worksheetRelationshipPaths) {
        const worksheetPath = relationshipPath.replace('/_rels/', '/').replace(/\.rels$/, '');
        const sheetWarnings = getWorksheetWarnings(worksheetPath);
        const relationships = (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(await zip.files[relationshipPath].async('string'));
        for (const sheetRelationship of relationships.filter(item => item.type.endsWith('/drawing'))) {
            const drawingPath = resolveRelationshipTarget(relationshipPath.replace('/_rels/', '/').replace(/\.rels$/, ''), sheetRelationship.target);
            const drawingFile = zip.files[drawingPath];
            if (!drawingFile)
                continue;
            const drawingXml = normalizeXml(await drawingFile.async('string'));
            const drawingRelsPath = path_1.default.posix.join(path_1.default.posix.dirname(drawingPath), '_rels', `${path_1.default.posix.basename(drawingPath)}.rels`);
            const drawingRelationships = zip.files[drawingRelsPath]
                ? (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(await zip.files[drawingRelsPath].async('string'))
                : [];
            const descriptors = descriptorsByWorksheetPath.get(worksheetPath) || [];
            const sheetDrawingBudget = drawingBudgetByWorksheetPath.get(worksheetPath) || createDrawingBudget();
            drawingBudgetByWorksheetPath.set(worksheetPath, sheetDrawingBudget);
            const anchors = [
                ...drawingXml.matchAll(/<(oneCellAnchor|twoCellAnchor|absoluteAnchor)\b[^>]*>([\s\S]*?)<\/\1>/gi),
            ];
            for (const [index, anchorMatch] of anchors.entries()) {
                const anchorXml = anchorMatch[2];
                const anchor = parseAnchor(anchorXml);
                if (!anchor) {
                    sheetWarnings.add('partialContent');
                    continue;
                }
                const relationshipId = anchorXml.match(/<chart\b[^>]*\br:id=["']([^"']+)["']/i)?.[1] ||
                    anchorXml.match(/<blip\b[^>]*\br:embed=["']([^"']+)["']/i)?.[1];
                const relationship = drawingRelationships.find(item => item.id === relationshipId);
                if (!relationship)
                    continue;
                const targetPath = resolveRelationshipTarget(drawingPath, relationship.target);
                const drawingId = `drawing-${path_1.default.posix.basename(worksheetPath, '.xml')}-${index + 1}`;
                if (relationship.type.endsWith('/image')) {
                    const imageFile = zip.files[targetPath];
                    const type = mimeType(targetPath);
                    if (!imageFile || !type)
                        continue;
                    const image = await imageFile.async('nodebuffer');
                    if (image.byteLength > MAX_EMBEDDED_IMAGE_BYTES ||
                        totalImageBytes + image.byteLength > MAX_TOTAL_IMAGE_BYTES) {
                        sheetWarnings.add('largeImages');
                        continue;
                    }
                    const dimensions = (0, spreadsheetImageDimensions_1.getRasterImageDimensions)(image);
                    if (!dimensions) {
                        sheetWarnings.add('largeImages');
                        continue;
                    }
                    if (dimensions.animated) {
                        sheetWarnings.add('animatedImages');
                        continue;
                    }
                    const decodedImagePixels = dimensions.width * dimensions.height;
                    if (!Number.isSafeInteger(decodedImagePixels) ||
                        decodedImagePixels > MAX_PREVIEW_IMAGE_DECODE_PIXELS ||
                        !tryConsumeDrawingBudget({ type: 'image', anchor, decodedImagePixels }, sheetDrawingBudget, workbookDrawingBudget)) {
                        sheetWarnings.add('largeImages');
                        continue;
                    }
                    totalImageBytes += image.byteLength;
                    const descriptor = {
                        id: drawingId,
                        type: 'image',
                        source: `data:${type};base64,${image.toString('base64')}`,
                        anchor,
                    };
                    descriptors.push(descriptor);
                    continue;
                }
                if (relationship.type.endsWith('/chart') && zip.files[targetPath]) {
                    const chart = parseChartDescriptor(await zip.files[targetPath].async('string'), drawingId, anchor);
                    const chartSeries = chart.type === 'chart' ? chart.series.length : 0;
                    if (tryConsumeDrawingBudget({ type: chart.type, anchor, chartSeries }, sheetDrawingBudget, workbookDrawingBudget)) {
                        descriptors.push(chart);
                        if (chart.type === 'chart-placeholder')
                            sheetWarnings.add('degradedContent');
                    }
                    else {
                        sheetWarnings.add('chartsMissing');
                    }
                }
            }
            if (descriptors.length)
                descriptorsByWorksheetPath.set(worksheetPath, descriptors);
        }
    }
    const descriptorsByWorksheetName = new Map();
    const warningsByWorksheetName = new Map();
    const worksheetNameByPath = new Map();
    const incompatibleCommentParts = new Set();
    if (options.targetWorksheetPath && options.targetWorksheetName) {
        worksheetNameByPath.set(options.targetWorksheetPath, options.targetWorksheetName);
        const descriptors = descriptorsByWorksheetPath.get(options.targetWorksheetPath);
        if (descriptors?.length) {
            descriptorsByWorksheetName.set(options.targetWorksheetName, descriptors);
        }
    }
    const workbookFile = zip.files['xl/workbook.xml'];
    const workbookRelationshipsFile = zip.files['xl/_rels/workbook.xml.rels'];
    if (workbookFile && workbookRelationshipsFile) {
        const workbookXml = normalizeXml(await workbookFile.async('string'));
        const workbookRelationships = (0, spreadsheetXmlRelationships_1.parseSpreadsheetRelationships)(await workbookRelationshipsFile.async('string'));
        const relationshipById = new Map(workbookRelationships.map(relationship => [relationship.id, relationship]));
        for (const match of workbookXml.matchAll(/<sheet\b[^>]*\/?\s*>/gi)) {
            const sheetName = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'name');
            const relationshipId = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'r:id') || (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], 'id');
            const relationship = relationshipId ? relationshipById.get(relationshipId) : undefined;
            if (!sheetName || !relationship || !relationship.type.endsWith('/worksheet'))
                continue;
            const worksheetPath = resolveRelationshipTarget('xl/workbook.xml', relationship.target);
            const decodedSheetName = sheetName;
            worksheetNameByPath.set(worksheetPath, decodedSheetName);
            const descriptors = descriptorsByWorksheetPath.get(worksheetPath);
            if (descriptors?.length)
                descriptorsByWorksheetName.set(decodedSheetName, descriptors);
        }
    }
    if (options.sanitizeWorkbook !== false) {
        const worksheetXmlFiles = fileNames.filter(name => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name) && !zip.files[name].dir);
        for (const fileName of worksheetXmlFiles) {
            const xml = await zip.files[fileName].async('string');
            zip.file(fileName, xml
                .replace(/<(?:\w+:)?drawing\b[^>]*\/>/gi, '')
                .replace(/<(?:\w+:)?legacyDrawing\b[^>]*\/>/gi, ''));
        }
        for (const fileName of fileNames.filter(name => /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/i.test(name))) {
            const xml = await zip.files[fileName].async('string');
            const ownerPath = relationshipOwnerPath(fileName);
            zip.file(fileName, xml.replace(/<Relationship\b[^>]*\/>/gi, relationship => {
                const type = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(relationship, 'Type') || '';
                if (type.endsWith('/drawing') || type.endsWith('/chart'))
                    return '';
                if (!ownerPath)
                    return relationship;
                const target = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(relationship, 'Target');
                if (!target)
                    return relationship;
                const resolvedTarget = resolveRelationshipTarget(ownerPath, target);
                if (type.endsWith('/comments')) {
                    if (/^xl\/comments\d+\.xml$/i.test(resolvedTarget) && zip.files[resolvedTarget]) {
                        return relationship;
                    }
                    incompatibleCommentParts.add(resolvedTarget);
                    getWorksheetWarnings(ownerPath).add('commentsMissing');
                    return '';
                }
                if (type.endsWith('/vmlDrawing')) {
                    return '';
                }
                return relationship;
            }));
        }
        for (const fileName of fileNames.filter(name => name.endsWith('.rels'))) {
            const relationshipFile = zip.files[fileName];
            if (!relationshipFile || relationshipFile.dir)
                continue;
            zip.file(fileName, normalizeAbsoluteRelationshipTargetsForExcelJs(fileName, await relationshipFile.async('string')));
        }
        const contentTypes = zip.files['[Content_Types].xml'];
        if (contentTypes) {
            const xml = await contentTypes.async('string');
            zip.file('[Content_Types].xml', xml.replace(/<Override\b[^>]*\/>/gi, override => {
                const partName = (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(override, 'PartName')?.replace(/^\//, '');
                if (!partName)
                    return override;
                if (partName.startsWith('xl/charts/'))
                    return '';
                if (partName === 'docProps/app.xml' || partName === 'docProps/core.xml')
                    return '';
                if (partName.startsWith('xl/drawings/'))
                    return '';
                if (incompatibleCommentParts.has(partName))
                    return '';
                return override;
            }));
        }
        for (const fileName of [
            ...fileNames.filter(name => name.startsWith('xl/drawings/')),
            ...chartParts,
            ...incompatibleCommentParts,
        ]) {
            zip.remove(fileName);
        }
    }
    for (const [worksheetPath, sheetWarnings] of warningsByWorksheetPath) {
        const sheetName = worksheetNameByPath.get(worksheetPath);
        if (sheetName && sheetWarnings.size) {
            warningsByWorksheetName.set(sheetName, [...sheetWarnings]);
        }
    }
    return {
        cellCachesByWorksheetName: new Map([...worksheetNameByPath].flatMap(([sheetPath, name]) => {
            const cache = cellCachesByWorksheetPath.get(sheetPath);
            return cache ? [[name, cache]] : [];
        })),
        previewBuffer: options.sanitizeWorkbook === false
            ? buffer
            : await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
        descriptorsByWorksheetName,
        warningsByWorksheetName,
    };
}
function parseRangeReference(formula) {
    const match = formula.match(/^(?:'((?:''|[^'])+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i);
    if (!match)
        return null;
    const columnToNumber = (column) => [...column.toUpperCase()].reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0);
    return {
        sheetName: (match[1] || match[2]).replace(/''/g, "'"),
        startColumn: columnToNumber(match[3]),
        startRow: Number(match[4]),
        endColumn: columnToNumber(match[5] || match[3]),
        endRow: Number(match[6] || match[4]),
    };
}
function cellDisplayValue(cell) {
    const value = cell.value;
    if (value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value)) {
        return value.result ?? cell.text;
    }
    return value instanceof Date ? value.toISOString() : (value ?? cell.text);
}
function toChartNumber(value) {
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string' || !value.trim())
        return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}
function resolveRange(workbook, formula, maxPoints) {
    if (!formula) {
        return { values: [], limited: false, missingFormulaResult: false };
    }
    const reference = parseRangeReference(formula);
    if (!reference) {
        return { values: [], limited: false, missingFormulaResult: false };
    }
    const rowCount = reference.endRow - reference.startRow + 1;
    const columnCount = reference.endColumn - reference.startColumn + 1;
    if (rowCount <= 0 ||
        columnCount <= 0 ||
        reference.startRow < 1 ||
        reference.startColumn < 1 ||
        reference.endRow > MAX_EXCEL_ROWS ||
        reference.endColumn > MAX_EXCEL_COLUMNS ||
        rowCount * columnCount > maxPoints) {
        return { values: [], limited: true, missingFormulaResult: false };
    }
    const worksheet = workbook.getWorksheet(reference.sheetName);
    if (!worksheet) {
        return { values: [], limited: false, missingFormulaResult: false };
    }
    const values = [];
    let missingFormulaResult = false;
    for (let row = reference.startRow; row <= reference.endRow; row += 1) {
        for (let column = reference.startColumn; column <= reference.endColumn; column += 1) {
            const cell = worksheet.getCell(row, column);
            const cellValue = cell.value;
            if (cellValue &&
                typeof cellValue === 'object' &&
                ('formula' in cellValue || 'sharedFormula' in cellValue) &&
                (cellValue.result === undefined || cellValue.result === null)) {
                missingFormulaResult = true;
            }
            values.push(cellDisplayValue(cell));
        }
    }
    return { values, limited: false, missingFormulaResult };
}
function resolvePreviewRange(params, formula, maxPoints) {
    if (!formula) {
        return { values: [], limited: false, missingFormulaResult: false };
    }
    const reference = parseRangeReference(formula);
    if (!reference || reference.sheetName !== params.sheetName) {
        return { values: [], limited: false, missingFormulaResult: true };
    }
    const rowCount = reference.endRow - reference.startRow + 1;
    const columnCount = reference.endColumn - reference.startColumn + 1;
    if (rowCount <= 0 ||
        columnCount <= 0 ||
        reference.endRow > params.rowCount ||
        reference.endColumn > params.columnCount ||
        rowCount * columnCount > maxPoints) {
        return { values: [], limited: true, missingFormulaResult: false };
    }
    const values = [];
    let missingFormulaResult = false;
    for (let row = reference.startRow; row <= reference.endRow; row += 1) {
        for (let column = reference.startColumn; column <= reference.endColumn; column += 1) {
            const cell = params.cells[row - 1]?.[column - 1];
            if (cell?.formula && cell.calculationStatus === 'uncached')
                missingFormulaResult = true;
            values.push(cell?.value ?? cell?.displayValue);
        }
    }
    return { values, limited: false, missingFormulaResult };
}
function materializeSpreadsheetDrawingDescriptors(descriptors, warnings, maxChartDataPoints, resolveChartRange) {
    const drawings = [];
    let remainingPointBudget = maxChartDataPoints;
    const resolveBudgetedRange = (formula) => {
        const resolved = resolveChartRange(formula, remainingPointBudget);
        if (!resolved.limited)
            remainingPointBudget -= resolved.values.length;
        return resolved;
    };
    for (const descriptor of descriptors) {
        if (descriptor.type === 'image') {
            drawings.push(descriptor);
            continue;
        }
        if (descriptor.type === 'chart-placeholder') {
            drawings.push(descriptor);
            warnings.add('degradedContent');
            continue;
        }
        let degradationReason;
        const series = descriptor.series.flatMap(item => {
            const resolvedValues = resolveBudgetedRange(item.valuesRef);
            const resolvedCategories = resolveBudgetedRange(item.categoriesRef);
            const resolvedXValues = item.xValuesRef ? resolveBudgetedRange(item.xValuesRef) : undefined;
            const resolvedName = item.nameRef ? resolveBudgetedRange(item.nameRef) : undefined;
            if (resolvedValues.limited ||
                resolvedCategories.limited ||
                resolvedXValues?.limited ||
                resolvedName?.limited) {
                degradationReason = 'chart_data_limit_exceeded';
                return [];
            }
            const rawValues = resolvedValues.values;
            const rawCategories = resolvedCategories.values;
            const rawXValues = resolvedXValues?.values;
            const pointCount = Math.max(rawValues.length, rawCategories.length, rawXValues?.length || 0);
            const values = Array.from({ length: pointCount }, (_, index) => toChartNumber(rawValues[index]));
            if (!values.some(value => value !== null)) {
                degradationReason =
                    resolvedValues.missingFormulaResult || resolvedXValues?.missingFormulaResult
                        ? 'formula_result_unavailable'
                        : 'no_numeric_values';
                return [];
            }
            const categories = Array.from({ length: pointCount }, (_, index) => String(rawCategories[index] ?? index + 1));
            const name = (item.nameRef ? resolvedName?.values[0] : item.name) || '数据系列';
            const xValues = rawXValues
                ? Array.from({ length: pointCount }, (_, index) => toChartNumber(rawXValues[index]))
                : undefined;
            return [{ name: String(name), categories, values, xValues }];
        });
        const dataSource = {
            chartType: descriptor.chartType,
            series: descriptor.series,
            presentation: descriptor.presentation,
        };
        if (series.length) {
            drawings.push({ ...descriptor, series, dataSource });
            if (series.length < descriptor.series.length &&
                degradationReason !== 'formula_result_unavailable') {
                warnings.add('degradedContent');
            }
        }
        else {
            const reason = degradationReason || 'no_numeric_values';
            drawings.push({
                id: descriptor.id,
                type: 'chart-placeholder',
                title: descriptor.title,
                anchor: descriptor.anchor,
                reason,
                dataSource,
            });
            if (reason !== 'formula_result_unavailable')
                warnings.add('degradedContent');
        }
    }
    return drawings;
}
function materializeSpreadsheetDrawings(workbook, descriptors, warnings, maxChartDataPoints = types_1.MAX_PREVIEW_CHART_POINTS_PER_SHEET) {
    return materializeSpreadsheetDrawingDescriptors(descriptors, warnings, maxChartDataPoints, (formula, maxPoints) => resolveRange(workbook, formula, maxPoints));
}
function materializeStreamingSpreadsheetDrawings(params, descriptors, warnings, maxChartDataPoints = types_1.MAX_PREVIEW_CHART_POINTS_PER_SHEET) {
    return materializeSpreadsheetDrawingDescriptors(descriptors, warnings, maxChartDataPoints, (formula, maxPoints) => resolvePreviewRange(params, formula, maxPoints));
}
//# sourceMappingURL=spreadsheetDrawingParser.js.map