"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerWorkspaceHandlers = registerWorkspaceHandlers;
const promises_1 = require("node:fs/promises");
const electron_1 = require("electron");
const gitWorkspaceHandlers_1 = require("./gitWorkspaceHandlers");
const workspaceFiles_1 = require("./workspaceFiles");
const workspaceOpeners_1 = require("./workspaceOpeners");
function registerWorkspaceHandlers(dependencies) {
    const { attachments, handle, options, ownedSession, sessionWorkspaces, storage, taskDefaults, workspaceFor, projectWorkspaceFor, } = dependencies;
    (0, workspaceOpeners_1.registerWorkspaceOpeners)(handle, workspaceFor);
    (0, gitWorkspaceHandlers_1.registerGitWorkspaceHandlers)(handle, workspaceFor);
    handle('desktop-client:list-workspace', async (payload, check) => {
        const root = await workspaceFor(payload, check);
        if (!root)
            return { ready: false, partial: false, entries: [] };
        if (payload.relativePath !== undefined && typeof payload.relativePath !== 'string')
            throw new Error('工作区路径无效');
        const result = await (0, workspaceFiles_1.listClientWorkspace)(root, payload.relativePath);
        check();
        return result;
    });
    handle('desktop-client:read-workspace-file', async (payload, check) => {
        const root = await workspaceFor(payload, check);
        if (!root)
            throw new Error('此会话尚未建立工作区');
        if (typeof payload.path !== 'string')
            throw new Error('文件路径无效');
        const result = await (0, workspaceFiles_1.readClientWorkspaceFile)(root, payload.path);
        check();
        return result;
    });
    handle('desktop-client:reveal-workspace-file', async (payload, check) => {
        const root = await workspaceFor(payload, check);
        if (!root)
            throw new Error('此会话尚未建立工作区');
        if (typeof payload.path !== 'string')
            throw new Error('文件路径无效');
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, payload.path);
        check();
        electron_1.shell.showItemInFolder(entry.path);
    });
    handle('desktop-client:upload-attachment', async (payload, check) => {
        const sessionId = await ownedSession(payload, check);
        return attachments.upload(sessionId, payload, check);
    });
    handle('desktop-client:remove-attachment', async (payload, check) => {
        const sessionId = await ownedSession(payload, check);
        return attachments.remove(sessionId, payload.fileId);
    });
    handle('desktop-client:resolve-attachment-preview', async (payload, check) => {
        const root = await workspaceFor(payload, check);
        if (!root)
            throw new Error('此会话尚未建立工作区');
        return attachments.resolvePreview(payload.sessionId, payload.fileId, root, check);
    });
    handle('desktop-client:materialize-attachments', async (payload, check) => {
        const sessionId = await ownedSession(payload, check);
        const workspaceDir = sessionWorkspaces.get(sessionId);
        if (!workspaceDir)
            throw new Error('请先建立本地 Agent 会话');
        return attachments.materialize(sessionId, payload.fileIds, workspaceDir, check);
    });
    handle('desktop-client:get-task-defaults', (_payload, check) => taskDefaults.sidebarSnapshot(storage, check));
    handle('desktop-client:choose-task-workspace', async (_payload, check) => {
        if (!options.chooseTaskWorkspace)
            throw new Error('目录选择不可用');
        const directory = await options.chooseTaskWorkspace(taskDefaults.snapshot().current.path);
        check();
        if (directory)
            taskDefaults.choose(directory);
        return {
            ...(await taskDefaults.sidebarSnapshot(storage, check)),
            canceled: !directory,
        };
    });
    handle('desktop-client:set-task-defaults', async (payload, check) => {
        check();
        if (payload.sessionId !== undefined) {
            if (Object.keys(payload).some(key => key !== 'sessionId'))
                throw new Error('工作区选择参数无效');
            const root = await projectWorkspaceFor(payload, check);
            if (!root)
                throw new Error('工作区目录不可用');
            check();
            taskDefaults.selectPersisted(root);
            return taskDefaults.sidebarSnapshot(storage, check);
        }
        taskDefaults.update(payload);
        return taskDefaults.sidebarSnapshot(storage, check);
    });
    handle('desktop-client:open-task-workspace', async (payload, check) => {
        if (payload.sessionId !== undefined && Object.keys(payload).some(key => key !== 'sessionId'))
            throw new Error('工作区打开参数无效');
        const directory = payload.sessionId !== undefined
            ? await projectWorkspaceFor(payload, check)
            : taskDefaults.resolve(payload.workspaceId).path;
        if (!directory)
            throw new Error('工作区目录不可用');
        check();
        async function requireDirectory(directory) {
            const info = await (0, promises_1.stat)(directory);
            check();
            if (!info.isDirectory())
                throw new Error('ENOTDIR');
        }
        await requireDirectory(directory);
        const error = await electron_1.shell.openPath(directory);
        if (error) {
            // The folder may have disappeared while the OS was opening it.
            await requireDirectory(directory);
            throw new Error('打开工作目录失败');
        }
    });
}
//# sourceMappingURL=registerWorkspaceHandlers.js.map