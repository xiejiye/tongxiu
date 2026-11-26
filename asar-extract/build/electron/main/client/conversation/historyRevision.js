"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supportsHistoryEdit = supportsHistoryEdit;
exports.historyEditRequest = historyEditRequest;
function supportsHistoryEdit(meta) {
    const versions = meta
        ?.capabilities?.history_revision_versions;
    return Array.isArray(versions) && versions.includes(1);
}
/** Validate an owned visible target; execution history stays in Box-Agent. */
async function historyEditRequest(storage, sessionId, fromTurnId, expectedRevisionId) {
    if (!fromTurnId || fromTurnId.length > 200 || !expectedRevisionId)
        throw new Error('INVALID_MESSAGE_EDIT');
    const { paging } = await storage.getMessagePage(sessionId, 1, 0);
    for (let read = 0; read < paging.total;) {
        const limit = Math.min(100, paging.total - read);
        const page = await storage.getMessagePage(sessionId, limit, read);
        if (page.paging.total !== paging.total || !page.messages.length)
            throw new Error('MESSAGE_EDIT_TARGET_NOT_FOUND');
        if (page.messages.some(message => message.role === 'user' && message.turn_id === fromTurnId))
            return { target_turn_id: fromTurnId, expected_revision_id: expectedRevisionId };
        read += limit;
    }
    throw new Error('MESSAGE_EDIT_TARGET_NOT_FOUND');
}
//# sourceMappingURL=historyRevision.js.map