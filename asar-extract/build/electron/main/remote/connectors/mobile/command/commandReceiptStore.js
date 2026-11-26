"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CommandReceiptStore = void 0;
exports.hashCommandPayload = hashCommandPayload;
const node_crypto_1 = require("node:crypto");
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
const TRANSITIONS = {
    observed: new Set(['dispatching', 'rejected', 'failed']),
    dispatching: new Set(['runtime_accepted', 'rejected', 'failed']),
    runtime_accepted: new Set(['completed', 'failed']),
    rejected: new Set(),
    failed: new Set(),
    completed: new Set(),
};
class CommandReceiptStore {
    now;
    store;
    constructor(filePath, now = () => new Date()) {
        this.now = now;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { receipts: {} });
    }
    async observe(input) {
        let created = false;
        let receipt;
        await this.store.update(file => {
            const key = receiptKey(input.accountScope, input.commandId);
            const existing = file.receipts[key];
            if (existing) {
                if (existing.payloadHash !== input.payloadHash ||
                    existing.conversationId !== input.conversationId ||
                    existing.commandType !== input.commandType) {
                    throw new Error('COMMAND_PAYLOAD_MISMATCH');
                }
                receipt = existing;
                return file;
            }
            created = true;
            const timestamp = this.now().toISOString();
            receipt = {
                ...input,
                state: 'observed',
                createdAt: timestamp,
                updatedAt: timestamp,
            };
            return { ...file, receipts: { ...file.receipts, [key]: receipt } };
        });
        return { created, receipt: structuredClone(receipt) };
    }
    async get(accountScope, commandId) {
        const receipt = (await this.store.read()).receipts[receiptKey(accountScope, commandId)];
        return receipt ? structuredClone(receipt) : undefined;
    }
    async transition(accountScope, commandId, state, patch = {}) {
        let updated;
        await this.store.update(file => {
            const key = receiptKey(accountScope, commandId);
            const current = file.receipts[key];
            if (!current)
                throw new Error('COMMAND_RECEIPT_NOT_FOUND');
            if (current.state !== state && !TRANSITIONS[current.state].has(state)) {
                throw new Error('INVALID_RECEIPT_TRANSITION');
            }
            updated = { ...current, ...patch, state, updatedAt: this.now().toISOString() };
            return { ...file, receipts: { ...file.receipts, [key]: updated } };
        });
        return structuredClone(updated);
    }
    async saveAck(accountScope, commandId, ack) {
        let updated;
        await this.store.update(file => {
            const key = receiptKey(accountScope, commandId);
            const current = file.receipts[key];
            if (!current)
                throw new Error('COMMAND_RECEIPT_NOT_FOUND');
            updated = { ...current, lastAck: structuredClone(ack), updatedAt: this.now().toISOString() };
            return { ...file, receipts: { ...file.receipts, [key]: updated } };
        });
        return structuredClone(updated);
    }
    async listRecoverable(accountScope) {
        const file = await this.store.read();
        return Object.values(file.receipts)
            .filter(receipt => receipt.accountScope === accountScope)
            .map(receipt => structuredClone(receipt));
    }
    async pruneTerminalBefore(accountScope, cutoff, confirmedCommandIds) {
        let removed = 0;
        await this.store.update(file => {
            const receipts = { ...file.receipts };
            for (const [key, receipt] of Object.entries(receipts)) {
                if (receipt.accountScope !== accountScope ||
                    !isTerminal(receipt.state) ||
                    !confirmedCommandIds.has(receipt.commandId) ||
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
}
exports.CommandReceiptStore = CommandReceiptStore;
function hashCommandPayload(payload) {
    return (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify(sortJson(payload)))
        .digest('hex');
}
function sortJson(value) {
    if (Array.isArray(value))
        return value.map(sortJson);
    if (!value || typeof value !== 'object')
        return value;
    return Object.fromEntries(Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortJson(item)]));
}
function receiptKey(accountScope, commandId) {
    return `${accountScope}\u0000${commandId}`;
}
function isTerminal(state) {
    return state === 'completed' || state === 'rejected' || state === 'failed';
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=commandReceiptStore.js.map