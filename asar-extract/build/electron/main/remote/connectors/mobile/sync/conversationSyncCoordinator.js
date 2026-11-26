"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationSyncCoordinator = void 0;
exports.canonicalHash = canonicalHash;
const node_crypto_1 = require("node:crypto");
const desktopRelayClient_1 = require("../transport/desktopRelayClient");
const mobileRelayLog_1 = require("../relay/mobileRelayLog");
const artifactPlacement_1 = require("../artifacts/artifactPlacement");
const historyRequestLimiter_1 = require("./historyRequestLimiter");
const syncLog = (0, mobileRelayLog_1.createMobileRelayLogger)('6.history-sync');
class ConversationSyncCoordinator {
    deps;
    running;
    rerunRequested = false;
    requestLimiter;
    constructor(deps) {
        this.deps = deps;
        this.requestLimiter =
            deps.requestLimiter ||
                new historyRequestLimiter_1.HistoryRequestLimiter({
                    minimumIntervalMs: deps.rateLimitOptions?.minimumIntervalMs,
                    backoffMs: deps.rateLimitOptions?.backoffMs,
                    onRateLimited: deps.rateLimitOptions?.onRateLimited,
                });
    }
    syncAll(accountScope, signal) {
        if (this.requestLimiter.isRateLimited(accountScope))
            return Promise.resolve();
        if (this.running) {
            if (this.running.accountScope === accountScope && this.running.kind === 'all') {
                this.rerunRequested = true;
                return this.running.promise;
            }
            return this.running.promise.then(() => this.syncAll(accountScope, signal), () => this.syncAll(accountScope, signal));
        }
        const promise = this.runUntilSettled(accountScope, signal).finally(() => {
            if (this.running?.promise === promise)
                this.running = undefined;
        });
        this.running = { accountScope, kind: 'all', promise };
        return promise;
    }
    syncCompletedConversation(accountScope, localConversationId, signal) {
        if (this.requestLimiter.isRateLimited(accountScope))
            return Promise.resolve(false);
        if (this.running) {
            return this.running.promise.then(() => this.syncCompletedConversation(accountScope, localConversationId, signal), () => this.syncCompletedConversation(accountScope, localConversationId, signal));
        }
        const promise = this.runCompletedConversationSync(accountScope, localConversationId, signal).finally(() => {
            if (this.running?.promise === promise)
                this.running = undefined;
        });
        this.running = { accountScope, kind: 'completed', promise };
        return promise;
    }
    async runCompletedConversationSync(accountScope, localConversationId, signal) {
        const [local, mapping, pendingCommandAckLocalConversationIds] = await Promise.all([
            this.deps.reader.findById(localConversationId, { signal }),
            this.deps.mappings.getByLocalConversationId(accountScope, localConversationId),
            this.deps.pendingCommandAckLocalConversationIds?.(accountScope) ||
                Promise.resolve(new Set()),
        ]);
        if (!local)
            return false;
        const allowed = await this.deps.shouldSyncConversation?.(accountScope, localConversationId);
        if (allowed === false ||
            (mapping && mapping.state !== 'active') ||
            pendingCommandAckLocalConversationIds.has(localConversationId)) {
            return false;
        }
        const serverState = await this.readServerState(accountScope, [local], signal);
        const syncedConversation = await this.syncConversation(accountScope, local, serverState.get(localConversationId), signal, { preserveBusyServerState: false, forceMetadataSync: true });
        await this.deps.artifactSync?.syncHistoricalConversation({
            accountScope,
            conversationId: syncedConversation.conversationId,
            localConversationId,
            artifactAnchors: local.artifactAnchors,
            signal,
        });
        if (syncedConversation.requiresFinalMarkerSync) {
            await this.syncFinalConversationMarkers(accountScope, local, syncedConversation, signal);
        }
        return true;
    }
    async runUntilSettled(accountScope, signal) {
        do {
            this.rerunRequested = false;
            await this.runOnce(accountScope, signal);
        } while (this.rerunRequested && !signal?.aborted);
    }
    async runOnce(accountScope, signal) {
        const mappings = await this.deps.mappings.list(accountScope);
        const pendingCommandAckLocalConversationIds = (await this.deps.pendingCommandAckLocalConversationIds?.(accountScope)) || new Set();
        const mappingsByLocalConversationId = new Map(mappings.map(mapping => [mapping.localConversationId, mapping]));
        for await (const candidates of this.readCandidatePages(signal)) {
            const eligibility = await Promise.all(candidates.map(async (conversation) => {
                const localConversationId = conversation.localConversationId;
                const allowed = await this.deps.shouldSyncConversation?.(accountScope, localConversationId);
                const mapping = mappingsByLocalConversationId.get(localConversationId);
                return (allowed !== false &&
                    (!mapping || !isCommandMappingSetupPending(mapping.state)) &&
                    !pendingCommandAckLocalConversationIds.has(localConversationId));
            }));
            const local = candidates.filter((_, index) => eligibility[index]);
            const serverState = await this.readServerState(accountScope, local, signal);
            await runWithConcurrency(local, 1, async (conversation) => {
                try {
                    const syncedConversation = await this.syncConversation(accountScope, conversation, serverState.get(conversation.localConversationId), signal);
                    await this.deps.artifactSync?.syncHistoricalConversation({
                        accountScope,
                        conversationId: syncedConversation.conversationId,
                        localConversationId: conversation.localConversationId,
                        artifactAnchors: conversation.artifactAnchors,
                        signal,
                    });
                    if (syncedConversation.requiresFinalMarkerSync) {
                        await this.syncFinalConversationMarkers(accountScope, conversation, syncedConversation, signal);
                    }
                }
                catch (error) {
                    syncLog.warn('conversation_sync_failed', {
                        status: 'error',
                        localConversationId: conversation.localConversationId,
                        errorCode: safeErrorCode(error),
                    });
                    if (isTerminalHistoryError(error))
                        throw error;
                }
            });
        }
        await this.syncDeletions(accountScope, signal);
    }
    async *readCandidatePages(signal) {
        if (typeof this.deps.reader.listPages === 'function') {
            yield* this.deps.reader.listPages({ signal });
            return;
        }
        yield await this.deps.reader.listAll({ signal });
    }
    async syncDeletions(accountScope, signal) {
        const deletions = await this.deps.reader.listDeletions({ signal });
        const acknowledged = [];
        await runWithConcurrency(deletions, 1, async (deletion) => {
            const [checkpoint, mapping] = await Promise.all([
                this.deps.checkpoints.get(accountScope, deletion.localConversationId),
                this.deps.mappings.getByLocalConversationId(accountScope, deletion.localConversationId),
            ]);
            const conversationId = checkpoint?.conversationId || mapping?.conversationId;
            if (!conversationId) {
                acknowledged.push(deletion.localConversationId);
                return;
            }
            try {
                const result = await this.runHistoryRequest(accountScope, signal, () => this.deps.relayClient.markConversationDeleted({
                    desktop_local_conversation_id: deletion.localConversationId,
                    desktop_delete_reason: deletion.reason,
                    status: 'canceled',
                    execution_state: 'canceled',
                    visibility: 'deleted',
                }, { signal }));
                const resolvedConversationId = result.conversationId || conversationId;
                await this.deps.checkpoints.update(accountScope, deletion.localConversationId, {
                    conversationId: resolvedConversationId,
                    visibility: 'deleted',
                    metadataSyncedAt: this.now(),
                });
                await this.deps.mappings.markDeleted(accountScope, resolvedConversationId);
                acknowledged.push(deletion.localConversationId);
            }
            catch (error) {
                syncLog.warn('deletion_sync_failed', {
                    status: 'error',
                    localConversationId: deletion.localConversationId,
                    errorCode: safeErrorCode(error),
                });
                if (isTerminalHistoryError(error))
                    throw error;
            }
        });
        await this.deps.reader.acknowledgeDeletions(acknowledged, { signal });
    }
    async readServerState(accountScope, conversations, signal) {
        const state = new Map();
        for (let index = 0; index < conversations.length; index += 100) {
            const ids = conversations
                .slice(index, index + 100)
                .map(conversation => conversation.localConversationId);
            const artifactsByLocalId = this.deps.artifactReceipts
                ? Object.fromEntries(await Promise.all(ids.map(async (localConversationId) => [
                    localConversationId,
                    (await this.deps.artifactReceipts.listConfirmedArtifacts(accountScope, localConversationId)).map(receipt => ({
                        source_artifact_id: receipt.sourceArtifactId,
                        ...(receipt.placement ? (0, artifactPlacement_1.artifactPlacementRequest)(receipt.placement) : {}),
                    })),
                ])))
                : undefined;
            const response = await this.runHistoryRequest(accountScope, signal, () => this.deps.httpsApi.getConversationSyncState({
                desktop_local_conversation_ids: ids,
                ...(artifactsByLocalId ? { artifacts_by_local_id: artifactsByLocalId } : {}),
            }, { signal }));
            for (const item of response.items || []) {
                if (item.desktop_local_conversation_id) {
                    state.set(item.desktop_local_conversation_id, item);
                }
            }
        }
        return state;
    }
    async syncConversation(accountScope, local, server, signal, options = {}) {
        const [checkpoint, existingMapping] = await Promise.all([
            this.deps.checkpoints.get(accountScope, local.localConversationId),
            this.deps.mappings.getByLocalConversationId(accountScope, local.localConversationId),
        ]);
        if (server?.exists === false || Array.isArray(server?.artifacts)) {
            await this.deps.artifactReceipts?.reconcileServerArtifacts?.(accountScope, local.localConversationId, (server.artifacts || []).flatMap(artifact => {
                const record = asRecord(artifact);
                return record ? [record] : [];
            }));
        }
        const serverConversation = asRecord(server?.conversation);
        const serverSnapshot = asRecord(server?.snapshot);
        const metadata = options.preserveBusyServerState === false
            ? local.metadata
            : preserveActiveServerState(local.metadata, serverConversation);
        const metadataHash = canonicalHash(metadata);
        const snapshotSource = snapshotSourceMarkers(local.metadata);
        const snapshotHash = canonicalHash({ snapshot: local.snapshot, ...snapshotSource });
        const serverMetadataHash = readString(serverConversation?.metadata_hash);
        const serverSnapshotHash = readString(serverSnapshot?.snapshot_hash);
        const serverReportsMissing = server?.exists === false;
        const serverConversationId = serverReportsMissing
            ? undefined
            : readString(server?.conversation_id) || readString(serverConversation?.conversation_id);
        const serverConfirmsReplacement = server?.exists === true &&
            server?.desktop_local_conversation_id === local.localConversationId &&
            Boolean(existingMapping?.conversationId) &&
            Boolean(serverConversationId) &&
            serverConversationId !== existingMapping?.conversationId;
        const discardStaleLocalState = serverReportsMissing || serverConfirmsReplacement;
        const staleMissingMapping = serverReportsMissing
            ? await this.deps.mappings.removeByLocalConversationId(accountScope, local.localConversationId)
            : undefined;
        if (serverReportsMissing) {
            await this.deps.checkpoints.remove(accountScope, local.localConversationId);
        }
        else if (serverConfirmsReplacement && serverConversationId) {
            await this.deps.mappings.reconcile(accountScope, serverConversationId, local.localConversationId);
            await this.deps.checkpoints.remove(accountScope, local.localConversationId);
            syncLog.info('stale_conversation_mapping_replaced', {
                status: 'recovered',
                phase: 'server_confirmed_replacement',
                localConversationId: local.localConversationId,
                conversationId: serverConversationId,
            });
        }
        const trustedCheckpoint = discardStaleLocalState ? undefined : checkpoint;
        if (!serverConfirmsReplacement &&
            existingMapping?.conversationId &&
            serverConversationId &&
            serverConversationId !== existingMapping.conversationId) {
            throw new Error('CONVERSATION_SYNC_ID_MISMATCH');
        }
        let conversationId = serverConversationId ||
            (discardStaleLocalState ? undefined : existingMapping?.conversationId) ||
            trustedCheckpoint?.conversationId;
        if (options.forceMetadataSync ||
            !server?.exists ||
            serverMetadataHash !== metadataHash ||
            !conversationId) {
            const result = await this.runHistoryRequest(accountScope, signal, () => this.deps.relayClient.syncConversation({ ...metadata, metadata_hash: metadataHash }, { signal }));
            const expectedConversationId = serverConfirmsReplacement
                ? serverConversationId
                : discardStaleLocalState
                    ? undefined
                    : existingMapping?.conversationId;
            if (expectedConversationId && result.conversationId !== expectedConversationId) {
                throw new Error('CONVERSATION_SYNC_ID_MISMATCH');
            }
            conversationId = result.conversationId;
            await this.deps.checkpoints.update(accountScope, local.localConversationId, {
                conversationId,
                metadataHash,
                metadataSyncedAt: this.now(),
                visibility: 'visible',
            });
        }
        else if (trustedCheckpoint?.metadataHash !== metadataHash) {
            await this.deps.checkpoints.update(accountScope, local.localConversationId, {
                conversationId,
                metadataHash,
                metadataSyncedAt: this.now(),
                visibility: 'visible',
            });
        }
        if (!conversationId)
            throw new Error('RELAY_SYNC_CONVERSATION_ID_MISSING');
        await this.deps.mappings.reconcile(accountScope, conversationId, local.localConversationId);
        if (staleMissingMapping && conversationId !== staleMissingMapping.conversationId) {
            syncLog.info('stale_conversation_mapping_replaced', {
                status: 'recovered',
                phase: 'server_confirmed_missing',
                localConversationId: local.localConversationId,
                conversationId,
            });
        }
        if (serverSnapshotHash === snapshotHash) {
            await this.deps.checkpoints.update(accountScope, local.localConversationId, {
                conversationId,
                snapshotHash,
                snapshotVersion: readNumber(serverSnapshot?.snapshot_version) || trustedCheckpoint?.snapshotVersion || 1,
                snapshotSyncedAt: this.now(),
                ...sourceCheckpoint(local.metadata),
            });
            return {
                conversationId,
                metadata,
                metadataHash,
                requiresFinalMarkerSync: options.forceMetadataSync === true,
            };
        }
        if (trustedCheckpoint?.snapshotHash === snapshotHash && serverSnapshotHash === snapshotHash) {
            return { conversationId, metadata, metadataHash, requiresFinalMarkerSync: false };
        }
        const snapshotVersion = Math.max(trustedCheckpoint?.snapshotVersion || 0, readNumber(serverSnapshot?.snapshot_version) || 0) + 1;
        await this.runHistoryRequest(accountScope, signal, () => this.deps.relayClient.uploadSnapshot(conversationId, {
            snapshot_version: snapshotVersion,
            generated_at: this.now(),
            snapshot_hash: snapshotHash,
            snapshot: local.snapshot,
            ...snapshotSource,
        }, { signal }));
        await this.deps.checkpoints.update(accountScope, local.localConversationId, {
            conversationId,
            snapshotHash,
            snapshotVersion,
            snapshotSyncedAt: this.now(),
            ...sourceCheckpoint(local.metadata),
        });
        return { conversationId, metadata, metadataHash, requiresFinalMarkerSync: true };
    }
    async syncFinalConversationMarkers(accountScope, local, synced, signal) {
        const result = await this.runHistoryRequest(accountScope, signal, () => this.deps.relayClient.syncConversation({ ...synced.metadata, metadata_hash: synced.metadataHash }, { signal }));
        if (result.conversationId !== synced.conversationId) {
            throw new Error('CONVERSATION_SYNC_ID_MISMATCH');
        }
        await this.deps.checkpoints.update(accountScope, local.localConversationId, {
            conversationId: synced.conversationId,
            metadataHash: synced.metadataHash,
            metadataSyncedAt: this.now(),
            visibility: 'visible',
        });
    }
    now() {
        return (this.deps.now?.() || new Date()).toISOString();
    }
    async runHistoryRequest(accountScope, signal, request) {
        return this.requestLimiter.run(accountScope, signal, request);
    }
}
exports.ConversationSyncCoordinator = ConversationSyncCoordinator;
function canonicalHash(value) {
    return (0, node_crypto_1.createHash)('sha256').update(canonicalJson(value)).digest('hex');
}
function canonicalJson(value) {
    if (value === undefined)
        return 'null';
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(',')}]`;
    const record = value;
    return `{${Object.keys(record)
        .filter(key => record[key] !== undefined)
        .sort()
        .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
        .join(',')}}`;
}
async function runWithConcurrency(items, limit, worker) {
    let index = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (index < items.length) {
            const item = items[index++];
            await worker(item);
        }
    });
    await Promise.all(runners);
}
function sourceCheckpoint(metadata) {
    return {
        sourceMessageCount: Number(metadata.local_message_count) || 0,
        ...(metadata.local_latest_message_id
            ? { sourceLatestMessageId: String(metadata.local_latest_message_id) }
            : {}),
        ...(metadata.local_latest_message_updated_at
            ? { sourceLatestMessageUpdatedAt: String(metadata.local_latest_message_updated_at) }
            : {}),
    };
}
function snapshotSourceMarkers(metadata) {
    return {
        source_message_count: Number(metadata.local_message_count) || 0,
        ...(metadata.local_latest_message_id
            ? { source_latest_message_id: String(metadata.local_latest_message_id) }
            : {}),
        ...(metadata.local_latest_message_updated_at
            ? {
                source_latest_message_updated_at: String(metadata.local_latest_message_updated_at),
            }
            : {}),
    };
}
function preserveActiveServerState(metadata, serverConversation) {
    const status = readString(serverConversation?.status);
    const executionState = readString(serverConversation?.execution_state);
    if (!isBusyState(status) && !isBusyState(executionState))
        return metadata;
    return {
        ...metadata,
        ...(status ? { status } : {}),
        ...(executionState ? { execution_state: executionState } : {}),
    };
}
function isBusyState(value) {
    return value === 'queued' || value === 'running' || value === 'waiting_approval';
}
function isTerminalHistoryError(error) {
    return (0, historyRequestLimiter_1.isHistoryRateLimitError)(error) || (0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error);
}
function isCommandMappingSetupPending(state) {
    return state === 'reserved' || state === 'local_created' || state === 'runtime_accepted';
}
function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : undefined;
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function readNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : undefined;
}
function safeErrorCode(error) {
    if (error instanceof Error) {
        return error.name === 'AbortError' ? 'ABORTED' : error.message.slice(0, 80);
    }
    return 'UNKNOWN';
}
//# sourceMappingURL=conversationSyncCoordinator.js.map