"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SyncCheckpointStore = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class SyncCheckpointStore {
    store;
    constructor(filePath) {
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { checkpoints: {} });
    }
    async get(accountScope, localConversationId) {
        const checkpoint = (await this.store.read()).checkpoints[checkpointKey(accountScope, localConversationId)];
        return checkpoint ? structuredClone(checkpoint) : undefined;
    }
    async update(accountScope, localConversationId, updates) {
        let checkpoint;
        await this.store.update(file => {
            const key = checkpointKey(accountScope, localConversationId);
            checkpoint = {
                ...file.checkpoints[key],
                ...updates,
                accountScope,
                localConversationId,
            };
            return { ...file, checkpoints: { ...file.checkpoints, [key]: checkpoint } };
        });
        return structuredClone(checkpoint);
    }
    async remove(accountScope, localConversationId) {
        let removed = false;
        await this.store.update(file => {
            const key = checkpointKey(accountScope, localConversationId);
            if (!file.checkpoints[key])
                return file;
            const checkpoints = { ...file.checkpoints };
            delete checkpoints[key];
            removed = true;
            return { ...file, checkpoints };
        });
        return removed;
    }
}
exports.SyncCheckpointStore = SyncCheckpointStore;
function checkpointKey(accountScope, localConversationId) {
    return `${accountScope}\u0000${localConversationId}`;
}
//# sourceMappingURL=syncCheckpointStore.js.map