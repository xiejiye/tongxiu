"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientConversation = createClientConversation;
const node_crypto_1 = require("node:crypto");
/** The request key deduplicates creation only; sender/profile checks remain the host's responsibility. */
async function createClientConversation(storage, payload, workspace, selection) {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '新对话';
    // Reject control characters in user-visible session names, as the original host did.
    // eslint-disable-next-line no-control-regex
    if (!title || title.length > 80 || /[\u0000-\u001f\u007f]/.test(title))
        throw new Error('对话名称无效');
    const requestId = payload.creationRequestId;
    if (payload.source !== undefined && payload.source !== 'quick-bar')
        throw new Error('对话来源无效');
    if (requestId !== undefined &&
        (typeof requestId !== 'string' ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)))
        throw new Error('创建请求标识无效');
    const id = requestId || (0, node_crypto_1.randomUUID)();
    async function existing() {
        const session = await storage.getSession(id);
        if (session &&
            (session.desktopCreationRequestId !== requestId || session.chat_type !== 'local_agent'))
            throw new Error('创建请求标识已被占用');
        return session;
    }
    if (requestId) {
        const session = await existing();
        if (session)
            return session;
    }
    try {
        return await storage.createSession({
            id,
            title,
            chat_type: 'local_agent',
            available: true,
            ...(payload.source === 'quick-bar' ? { source: 'quick-bar' } : {}),
            workspace_dir: workspace,
            ...(selection
                ? {
                    clientTaskType: selection.taskType,
                    clientWorkspaceGrant: {
                        version: 1,
                        kind: 'selected-workspace',
                        path: workspace,
                        workspaceId: selection.id,
                    },
                }
                : {}),
            created_at: Date.now(),
            last_chatted_at: Date.now(),
            ...(requestId ? { desktopCreationRequestId: requestId } : {}),
        });
    }
    catch (error) {
        // SQLite inserts do not replace. A concurrent request or lost acknowledgement
        // may have committed the exact request already; never retry the write here.
        if (requestId) {
            const session = await existing();
            if (session)
                return session;
        }
        throw error;
    }
}
//# sourceMappingURL=conversationCreation.js.map