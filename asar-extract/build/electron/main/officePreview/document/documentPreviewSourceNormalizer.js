"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createNormalizedDocumentPreviewSource = createNormalizedDocumentPreviewSource;
const fs_1 = require("fs");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const promises_2 = require("stream/promises");
const jszip_1 = __importDefault(require("jszip"));
const yauzl_1 = __importDefault(require("yauzl"));
const documentPreviewFonts_1 = require("./documentPreviewFonts");
const documentPreviewXml_1 = require("./documentPreviewXml");
const CONTENT_PART = /^word\/(?:document|header[^/]*|footer[^/]*|footnotes|endnotes)\.xml$/;
const PART_LIMITS = new Map([
    ['word/document.xml', 32 * 1024 * 1024],
    ['word/styles.xml', 8 * 1024 * 1024],
    ...[
        'word/settings.xml',
        'word/theme/theme1.xml',
        'word/fontTable.xml',
        'word/_rels/fontTable.xml.rels',
        'word/_rels/document.xml.rels',
        '[Content_Types].xml',
    ].map(name => [name, 2 * 1024 * 1024]),
]);
const DEFAULT_LIMITS = {
    // Match the existing public document limit; unrelated images are never inflated here.
    maxSourceBytes: 100 * 1024 * 1024,
    maxArchiveBytes: 64 * 1024 * 1024,
    entryLimits: PART_LIMITS,
};
function readXmlParts(sourcePath, limits) {
    return new Promise((resolve, reject) => {
        yauzl_1.default.open(sourcePath, { lazyEntries: true }, (error, zip) => {
            if (error || !zip) {
                reject(error || new Error('Invalid document archive'));
                return;
            }
            const parts = new Map();
            let total = 0;
            let entries = 0;
            let settled = false;
            const fail = (cause) => {
                if (!settled) {
                    settled = true;
                    zip.close();
                    reject(cause);
                }
            };
            zip.on('error', fail);
            zip.on('entry', entry => {
                if (++entries > 10_000) {
                    fail(new Error('Too many document archive entries'));
                    return;
                }
                if (!PART_LIMITS.has(entry.fileName) && !CONTENT_PART.test(entry.fileName)) {
                    zip.readEntry();
                    return;
                }
                const limit = limits.entryLimits.get(entry.fileName) ?? 8 * 1024 * 1024;
                if (parts.has(entry.fileName) ||
                    entry.uncompressedSize > limit ||
                    total + entry.uncompressedSize > limits.maxArchiveBytes) {
                    fail(new Error('Document XML exceeds safe font preparation limits'));
                    return;
                }
                zip.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) {
                        fail(streamError || new Error('Cannot read document XML'));
                        return;
                    }
                    const chunks = [];
                    let bytes = 0;
                    stream.on('error', fail);
                    stream.on('data', (chunk) => {
                        bytes += chunk.length;
                        total += chunk.length;
                        if (bytes > limit || total > limits.maxArchiveBytes) {
                            stream.destroy();
                            fail(new Error('Document XML exceeds safe font preparation limits'));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    stream.on('end', () => {
                        if (settled)
                            return;
                        try {
                            parts.set(entry.fileName, (0, documentPreviewXml_1.decodeDocumentXml)(Buffer.concat(chunks)));
                        }
                        catch (error) {
                            fail(error);
                            return;
                        }
                        zip.readEntry();
                    });
                });
            });
            zip.on('end', () => {
                if (!settled) {
                    settled = true;
                    resolve(parts);
                }
            });
            zip.readEntry();
        });
    });
}
function detectEastAsiaLocale(text) {
    if (/[\u3040-\u30ff]/.test(text))
        return 'ja-JP';
    if (/[\uac00-\ud7af]/.test(text))
        return 'ko-KR';
    if (/[\u3400-\u9fff]/.test(text))
        return 'zh-CN';
    return null;
}
function getPreviewFont(platform, locale) {
    if (platform === 'darwin')
        return locale === 'ja-JP'
            ? 'Hiragino Sans'
            : locale === 'ko-KR'
                ? 'Apple SD Gothic Neo'
                : 'Hiragino Sans GB';
    if (platform === 'win32')
        return locale === 'ja-JP'
            ? 'Yu Gothic'
            : locale === 'ko-KR'
                ? 'Malgun Gothic'
                : 'Microsoft YaHei';
    return locale === 'ja-JP'
        ? 'Noto Sans CJK JP'
        : locale === 'ko-KR'
            ? 'Noto Sans CJK KR'
            : 'Noto Sans CJK SC';
}
function themeLanguage(xml, locale, replace) {
    let conflict = false;
    const updated = (0, documentPreviewXml_1.transformXmlElements)(xml, entry => {
        if (entry.uri !== documentPreviewXml_1.WORD_XML || !['lang', 'themeFontLang'].includes(entry.local))
            return false;
        const language = (0, documentPreviewXml_1.getXmlAttribute)(entry, 'eastAsia', documentPreviewXml_1.WORD_XML);
        if (language && language !== locale) {
            conflict = true;
            if (replace)
                (0, documentPreviewXml_1.setXmlAttribute)(entry, 'eastAsia', locale, documentPreviewXml_1.WORD_XML);
            return replace;
        }
        return false;
    });
    return { conflict, xml: updated };
}
function normalizeTheme(xml, locale, family, bundled) {
    const script = bundled
        ? 'Hans'
        : locale === 'ja-JP'
            ? 'Jpan'
            : locale === 'ko-KR'
                ? 'Hang'
                : 'Hans';
    return (0, documentPreviewXml_1.transformXmlElements)(xml, entry => {
        if (entry.uri !== documentPreviewXml_1.DRAWING_XML)
            return false;
        // Keep the Japanese/Korean theme and language of mixed documents intact.
        if ((entry.local === 'ea' && (!bundled || locale === 'zh-CN')) ||
            (entry.local === 'font' && (0, documentPreviewXml_1.getXmlAttribute)(entry, 'script') === script)) {
            (0, documentPreviewXml_1.setXmlAttribute)(entry, 'typeface', family);
            return true;
        }
        return false;
    });
}
async function createNormalizedDocumentPreviewSource(params) {
    const stats = await promises_1.default.stat(params.sourcePath);
    const limits = {
        ...DEFAULT_LIMITS,
        ...params.limits,
        entryLimits: params.limits?.entryLimits || PART_LIMITS,
    };
    if (stats.size <= 0 || stats.size > limits.maxSourceBytes)
        throw new Error('Document exceeds safe font preparation limits');
    const parts = await readXmlParts(params.sourcePath, limits);
    if (!parts.has('word/document.xml'))
        return { sourcePath: params.sourcePath, cleanup: async () => { } };
    const content = [...parts]
        .filter(([name]) => CONTENT_PART.test(name))
        .map(([name, xml]) => ({ name, ...(0, documentPreviewXml_1.documentTextInfo)(xml) }));
    const text = content.map(part => part.text).join('');
    const locale = detectEastAsiaLocale(text);
    // Han support is independent of the presence of kana, document language, or font names.
    const bundled = Boolean(params.fontDirectory && /[\u3400-\u9fff]/.test(text));
    if (!locale)
        return { sourcePath: params.sourcePath, cleanup: async () => { } };
    const conflict = ['word/settings.xml', 'word/styles.xml'].some(name => {
        const xml = parts.get(name);
        return xml ? themeLanguage(xml, locale, false).conflict : false;
    });
    if (!bundled && !conflict)
        return { sourcePath: params.sourcePath, cleanup: async () => { } };
    const family = bundled
        ? documentPreviewFonts_1.DOCUMENT_PREVIEW_FONTS[0].family
        : getPreviewFont(params.platform ?? process.platform, locale);
    const theme = parts.get('word/theme/theme1.xml');
    if (theme)
        parts.set('word/theme/theme1.xml', normalizeTheme(theme, locale, family, bundled));
    if (!bundled || locale === 'zh-CN') {
        for (const name of ['word/settings.xml', 'word/styles.xml']) {
            const xml = parts.get(name);
            if (xml)
                parts.set(name, themeLanguage(xml, locale, true).xml);
        }
    }
    if (bundled) {
        for (const [name, xml] of parts) {
            if (CONTENT_PART.test(name) || name === 'word/styles.xml')
                parts.set(name, (0, documentPreviewFonts_1.normalizeChinesePreviewFontReferences)(xml, locale !== 'zh-CN'));
        }
    }
    const zip = await jszip_1.default.loadAsync(await promises_1.default.readFile(params.sourcePath));
    // Reuse bounded, validated XML instead of inflating these entries a second time.
    for (const [name, xml] of parts)
        zip.file(name, xml);
    if (bundled)
        await (0, documentPreviewFonts_1.embedDocumentPreviewFonts)(zip, params.fontDirectory, content.find(part => part.name === 'word/document.xml').wordNamespace);
    await promises_1.default.mkdir(params.outputDirectory, { recursive: true });
    const directory = params.temporaryDirectory ||
        (await promises_1.default.mkdtemp(path_1.default.join(params.outputDirectory, '.docx-source-')));
    await promises_1.default.mkdir(directory, { recursive: true });
    const normalizedPath = path_1.default.join(directory, 'preview-source.docx');
    try {
        await (0, promises_2.pipeline)(zip.generateNodeStream({ streamFiles: true, compression: 'DEFLATE' }), (0, fs_1.createWriteStream)(normalizedPath, { flags: 'wx' }));
    }
    catch (error) {
        await promises_1.default.rm(directory, { recursive: true, force: true }).catch(() => undefined);
        throw error;
    }
    return {
        sourcePath: normalizedPath,
        cleanup: () => promises_1.default.rm(directory, { recursive: true, force: true }),
    };
}
//# sourceMappingURL=documentPreviewSourceNormalizer.js.map