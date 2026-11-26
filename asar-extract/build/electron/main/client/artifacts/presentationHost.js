"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPresentationHost = createPresentationHost;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const artifactTypes_1 = require("./artifactTypes");
const presentationPreviewManager_1 = require("../../artifacts/presentationPreviewManager");
const renderRuntimeManager_1 = require("../../runtimes/renderRuntimeManager");
const localFileAccess_1 = require("../../workspace/localFileAccess");
const localFileProtocol_1 = require("../../workspace/localFileProtocol");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
let nextPresentationOwnerId = 1;
function createPresentationHost(options) {
    const lifetime = new AbortController();
    let operation = new AbortController();
    let generation = 0;
    let current;
    const cache = node_path_1.default.join(options.userData, 'preview-cache', 'presentations');
    const prepare = options.prepare || presentationPreviewManager_1.preparePresentationPreview;
    const converter = options.converter || (async () => (await (0, renderRuntimeManager_1.getRenderRuntimeStatus)()).soffice.path);
    function checkCurrent(check) {
        if (lifetime.signal.aborted)
            throw new Error('演示文稿预览已关闭');
        check();
    }
    async function assetFile(asset, owner, check) {
        const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(asset.root, asset.path);
        checkCurrent(check);
        if (current !== owner)
            throw new Error('演示文稿预览已替换');
        return {
            ...file,
            sourceName: owner.sourceName,
            kind: (0, artifactTypes_1.clientPreviewKind)(asset.name),
            relativePath: asset.root === owner.workspace
                ? node_path_1.default.relative(owner.workspace, asset.path).split(node_path_1.default.sep).join('/')
                : owner.sourcePath,
            partial: false,
            mimeType: (0, localFileProtocol_1.getLocalFileContentType)(asset.path, process.platform),
            presentation: owner.info,
        };
    }
    return {
        async open(sessionId, workspace, requested, check) {
            operation.abort();
            operation = new AbortController();
            const own = ++generation;
            const previewOwner = nextPresentationOwnerId++;
            current = undefined;
            checkCurrent(check);
            const source = await (0, workspaceFiles_1.resolveWorkspaceEntry)(workspace, requested);
            if (!source.stat.isFile() || source.stat.nlink !== 1 || !/\.(ppt|pptx)$/i.test(source.path))
                throw new Error('演示文稿文件无效');
            await (0, localFileAccess_1.assertWorkspaceWritePath)(options.userData, cache, 'directory');
            await promises_1.default.mkdir(cache, { recursive: true, mode: 0o700 });
            const sofficePath = await converter();
            checkCurrent(check);
            const signal = AbortSignal.any([lifetime.signal, operation.signal]);
            const result = await prepare({
                sourcePath: source.path,
                workspaceRoot: workspace,
                cacheDir: cache,
                sofficePath,
                ownerWebContentsId: previewOwner,
                requestId: (0, node_crypto_1.randomUUID)(),
                signal,
            });
            const after = await (0, workspaceFiles_1.resolveWorkspaceEntry)(workspace, requested);
            checkCurrent(check);
            if (own !== generation ||
                signal.aborted ||
                after.path !== source.path ||
                after.stat.dev !== source.stat.dev ||
                after.stat.ino !== source.stat.ino ||
                after.stat.size !== source.stat.size ||
                after.stat.mtimeMs !== source.stat.mtimeMs)
                throw new Error('演示文稿在预览期间变化，请重新检测');
            const sourceName = node_path_1.default.basename(source.path), id = (0, node_crypto_1.randomUUID)();
            const base = {
                sourceName,
                name: sourceName,
                kind: 'office',
                relativePath: node_path_1.default.relative(workspace, source.path).split(node_path_1.default.sep).join('/'),
                partial: false,
                bytes: null,
            };
            if (result.status !== 'ready')
                return {
                    ...base,
                    presentation: {
                        id,
                        status: result.status,
                        mode: 'none',
                        source: 'none',
                        cached: false,
                        message: result.message,
                        assets: [],
                    },
                };
            const assets = [];
            for (const value of result.mode === 'slides' ? result.slides : [result.preview]) {
                const root = result.source === 'converted' ? cache : workspace;
                const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, value.absolutePath);
                if (entry.path !== value.absolutePath || !entry.stat.isFile() || entry.stat.nlink !== 1)
                    throw new Error('预览资源已变化');
                assets.push({ id: (0, node_crypto_1.randomUUID)(), name: node_path_1.default.basename(entry.path), path: entry.path, root });
            }
            if (!assets.length)
                throw new Error('演示文稿没有可读预览');
            const info = {
                id,
                status: 'ready',
                mode: result.mode,
                source: result.source,
                cached: result.cached,
                assets: assets.map(({ id, name }) => ({ id, name })),
            };
            const owner = {
                sessionId,
                sourceName,
                sourcePath: base.relativePath,
                workspace,
                info,
                assets,
            };
            checkCurrent(check);
            if (own !== generation)
                throw new Error('预览已替换');
            current = owner;
            return assetFile(assets[0], owner, check);
        },
        async read(sessionId, previewId, assetId, check) {
            const owner = current;
            const asset = owner?.sessionId === sessionId && owner.info.id === previewId
                ? owner.assets.find(value => value.id === assetId)
                : undefined;
            if (!owner || !asset)
                throw new Error('预览资源不属于当前会话');
            return assetFile(asset, owner, check);
        },
        close(id) {
            if (id !== undefined && current?.info.id !== id)
                return;
            operation.abort();
            operation = new AbortController();
            ++generation;
            current = undefined;
        },
        retire() {
            lifetime.abort();
            operation.abort();
            ++generation;
            current = undefined;
        },
    };
}
//# sourceMappingURL=presentationHost.js.map