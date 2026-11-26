"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeRelayCommand = normalizeRelayCommand;
function normalizeRelayCommand(value) {
    if (!isRecord(value))
        return undefined;
    const commandId = readRequiredString(value.command_id);
    const conversationId = readRequiredString(value.conversation_id);
    const type = readRequiredString(value.type);
    if (!commandId || !conversationId || !type)
        return undefined;
    const status = normalizeCommandStatus(value.status);
    const payload = value.payload === undefined ? {} : value.payload;
    if (!isRecord(payload))
        return undefined;
    return {
        commandId,
        conversationId,
        type,
        status,
        payload: { ...payload },
    };
}
function readRequiredString(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function normalizeCommandStatus(value) {
    const status = readRequiredString(value);
    switch (status) {
        case 'pending':
        case 'sent':
        case 'received':
        case 'accepted':
        case 'queued':
        case 'completed':
        case 'failed':
        case 'rejected':
        case 'expired':
        case 'cancelled':
            return status;
        default:
            return 'unknown';
    }
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=desktopRelayTypes.js.map