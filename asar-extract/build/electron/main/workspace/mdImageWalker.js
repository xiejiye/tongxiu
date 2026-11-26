"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IMAGES_SUBDIR = void 0;
exports.downloadRemoteImagesInMarkdown = downloadRemoteImagesInMarkdown;
exports.findMarkdownFiles = findMarkdownFiles;
exports.collectLocalImages = collectLocalImages;
const crypto_1 = __importDefault(require("crypto"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
exports.IMAGES_SUBDIR = 'images';
const MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
const HTML_IMG_RE = /<img[^>]+src=["'](https?:\/\/[^"']+)["'][^>]*>/gi;
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp']);
function extensionFromContentType(ct) {
    if (!ct)
        return '.png';
    const lower = ct.toLowerCase();
    if (lower.includes('jpeg') || lower.includes('jpg'))
        return '.jpg';
    if (lower.includes('png'))
        return '.png';
    if (lower.includes('gif'))
        return '.gif';
    if (lower.includes('webp'))
        return '.webp';
    if (lower.includes('svg'))
        return '.svg';
    if (lower.includes('bmp'))
        return '.bmp';
    return '.png';
}
function extensionFromUrl(url) {
    try {
        const u = new URL(url);
        const ext = path_1.default.extname(u.pathname).toLowerCase();
        if (!ext)
            return null;
        const normalized = ext === '.jpeg' ? '.jpg' : ext;
        return ALLOWED_EXTS.has(normalized) ? normalized : null;
    }
    catch {
        return null;
    }
}
function collectUrls(markdown) {
    const urls = new Set();
    for (const match of markdown.matchAll(MD_IMAGE_RE)) {
        urls.add(match[2]);
    }
    for (const match of markdown.matchAll(HTML_IMG_RE)) {
        urls.add(match[1]);
    }
    return urls;
}
async function downloadOne(url, imagesDir) {
    let res;
    try {
        res = await fetch(url);
    }
    catch (err) {
        console.warn('[mdImageWalker] fetch failed', url, err instanceof Error ? err.message : err);
        return null;
    }
    if (!res.ok) {
        console.warn('[mdImageWalker] non-ok response', url, res.status);
        return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const hash = crypto_1.default.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    const ext = extensionFromUrl(url) ?? extensionFromContentType(res.headers.get('content-type'));
    const filename = `${hash}${ext}`;
    const absPath = path_1.default.join(imagesDir, filename);
    await promises_1.default.writeFile(absPath, buf);
    return `${exports.IMAGES_SUBDIR}/${filename}`;
}
async function downloadRemoteImagesInMarkdown(mdPath) {
    const original = await promises_1.default.readFile(mdPath, 'utf8');
    const urls = collectUrls(original);
    if (urls.size === 0) {
        return { mdPath, totalReferences: 0, downloaded: 0, failed: 0, rewrote: false };
    }
    const imagesDir = path_1.default.join(path_1.default.dirname(mdPath), exports.IMAGES_SUBDIR);
    await promises_1.default.mkdir(imagesDir, { recursive: true });
    const urlToLocal = new Map();
    let downloaded = 0;
    let failed = 0;
    await Promise.all(Array.from(urls).map(async (url) => {
        const local = await downloadOne(url, imagesDir);
        if (local) {
            urlToLocal.set(url, local);
            downloaded += 1;
        }
        else {
            failed += 1;
        }
    }));
    let rewritten = original.replace(MD_IMAGE_RE, (full, alt, url) => {
        const local = urlToLocal.get(url);
        return local ? `![${alt}](${local})` : full;
    });
    rewritten = rewritten.replace(HTML_IMG_RE, (full, url) => {
        const local = urlToLocal.get(url);
        return local ? full.replace(url, local) : full;
    });
    const rewrote = rewritten !== original;
    if (rewrote) {
        await promises_1.default.writeFile(mdPath, rewritten, 'utf8');
    }
    return {
        mdPath,
        totalReferences: urls.size,
        downloaded,
        failed,
        rewrote,
    };
}
async function findMarkdownFiles(rootDir) {
    const result = [];
    const stack = [rootDir];
    while (stack.length > 0) {
        const dir = stack.pop();
        if (!dir)
            continue;
        let entries;
        try {
            entries = await promises_1.default.readdir(dir, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            const p = path_1.default.join(dir, entry.name);
            if (entry.isSymbolicLink())
                continue;
            if (entry.isDirectory()) {
                if (entry.name === exports.IMAGES_SUBDIR)
                    continue;
                stack.push(p);
            }
            else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
                result.push(p);
            }
        }
    }
    return result;
}
/**
 * Collect references to local images (relative paths, not http(s))
 * from a markdown string, resolving them against `rootDir`.
 */
function collectLocalImages(markdown, rootDir) {
    const refs = [];
    const collect = (re, html) => {
        let match;
        re.lastIndex = 0;
        while ((match = re.exec(markdown)) !== null) {
            const url = html ? match[1] : match[2];
            if (/^https?:\/\//i.test(url))
                continue;
            if (/^data:/i.test(url))
                continue;
            const rel = url.replace(/^\.\//, '');
            const abs = path_1.default.resolve(rootDir, rel);
            refs.push({
                absolutePath: abs,
                relativePath: rel,
                range: { start: match.index, end: match.index + match[0].length },
                html,
            });
        }
    };
    collect(/!\[([^\]]*)\]\(([^)\s]+)\)/g, false);
    collect(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi, true);
    return refs;
}
//# sourceMappingURL=mdImageWalker.js.map