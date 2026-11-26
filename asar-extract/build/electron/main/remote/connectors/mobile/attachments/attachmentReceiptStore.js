"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AttachmentReceiptStore = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class AttachmentReceiptStore {
    now;
    store;
    constructor(filePath, now = () => new Date()) {
        this.now = now;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { receipts: {} });
    }
    async get(identity) {
        const receipt = (await this.store.read()).receipts[receiptKey(identity)];
        return receipt ? structuredClone(receipt) : undefined;
    }
    async save(identity, state, patch = {}) {
        let saved;
        await this.store.update(file => {
            const key = receiptKey(identity);
            saved = {
                ...(file.receipts[key] || identity),
                ...patch,
                state,
                updatedAt: this.now().toISOString(),
            };
            return { ...file, receipts: { ...file.receipts, [key]: saved } };
        });
        return structuredClone(saved);
    }
    async pruneStalePartialBefore(accountScope, cutoff) {
        let removed = 0;
        await this.store.update(file => {
            const receipts = { ...file.receipts };
            for (const [key, receipt] of Object.entries(receipts)) {
                if (receipt.accountScope !== accountScope ||
                    receipt.state === 'materialized' ||
                    receipt.state === 'failed' ||
                    !isBefore(receipt.updatedAt, cutoff)) {
                    continue;
                }
                delete receipts[key];
                removed += 1;
            }
            return removed ? { ...file, receipts } : file;
        });
        return removed;
    }
    async removeConversation(accountScope, localConversationId) {
        let removed = 0;
        await this.store.update(file => {
            const receipts = { ...file.receipts };
            for (const [key, receipt] of Object.entries(receipts)) {
                if (receipt.accountScope === accountScope &&
                    receipt.localConversationId === localConversationId) {
                    delete receipts[key];
                    removed += 1;
                }
            }
            return removed ? { ...file, receipts } : file;
        });
        return removed;
    }
}
exports.AttachmentReceiptStore = AttachmentReceiptStore;
function receiptKey(identity) {
    return [
        identity.accountScope,
        identity.commandId,
        identity.conversationId,
        identity.localConversationId,
        identity.attachmentId,
    ].join('\u0000');
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=attachmentReceiptStore.js.map