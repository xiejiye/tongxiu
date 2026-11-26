"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DOCUMENT_PREVIEW_FONTS = void 0;
exports.documentPreviewFontDirectory = documentPreviewFontDirectory;
exports.documentPreviewFontFingerprint = documentPreviewFontFingerprint;
exports.embedDocumentPreviewFonts = embedDocumentPreviewFonts;
exports.normalizeChinesePreviewFontReferences = normalizeChinesePreviewFontReferences;
const crypto_1 = __importDefault(require("crypto"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const documentPreviewXml_1 = require("./documentPreviewXml");
// Use the fonts' internal family names, rather than their asset filenames.
exports.DOCUMENT_PREVIEW_FONTS = [
    { family: 'Source Han Sans CN Normal', fileName: 'SourceHanSans.ttf' },
    { family: 'Source Han Serif CN', fileName: 'SourceHanSerifCN-Regular.ttf' },
];
const FONT_RELATIONSHIP = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font';
const FONT_TABLE_RELATIONSHIP = `${FONT_RELATIONSHIP}Table`;
function documentPreviewFontDirectory(appPath, packaged) {
    return path_1.default.join(appPath, packaged ? 'out' : 'public', 'cloud-assets', 'fonts');
}
async function readFont(directory, fileName) {
    const bytes = await promises_1.default.readFile(path_1.default.join(directory, fileName));
    if (bytes.length < 32 ||
        !['00010000', '4f54544f'].includes(bytes.subarray(0, 4).toString('hex'))) {
        throw new Error(`Invalid bundled document preview font: ${fileName}`);
    }
    return bytes;
}
async function documentPreviewFontFingerprint(directory) {
    const hash = crypto_1.default.createHash('sha256');
    for (const font of exports.DOCUMENT_PREVIEW_FONTS) {
        hash.update(font.family).update(await readFont(directory, font.fileName));
    }
    return hash.digest('hex');
}
// Embed into the disposable source, not the user's document or OS font registry.
// LibreOffice loads embedded DOCX fonts without installing them into the OS.
async function embedDocumentPreviewFonts(zip, directory, wordNamespace = documentPreviewXml_1.WORD_XML) {
    const officeRel = wordNamespace.includes('purl.oclc.org')
        ? 'http://purl.oclc.org/ooxml/officeDocument/relationships'
        : documentPreviewXml_1.OFFICE_REL_XML;
    const tablePath = 'word/fontTable.xml';
    const table = (0, documentPreviewXml_1.parseDocumentXml)((await zip.file(tablePath)?.async('string')) ||
        `<w:fonts xmlns:w="${wordNamespace}" xmlns:r="${officeRel}"/>`);
    const tableRoot = (0, documentPreviewXml_1.xmlRoot)(table, documentPreviewXml_1.WORD_XML, 'fonts');
    const tableRelsPath = 'word/_rels/fontTable.xml.rels';
    const relationships = (0, documentPreviewXml_1.parseDocumentXml)((await zip.file(tableRelsPath)?.async('string')) ||
        `<Relationships xmlns="${documentPreviewXml_1.PACKAGE_REL_XML}"/>`);
    const relationshipRoot = (0, documentPreviewXml_1.xmlRoot)(relationships, documentPreviewXml_1.PACKAGE_REL_XML, 'Relationships');
    for (const [index, font] of exports.DOCUMENT_PREVIEW_FONTS.entries()) {
        const key = crypto_1.default.randomUUID();
        const bytes = await readFont(directory, font.fileName);
        // ECMA-376 font obfuscation: reverse the GUID bytes and XOR the first 32 bytes.
        const mask = Buffer.from(key.replace(/-/g, ''), 'hex').reverse();
        for (let offset = 0; offset < 32; offset++)
            bytes[offset] ^= mask[offset % 16];
        const target = `fonts/raccoon-preview-${index}.odttf`;
        const relationshipId = `rId${key.replace(/-/g, '')}`;
        zip.file(`word/${target}`, bytes);
        (0, documentPreviewXml_1.removeXmlChildren)(tableRoot, 'font', 'name', font.family, documentPreviewXml_1.WORD_XML);
        const fontNode = (0, documentPreviewXml_1.appendXmlChild)(tableRoot, 'font');
        (0, documentPreviewXml_1.setXmlAttribute)(fontNode, 'name', font.family, documentPreviewXml_1.WORD_XML);
        const embedded = (0, documentPreviewXml_1.appendXmlChild)(fontNode, 'embedRegular');
        (0, documentPreviewXml_1.setXmlAttribute)(embedded, 'id', relationshipId, documentPreviewXml_1.OFFICE_REL_XML);
        (0, documentPreviewXml_1.setXmlAttribute)(embedded, 'fontKey', `{${key.toUpperCase()}}`, documentPreviewXml_1.WORD_XML);
        const relationship = (0, documentPreviewXml_1.appendXmlChild)(relationshipRoot, 'Relationship');
        for (const [name, value] of Object.entries({
            Id: relationshipId,
            Type: `${officeRel}/font`,
            Target: target,
        }))
            (0, documentPreviewXml_1.setXmlAttribute)(relationship, name, value);
    }
    zip.file(tablePath, (0, documentPreviewXml_1.serializeDocumentXml)(table));
    zip.file(tableRelsPath, (0, documentPreviewXml_1.serializeDocumentXml)(relationships));
    const documentRelsPath = 'word/_rels/document.xml.rels';
    const documentRels = (0, documentPreviewXml_1.parseDocumentXml)((await zip.file(documentRelsPath)?.async('string')) ||
        `<Relationships xmlns="${documentPreviewXml_1.PACKAGE_REL_XML}"/>`);
    const documentRelsRoot = (0, documentPreviewXml_1.xmlRoot)(documentRels, documentPreviewXml_1.PACKAGE_REL_XML, 'Relationships');
    if (!(0, documentPreviewXml_1.hasXmlChild)(documentRelsRoot, 'Relationship', 'Type', FONT_TABLE_RELATIONSHIP)) {
        const relationship = (0, documentPreviewXml_1.appendXmlChild)(documentRelsRoot, 'Relationship');
        for (const [name, value] of Object.entries({
            Id: `rId${crypto_1.default.randomUUID().replace(/-/g, '')}`,
            Type: `${officeRel}/fontTable`,
            Target: 'fontTable.xml',
        }))
            (0, documentPreviewXml_1.setXmlAttribute)(relationship, name, value);
        zip.file(documentRelsPath, (0, documentPreviewXml_1.serializeDocumentXml)(documentRels));
    }
    const typesXml = await zip.file('[Content_Types].xml')?.async('string');
    if (!typesXml)
        throw new Error('Missing document content types');
    const types = (0, documentPreviewXml_1.parseDocumentXml)(typesXml);
    const typesRoot = (0, documentPreviewXml_1.xmlRoot)(types, documentPreviewXml_1.CONTENT_TYPES_XML, 'Types');
    if (!(0, documentPreviewXml_1.hasXmlChild)(typesRoot, 'Default', 'Extension', 'odttf')) {
        const entry = (0, documentPreviewXml_1.appendXmlChild)(typesRoot, 'Default');
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'Extension', 'odttf');
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'ContentType', 'application/vnd.openxmlformats-officedocument.obfuscatedFont');
    }
    if (!(0, documentPreviewXml_1.hasXmlChild)(typesRoot, 'Override', 'PartName', '/word/fontTable.xml')) {
        const entry = (0, documentPreviewXml_1.appendXmlChild)(typesRoot, 'Override');
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'PartName', '/word/fontTable.xml');
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'ContentType', 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml');
    }
    zip.file('[Content_Types].xml', (0, documentPreviewXml_1.serializeDocumentXml)(types));
}
const SERIF_FAMILIES = new Set([
    '宋体',
    '新宋体',
    '仿宋',
    '仿宋_gb2312',
    '楷体',
    '楷体_gb2312',
    'simsun',
    'nsimsun',
    'fangsong',
    'kaiti',
    'stsong',
    'songti sc',
    'stfangsong',
    'stkaiti',
    'source han serif cn',
    '思源宋体 cn',
]);
const SANS_FAMILIES = new Set([
    '黑体',
    '等线',
    '微软雅黑',
    'simhei',
    'dengxian',
    'microsoft yahei',
    'stheiti',
    'hiragino sans gb',
    'pingfang sc',
    'source han sans cn normal',
    '思源黑体',
]);
function normalizeChinesePreviewFontReferences(xml, preserveJapaneseFonts = false) {
    return (0, documentPreviewXml_1.transformXmlElements)(xml, entry => {
        if (entry.uri !== documentPreviewXml_1.WORD_XML || entry.local !== 'rFonts')
            return false;
        const eastAsia = (0, documentPreviewXml_1.getXmlAttribute)(entry, 'eastAsia', documentPreviewXml_1.WORD_XML);
        const theme = (0, documentPreviewXml_1.getXmlAttribute)(entry, 'eastAsiaTheme', documentPreviewXml_1.WORD_XML);
        // A Western-only override must continue inheriting the document's CJK font.
        if (eastAsia === undefined && theme === undefined)
            return false;
        if (preserveJapaneseFonts &&
            (!eastAsia ||
                (!SERIF_FAMILIES.has(eastAsia.toLowerCase()) && !SANS_FAMILIES.has(eastAsia.toLowerCase()))))
            return false;
        const family = eastAsia && SERIF_FAMILIES.has(eastAsia.toLowerCase())
            ? exports.DOCUMENT_PREVIEW_FONTS[1].family
            : exports.DOCUMENT_PREVIEW_FONTS[0].family;
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'eastAsia', family, documentPreviewXml_1.WORD_XML);
        (0, documentPreviewXml_1.setXmlAttribute)(entry, 'eastAsiaTheme', undefined, documentPreviewXml_1.WORD_XML);
        for (const kind of ['ascii', 'hAnsi']) {
            const name = (0, documentPreviewXml_1.getXmlAttribute)(entry, kind, documentPreviewXml_1.WORD_XML)?.toLowerCase();
            if (name && (SERIF_FAMILIES.has(name) || SANS_FAMILIES.has(name))) {
                (0, documentPreviewXml_1.setXmlAttribute)(entry, kind, SERIF_FAMILIES.has(name)
                    ? exports.DOCUMENT_PREVIEW_FONTS[1].family
                    : exports.DOCUMENT_PREVIEW_FONTS[0].family, documentPreviewXml_1.WORD_XML);
                (0, documentPreviewXml_1.setXmlAttribute)(entry, `${kind}Theme`, undefined, documentPreviewXml_1.WORD_XML);
            }
        }
        return true;
    });
}
//# sourceMappingURL=documentPreviewFonts.js.map