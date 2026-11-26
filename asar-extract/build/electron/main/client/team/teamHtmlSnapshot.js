"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.snapshotTeamHtml = snapshotTeamHtml;
const node_path_1 = __importDefault(require("node:path"));
const promises_1 = require("node:fs/promises");
const localFileProtocol_1 = require("../../workspace/localFileProtocol");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
const MAX_SNAPSHOT_BYTES = 100 * 1024 * 1024;
const isLocal = (value) => Boolean(value) && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(value);
const escapeAttribute = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
async function replaceAsync(text, pattern, replace) {
    const matches = [...text.matchAll(pattern)];
    let result = '', offset = 0;
    for (const match of matches) {
        result += text.slice(offset, match.index) + await replace(match);
        offset = match.index + match[0].length;
    }
    return result + text.slice(offset);
}
/** 把演示 HTML 明确引用的页面与资源固定在同一文件中，团队成员无需本机工作目录。 */
async function snapshotTeamHtml(sourcePath) {
    const root = node_path_1.default.dirname(sourcePath);
    const cached = new Map();
    const active = new Set();
    let bytes = 0;
    async function read(filePath) {
        const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(root, filePath, MAX_SNAPSHOT_BYTES);
        bytes += file.bytes.byteLength;
        if (bytes > MAX_SNAPSHOT_BYTES || cached.size + active.size > 100)
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        return Buffer.from(file.bytes);
    }
    async function resource(reference, parent) {
        const target = node_path_1.default.resolve(node_path_1.default.dirname(parent), reference);
        if (cached.has(target))
            return cached.get(target);
        if (active.has(target))
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        if ((await (0, promises_1.lstat)(target)).isSymbolicLink() || await (0, promises_1.realpath)(target) !== target)
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        active.add(target);
        const data = await read(target);
        let value;
        if (/\.html?$/i.test(target))
            value = await html(data.toString('utf8'), target);
        else if (/\.css$/i.test(target))
            value = await css(data.toString('utf8'), target);
        else
            value = `data:${(0, localFileProtocol_1.getLocalFileContentType)(target, process.platform)};base64,${data.toString('base64')}`;
        active.delete(target);
        cached.set(target, value);
        return value;
    }
    async function css(text, parent) {
        return replaceAsync(text, /url\(\s*(["']?)([^)'"\s]+)\1\s*\)/g, async (match) => isLocal(match[2]) ? `url("${await resource(match[2], parent)}")` : match[0]);
    }
    async function html(text, parent) {
        let content = await replaceAsync(text, /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi, async (match) => {
            if (!/\brel=["']stylesheet["']/i.test(match[0]) || !isLocal(match[1]))
                return match[0];
            return `<style>${await resource(match[1], parent)}</style>`;
        });
        content = await replaceAsync(content, /<style\b[^>]*>([\s\S]*?)<\/style>/gi, async (match) => `<style>${await css(match[1], parent)}</style>`);
        content = await replaceAsync(content, /<(img|iframe|script)\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi, async (match) => {
            if (!isLocal(match[2]))
                return match[0];
            const value = await resource(match[2], parent);
            const attribute = match[1].toLowerCase() === 'iframe' && /\.html?$/i.test(match[2]) ? 'srcdoc' : 'src';
            return match[0].replace(/\bsrc=["'][^"']+["']/i, `${attribute}="${escapeAttribute(value)}"`);
        });
        // 生成器的播放器显式使用 S 页面清单。固定每页原始 HTML，保留其翻页与画布逻辑。
        if (/\be\.src\s*=\s*S\[n\]/.test(content)) {
            content = await replaceAsync(content, /\bconst S\s*=\s*(\[[^\]]*\])/g, async (match) => {
                const pages = JSON.parse(match[1]);
                if (!Array.isArray(pages) || !pages.every(page => typeof page === 'string' && isLocal(page) && /\.html?$/i.test(page)))
                    throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
                const snapshots = [];
                for (const page of pages)
                    snapshots.push(await resource(page, parent));
                return `const S=${JSON.stringify(snapshots).replace(/</g, '\\u003c')}`;
            });
            content = content.replace(/\be\.src\s*=\s*S\[n\]/g, 'e.srcdoc=S[n]');
        }
        return content;
    }
    const snapshot = await resource(node_path_1.default.basename(sourcePath), sourcePath);
    const result = Buffer.from(snapshot);
    if (result.byteLength > MAX_SNAPSHOT_BYTES)
        throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
    return Uint8Array.from(result);
}
//# sourceMappingURL=teamHtmlSnapshot.js.map