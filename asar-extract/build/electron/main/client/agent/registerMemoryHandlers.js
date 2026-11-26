"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerMemoryHandlers = registerMemoryHandlers;
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const boxAgentMemory_1 = require("../../agent/boxAgentMemory");
function registerMemoryHandlers(dependencies) {
    const { handle, options } = dependencies;
    handle('desktop-client:get-memory-entries', () => (0, boxAgentMemory_1.readMemoryEntriesSyncedFromCore)());
    handle('desktop-client:save-memory-entries', async (payload) => {
        if (!Array.isArray(payload.entries) || payload.entries.length > 500)
            throw new Error('记忆条目无效');
        if (payload.entries.some(entry => entry &&
            typeof entry === 'object' &&
            !Array.isArray(entry) &&
            typeof entry.content === 'string' &&
            entry.content.length > 10 * 1024 * 1024))
            throw new Error('记忆内容过长');
        const now = new Date().toISOString();
        const entries = payload.entries
            .filter((entry) => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)))
            .map(entry => ({
            id: typeof entry.id === 'string' && entry.id.trim()
                ? entry.id.trim().slice(0, 200)
                : `entry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            content: typeof entry.content === 'string' ? entry.content.trim() : '',
            ...(typeof entry.title === 'string' && entry.title.trim()
                ? { title: entry.title.trim().slice(0, 200) }
                : {}),
            source: ['manual', 'openclaw', 'questionnaire'].includes(entry.source)
                ? entry.source
                : 'manual',
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : now,
            updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : now,
        }))
            .filter(entry => entry.content.length > 0);
        await (0, boxAgentMemory_1.writeMemoryEntries)(entries);
        return { ok: true };
    });
    handle('desktop-client:list-memory-proposals', async (payload) => {
        const { acpSessionId } = await boxAgentManager_1.boxAgentManager.ensureMemoryCenterSession(options.artifactOwnerId ?? -1);
        return boxAgentManager_1.boxAgentManager.listMemoryProposals(acpSessionId, payload.includeCooldown === true);
    });
    handle('desktop-client:apply-memory-proposals', async (payload) => {
        if (!payload.decisions ||
            typeof payload.decisions !== 'object' ||
            Array.isArray(payload.decisions))
            throw new Error('记忆决策无效');
        const decisions = {};
        const rawDecisions = Object.entries(payload.decisions);
        if (rawDecisions.length > 500)
            throw new Error('记忆决策过多');
        for (const [id, decision] of rawDecisions) {
            if (id.length <= 200 && (decision === 'pin' || decision === 'skip' || decision === 'reject'))
                decisions[id] = decision;
        }
        const { acpSessionId } = await boxAgentManager_1.boxAgentManager.ensureMemoryCenterSession(options.artifactOwnerId ?? -1);
        return boxAgentManager_1.boxAgentManager.applyMemoryProposals(acpSessionId, decisions);
    });
    handle('desktop-client:list-pending-memory-plans', () => boxAgentManager_1.boxAgentManager.listPendingPlans());
    handle('desktop-client:decide-pending-memory-plan', payload => {
        if (typeof payload.requestId !== 'string' ||
            !payload.requestId ||
            payload.requestId.length > 200)
            throw new Error('记忆方案无效');
        if (payload.decision !== 'apply' &&
            payload.decision !== 'reject' &&
            payload.decision !== 'skip')
            throw new Error('记忆方案决策无效');
        return boxAgentManager_1.boxAgentManager.decidePendingPlan(payload.requestId, payload.decision);
    });
}
//# sourceMappingURL=registerMemoryHandlers.js.map