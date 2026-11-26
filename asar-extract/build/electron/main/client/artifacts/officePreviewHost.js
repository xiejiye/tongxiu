"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createOfficePreviewHost = createOfficePreviewHost;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const documentPreviewManager_1 = require("../../officePreview/document/documentPreviewManager");
const spreadsheetPreviewManager_1 = require("../../officePreview/spreadsheet/spreadsheetPreviewManager");
const renderRuntimeManager_1 = require("../../runtimes/renderRuntimeManager");
const localFileAccess_1 = require("../../workspace/localFileAccess");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
let nextOwnerId = 1;
/** One preview owner per authorized desktop host; no filesystem path is returned to the renderer. */
function createOfficePreviewHost(userData) {
    let ownerWebContentsId = nextOwnerId++;
    const lifetime = new AbortController();
    let operation = new AbortController();
    let generation = 0;
    let current;
    const cache = node_path_1.default.join(userData, 'preview-cache', 'office');
    function clear() {
        operation.abort();
        operation = new AbortController();
        generation++;
        current = undefined;
        (0, documentPreviewManager_1.releaseDocumentPreviewsForOwner)(ownerWebContentsId);
        (0, spreadsheetPreviewManager_1.releaseSpreadsheetPreviewsForOwner)(ownerWebContentsId);
    }
    function checkLive(check) {
        check();
        if (lifetime.signal.aborted)
            throw new Error('Office preview closed');
    }
    return {
        async open(sessionId, root, requested, check) {
            clear();
            checkLive(check);
            // A stale conversion must never release the newer preview's handles.
            const previewOwner = (ownerWebContentsId = nextOwnerId++);
            const own = generation;
            try {
                const signal = AbortSignal.any([lifetime.signal, operation.signal]);
                const source = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, requested);
                if (!source.stat.isFile() ||
                    source.stat.nlink !== 1 ||
                    !/\.(docx?|xlsx?)$/i.test(source.path))
                    throw new Error('Invalid Office file');
                await (0, localFileAccess_1.assertWorkspaceWritePath)(userData, cache, 'directory');
                await promises_1.default.mkdir(cache, { recursive: true, mode: 0o700 });
                const params = {
                    sourcePath: source.path,
                    workspaceRoot: source.root,
                    cacheDir: cache,
                    ownerWebContentsId: previewOwner,
                    signal,
                    resolveSoffice: async () => {
                        const runtime = await (0, renderRuntimeManager_1.getRenderRuntimeStatus)();
                        return { path: runtime.soffice.path, version: null };
                    },
                };
                const result = /\.xlsx?$/i.test(source.path)
                    ? await (0, spreadsheetPreviewManager_1.prepareSpreadsheetPreview)(params)
                    : await (0, documentPreviewManager_1.prepareDocumentPreview)(params);
                const after = await (0, workspaceFiles_1.resolveWorkspaceEntry)(source.root, source.path);
                checkLive(check);
                if (own !== generation || signal.aborted)
                    throw new Error('Office preview replaced');
                if (after.stat.ino !== source.stat.ino ||
                    after.stat.dev !== source.stat.dev ||
                    after.stat.size !== source.stat.size ||
                    after.stat.mtimeMs !== source.stat.mtimeMs)
                    throw new Error('Office source changed during preview');
                const id = (0, node_crypto_1.randomUUID)();
                const base = {
                    sourceName: node_path_1.default.basename(source.path),
                    name: node_path_1.default.basename(source.path),
                    kind: 'office',
                    relativePath: node_path_1.default.relative(source.root, source.path).split(node_path_1.default.sep).join('/'),
                    partial: false,
                    bytes: null,
                    office: {
                        id,
                        status: result.status,
                        ...(result.status === 'ready' && 'warnings' in result && result.warnings?.length
                            ? { warnings: result.warnings }
                            : {}),
                    },
                };
                current = { id, sessionId, source: source.path, root: source.root };
                if (result.status !== 'ready')
                    return { ...base, office: { id, status: result.status, messageKey: result.messageKey } };
                if ('mode' in result && result.mode === 'workbook') {
                    current.nativeId = result.manifest.previewId;
                    return {
                        ...base,
                        spreadsheet: {
                            manifest: result.manifest,
                            sheetJson: result.sheetJson,
                            cached: result.cached,
                        },
                    };
                }
                const asset = result.preview;
                const relative = node_path_1.default.relative(source.root, asset.absolutePath);
                const assetRoot = relative === '..' || relative.startsWith(`..${node_path_1.default.sep}`) || node_path_1.default.isAbsolute(relative)
                    ? cache
                    : source.root;
                const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(assetRoot, asset.absolutePath, workspaceFiles_1.MAX_CLIENT_WORKSPACE_FILE_BYTES);
                checkLive(check);
                if (own !== generation)
                    throw new Error('Office preview replaced');
                return {
                    ...base,
                    bytes: file.bytes,
                    name: file.name,
                    kind: 'pdf',
                    mimeType: 'application/pdf',
                };
            }
            catch (error) {
                (0, documentPreviewManager_1.releaseDocumentPreviewsForOwner)(previewOwner);
                (0, spreadsheetPreviewManager_1.releaseSpreadsheetPreviewsForOwner)(previewOwner);
                throw error;
            }
        },
        async sheet(sessionId, id, sheetId, check) {
            const owner = current;
            if (!owner?.nativeId ||
                owner.id !== id ||
                owner.sessionId !== sessionId ||
                typeof sheetId !== 'string' ||
                sheetId.length > 200)
                throw new Error('Invalid sheet preview');
            checkLive(check);
            await (0, workspaceFiles_1.resolveWorkspaceEntry)(owner.root, owner.source);
            const result = await (0, spreadsheetPreviewManager_1.getSpreadsheetPreviewSheet)({
                previewId: owner.nativeId,
                sheetId,
                ownerWebContentsId,
                signal: AbortSignal.any([lifetime.signal, operation.signal]),
            });
            checkLive(check);
            if (current !== owner)
                throw new Error('Office preview replaced');
            return result;
        },
        close(id) {
            if (current?.id === id)
                clear();
        },
        retire() {
            lifetime.abort();
            clear();
        },
    };
}
//# sourceMappingURL=officePreviewHost.js.map