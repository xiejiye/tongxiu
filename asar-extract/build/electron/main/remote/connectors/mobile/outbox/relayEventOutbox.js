"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelayEventOutbox = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class RelayEventOutbox {
    client;
    now;
    canSend;
    onDiagnostic;
    deliveryOptions;
    store;
    flushStates = new Map();
    nextSendAt = new Map();
    rateLimitedUntil = new Map();
    constructor(filePath, client, now = () => new Date(), canSend = () => true, onDiagnostic, deliveryOptions = {}) {
        this.client = client;
        this.now = now;
        this.canSend = canSend;
        this.onDiagnostic = onDiagnostic;
        this.deliveryOptions = deliveryOptions;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { records: {} });
    }
    async enqueue(input) {
        const key = eventKey(input.accountScope, input.event.clientEventId);
        let record;
        await this.store.update(file => {
            const existing = file.records[key];
            if (existing) {
                if (existing.conversationId !== input.conversationId ||
                    JSON.stringify(existing.event) !== JSON.stringify(input.event)) {
                    throw new Error('EVENT_IDEMPOTENCY_MISMATCH');
                }
                if (!existing.localConversationId && input.localConversationId) {
                    record = { ...existing, localConversationId: input.localConversationId };
                    return { ...file, records: { ...file.records, [key]: record } };
                }
                if (existing.localConversationId &&
                    input.localConversationId &&
                    existing.localConversationId !== input.localConversationId) {
                    throw new Error('EVENT_LOCAL_CONVERSATION_ID_MISMATCH');
                }
                record = existing;
                return file;
            }
            record = {
                accountScope: input.accountScope,
                conversationId: input.conversationId,
                ...(input.localConversationId ? { localConversationId: input.localConversationId } : {}),
                clientEventId: input.event.clientEventId,
                event: structuredClone(input.event),
                createdAt: this.now().toISOString(),
            };
            return { ...file, records: { ...file.records, [key]: record } };
        });
        return structuredClone(record);
    }
    flush(accountScope, signal) {
        if (!this.canSend(accountScope))
            return Promise.resolve();
        if ((this.rateLimitedUntil.get(accountScope) || 0) > Date.now())
            return Promise.resolve();
        const active = this.flushStates.get(accountScope);
        if (active) {
            active.requested = true;
            return active.promise;
        }
        const state = { requested: false, failed: false };
        state.promise = this.runFlushLoop(accountScope, state, signal)
            .catch(error => {
            state.failed = true;
            throw error;
        })
            .finally(() => {
            if (this.flushStates.get(accountScope) === state)
                this.flushStates.delete(accountScope);
            if (state.requested && !state.failed && this.canSend(accountScope) && !signal?.aborted) {
                return this.flush(accountScope, signal);
            }
        });
        this.flushStates.set(accountScope, state);
        return state.promise;
    }
    async runFlushLoop(accountScope, state, signal) {
        do {
            state.requested = false;
            await this.flushOnce(accountScope, signal);
        } while (state.requested && this.canSend(accountScope) && !signal?.aborted);
    }
    async flushOnce(accountScope, signal) {
        const blockedConversations = new Set();
        let firstError;
        for (const record of await this.list(accountScope)) {
            if (record.deliveredAt)
                continue;
            if (blockedConversations.has(record.conversationId))
                continue;
            if (signal?.aborted)
                throw new DOMException('The operation was aborted', 'AbortError');
            let receipt;
            try {
                await this.waitForSendSlot(accountScope, signal);
                receipt = await this.client.appendConversationEvent(record.conversationId, record.event, {
                    signal,
                });
                this.rateLimitedUntil.delete(accountScope);
                this.nextSendAt.set(accountScope, Date.now() + this.minimumIntervalMs);
            }
            catch (error) {
                if (isAbortError(error))
                    throw error;
                const rateLimited = isRateLimitError(error);
                if (rateLimited) {
                    this.rateLimitedUntil.set(accountScope, Date.now() + this.rateLimitBackoffMs);
                }
                this.onDiagnostic?.({
                    kind: 'event_delivery_failed',
                    errorCode: safeErrorCode(error),
                    conversationId: record.conversationId,
                    clientEventId: record.clientEventId,
                });
                blockedConversations.add(record.conversationId);
                firstError ??= error;
                if (rateLimited)
                    break;
                continue;
            }
            await this.markDelivered(record, receipt);
        }
        if (firstError)
            throw firstError;
    }
    get minimumIntervalMs() {
        return this.deliveryOptions.minimumIntervalMs ?? (process.env.NODE_ENV === 'test' ? 0 : 250);
    }
    get rateLimitBackoffMs() {
        return this.deliveryOptions.rateLimitBackoffMs ?? 5_000;
    }
    async waitForSendSlot(accountScope, signal) {
        const delayMs = Math.max((this.nextSendAt.get(accountScope) || 0) - Date.now(), 0);
        if (!delayMs)
            return;
        await abortableDelay(delayMs, signal);
    }
    async list(accountScope) {
        const file = await this.store.read();
        return Object.values(file.records)
            .filter(record => record.accountScope === accountScope)
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
            .map(record => structuredClone(record));
    }
    async listDeliveredCompletionStates(accountScope) {
        return (await this.list(accountScope)).filter(record => Boolean(record.deliveredAt) &&
            !record.completionStateSyncedAt &&
            Boolean(record.localConversationId) &&
            isCompletedConversationState(record.event));
    }
    async markCompletionStateSynced(accountScope, clientEventId) {
        const key = eventKey(accountScope, clientEventId);
        await this.store.update(file => {
            const current = file.records[key];
            if (!current)
                throw new Error('EVENT_OUTBOX_RECORD_NOT_FOUND');
            if (!current.deliveredAt)
                throw new Error('COMPLETION_EVENT_NOT_DELIVERED');
            if (current.completionStateSyncedAt)
                return file;
            return {
                ...file,
                records: {
                    ...file.records,
                    [key]: { ...current, completionStateSyncedAt: this.now().toISOString() },
                },
            };
        });
    }
    async pruneDeliveredBefore(accountScope, cutoff) {
        let removed = 0;
        await this.store.update(file => {
            const records = { ...file.records };
            for (const [key, record] of Object.entries(records)) {
                if (record.accountScope === accountScope &&
                    record.deliveredAt &&
                    !isPendingCompletionStateSync(record) &&
                    isBefore(record.deliveredAt, cutoff)) {
                    delete records[key];
                    removed += 1;
                }
            }
            return removed ? { ...file, records } : file;
        });
        return removed;
    }
    async markDelivered(record, receipt) {
        const key = eventKey(record.accountScope, record.clientEventId);
        await this.store.update(file => {
            const current = file.records[key];
            if (!current)
                throw new Error('EVENT_OUTBOX_RECORD_NOT_FOUND');
            const records = {
                ...file.records,
                [key]: {
                    ...current,
                    serverEventId: receipt.eventId,
                    serverSeq: receipt.seq,
                    deliveredAt: this.now().toISOString(),
                },
            };
            return {
                ...file,
                records: pruneDelivered(records, current.accountScope, this.now()),
            };
        });
    }
}
exports.RelayEventOutbox = RelayEventOutbox;
const DELIVERED_EVENT_RETENTION_MS = 7 * 24 * 60 * 60_000;
function pruneDelivered(records, accountScope, now) {
    const cutoff = new Date(now.getTime() - DELIVERED_EVENT_RETENTION_MS);
    const pruned = { ...records };
    for (const [key, record] of Object.entries(records)) {
        if (record.accountScope === accountScope &&
            record.deliveredAt &&
            !isPendingCompletionStateSync(record) &&
            isBefore(record.deliveredAt, cutoff)) {
            delete pruned[key];
        }
    }
    return pruned;
}
function eventKey(accountScope, clientEventId) {
    return `${accountScope}\u0000${clientEventId}`;
}
function safeErrorCode(error) {
    if (!(error instanceof Error) || !error.message)
        return 'EVENT_DELIVERY_FAILED';
    return error.message.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 160);
}
function isAbortError(error) {
    return (error !== null && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
}
function isRateLimitError(error) {
    return error instanceof Error && /HTTP_429|CODE_200103/.test(error.message);
}
function isCompletedConversationState(event) {
    return (event.type === 'status_changed' &&
        event.payload.status === 'waiting_input' &&
        event.payload.execution_state === 'waiting_input');
}
function isPendingCompletionStateSync(record) {
    return (Boolean(record.localConversationId) &&
        !record.completionStateSyncedAt &&
        isCompletedConversationState(record.event));
}
function abortableDelay(delayMs, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('The operation was aborted', 'AbortError'));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('The operation was aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, delayMs);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=relayEventOutbox.js.map