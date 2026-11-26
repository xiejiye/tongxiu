"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ArtifactReceiptStore = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
const artifactPlacement_1 = require("./artifactPlacement");
class ArtifactReceiptStore {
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
    async save(receipt) {
        let saved;
        await this.store.update(file => {
            const key = receiptKey(receipt);
            const existing = file.receipts[key];
            const canRebindConversation = existing?.state === 'discovered' &&
                !existing.artifactId &&
                existing.localConversationId === receipt.localConversationId;
            if (existing &&
                (existing.localConversationId !== receipt.localConversationId ||
                    (existing.conversationId !== receipt.conversationId && !canRebindConversation))) {
                throw new Error('ARTIFACT_RECEIPT_IDENTITY_MISMATCH');
            }
            saved = {
                ...existing,
                ...receipt,
                updatedAt: receipt.updatedAt || this.now().toISOString(),
            };
            return { ...file, receipts: { ...file.receipts, [key]: saved } };
        });
        return structuredClone(saved);
    }
    async listRecoverable(accountScope) {
        const file = await this.store.read();
        return Object.values(file.receipts)
            .filter(receipt => receipt.accountScope === accountScope && receipt.state !== 'confirmed')
            .map(receipt => structuredClone(receipt));
    }
    async listConfirmedArtifacts(accountScope, localConversationId) {
        const file = await this.store.read();
        return Object.values(file.receipts)
            .filter(receipt => receipt.accountScope === accountScope &&
            receipt.localConversationId === localConversationId &&
            receipt.state === 'confirmed')
            .map(receipt => structuredClone(receipt));
    }
    async findByContent(input) {
        const file = await this.store.read();
        const receipt = Object.values(file.receipts).find(candidate => candidate.accountScope === input.accountScope &&
            candidate.localConversationId === input.localConversationId &&
            candidate.relativePath === input.relativePath &&
            candidate.sha256 === input.sha256 &&
            candidate.state !== 'failed' &&
            candidate.state !== 'missing_on_desktop');
        return receipt ? structuredClone(receipt) : undefined;
    }
    async findByExecutionPath(input) {
        const file = await this.store.read();
        const receipt = Object.values(file.receipts).find(candidate => candidate.accountScope === input.accountScope &&
            candidate.localConversationId === input.localConversationId &&
            candidate.executionId === input.executionId &&
            candidate.relativePath === input.relativePath &&
            candidate.state === 'confirmed');
        return receipt ? structuredClone(receipt) : undefined;
    }
    async reconcileServerArtifacts(accountScope, localConversationId, serverArtifacts) {
        const serverBySourceId = new Map(serverArtifacts.flatMap(artifact => {
            const sourceArtifactId = readString(artifact.source_artifact_id);
            return sourceArtifactId ? [[sourceArtifactId, artifact]] : [];
        }));
        await this.store.update(file => {
            const receipts = { ...file.receipts };
            let changed = false;
            for (const [key, receipt] of Object.entries(receipts)) {
                if (receipt.accountScope !== accountScope ||
                    receipt.localConversationId !== localConversationId ||
                    receipt.state !== 'confirmed') {
                    continue;
                }
                const server = serverBySourceId.get(receipt.sourceArtifactId);
                const serverPlacement = server ? readServerPlacement(server) : undefined;
                if (server?.status === 'uploaded' &&
                    (0, artifactPlacement_1.artifactPlacementMatches)(receipt.placement, serverPlacement)) {
                    continue;
                }
                receipts[key] = {
                    ...receipt,
                    artifactId: undefined,
                    state: 'discovered',
                    updatedAt: this.now().toISOString(),
                };
                changed = true;
            }
            return changed ? { ...file, receipts } : file;
        });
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
exports.ArtifactReceiptStore = ArtifactReceiptStore;
function receiptKey(identity) {
    return `${identity.accountScope}\u0000${identity.sourceArtifactId}`;
}
function readServerPlacement(artifact) {
    const confidence = readPlacementConfidence(artifact.placement_confidence);
    return {
        ...(readString(artifact.source_turn_id)
            ? { sourceTurnId: readString(artifact.source_turn_id) }
            : {}),
        ...(readString(artifact.source_message_id)
            ? { sourceMessageId: readString(artifact.source_message_id) }
            : {}),
        sourceMessageIndex: typeof artifact.source_message_index === 'number' ? artifact.source_message_index : -1,
        ...(readString(artifact.source_message_type)
            ? { sourceMessageType: readString(artifact.source_message_type) }
            : {}),
        confidence,
        metadata: isRecord(artifact.placement_metadata) ? artifact.placement_metadata : {},
    };
}
function readPlacementConfidence(value) {
    return value === 'exact' || value === 'inferred' || value === 'ambiguous' ? value : 'none';
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=artifactReceiptStore.js.map