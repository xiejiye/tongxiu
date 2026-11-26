"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isArchivedConversation = isArchivedConversation;
function isArchivedConversation(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const record = value;
    return (typeof record.id === 'string' &&
        record.id.length > 0 &&
        record.id.length <= 200 &&
        (record.source === 'local' || record.source === 'cloud') &&
        typeof record.title === 'string' &&
        record.title.length <= 1000 &&
        typeof record.project === 'string' &&
        record.project.length <= 4096 &&
        typeof record.archivedAt === 'number' &&
        Number.isFinite(record.archivedAt) &&
        typeof record.updatedAt === 'number' &&
        Number.isFinite(record.updatedAt) &&
        typeof record.href === 'string' &&
        record.href.length <= 4096 &&
        /^\/(?:local-agent|chat|analysis|plan|workspace)(?:\/|\?)/.test(record.href) &&
        !record.href.includes('\\'));
}
//# sourceMappingURL=archive.js.map