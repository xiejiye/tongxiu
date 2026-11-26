"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeInputHistoryScope = normalizeInputHistoryScope;
exports.normalizeInputHistoryContent = normalizeInputHistoryContent;
exports.normalizeInputHistoryMessage = normalizeInputHistoryMessage;
const MAX_CONTENT_LENGTH = 100_000;
function normalizeInputHistoryScope(value) {
    if (typeof value !== 'string' || !/^(entry|session):[^\s:][^\r\n]*$/.test(value)) {
        throw new Error('invalid input history scope');
    }
    if (value.length > 256) {
        throw new Error('input history scope is too long');
    }
    return value;
}
function normalizeInputHistoryContent(value) {
    if (typeof value !== 'string') {
        throw new Error('input history content must be a string');
    }
    if (value.length > MAX_CONTENT_LENGTH) {
        throw new Error('input history content is too long');
    }
    return value;
}
function normalizeInputHistoryMessage(value) {
    if (!value || typeof value !== 'object')
        return null;
    const record = value;
    if (typeof record.content !== 'string' || !record.content.trim())
        return null;
    return {
        content: record.content.slice(0, MAX_CONTENT_LENGTH),
        createdAt: Number.isFinite(record.createdAt) ? Number(record.createdAt) : 0,
    };
}
//# sourceMappingURL=inputHistoryValidation.js.map