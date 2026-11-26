"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordLocalConversationDeletions = recordLocalConversationDeletions;
exports.deleteWithLocalConversationDeletion = deleteWithLocalConversationDeletion;
exports.listLocalConversationDeletions = listLocalConversationDeletions;
exports.acknowledgeLocalConversationDeletions = acknowledgeLocalConversationDeletions;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const writes = new Map();
async function recordLocalConversationDeletions(filePath, localConversationIds, now = new Date()) {
    if (!localConversationIds.length)
        return;
    await update(filePath, current => addDeletions(current, localConversationIds, now));
}
async function deleteWithLocalConversationDeletion(filePath, localConversationId, deleteConversation, conversationExists) {
    return serialize(filePath, async () => {
        const previous = await read(filePath);
        // Persist the signal first: a failed write must leave the conversation available for retry.
        // Readers and acknowledgements share this queue, so they cannot publish it before deletion.
        await write(filePath, addDeletions(previous, [localConversationId], new Date()));
        try {
            return await deleteConversation();
        }
        catch (error) {
            // A rejected SQLite request can still have committed. Keep its signal unless the
            // conversation is confirmed to remain; otherwise retrying cannot recover the deletion.
            let remains = false;
            try {
                remains = await conversationExists();
            }
            catch {
                // An uncertain commit retains the durable signal.
            }
            if (remains)
                await write(filePath, previous);
            throw error;
        }
    });
}
async function listLocalConversationDeletions(filePath, limit = 100, conversationExists) {
    return serialize(filePath, async () => {
        const deletions = [];
        for (const deletion of await read(filePath)) {
            // A crash can leave a prewritten signal before SQLite deletion. Check actual
            // existence before limiting the page so those entries cannot starve later deletions.
            if (conversationExists && (await conversationExists(deletion.localConversationId)))
                continue;
            deletions.push(deletion);
            if (deletions.length >= Math.min(100, Math.max(1, limit)))
                break;
        }
        return deletions;
    });
}
async function acknowledgeLocalConversationDeletions(filePath, localConversationIds) {
    const ids = new Set(localConversationIds);
    let removed = 0;
    await update(filePath, current => current.filter(item => {
        if (!ids.has(item.localConversationId))
            return true;
        removed += 1;
        return false;
    }));
    return removed;
}
async function update(filePath, mutate) {
    await serialize(filePath, async () => write(filePath, mutate(await read(filePath))));
}
async function serialize(filePath, operation) {
    const previous = writes.get(filePath) || Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    writes.set(filePath, next);
    try {
        return await next;
    }
    finally {
        if (writes.get(filePath) === next)
            writes.delete(filePath);
    }
}
async function write(filePath, value) {
    await node_fs_1.default.promises.mkdir(node_path_1.default.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    await node_fs_1.default.promises.writeFile(temporaryPath, JSON.stringify(value), 'utf8');
    await node_fs_1.default.promises.rename(temporaryPath, filePath);
}
function addDeletions(current, localConversationIds, now) {
    const byId = new Map(current.map(item => [item.localConversationId, item]));
    for (const localConversationId of new Set(localConversationIds)) {
        if (byId.has(localConversationId))
            continue;
        byId.set(localConversationId, {
            localConversationId,
            deletedAt: now.toISOString(),
            reason: 'desktop_local_deleted',
        });
    }
    return [...byId.values()].sort((a, b) => a.deletedAt.localeCompare(b.deletedAt));
}
async function read(filePath) {
    try {
        const value = JSON.parse(await node_fs_1.default.promises.readFile(filePath, 'utf8'));
        return Array.isArray(value) ? value.filter(isDeletion) : [];
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
}
function isDeletion(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const candidate = value;
    return (typeof candidate.localConversationId === 'string' &&
        typeof candidate.deletedAt === 'string' &&
        candidate.reason === 'desktop_local_deleted');
}
//# sourceMappingURL=localConversationDeletionStore.js.map