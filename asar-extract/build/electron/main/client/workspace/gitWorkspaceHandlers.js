"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerGitWorkspaceHandlers = registerGitWorkspaceHandlers;
const workspaceGitChanges_1 = require("../../workspace/workspaceGitChanges");
function registerGitWorkspaceHandlers(handle, workspaceFor) {
    const gitCommand = (0, workspaceGitChanges_1.resolveWorkspaceGitCommand)({ runtimeDir: process.resourcesPath });
    handle('desktop-client:list-workspace-git-changes', async (payload, check) => {
        const rootDir = await workspaceFor(payload, check);
        if (!rootDir)
            throw new Error('此会话尚未建立工作区');
        const result = await (0, workspaceGitChanges_1.listWorkspaceGitChanges)({ rootDir, gitCommand });
        check();
        return result;
    });
    handle('desktop-client:get-workspace-git-file-diff', async (payload, check) => {
        const rootDir = await workspaceFor(payload, check);
        if (!rootDir)
            throw new Error('此会话尚未建立工作区');
        if (typeof payload.relativePath !== 'string')
            throw new Error('文件路径无效');
        const result = await (0, workspaceGitChanges_1.getWorkspaceGitFileDiff)({
            rootDir,
            relativePath: payload.relativePath,
            gitCommand,
        });
        check();
        return result;
    });
}
//# sourceMappingURL=gitWorkspaceHandlers.js.map