"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerChangeHandlers = registerChangeHandlers;
const node_path_1 = __importDefault(require("node:path"));
const changeDiff_1 = require("./changeDiff");
const changeHistory_1 = require("./changeHistory");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const changeHistoryManager_1 = require("../../changes/changeHistoryManager");
function registerChangeHandlers(dependencies) {
    const { handle, ownedSession, profile, workspaceFor } = dependencies;
    handle('desktop-client:list-change-operations', async (payload, check) => {
        const id = await ownedSession(payload, check);
        await boxAgentManager_1.boxAgentManager.flushChangeWrites();
        const operations = await (0, changeHistoryManager_1.listSessionOperations)(id);
        check();
        return (0, changeHistory_1.publicChangeHistory)(id, operations);
    });
    handle('desktop-client:get-change-files', async (payload, check) => {
        const id = await ownedSession(payload, check);
        await boxAgentManager_1.boxAgentManager.flushChangeWrites();
        const operationId = (0, changeHistory_1.requireOwnedChangeOperation)(id, payload.operationId, await (0, changeHistoryManager_1.listSessionOperations)(id));
        check();
        const files = await (0, changeHistoryManager_1.getTaskChangeFiles)(operationId, id);
        check();
        return (0, changeHistory_1.publicChangeFiles)(files);
    });
    handle('desktop-client:get-change-diff', async (payload, check) => {
        const id = await ownedSession(payload, check);
        await boxAgentManager_1.boxAgentManager.flushChangeWrites();
        const operationId = (0, changeHistory_1.requireOwnedChangeOperation)(id, payload.operationId, await (0, changeHistoryManager_1.listSessionOperations)(id));
        check();
        const detail = await (0, changeHistoryManager_1.getOperationDetail)(operationId, { includeLegacy: true });
        check();
        if (detail.operation.sessionId !== id)
            throw new Error('变更记录归属发生变化');
        const file = detail.files.find(file => file.relativePath === payload.relativePath);
        if (!file)
            throw new Error('此变更记录中不存在该文件');
        const diff = await (0, changeDiff_1.readCheckpointDiff)(profile.userData, operationId, file);
        check();
        return diff;
    });
    handle('desktop-client:restore-change-file', async (payload, check) => {
        const id = await ownedSession(payload, check);
        if (boxAgentManager_1.boxAgentManager.getActiveSessionIds().includes(id))
            throw new Error('当前任务运行期间无法恢复文件');
        const workspace = await workspaceFor(payload, check);
        if (!workspace)
            throw new Error('当前任务工作区不可用');
        await boxAgentManager_1.boxAgentManager.flushChangeWrites();
        const operationId = (0, changeHistory_1.requireOwnedChangeOperation)(id, payload.operationId, await (0, changeHistoryManager_1.listSessionOperations)(id));
        check();
        const detail = await (0, changeHistoryManager_1.getOperationDetail)(operationId, { includeLegacy: true });
        check();
        if (detail.operation.sessionId !== id)
            throw new Error('变更记录归属发生变化');
        if (typeof detail.operation.workspaceDir !== 'string' ||
            node_path_1.default.resolve(detail.operation.workspaceDir) !== node_path_1.default.resolve(workspace))
            throw new Error('变更记录工作区与当前任务不一致');
        const relativePath = payload.relativePath;
        if (typeof relativePath !== 'string' ||
            !relativePath ||
            !detail.files.some(file => file.relativePath === relativePath))
            throw new Error('此变更记录中不存在该文件');
        if (boxAgentManager_1.boxAgentManager.getActiveSessionIds().includes(id))
            throw new Error('当前任务运行期间无法恢复文件');
        check();
        const result = await boxAgentManager_1.boxAgentManager.withWorkspaceChangeRestore(workspace, () => (0, changeHistoryManager_1.restoreSingleFile)({ operationId, relativePath }));
        check();
        return result;
    });
    handle('desktop-client:get-checkpoint-stats', () => (0, changeHistoryManager_1.getCheckpointStats)());
    handle('desktop-client:get-checkpoint-cleanup-settings', () => (0, changeHistoryManager_1.getCheckpointCleanupSettings)());
    handle('desktop-client:update-checkpoint-cleanup-settings', payload => {
        const patch = {};
        if (payload.enabled !== undefined) {
            if (typeof payload.enabled !== 'boolean')
                throw new Error('自动清理设置无效');
            patch.enabled = payload.enabled;
        }
        for (const key of ['retentionDays', 'maxCount', 'maxBytes']) {
            const value = payload[key];
            if (value === undefined)
                continue;
            if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
                throw new Error('自动清理设置无效');
            patch[key] = value;
        }
        return (0, changeHistoryManager_1.updateCheckpointCleanupSettings)(patch);
    });
    handle('desktop-client:cleanup-checkpoints', payload => {
        const olderThanDays = payload.olderThanDays;
        if (olderThanDays !== undefined &&
            (typeof olderThanDays !== 'number' || !Number.isFinite(olderThanDays) || olderThanDays < 0))
            throw new Error('清理天数无效');
        if (payload.sessionIds !== undefined &&
            (!Array.isArray(payload.sessionIds) ||
                payload.sessionIds.length > 500 ||
                payload.sessionIds.some(id => typeof id !== 'string' || !id || id.length > 200)))
            throw new Error('清理会话无效');
        if (payload.keepActiveSessions !== undefined && typeof payload.keepActiveSessions !== 'boolean')
            throw new Error('清理选项无效');
        return (0, changeHistoryManager_1.cleanupCheckpoints)({
            olderThanDays: olderThanDays,
            sessionIds: payload.sessionIds,
            keepActiveSessions: payload.keepActiveSessions,
        }, boxAgentManager_1.boxAgentManager.getActiveSessionIds());
    });
}
//# sourceMappingURL=registerChangeHandlers.js.map