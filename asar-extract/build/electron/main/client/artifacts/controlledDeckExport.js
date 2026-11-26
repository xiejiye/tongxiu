"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createControlledDeckExporter = createControlledDeckExporter;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const deck_export_1 = require("../../../../shared/client/deck-export");
const browserToolsManager_1 = require("../../browser/browserToolsManager");
const managedNodeDependencies_1 = require("../../runtimes/managedNodeDependencies");
const runtimeLocation_1 = require("../../runtimes/runtimeLocation");
const localAgentWorkspaceHtml_1 = require("../../workspace/localAgentWorkspaceHtml");
const localAgentWorkspacePptxExport_1 = require("../../workspace/localAgentWorkspacePptxExport");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
async function saveNewExport(source, destination, check) {
    const input = await promises_1.default.open(source, 'r');
    let output;
    let identity;
    try {
        await check();
        output = await promises_1.default.open(destination, 'wx', 0o600);
        identity = await output.stat();
        const chunk = Buffer.alloc(1024 * 1024);
        const sourceSize = (await input.stat()).size;
        let offset = 0;
        while (offset < sourceSize) {
            await check();
            const { bytesRead } = await input.read(chunk, 0, Math.min(chunk.length, sourceSize - offset), offset);
            if (!bytesRead)
                throw new Error('Incomplete export read');
            let written = 0;
            while (written < bytesRead) {
                const result = await output.write(chunk, written, bytesRead - written, offset + written);
                if (!result.bytesWritten)
                    throw new Error('Incomplete export write');
                written += result.bytesWritten;
            }
            offset += bytesRead;
        }
        await output.sync();
        await check();
        const saved = await promises_1.default.lstat(destination);
        if (saved.isSymbolicLink() ||
            saved.dev !== identity.dev ||
            saved.ino !== identity.ino ||
            saved.size !== offset)
            throw new Error('Export destination changed');
    }
    catch (error) {
        await output?.close();
        output = undefined;
        const saved = await promises_1.default.lstat(destination).catch(() => null);
        if (identity &&
            saved?.dev === identity.dev &&
            saved.ino === identity.ino &&
            !saved.isSymbolicLink())
            await promises_1.default.unlink(destination);
        throw error;
    }
    finally {
        await input.close();
        await output?.close();
    }
}
function exportRuntime() {
    const node = (0, managedNodeDependencies_1.getBundledNodeRuntimeInfo)();
    if (!node)
        return null;
    return {
        nodePath: node.path,
        scriptPath: node_path_1.default.join((0, runtimeLocation_1.getAcpRuntimeDir)(), 'bin', '_internal', 'box_agent', 'skills', 'document-skills', 'pptx', 'scripts', 'html_to_editable_pptx.js'),
        env: (0, managedNodeDependencies_1.augmentEnvWithManagedNodeDependencies)({
            ...process.env,
            BOX_AGENT_NODE_PREFIX: electron_1.app.getPath('userData'),
            PLAYWRIGHT_BROWSERS_PATH: node_path_1.default.join(node_os_1.default.homedir(), '.box-agent', 'browsers'),
            ...(0, browserToolsManager_1.getBrowserToolsEnvOverrides)(),
        }),
    };
}
/** Export edited content through a native destination choice, with a live preview lease. */
function createControlledDeckExporter(options) {
    const inFlight = new Set();
    return async (params) => {
        const key = node_path_1.default.resolve(params.root, params.path);
        if (inFlight.has(key))
            return { ok: false, code: 'busy' };
        inFlight.add(key);
        let job;
        try {
            await params.check();
            if (!/\.html?$/i.test(params.path) ||
                !(0, deck_export_1.isControlledDeckHtmlContent)(params.html) ||
                Buffer.byteLength(params.html, 'utf8') > localAgentWorkspaceHtml_1.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT)
                return { ok: false, code: 'unavailable' };
            const original = await (0, workspaceFiles_1.readClientWorkspaceFile)(params.root, params.path);
            if (!(0, deck_export_1.isControlledDeckHtmlContent)(Buffer.from(original.bytes).toString('utf8')))
                return { ok: false, code: 'unavailable' };
            const source = await (0, workspaceFiles_1.resolveWorkspaceEntry)(params.root, params.path);
            const runtime = params.format === 'pptx' ? (options.runtime || exportRuntime)() : null;
            if (params.format === 'pptx' &&
                (!runtime || !(await promises_1.default.stat(runtime.scriptPath).catch(() => null))?.isFile()))
                return { ok: false, code: 'runtime-unavailable' };
            await params.check();
            const basename = node_path_1.default.basename(source.path, node_path_1.default.extname(source.path));
            const destination = await options.choose(node_path_1.default.join(node_path_1.default.dirname(source.path), `${basename}${params.format === 'html' ? '-edited' : ''}.${params.format}`), params.format, params.language);
            await params.check();
            if (!destination)
                return { ok: false, code: 'canceled' };
            if (!node_path_1.default.isAbsolute(destination) ||
                node_path_1.default.extname(destination).toLowerCase() !== `.${params.format}`)
                return { ok: false, code: 'unavailable' };
            // Keep the original and every existing destination, including links, intact.
            if (await promises_1.default.lstat(destination).catch(error => {
                if (error.code === 'ENOENT')
                    return null;
                throw error;
            }))
                return { ok: false, code: 'exists' };
            job = await promises_1.default.mkdtemp(node_path_1.default.join(node_os_1.default.tmpdir(), 'raccoon-deck-export-'));
            const output = node_path_1.default.join(job, `deck.${params.format}`);
            if (params.format === 'html')
                await promises_1.default.writeFile(output, params.html, { mode: 0o600 });
            else
                await (options.convert || localAgentWorkspacePptxExport_1.exportLocalAgentWorkspaceHtmlToPptx)({
                    sourceHtmlPath: source.path,
                    html: params.html,
                    outputPath: output,
                    tempRoot: job,
                    ...runtime,
                });
            await params.check();
            await saveNewExport(output, destination, params.check);
            return { ok: true };
        }
        catch (error) {
            if (error.code === 'EEXIST')
                return { ok: false, code: 'exists' };
            if (error instanceof Error && error.message === 'ARTIFACT_PREVIEW_EXPIRED')
                return { ok: false, code: 'expired' };
            electron_log_1.default.error('[controlled-deck] export failed', error);
            return { ok: false, code: 'export-failed' };
        }
        finally {
            inFlight.delete(key);
            if (job)
                await promises_1.default.rm(job, { recursive: true, force: true });
        }
    };
}
//# sourceMappingURL=controlledDeckExport.js.map