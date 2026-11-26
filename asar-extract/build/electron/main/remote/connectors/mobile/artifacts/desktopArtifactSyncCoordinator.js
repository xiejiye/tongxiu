"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopArtifactSyncCoordinator = void 0;
const promises_1 = __importDefault(require("node:fs/promises"));
const desktopRelayClient_1 = require("../transport/desktopRelayClient");
const changeHistoryManager_1 = require("../../../../changes/changeHistoryManager");
const artifactUploadClient_1 = require("./artifactUploadClient");
const artifactPolicy_1 = require("./artifactPolicy");
const artifactPlacement_1 = require("./artifactPlacement");
class DesktopArtifactSyncCoordinator {
    deps;
    queues = new Map();
    executionBytes = new Map();
    executionArtifacts = new Map();
    controllers = new Map();
    activeUploads = 0;
    uploadWaiters = [];
    constructor(deps) {
        this.deps = deps;
    }
    observe(event) {
        if (!event.workspaceDir)
            return Promise.resolve();
        const candidates = (0, artifactPolicy_1.discoverArtifactCandidates)(event.event, event.executionId, event.workspaceDir);
        const terminal = event.event.kind === 'done' || event.event.kind === 'error';
        if (!candidates.length && !terminal) {
            return this.queues.get(event.executionId) || Promise.resolve();
        }
        const controllerKey = executionKey(event.accountScope, event.executionId);
        const controller = this.controllers.get(controllerKey) || new AbortController();
        this.controllers.set(controllerKey, controller);
        return this.enqueue(event.accountScope, event.executionId, terminal, async () => {
            await Promise.all(candidates.map(candidate => this.withUploadSlot(() => this.processCandidate(event, candidate, controller.signal))));
        }).finally(() => {
            if (terminal && this.controllers.get(controllerKey) === controller) {
                this.controllers.delete(controllerKey);
            }
        });
    }
    cancel(accountScope) {
        for (const [key, controller] of this.controllers) {
            if (!accountScope || key.startsWith(`${accountScope}\u0000`)) {
                controller.abort();
                this.controllers.delete(key);
            }
        }
    }
    getActiveTransferCount(accountScope) {
        let count = 0;
        for (const key of this.controllers.keys()) {
            if (key.startsWith(`${accountScope}\u0000`))
                count += 1;
        }
        return count;
    }
    async recoverUploaded(accountScope, signal) {
        for (const receipt of await this.deps.receipts.listRecoverable(accountScope)) {
            if (signal?.aborted)
                throw new DOMException('The operation was aborted', 'AbortError');
            if (receipt.state !== 'uploaded_to_storage' || !receipt.artifactId)
                continue;
            try {
                await this.runArtifactApiRequest(accountScope, receipt.executionId, signal, () => this.deps.api.markArtifactUploaded(receipt.artifactId, { uploaded_at: this.now() }, { signal }), true);
                await this.deps.receipts.save({ ...receipt, state: 'confirmed', errorCode: undefined });
            }
            catch (error) {
                this.reportFailure(error, receipt.conversationId);
                if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error)) {
                    if (!this.deps.onTerminalError)
                        throw error;
                    await this.deps.onTerminalError(error);
                    return;
                }
            }
        }
    }
    async syncHistoricalConversation(input) {
        const history = this.deps.history || { listSessionOperations: changeHistoryManager_1.listSessionOperations, getOperationDetail: changeHistoryManager_1.getOperationDetail };
        for (const operation of await history.listSessionOperations(input.localConversationId)) {
            if (input.signal?.aborted) {
                throw new DOMException('The operation was aborted', 'AbortError');
            }
            if (input.operationId && operation.operationId !== input.operationId)
                continue;
            if (operation.status !== 'applied' || !operation.workspaceDir)
                continue;
            const detail = await history.getOperationDetail(operation.operationId);
            const candidates = detail.files.flatMap(file => {
                if (file.changeType !== 'added' && file.changeType !== 'modified')
                    return [];
                const relativePath = file.relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
                if (!relativePath.startsWith('output/'))
                    return [];
                return [
                    {
                        relativePath,
                        explicit: false,
                        operationId: operation.operationId,
                        placement: (0, artifactPlacement_1.resolveArtifactPlacement)(relativePath, operation.operationId, input.artifactAnchors),
                    },
                ];
            });
            if (!candidates.length)
                continue;
            const event = {
                accountScope: input.accountScope,
                executionId: `history:${operation.operationId}`,
                commandId: `history:${operation.operationId}`,
                conversationId: input.conversationId,
                localConversationId: input.localConversationId,
                workspaceDir: operation.workspaceDir,
                promptId: operation.promptId || 0,
                event: {
                    kind: 'done',
                    sessionId: input.localConversationId,
                    promptId: operation.promptId,
                },
            };
            await this.enqueue(event.accountScope, event.executionId, true, async () => {
                await Promise.all(candidates.map(candidate => this.withUploadSlot(() => this.processCandidate(event, candidate, input.signal))));
            });
        }
    }
    async processCandidate(event, candidate, signal) {
        if (this.deps.canUploadAccount?.(event.accountScope) === false)
            return;
        if (!event.workspaceDir)
            return;
        try {
            throwIfAborted(signal);
            if (event.executionId.startsWith('history:')) {
                const completed = await this.deps.receipts.findByExecutionPath({
                    accountScope: event.accountScope,
                    localConversationId: event.localConversationId,
                    executionId: event.executionId,
                    relativePath: candidate.relativePath,
                });
                if (completed)
                    return;
            }
            const prepared = await (0, artifactPolicy_1.prepareArtifact)(event.workspaceDir, candidate);
            throwIfAborted(signal);
            if (this.deps.canUploadAccount?.(event.accountScope) === false)
                return;
            if (prepared.kind === 'excluded')
                return;
            if (prepared.kind === 'missing') {
                if (event.event.kind !== 'done')
                    return;
                await this.reportMissing(event, candidate, signal);
                return;
            }
            const artifact = prepared.artifact;
            this.reserveExecutionBytes(event, artifact);
            await this.uploadPrepared(event, candidate, artifact, signal);
        }
        catch (error) {
            this.reportFailure(error, event.conversationId);
            if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error)) {
                if (!this.deps.onTerminalError)
                    throw error;
                await this.deps.onTerminalError(error);
            }
        }
    }
    async uploadPrepared(event, candidate, artifact, signal) {
        const placement = candidate.placement ||
            (0, artifactPlacement_1.resolveArtifactPlacement)(candidate.relativePath, candidate.operationId, []);
        const contentMatch = await this.deps.receipts.findByContent({
            accountScope: event.accountScope,
            localConversationId: event.localConversationId,
            relativePath: artifact.relativePath,
            sha256: artifact.sha256,
        });
        const reusableContentMatch = contentMatch && contentMatchBelongsToOperation(contentMatch, event, candidate)
            ? contentMatch
            : undefined;
        if (reusableContentMatch?.state === 'confirmed' &&
            (0, artifactPlacement_1.artifactPlacementMatches)(reusableContentMatch.placement, placement)) {
            return;
        }
        if (reusableContentMatch?.state === 'uploaded_to_storage' && reusableContentMatch.artifactId) {
            await this.confirmUploaded({ ...reusableContentMatch, artifactId: reusableContentMatch.artifactId }, signal);
            if ((0, artifactPlacement_1.artifactPlacementMatches)(reusableContentMatch.placement, placement))
                return;
        }
        const sourceArtifactId = reusableContentMatch?.sourceArtifactId ||
            (0, artifactPolicy_1.createSourceArtifactId)(event.localConversationId, candidate.operationId, artifact.relativePath, artifact.sha256);
        const existing = await this.deps.receipts.get({
            accountScope: event.accountScope,
            sourceArtifactId,
        });
        if (existing?.state === 'confirmed' &&
            (0, artifactPlacement_1.artifactPlacementMatches)(existing.placement, placement)) {
            return;
        }
        if (existing?.state === 'uploaded_to_storage' && existing.artifactId) {
            await this.confirmUploaded({ ...existing, artifactId: existing.artifactId }, signal);
            if ((0, artifactPlacement_1.artifactPlacementMatches)(existing.placement, placement))
                return;
        }
        const baseReceipt = {
            accountScope: event.accountScope,
            sourceArtifactId,
            conversationId: event.conversationId,
            localConversationId: event.localConversationId,
            executionId: event.executionId,
            operationId: candidate.operationId,
            relativePath: artifact.relativePath,
            name: artifact.name,
            mimeType: artifact.mimeType,
            sizeBytes: artifact.sizeBytes,
            sha256: artifact.sha256,
            placement,
        };
        await this.deps.receipts.save({ ...baseReceipt, state: 'discovered' });
        const registered = await this.runArtifactApiRequest(event.accountScope, event.executionId, signal, () => this.deps.api.createConversationArtifact(event.conversationId, {
            source_artifact_id: sourceArtifactId,
            name: artifact.name,
            relative_path: artifact.relativePath,
            mime_type: artifact.mimeType,
            size_bytes: artifact.sizeBytes,
            hash: `sha256:${artifact.sha256}`,
            ...(0, artifactPlacement_1.artifactPlacementRequest)(placement),
        }, { signal }));
        const artifactId = readString(registered.artifact?.artifact_id);
        if (!artifactId)
            throw new Error('ARTIFACT_ID_MISSING');
        if (registered.artifact?.status === 'uploaded') {
            await this.deps.receipts.save({
                ...baseReceipt,
                artifactId,
                state: 'confirmed',
            });
            return;
        }
        const uploadUrl = readString(registered.upload?.url);
        if (!uploadUrl || (registered.upload?.method || 'PUT').toUpperCase() !== 'PUT') {
            throw new Error('ARTIFACT_UPLOAD_URL_MISSING');
        }
        await this.deps.receipts.save({
            ...baseReceipt,
            artifactId,
            state: 'registered',
        });
        try {
            await this.deps.receipts.save({
                ...baseReceipt,
                artifactId,
                state: 'uploading',
            });
            await (0, artifactUploadClient_1.uploadArtifactFile)(uploadUrl, artifact, {
                fetchImpl: this.deps.fetchImpl,
                resolveHost: this.deps.resolveHost,
                signal,
            });
            const after = await promises_1.default.stat(artifact.absolutePath);
            if (after.size !== artifact.sizeBytes || after.mtimeMs !== artifact.mtimeMs) {
                throw new Error('ARTIFACT_CHANGED_DURING_UPLOAD');
            }
        }
        catch (error) {
            const errorCode = safeErrorCode(error);
            await this.deps.receipts.save({
                ...baseReceipt,
                artifactId,
                state: 'failed',
                errorCode,
            });
            try {
                await this.runArtifactApiRequest(event.accountScope, event.executionId, signal, () => this.deps.api.updateArtifactStatus(artifactId, {
                    status: 'failed',
                    upload_error: safeUploadError(errorCode),
                }, { signal }));
            }
            catch (statusError) {
                if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(statusError))
                    throw statusError;
            }
            throw error;
        }
        const uploadedReceipt = await this.deps.receipts.save({
            ...baseReceipt,
            artifactId,
            state: 'uploaded_to_storage',
        });
        await this.confirmUploaded({ ...uploadedReceipt, artifactId }, signal);
    }
    async reportMissing(event, candidate, signal) {
        const placement = candidate.placement ||
            (0, artifactPlacement_1.resolveArtifactPlacement)(candidate.relativePath, candidate.operationId, []);
        const sourceArtifactId = (0, artifactPolicy_1.createSourceArtifactId)(event.localConversationId, candidate.operationId, candidate.relativePath, 'missing');
        const name = candidate.relativePath.split('/').at(-1) || 'missing-artifact';
        const registered = await this.runArtifactApiRequest(event.accountScope, event.executionId, signal, () => this.deps.api.createConversationArtifact(event.conversationId, {
            source_artifact_id: sourceArtifactId,
            name,
            relative_path: candidate.relativePath,
            ...(0, artifactPlacement_1.artifactPlacementRequest)(placement),
        }, { signal }));
        const artifactId = readString(registered.artifact?.artifact_id);
        if (!artifactId)
            throw new Error('ARTIFACT_ID_MISSING');
        await this.runArtifactApiRequest(event.accountScope, event.executionId, signal, () => this.deps.api.updateArtifactStatus(artifactId, {
            status: 'missing_on_desktop',
            upload_error: 'local artifact file missing',
        }, { signal }));
        await this.deps.receipts.save({
            accountScope: event.accountScope,
            sourceArtifactId,
            conversationId: event.conversationId,
            localConversationId: event.localConversationId,
            executionId: event.executionId,
            operationId: candidate.operationId,
            relativePath: candidate.relativePath,
            name,
            placement,
            artifactId,
            state: 'missing_on_desktop',
        });
    }
    async confirmUploaded(receipt, signal) {
        await this.runArtifactApiRequest(receipt.accountScope, receipt.executionId, signal, () => this.deps.api.markArtifactUploaded(receipt.artifactId, {
            uploaded_at: this.now(),
        }, { signal }));
        await this.deps.receipts.save({
            ...receipt,
            state: 'confirmed',
            errorCode: undefined,
        });
    }
    reserveExecutionBytes(event, artifact) {
        const key = executionKey(event.accountScope, event.executionId);
        const artifactKey = `${artifact.relativePath}\u0000${artifact.sha256}`;
        const observed = this.executionArtifacts.get(key) || new Set();
        if (observed.has(artifactKey))
            return;
        const total = (this.executionBytes.get(key) || 0) + artifact.sizeBytes;
        if (total > artifactPolicy_1.MAX_EXECUTION_ARTIFACT_BYTES) {
            throw new Error('ARTIFACT_EXECUTION_TOTAL_TOO_LARGE');
        }
        observed.add(artifactKey);
        this.executionArtifacts.set(key, observed);
        this.executionBytes.set(key, total);
    }
    enqueue(accountScope, executionId, terminal, operation) {
        const key = executionKey(accountScope, executionId);
        const previous = this.queues.get(key) || Promise.resolve();
        const current = previous.then(operation, operation);
        this.queues.set(key, current);
        return current.finally(() => {
            if (this.queues.get(key) === current) {
                this.queues.delete(key);
                if (terminal) {
                    this.executionBytes.delete(key);
                    this.executionArtifacts.delete(key);
                }
            }
        });
    }
    async withUploadSlot(operation) {
        if (this.activeUploads >= 2) {
            await new Promise(resolve => this.uploadWaiters.push(resolve));
        }
        this.activeUploads += 1;
        try {
            return await operation();
        }
        finally {
            this.activeUploads -= 1;
            this.uploadWaiters.shift()?.();
        }
    }
    runArtifactApiRequest(accountScope, executionId, signal, request, forceHistoryLimit = false) {
        if (!this.deps.historyRequestLimiter ||
            (!forceHistoryLimit && !executionId?.startsWith('history:'))) {
            return request();
        }
        return this.deps.historyRequestLimiter.run(accountScope, signal, request);
    }
    reportFailure(error, conversationId) {
        this.deps.onDiagnostic?.({
            kind: 'artifact_sync_failed',
            errorCode: safeErrorCode(error),
            conversationId,
        });
    }
    now() {
        return (this.deps.now?.() || new Date()).toISOString();
    }
}
exports.DesktopArtifactSyncCoordinator = DesktopArtifactSyncCoordinator;
function contentMatchBelongsToOperation(receipt, event, candidate) {
    if (receipt.executionId === event.executionId)
        return true;
    if (receipt.operationId === candidate.operationId)
        return true;
    return receipt.placement?.metadata.operation_id === candidate.operationId;
}
function safeErrorCode(error) {
    return error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)
        ? error.message
        : 'ARTIFACT_SYNC_FAILED';
}
function safeUploadError(errorCode) {
    return errorCode.toLowerCase().replace(/_/g, ' ').slice(0, 160);
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function throwIfAborted(signal) {
    if (signal?.aborted)
        throw new DOMException('The operation was aborted', 'AbortError');
}
function executionKey(accountScope, executionId) {
    return `${accountScope}\u0000${executionId}`;
}
//# sourceMappingURL=desktopArtifactSyncCoordinator.js.map