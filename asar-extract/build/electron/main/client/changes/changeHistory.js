"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireOwnedChangeOperation = requireOwnedChangeOperation;
exports.publicChangeFiles = publicChangeFiles;
exports.publicChangeHistory = publicChangeHistory;
function requireOwnedChangeOperation(sessionId, operationId, operations) {
    if (typeof operationId !== 'string' ||
        !operationId ||
        operationId.length > 200 ||
        !operations.some(operation => operation.sessionId === sessionId && operation.operationId === operationId))
        throw new Error('当前任务中不存在该变更记录');
    return operationId;
}
function publicChangeFiles(files) {
    return {
        partial: files.length > 500,
        files: files.slice(0, 500).map(file => ({
            relativePath: file.relativePath,
            ...(file.attribution ? { attribution: file.attribution } : {}),
            changeType: file.changeType,
            diffMode: file.diffMode,
            ...(typeof file.sizeBefore === 'number' ? { sizeBefore: file.sizeBefore } : {}),
            ...(typeof file.sizeAfter === 'number' ? { sizeAfter: file.sizeAfter } : {}),
            ...(typeof file.canDiff === 'boolean' ? { canDiff: file.canDiff } : {}),
            ...(typeof file.canRestore === 'boolean' ? { canRestore: file.canRestore } : {}),
        })),
    };
}
function publicChangeHistory(sessionId, operations) {
    const owned = operations.filter(operation => operation.sessionId === sessionId);
    return {
        partial: owned.length > 100,
        operations: owned.slice(0, 100).map(operation => {
            if (![operation.addedCount, operation.modifiedCount, operation.deletedCount].every(value => Number.isSafeInteger(value) && value >= 0))
                throw new Error('变更记录计数无效');
            return {
                operationId: operation.operationId,
                unconfirmedCount: operation.unconfirmedCount || 0,
                ...(operation.attribution ? { attribution: operation.attribution } : {}),
                status: operation.status,
                summaryText: operation.summaryText,
                addedCount: operation.addedCount,
                modifiedCount: operation.modifiedCount,
                deletedCount: operation.deletedCount,
                startedAt: operation.startedAt,
                ...(operation.completedAt ? { completedAt: operation.completedAt } : {}),
            };
        }),
    };
}
//# sourceMappingURL=changeHistory.js.map