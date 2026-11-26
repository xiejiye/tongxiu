"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isControlledDeckHtmlContent = void 0;
exports.exportLocalAgentWorkspaceHtmlToPptx = exportLocalAgentWorkspaceHtmlToPptx;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const localAgentWorkspaceHtml_1 = require("./localAgentWorkspaceHtml");
const deck_export_1 = require("../../../shared/client/deck-export");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const DEFAULT_EXPORT_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_PROCESS_OUTPUT_CHARS = 96 * 1024;
var deck_export_2 = require("../../../shared/client/deck-export");
Object.defineProperty(exports, "isControlledDeckHtmlContent", { enumerable: true, get: function () { return deck_export_2.isControlledDeckHtmlContent; } });
function appendTail(current, chunk) {
    const next = `${current}${String(chunk)}`;
    return next.length > MAX_PROCESS_OUTPUT_CHARS ? next.slice(-MAX_PROCESS_OUTPUT_CHARS) : next;
}
function runExporter(params) {
    return new Promise((resolve, reject) => {
        const child = (0, windowsProcessJob_1.spawnAppProcess)(params.nodePath, [params.scriptPath, params.htmlPath, params.pptxPath, '--out', params.slidesPath], {
            cwd: params.cwd,
            env: params.env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timeout = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            child.kill('SIGKILL');
            reject(new Error('PPT export timed out'));
        }, params.timeoutMs);
        child.stdout?.on('data', chunk => {
            stdout = appendTail(stdout, chunk);
        });
        child.stderr?.on('data', chunk => {
            stderr = appendTail(stderr, chunk);
        });
        child.on('error', error => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timeout);
            reject(error);
        });
        child.on('close', code => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timeout);
            if (code === 0) {
                resolve({ stdout, stderr });
                return;
            }
            const detail = stderr.trim() || stdout.trim() || `exit code ${code ?? 'unknown'}`;
            reject(new Error(`PPT export failed: ${detail}`));
        });
    });
}
async function assertPptxFile(filePath) {
    const stats = await promises_1.default.stat(filePath);
    if (!stats.isFile() || stats.size < 4) {
        throw new Error('PPT export did not produce a valid file');
    }
    const file = await promises_1.default.open(filePath, 'r');
    try {
        const signature = Buffer.alloc(2);
        await file.read(signature, 0, signature.length, 0);
        if (signature.toString('ascii') !== 'PK') {
            throw new Error('PPT export produced an invalid PPTX signature');
        }
    }
    finally {
        await file.close();
    }
    return stats.size;
}
async function exportLocalAgentWorkspaceHtmlToPptx(params) {
    if (!['.html', '.htm'].includes(node_path_1.default.extname(params.sourceHtmlPath).toLowerCase())) {
        throw new Error('workspace source is not HTML');
    }
    if (node_path_1.default.extname(params.outputPath).toLowerCase() !== '.pptx') {
        throw new Error('PPT export target must use the .pptx extension');
    }
    if (typeof params.html !== 'string' || params.html.length === 0) {
        throw new Error('HTML content is required for PPT export');
    }
    if (!(0, deck_export_1.isControlledDeckHtmlContent)(params.html)) {
        throw new Error('HTML content is not a controlled deck');
    }
    if (Buffer.byteLength(params.html, 'utf8') > localAgentWorkspaceHtml_1.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT) {
        throw new Error(`HTML content exceeds ${localAgentWorkspaceHtml_1.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT} bytes`);
    }
    const sourceStats = await promises_1.default.stat(params.sourceHtmlPath);
    if (!sourceStats.isFile()) {
        throw new Error('workspace source is not a file');
    }
    const scriptStats = await promises_1.default.stat(params.scriptPath);
    if (!scriptStats.isFile()) {
        throw new Error('PPTX skill exporter is unavailable');
    }
    await promises_1.default.mkdir(params.tempRoot, { recursive: true });
    const jobRoot = await promises_1.default.mkdtemp(node_path_1.default.join(params.tempRoot, 'officev3-deck-export-'));
    const jobId = (0, node_crypto_1.randomUUID)();
    const temporaryHtmlPath = node_path_1.default.join(node_path_1.default.dirname(params.sourceHtmlPath), `.${node_path_1.default.basename(params.sourceHtmlPath)}.${jobId}.pptx-export.html`);
    const temporaryPptxPath = node_path_1.default.join(jobRoot, 'deck.pptx');
    const slidesPath = node_path_1.default.join(jobRoot, 'slides');
    try {
        await promises_1.default.writeFile(temporaryHtmlPath, params.html, {
            encoding: 'utf8',
            flag: 'wx',
            mode: 0o600,
        });
        await runExporter({
            nodePath: params.nodePath,
            scriptPath: params.scriptPath,
            htmlPath: temporaryHtmlPath,
            pptxPath: temporaryPptxPath,
            slidesPath,
            cwd: node_path_1.default.dirname(params.sourceHtmlPath),
            env: params.env,
            timeoutMs: params.timeoutMs ?? DEFAULT_EXPORT_TIMEOUT_MS,
        });
        const size = await assertPptxFile(temporaryPptxPath);
        await promises_1.default.mkdir(node_path_1.default.dirname(params.outputPath), { recursive: true });
        await promises_1.default.copyFile(temporaryPptxPath, params.outputPath);
        return { savePath: params.outputPath, size };
    }
    finally {
        await promises_1.default.rm(temporaryHtmlPath, { force: true }).catch(() => undefined);
        await promises_1.default.rm(jobRoot, { recursive: true, force: true }).catch(() => undefined);
    }
}
//# sourceMappingURL=localAgentWorkspacePptxExport.js.map