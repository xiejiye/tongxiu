"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerArtifactHandlers = registerArtifactHandlers;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const artifactFiles_1 = require("./artifactFiles");
const artifactTypes_1 = require("./artifactTypes");
const controlledDeckExport_1 = require("./controlledDeckExport");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const changeHistoryManager_1 = require("../../changes/changeHistoryManager");
const changeHistory_1 = require("../changes/changeHistory");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
function registerArtifactHandlers(dependencies) {
    const { artifactPreviews, handle, options, ownedSession, presentations, office, workspaceFor } = dependencies;
    async function artifactRoot(payload, check) {
        if (payload.operationId === undefined)
            return workspaceFor(payload, check);
        const id = await ownedSession(payload, check);
        await boxAgentManager_1.boxAgentManager.flushChangeWrites();
        const operationId = (0, changeHistory_1.requireOwnedChangeOperation)(id, payload.operationId, await (0, changeHistoryManager_1.listSessionOperations)(id));
        check();
        if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(operationId) ||
            typeof payload.path !== 'string')
            throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR);
        const root = await (0, workspaceFiles_1.resolveWorkspaceEntry)(options.profile.userData, node_path_1.default.join('change-checkpoints', operationId, 'after'));
        const expectedRoot = node_path_1.default.resolve(root.root, 'change-checkpoints', operationId, 'after');
        if (root.path !== expectedRoot || !root.stat.isDirectory())
            throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR);
        const preview = await (0, changeHistoryManager_1.resolveOperationFilePreview)({
            operationId,
            relativePath: payload.path,
            preferCheckpoint: true,
        });
        check();
        if (preview.previewSource !== 'checkpoint' ||
            (await (0, promises_1.realpath)(preview.previewRoot)) !== expectedRoot ||
            (await (0, promises_1.realpath)(preview.previewPath)) !== node_path_1.default.resolve(expectedRoot, payload.path))
            throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR);
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root.path, payload.path);
        check();
        if (entry.path !== node_path_1.default.resolve(expectedRoot, payload.path))
            throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR);
        return root.path;
    }
    let latestOfficeRequest = 0;
    let latestArtifactRequest = 0;
    handle('desktop-client:open-artifact-preview', async (payload, check) => {
        // Claim request order before authorization awaits so a late old request cannot replace the current lease.
        const request = ++latestArtifactRequest;
        const checkCurrent = () => {
            check();
            if (request !== latestArtifactRequest)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_EXPIRED_ERROR);
        };
        const root = await artifactRoot(payload, checkCurrent);
        checkCurrent();
        if (!root || typeof payload.path !== 'string')
            throw new Error('缺少当前会话预览文件');
        return artifactPreviews.open(root, payload.path, checkCurrent);
    });
    handle('desktop-client:read-artifact', async (payload, check) => {
        const officeFile = typeof payload.path === 'string' && /\.(docx?|xlsx?)$/i.test(payload.path);
        const presentationFile = typeof payload.path === 'string' && /\.(ppt|pptx)$/i.test(payload.path);
        const officeRequest = officeFile || presentationFile ? ++latestOfficeRequest : 0;
        const checkCurrent = () => {
            check();
            if (officeRequest && officeRequest !== latestOfficeRequest)
                throw new Error('Office preview replaced');
        };
        const root = await artifactRoot(payload, checkCurrent);
        checkCurrent();
        if (!root || typeof payload.path !== 'string')
            throw new Error('缺少当前会话预览文件');
        const file = presentationFile
            ? await presentations.open(String(payload.sessionId), root, payload.path, checkCurrent)
            : officeFile
                ? await office.open(String(payload.sessionId), root, payload.path, checkCurrent)
                : await (0, artifactFiles_1.readArtifactFile)(root, payload.path);
        checkCurrent();
        return file;
    });
    handle('desktop-client:read-office-sheet', async (payload, check) => {
        const id = await ownedSession(payload, check);
        return office.sheet(id, payload.previewId, payload.sheetId, check);
    });
    handle('desktop-client:close-office-preview', payload => office.close(payload.id));
    handle('desktop-client:read-presentation-asset', async (payload, check) => {
        const id = await ownedSession(payload, check);
        return presentations.read(id, payload.previewId, payload.assetId, check);
    });
    handle('desktop-client:close-presentation-preview', payload => presentations.close(payload.id));
    handle('desktop-client:open-presentation-download', () => electron_1.shell.openExternal('https://www.libreoffice.org/download/download-libreoffice/'));
    handle('desktop-client:save-artifact-copy', async (payload, check) => {
        const root = await artifactRoot(payload, check);
        if (!root || typeof payload.path !== 'string' || !options.chooseArtifactCopy)
            throw new Error('缺少保存副本的文件或对话框');
        return (0, artifactFiles_1.saveArtifactCopy)(root, payload.path, options.chooseArtifactCopy, check);
    });
    const exportDeck = options?.chooseDeckExport
        ? (0, controlledDeckExport_1.createControlledDeckExporter)({ choose: options.chooseDeckExport })
        : null;
    handle('desktop-client:export-controlled-deck', async (payload, check) => {
        const root = await workspaceFor(payload, check);
        if (!root ||
            !exportDeck ||
            typeof payload.path !== 'string' ||
            typeof payload.html !== 'string' ||
            typeof payload.previewId !== 'string' ||
            !['html', 'pptx'].includes(String(payload.format)) ||
            !['zh', 'en', 'ja'].includes(String(payload.language)))
            return { ok: false, code: 'unavailable' };
        const checkCurrent = async () => {
            check();
            if ((await workspaceFor(payload, check)) !== root)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_EXPIRED_ERROR);
            await artifactPreviews.assertCurrent(payload.previewId, root, String(payload.path));
            check();
        };
        return exportDeck({
            root,
            path: payload.path,
            html: payload.html,
            format: payload.format,
            language: payload.language,
            check: checkCurrent,
        });
    });
    handle('desktop-client:close-artifact-preview', payload => artifactPreviews.revoke(payload.id));
}
//# sourceMappingURL=registerArtifactHandlers.js.map