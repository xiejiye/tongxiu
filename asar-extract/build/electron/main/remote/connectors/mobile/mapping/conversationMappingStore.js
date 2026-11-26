"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationMappingStore = void 0;
exports.validateWorkspaceHint = validateWorkspaceHint;
const node_crypto_1 = require("node:crypto");
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
const TRANSITIONS = {
    reserved: new Set(['local_created', 'error']),
    local_created: new Set(['runtime_accepted', 'error']),
    runtime_accepted: new Set(['active', 'error']),
    active: new Set(['deleted', 'error']),
    deleted: new Set(),
    error: new Set(),
};
class ConversationMappingStore {
    options;
    store;
    constructor(filePath, options = {}) {
        this.options = options;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, { mappings: {} });
    }
    async reserve(accountScope, conversationId, workspace = {}) {
        let mapping;
        await this.store.update(file => {
            const key = mappingKey(accountScope, conversationId);
            const existing = file.mappings[key];
            if (existing) {
                mapping = existing;
                return file;
            }
            const localConversationId = this.options.createLocalId?.() || `remote-mobile-${(0, node_crypto_1.randomUUID)()}`;
            const reverseConflict = Object.values(file.mappings).some(item => item.accountScope === accountScope && item.localConversationId === localConversationId);
            if (reverseConflict)
                throw new Error('LOCAL_CONVERSATION_ID_CONFLICT');
            const timestamp = (this.options.now?.() || new Date()).toISOString();
            mapping = {
                accountScope,
                conversationId,
                localConversationId,
                ...(workspace.workspaceHint ? { workspaceHint: workspace.workspaceHint } : {}),
                ...(workspace.workspaceDir ? { workspaceDir: workspace.workspaceDir } : {}),
                state: 'reserved',
                createdAt: timestamp,
                updatedAt: timestamp,
            };
            return { ...file, mappings: { ...file.mappings, [key]: mapping } };
        });
        return structuredClone(mapping);
    }
    async getByConversationId(accountScope, conversationId) {
        const mapping = (await this.store.read()).mappings[mappingKey(accountScope, conversationId)];
        return mapping ? structuredClone(mapping) : undefined;
    }
    async getByLocalConversationId(accountScope, localConversationId) {
        const mapping = Object.values((await this.store.read()).mappings).find(item => item.accountScope === accountScope && item.localConversationId === localConversationId);
        return mapping ? structuredClone(mapping) : undefined;
    }
    async reconcile(accountScope, conversationId, localConversationId) {
        let reconciled;
        await this.store.update(file => {
            const now = (this.options.now?.() || new Date()).toISOString();
            const byLocal = Object.entries(file.mappings).find(([, item]) => item.accountScope === accountScope && item.localConversationId === localConversationId);
            const targetKey = mappingKey(accountScope, conversationId);
            const byServer = file.mappings[targetKey];
            if (byServer && byServer.localConversationId !== localConversationId) {
                throw new Error('CONVERSATION_MAPPING_CONFLICT');
            }
            const previous = byServer || byLocal?.[1];
            reconciled = {
                accountScope,
                conversationId,
                localConversationId,
                ...(previous?.workspaceHint ? { workspaceHint: previous.workspaceHint } : {}),
                ...(previous?.workspaceDir ? { workspaceDir: previous.workspaceDir } : {}),
                state: previous?.state || 'active',
                createdAt: previous?.createdAt || now,
                updatedAt: now,
            };
            const mappings = { ...file.mappings };
            if (byLocal && byLocal[0] !== targetKey)
                delete mappings[byLocal[0]];
            mappings[targetKey] = reconciled;
            return { ...file, mappings };
        });
        return structuredClone(reconciled);
    }
    async transition(accountScope, conversationId, state) {
        let updated;
        await this.store.update(file => {
            const key = mappingKey(accountScope, conversationId);
            const current = file.mappings[key];
            if (!current)
                throw new Error('CONVERSATION_MAPPING_NOT_FOUND');
            if (current.state !== state && !TRANSITIONS[current.state].has(state)) {
                throw new Error('INVALID_MAPPING_TRANSITION');
            }
            updated = {
                ...current,
                state,
                updatedAt: (this.options.now?.() || new Date()).toISOString(),
            };
            return { ...file, mappings: { ...file.mappings, [key]: updated } };
        });
        return structuredClone(updated);
    }
    async markDeleted(accountScope, conversationId) {
        let updated;
        await this.store.update(file => {
            const key = mappingKey(accountScope, conversationId);
            const current = file.mappings[key];
            if (!current)
                return file;
            updated = {
                ...current,
                state: 'deleted',
                updatedAt: (this.options.now?.() || new Date()).toISOString(),
            };
            return { ...file, mappings: { ...file.mappings, [key]: updated } };
        });
        return updated ? structuredClone(updated) : undefined;
    }
    async removeByLocalConversationId(accountScope, localConversationId) {
        let removed;
        await this.store.update(file => {
            const entry = Object.entries(file.mappings).find(([, mapping]) => mapping.accountScope === accountScope &&
                mapping.localConversationId === localConversationId);
            if (!entry)
                return file;
            const mappings = { ...file.mappings };
            removed = mappings[entry[0]];
            delete mappings[entry[0]];
            return { ...file, mappings };
        });
        return removed ? structuredClone(removed) : undefined;
    }
    async list(accountScope) {
        return Object.values((await this.store.read()).mappings)
            .filter(mapping => mapping.accountScope === accountScope)
            .map(mapping => structuredClone(mapping));
    }
    async pruneDeletedBefore(accountScope, cutoff, eligibleLocalConversationIds) {
        const removed = [];
        await this.store.update(file => {
            const mappings = { ...file.mappings };
            for (const [key, mapping] of Object.entries(mappings)) {
                if (mapping.accountScope !== accountScope ||
                    mapping.state !== 'deleted' ||
                    (eligibleLocalConversationIds &&
                        !eligibleLocalConversationIds.has(mapping.localConversationId)) ||
                    !isBefore(mapping.updatedAt, cutoff)) {
                    continue;
                }
                removed.push(mapping);
                delete mappings[key];
            }
            return removed.length ? { ...file, mappings } : file;
        });
        return structuredClone(removed);
    }
}
exports.ConversationMappingStore = ConversationMappingStore;
function validateWorkspaceHint(value) {
    if (value === undefined || value === null || value === '')
        return undefined;
    if (value === 'current' || value === 'managed')
        return value;
    throw new Error('INVALID_WORKSPACE_HINT');
}
function mappingKey(accountScope, conversationId) {
    return `${accountScope}\u0000${conversationId}`;
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=conversationMappingStore.js.map