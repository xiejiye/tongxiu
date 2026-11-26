"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerWorkspaceOpeners = registerWorkspaceOpeners;
const electron_1 = require("electron");
const workspaceFiles_1 = require("./workspaceFiles");
const directoryOpeners_1 = require("../../workspace/directoryOpeners");
/** Only the owning session supplies the root; renderer inputs never select an executable. */
function registerWorkspaceOpeners(handle, workspaceFor) {
    handle('desktop-client:list-workspace-openers', async (payload, check) => {
        if (!payload?.artifact)
            return (0, directoryOpeners_1.listDirectoryOpeners)();
        const { entry } = await target(payload, check);
        if (!entry.stat.isFile())
            throw new Error('Artifact target must be a file');
        const result = await (0, directoryOpeners_1.listArtifactFileOpeners)(entry.path);
        check();
        return { ...result, platform: process.platform };
    });
    async function target(payload, check) {
        if (typeof payload.path !== 'string' ||
            Object.keys(payload).some(key => !['sessionId', 'path', 'openerId', 'artifact'].includes(key)))
            throw new Error('工作区打开参数无效');
        const root = await workspaceFor(payload, check);
        if (!root)
            throw new Error('此会话尚未建立工作区');
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, payload.path);
        check();
        if (!entry.stat.isDirectory() && (!entry.stat.isFile() || entry.stat.nlink !== 1))
            throw new Error('只支持工作区内的普通文件或目录');
        return { root, entry };
    }
    handle('desktop-client:open-workspace-target', async (payload, check) => {
        const original = await target(payload, check);
        if (payload.artifact && !original.entry.stat.isFile())
            throw new Error('Artifact target must be a file');
        const definitions = payload.artifact
            ? (0, directoryOpeners_1.getArtifactFileOpenerDefinitions)(original.entry.path)
            : (0, directoryOpeners_1.getDirectoryOpenerDefinitions)();
        const opener = definitions.find(item => item.id === payload.openerId);
        if (!opener)
            throw new Error('不支持的打开方式');
        const open = payload.artifact ? directoryOpeners_1.openArtifactFileWithOpener : directoryOpeners_1.openDirectoryWithOpener;
        return open({
            path: original.entry.path,
            openerId: opener.id,
        }, async () => {
            const current = await target(payload, check);
            if (current.root !== original.root ||
                current.entry.root !== original.entry.root ||
                current.entry.path !== original.entry.path ||
                current.entry.stat.dev !== original.entry.stat.dev ||
                current.entry.stat.ino !== original.entry.stat.ino)
                throw new Error('工作区目标已变化，请重试');
        });
    });
    handle('desktop-client:copy-workspace-path', async (payload, check) => {
        const { entry } = await target(payload, check);
        electron_1.clipboard.writeText(entry.path);
    });
}
//# sourceMappingURL=workspaceOpeners.js.map