"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelayAckOutbox = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class RelayAckOutbox {
    client;
    now;
    canSend;
    store;
    commandFlushes = new Map();
    constructor(filePath, client, now = () => new Date(), canSend = () => true) {
        this.client = client;
        this.now = now;
        this.canSend = canSend;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { records: {} });
    }
    async persistAndSend(accountScope, commandId, ack) {
        const record = await this.enqueue(accountScope, commandId, ack);
        if (record.deliveredAt || !this.canSend(accountScope))
            return;
        await this.flushCommand(accountScope, commandId);
    }
    async enqueue(accountScope, commandId, ack) {
        return this.persist(accountScope, commandId, ack);
    }
    async get(accountScope, commandId, status) {
        const file = await this.store.read();
        const record = file.records[ackRecordId(accountScope, commandId, status)];
        return record ? structuredClone(record) : undefined;
    }
    async flush(accountScope, signal) {
        if (!this.canSend(accountScope))
            return;
        const pending = (await this.list(accountScope)).filter(record => !record.deliveredAt);
        const commandIds = [...new Set(pending.map(record => record.commandId))];
        let firstError;
        for (const commandId of commandIds) {
            try {
                await this.flushCommand(accountScope, commandId, signal);
            }
            catch (error) {
                if (signal?.aborted)
                    throw error;
                firstError ||= error;
            }
        }
        if (firstError)
            throw firstError;
    }
    async list(accountScope) {
        const file = await this.store.read();
        return Object.values(file.records)
            .filter(record => record.accountScope === accountScope)
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
            .map(record => structuredClone(record));
    }
    async pendingLocalConversationIds(accountScope) {
        return new Set((await this.list(accountScope)).flatMap(record => !record.deliveredAt && record.ack.desktopLocalConversationId
            ? [record.ack.desktopLocalConversationId]
            : []));
    }
    async pruneDeliveredBefore(accountScope, cutoff) {
        let removed = 0;
        await this.store.update(file => {
            const records = { ...file.records };
            for (const [key, record] of Object.entries(records)) {
                if (record.accountScope === accountScope &&
                    record.deliveredAt &&
                    isBefore(record.deliveredAt, cutoff)) {
                    delete records[key];
                    removed += 1;
                }
            }
            return removed ? { ...file, records } : file;
        });
        return removed;
    }
    async flushCommand(accountScope, commandId, signal) {
        const key = `${accountScope}\u0000${commandId}`;
        const previous = this.commandFlushes.get(key) || Promise.resolve();
        const current = previous
            .catch(() => undefined)
            .then(() => this.flushCommandNow(accountScope, commandId, signal));
        const tracked = current
            .catch(() => undefined)
            .finally(() => {
            if (this.commandFlushes.get(key) === tracked)
                this.commandFlushes.delete(key);
        });
        this.commandFlushes.set(key, tracked);
        return current;
    }
    async flushCommandNow(accountScope, commandId, signal) {
        const records = (await this.list(accountScope)).filter(record => record.commandId === commandId && !record.deliveredAt);
        for (const record of records) {
            if (signal?.aborted)
                throw new DOMException('The operation was aborted', 'AbortError');
            await this.client.ackCommand(record.commandId, record.ack, { signal });
            await this.markDelivered(record.id);
        }
    }
    async persist(accountScope, commandId, ack) {
        const id = ackRecordId(accountScope, commandId, ack.status);
        let record;
        await this.store.update(file => {
            const existing = file.records[id];
            if (existing) {
                if (JSON.stringify(existing.ack) !== JSON.stringify(ack)) {
                    throw new Error('ACK_IDEMPOTENCY_MISMATCH');
                }
                record = existing;
                return file;
            }
            record = {
                id,
                accountScope,
                commandId,
                ack: structuredClone(ack),
                createdAt: this.now().toISOString(),
            };
            return { ...file, records: { ...file.records, [id]: record } };
        });
        return structuredClone(record);
    }
    async markDelivered(id) {
        await this.store.update(file => {
            const current = file.records[id];
            if (!current || current.deliveredAt)
                return file;
            const records = {
                ...file.records,
                [id]: { ...current, deliveredAt: this.now().toISOString() },
            };
            return {
                ...file,
                records,
            };
        });
    }
}
exports.RelayAckOutbox = RelayAckOutbox;
function ackRecordId(accountScope, commandId, status) {
    return `${accountScope}\u0000${commandId}\u0000${status}`;
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=relayAckOutbox.js.map