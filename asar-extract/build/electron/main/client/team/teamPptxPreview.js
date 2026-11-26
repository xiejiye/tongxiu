"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTeamPptxPreview = createTeamPptxPreview;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const libreOfficeRunner_1 = require("../../officePreview/shared/libreOfficeRunner");
const renderRuntimeManager_1 = require("../../runtimes/renderRuntimeManager");
/** 团队下载的 PPTX 独立转换，不借用个人会话文件授权或预览状态。 */
function createTeamPptxPreview(userData, dependencies = {
    converter: async () => (await (0, renderRuntimeManager_1.getRenderRuntimeStatus)()).soffice.path,
    convert: libreOfficeRunner_1.runLibreOfficeConversion,
}) {
    const lifetime = new AbortController();
    const cached = new Map();
    const pending = new Map();
    let cachedBytes = 0;
    let converterPromise;
    async function convert(bytes) {
        const converter = await (converterPromise ??= dependencies.converter());
        if (!converter) {
            converterPromise = undefined;
            throw new Error('TEAM_PPTX_PREVIEW_UNAVAILABLE');
        }
        const root = node_path_1.default.join(userData, 'preview-cache', 'team-presentations');
        await promises_1.default.mkdir(root, { recursive: true });
        const directory = await promises_1.default.mkdtemp(node_path_1.default.join(root, 'deck-'));
        try {
            const source = node_path_1.default.join(directory, 'source.pptx');
            await promises_1.default.writeFile(source, new Uint8Array(bytes), { mode: 0o600 });
            await dependencies.convert({ sourcePath: source, outputDirectory: directory,
                finalFileName: 'preview.pdf', outputFormat: 'pdf', sofficePath: converter, signal: lifetime.signal });
            if (lifetime.signal.aborted)
                throw new Error('TEAM_PPTX_PREVIEW_UNAVAILABLE');
            const pdf = await promises_1.default.readFile(node_path_1.default.join(directory, 'preview.pdf'));
            return Uint8Array.from(pdf).buffer;
        }
        finally {
            await promises_1.default.rm(directory, { recursive: true, force: true });
        }
    }
    return {
        retire() { lifetime.abort(); cached.clear(); cachedBytes = 0; },
        async open(name, bytes, check) {
            if (typeof name !== 'string' || !/\.pptx$/i.test(name) || node_path_1.default.basename(name) !== name ||
                !(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 100 * 1024 * 1024)
                throw new Error('TEAM_PPTX_PREVIEW_UNAVAILABLE');
            check();
            if (lifetime.signal.aborted)
                throw new Error('TEAM_PPTX_PREVIEW_UNAVAILABLE');
            // 按实际文件内容复用，文件名相同但内容变化时不会命中旧预览。
            const key = (0, node_crypto_1.createHash)('sha256').update(new Uint8Array(bytes)).digest('hex');
            let pdf = cached.get(key);
            if (!pdf) {
                let job = pending.get(key);
                if (!job) {
                    job = convert(bytes.slice(0));
                    pending.set(key, job);
                    void job.finally(() => pending.delete(key)).catch(() => { });
                }
                pdf = await job;
                if (!cached.has(key) && pdf.byteLength <= 100 * 1024 * 1024 && !lifetime.signal.aborted) {
                    while (cached.size && (cached.size >= 32 || cachedBytes + pdf.byteLength > 100 * 1024 * 1024)) {
                        const oldest = cached.keys().next().value;
                        cachedBytes -= cached.get(oldest).byteLength;
                        cached.delete(oldest);
                    }
                    cached.set(key, pdf);
                    cachedBytes += pdf.byteLength;
                }
            }
            check();
            if (lifetime.signal.aborted)
                throw new Error('TEAM_PPTX_PREVIEW_UNAVAILABLE');
            return { name: name.replace(/\.pptx$/i, '.pdf'), bytes: pdf.slice(0) };
        },
    };
}
//# sourceMappingURL=teamPptxPreview.js.map