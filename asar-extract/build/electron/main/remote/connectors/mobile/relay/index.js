"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.desktopMobileRelay = void 0;
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const ws_1 = __importDefault(require("ws"));
const mobileRelayLog_1 = require("./mobileRelayLog");
const pendingCommandPoller_1 = require("./pendingCommandPoller");
const relayLifecycle_1 = require("./relayLifecycle");
const boxAgentManager_1 = require("../../../../agent/boxAgentManager");
const localChatMutationEvents_1 = require("../../../../conversation/localChatMutationEvents");
const scheduleAuth_1 = require("../../../../schedules/scheduleAuth");
const security_1 = require("../../../security");
const artifactReceiptStore_1 = require("../artifacts/artifactReceiptStore");
const desktopArtifactSyncCoordinator_1 = require("../artifacts/desktopArtifactSyncCoordinator");
const attachmentReceiptStore_1 = require("../attachments/attachmentReceiptStore");
const mobileAttachmentMaterializer_1 = require("../attachments/mobileAttachmentMaterializer");
const commandReceiptStore_1 = require("../command/commandReceiptStore");
const conversationDispatcher_1 = require("../command/conversationDispatcher");
const relayAckOutbox_1 = require("../command/relayAckOutbox");
const relayCommandProcessor_1 = require("../command/relayCommandProcessor");
const device_1 = require("../device");
const desktopTrustedDeviceApi_1 = require("../device/desktopTrustedDeviceApi");
const mobileRelayDiagnostics_1 = require("../diagnostics/mobileRelayDiagnostics");
const conversationMappingStore_1 = require("../mapping/conversationMappingStore");
const relayEventOutbox_1 = require("../outbox/relayEventOutbox");
const runtimeEventNormalizer_1 = require("../outbox/runtimeEventNormalizer");
const mobileSyncAuthorizationStore_1 = require("../pairing/mobileSyncAuthorizationStore");
const mobileRelayRetention_1 = require("../persistence/mobileRelayRetention");
const desktopRuntimeBridge_1 = require("../runtime/desktopRuntimeBridge");
const localConversationFactory_1 = require("../runtime/localConversationFactory");
const localConversationHistory_1 = require("../runtime/localConversationHistory");
const localConversationWorkspace_1 = require("../runtime/localConversationWorkspace");
const mobileRelayModelBinding_1 = require("../runtime/mobileRelayModelBinding");
const conversationSyncCoordinator_1 = require("../sync/conversationSyncCoordinator");
const historyRequestLimiter_1 = require("../sync/historyRequestLimiter");
const localConversationReader_1 = require("../sync/localConversationReader");
const syncCheckpointStore_1 = require("../sync/syncCheckpointStore");
const desktopRelayClient_1 = require("../transport/desktopRelayClient");
const httpsDesktopRelayApi_1 = require("../transport/httpsDesktopRelayApi");
const sdkDesktopRelayClient_1 = require("../transport/sdkDesktopRelayClient");
const transportLog = (0, mobileRelayLog_1.createMobileRelayLogger)('3.transport');
const commandLog = (0, mobileRelayLog_1.createMobileRelayLogger)('4.command-runtime');
const historyLog = (0, mobileRelayLog_1.createMobileRelayLogger)('6.history-sync');
const artifactLog = (0, mobileRelayLog_1.createMobileRelayLogger)('8.artifact-sync');
let currentAccountScope;
let runtimePreparation;
const relayClient = new sdkDesktopRelayClient_1.SdkDesktopRelayClient({
    baseURL: new URL((0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)()).origin,
    getIdentity: device_1.getDesktopDeviceIdentity,
    getAccessToken: scheduleAuth_1.getDesktopAccessToken,
    WebSocketImpl: ws_1.default,
    onDiagnostic: event => {
        transportLog.warn('wss_diagnostic', { status: 'error', errorCode: event.kind });
    },
});
const relayHttpsApi = new httpsDesktopRelayApi_1.HttpsDesktopRelayApi({
    baseURL: new URL((0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)()).origin,
    getIdentity: device_1.getDesktopDeviceIdentity,
    getAccessToken: scheduleAuth_1.getDesktopAccessToken,
    onDiagnostic: event => {
        transportLog.warn('https_diagnostic', {
            status: 'error',
            errorCode: event.code || event.operation,
        });
    },
});
const relayDataDir = node_path_1.default.join(electron_1.app.getPath('userData'), 'mobile-relay');
const syncAuthorization = new mobileSyncAuthorizationStore_1.MobileSyncAuthorizationStore(node_path_1.default.join(relayDataDir, 'sync-authorization.json'));
const receipts = new commandReceiptStore_1.CommandReceiptStore(node_path_1.default.join(relayDataDir, 'command-receipts.json'));
const mappings = new conversationMappingStore_1.ConversationMappingStore(node_path_1.default.join(relayDataDir, 'conversation-mappings.json'));
const syncCheckpoints = new syncCheckpointStore_1.SyncCheckpointStore(node_path_1.default.join(relayDataDir, 'sync-checkpoints.json'));
const attachmentReceipts = new attachmentReceiptStore_1.AttachmentReceiptStore(node_path_1.default.join(relayDataDir, 'attachment-receipts.json'));
const artifactReceipts = new artifactReceiptStore_1.ArtifactReceiptStore(node_path_1.default.join(relayDataDir, 'artifact-receipts.json'));
const isCurrentAccountScope = (accountScope) => accountScope === currentAccountScope;
const ackOutbox = new relayAckOutbox_1.RelayAckOutbox(node_path_1.default.join(relayDataDir, 'ack-outbox.json'), relayClient, undefined, isCurrentAccountScope);
const eventOutbox = new relayEventOutbox_1.RelayEventOutbox(node_path_1.default.join(relayDataDir, 'event-outbox.json'), relayClient, undefined, isCurrentAccountScope, event => {
    commandLog.warn(event.kind, {
        status: 'error',
        errorCode: event.errorCode,
        conversationId: event.conversationId,
    });
});
const history = new localConversationHistory_1.LocalConversationHistory();
const modelBindingResolver = new mobileRelayModelBinding_1.MobileRelayModelBindingResolver({
    baseURL: (0, mobileRelayModelBinding_1.resolveDesktopModelCatalogApiOrigin)() || new URL((0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)()).origin,
    getAccessToken: scheduleAuth_1.getDesktopAccessToken,
    onDiagnostic: event => {
        commandLog.warn(event.kind, {
            status: 'error',
            errorCode: 'MODEL_CATALOG_UNAVAILABLE',
            causeCode: event.message,
        });
    },
});
const runtimeBridge = new desktopRuntimeBridge_1.DesktopRuntimeBridge(boxAgentManager_1.boxAgentManager, {
    prepareRuntime: sessionId => {
        if (!runtimePreparation)
            throw new Error('MOBILE_RUNTIME_PREPARATION_UNAVAILABLE');
        return runtimePreparation(sessionId);
    },
    getOwnerWebContentsId: resolveOwnerWebContentsId,
    getCurrentWorkspaceDir: resolveCurrentWorkspaceDir,
    getConversationWorkspace: localConversationWorkspace_1.getLocalConversationWorkspace,
    resolveModelBinding: input => modelBindingResolver.resolve(input),
});
const historyRequestLimiter = new historyRequestLimiter_1.HistoryRequestLimiter({
    backoffMs: 5_000,
    onRateLimited: scheduleHistoryRateLimitRetry,
});
const artifactSync = new desktopArtifactSyncCoordinator_1.DesktopArtifactSyncCoordinator({
    api: relayClient,
    receipts: artifactReceipts,
    canUploadAccount: isCurrentAccountScope,
    historyRequestLimiter,
    onTerminalError: handleHistorySyncFailure,
    onDiagnostic: event => {
        artifactLog.warn(event.kind, {
            status: 'error',
            errorCode: event.errorCode,
            conversationId: event.conversationId,
        });
    },
});
const localConversationReader = new localConversationReader_1.LocalConversationReader();
const historySync = new conversationSyncCoordinator_1.ConversationSyncCoordinator({
    reader: localConversationReader,
    relayClient,
    httpsApi: relayHttpsApi,
    checkpoints: syncCheckpoints,
    mappings,
    artifactReceipts,
    artifactSync,
    requestLimiter: historyRequestLimiter,
    shouldSyncConversation: (_accountScope, localConversationId) => !runtimeBridge.getConversationState(localConversationId).busy,
    pendingCommandAckLocalConversationIds: accountScope => ackOutbox.pendingLocalConversationIds(accountScope),
});
const retention = new mobileRelayRetention_1.MobileRelayRetention({
    mappings,
    checkpoints: syncCheckpoints,
    commands: receipts,
    acks: ackOutbox,
    events: eventOutbox,
    attachments: attachmentReceipts,
    artifacts: artifactReceipts,
});
const runtimeEvents = new runtimeEventNormalizer_1.RuntimeEventForwarder(eventOutbox, {
    canUploadAccount: isCurrentAccountScope,
    history,
    artifacts: artifactSync,
    beforeTerminalEvents: prepareCompletedConversationForMobile,
    afterCompletedEvents: syncDeliveredCompletedConversations,
});
runtimeBridge.subscribe(event => runtimeEvents.observe(event));
let historySyncTimer;
let historyRateLimitRetryTimer;
let historyScanTimer;
let historySyncController;
const scheduleHistorySync = (delayMs = 1_500) => {
    if (!currentAccountScope || !historySyncController)
        return;
    if (historySyncTimer)
        clearTimeout(historySyncTimer);
    historySyncTimer = setTimeout(() => {
        historySyncTimer = undefined;
        const accountScope = currentAccountScope;
        const controller = historySyncController;
        if (accountScope && controller) {
            void historySync
                .syncAll(accountScope, controller.signal)
                .catch(error => handleHistorySyncFailure(error));
        }
    }, delayMs);
};
function scheduleHistoryRateLimitRetry(accountScope, retryAfterMs) {
    if (accountScope !== currentAccountScope || !historySyncController)
        return;
    if (historyRateLimitRetryTimer)
        clearTimeout(historyRateLimitRetryTimer);
    const controller = historySyncController;
    historyRateLimitRetryTimer = setTimeout(() => {
        historyRateLimitRetryTimer = undefined;
        if (accountScope === currentAccountScope &&
            controller === historySyncController &&
            !controller.signal.aborted) {
            scheduleHistorySync(0);
        }
    }, retryAfterMs);
}
function scheduleInitialHistorySync(delayMs = 2_000) {
    if (!currentAccountScope || !historySyncController)
        return;
    const schedule = (0, historyRequestLimiter_1.resolveHistoryRequestSchedule)(historyRequestLimiter, currentAccountScope, delayMs);
    if (schedule.kind === 'rate_limit_retry') {
        scheduleHistoryRateLimitRetry(currentAccountScope, schedule.delayMs);
        return;
    }
    scheduleHistorySync(schedule.delayMs);
}
const stopHistorySyncScheduling = () => {
    if (historySyncTimer)
        clearTimeout(historySyncTimer);
    historySyncTimer = undefined;
    if (historyRateLimitRetryTimer)
        clearTimeout(historyRateLimitRetryTimer);
    historyRateLimitRetryTimer = undefined;
    if (historyScanTimer)
        clearInterval(historyScanTimer);
    historyScanTimer = undefined;
    historySyncController?.abort();
    historySyncController = undefined;
};
const startHistorySyncScheduling = () => {
    if (!currentAccountScope || historySyncController)
        return;
    historySyncController = new AbortController();
    historyScanTimer = setInterval(() => scheduleHistorySync(0), 5 * 60_000);
    scheduleInitialHistorySync();
};
(0, localChatMutationEvents_1.subscribeLocalChatMutations)(() => scheduleHistorySync(500));
boxAgentManager_1.boxAgentManager.subscribeEvents(event => {
    if (event.kind === 'done' || event.kind === 'error') {
        void runtimeEvents
            .waitForIdle()
            .then(() => scheduleHistorySync())
            .catch(error => handleHistorySyncFailure(error));
    }
});
const commandProcessor = new relayCommandProcessor_1.RelayCommandProcessor({
    accountScope: () => currentAccountScope,
    receipts,
    mappings,
    dispatcher: new conversationDispatcher_1.ConversationDispatcher(3),
    factory: new localConversationFactory_1.LocalConversationFactory(),
    runtime: runtimeBridge,
    runtimeEvents,
    ackOutbox,
    eventOutbox,
    history,
    attachments: new mobileAttachmentMaterializer_1.MobileAttachmentMaterializer(relayHttpsApi, {
        receipts: attachmentReceipts,
    }),
    onEmptySessionReady: async ({ accountScope, localConversationId }) => {
        const synced = await historySync.syncCompletedConversation(accountScope, localConversationId, historySyncController?.signal);
        if (!synced)
            scheduleHistorySync(250);
    },
    onEmptySessionReadyError: handleHistorySyncFailure,
});
const lifecycle = new relayLifecycle_1.RelayLifecycle({
    createClient: () => relayClient,
    accountScopeForSession: sessionId => (0, security_1.stableDigest)(`mobile-relay:${sessionId}`, 32),
    createPoller: (client, sink, onTerminalError) => new pendingCommandPoller_1.PendingCommandPoller({
        client,
        sink,
        onTerminalError,
        onDiagnostic: event => {
            transportLog.warn('http_recovery_diagnostic', {
                status: 'error',
                errorCode: event.kind,
                phase: event.phase,
                causeCode: event.causeCode,
                source: 'http_recovery',
            });
        },
        recoverySteps: [
            {
                phase: 'flush_ack_outbox',
                run: async (signal) => {
                    const accountScope = currentAccountScope;
                    if (!accountScope)
                        return;
                    await ackOutbox.flush(accountScope, signal);
                },
            },
            {
                phase: 'flush_event_outbox',
                run: async (signal) => {
                    const accountScope = currentAccountScope;
                    if (!accountScope)
                        return;
                    await flushEventOutboxAndCompletedStates(accountScope, signal);
                },
            },
        ],
    }),
    commandSink: commandProcessor.handle,
    recovery: {
        async syncLocalState(signal) {
            const accountScope = currentAccountScope;
            if (!accountScope)
                return;
            await artifactSync.recoverUploaded(accountScope, signal);
            scheduleInitialHistorySync();
            await retention.run(accountScope, signal).catch(error => reportRetentionFailure(error));
        },
        async flushEventOutbox(signal) {
            const accountScope = currentAccountScope;
            if (!accountScope)
                return;
            await ignoreNonTerminalRecoveryError(() => ackOutbox.flush(accountScope, signal));
            await ignoreNonTerminalRecoveryError(() => flushEventOutboxAndCompletedStates(accountScope, signal));
        },
    },
    onStateChange: state => {
        const details = {
            status: state.status,
            attempt: state.status === 'reconnecting' ? state.attempt : undefined,
            errorCode: state.status === 'error' ? state.kind : undefined,
        };
        if (state.status === 'authentication_required' ||
            state.status === 'offline' ||
            state.status === 'error') {
            transportLog.warn('connection_state_changed', details);
        }
    },
    onConnectionTerminated: handleRelayConnectionTerminated,
});
device_1.desktopTrustedDevice.subscribe(state => lifecycle.trustedStateChanged(state));
lifecycle.trustedStateChanged(device_1.desktopTrustedDevice.getState());
const diagnostics = new mobileRelayDiagnostics_1.MobileRelayDiagnostics({
    getAccountScope: () => currentAccountScope,
    getTrustedState: () => device_1.desktopTrustedDevice.getState(),
    getRelayState: () => lifecycle.getState(),
    isHistorySyncRunning: () => Boolean(historySyncController),
    getAttachmentTransferCount: accountScope => commandProcessor.getPendingAttachmentCount(accountScope),
    getArtifactTransferCount: accountScope => artifactSync.getActiveTransferCount(accountScope),
    listCommands: accountScope => receipts.listRecoverable(accountScope),
    listAcks: accountScope => ackOutbox.list(accountScope),
    listEvents: accountScope => eventOutbox.list(accountScope),
    listArtifacts: accountScope => artifactReceipts.listRecoverable(accountScope),
    appVersion: electron_1.app.getVersion(),
    platform: process.platform,
});
let pendingTrustedContext;
let authorizedSessionId;
let authorizationGeneration = 0;
const linkTerminationListeners = new Set();
async function clearRelayPairingAuthorization() {
    authorizationGeneration += 1;
    authorizedSessionId = undefined;
    activateRelayContext(undefined);
    try {
        await syncAuthorization.clear();
    }
    catch (error) {
        transportLog.warn('sync_authorization_clear_failed', {
            status: 'error',
            errorCode: authorizationErrorCode(error),
        });
        throw error;
    }
}
async function handleRelayConnectionTerminated() {
    authorizationGeneration += 1;
    authorizedSessionId = undefined;
    if (currentAccountScope)
        commandProcessor.cancelPendingAttachments(currentAccountScope);
    if (currentAccountScope)
        artifactSync.cancel(currentAccountScope);
    stopHistorySyncScheduling();
    currentAccountScope = undefined;
    try {
        await syncAuthorization.clear();
    }
    catch (error) {
        // Relay is already stopped in memory; persistence will be retried by explicit unlink/relink.
        transportLog.warn('sync_authorization_clear_failed', {
            status: 'error',
            errorCode: authorizationErrorCode(error),
        });
    }
    for (const listener of linkTerminationListeners) {
        try {
            listener();
        }
        catch {
            // One consumer must not prevent the remaining link-revocation observers.
        }
    }
}
function activateRelayContext(context) {
    const nextAccountScope = context?.sessionId && context.trusted && !context.needsBind
        ? (0, security_1.stableDigest)(`mobile-relay:${context.sessionId}`, 32)
        : undefined;
    if (currentAccountScope !== nextAccountScope) {
        if (currentAccountScope)
            commandProcessor.cancelPendingAttachments(currentAccountScope);
        if (currentAccountScope)
            artifactSync.cancel(currentAccountScope);
        stopHistorySyncScheduling();
        currentAccountScope = nextAccountScope;
        startHistorySyncScheduling();
    }
    lifecycle.updateContext(context);
}
async function restorePairingAuthorization(context, generation, verifiedLink) {
    try {
        const authorized = await syncAuthorization.restore(context.sessionId, {
            verifiedLink,
            isCurrent: () => generation === authorizationGeneration,
        });
        if (generation !== authorizationGeneration)
            return;
        if (!authorized)
            return;
        authorizedSessionId = context.sessionId;
        activateRelayContext(context);
    }
    catch (error) {
        if (generation !== authorizationGeneration)
            return;
        transportLog.warn('sync_authorization_read_failed', {
            status: 'error',
            errorCode: authorizationErrorCode(error),
        });
    }
}
function authorizationErrorCode(error) {
    return error instanceof Error
        ? error.message.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 80)
        : 'UNKNOWN';
}
exports.desktopMobileRelay = {
    registerRuntimePreparation(prepare) {
        runtimePreparation = prepare;
        return () => {
            if (runtimePreparation === prepare)
                runtimePreparation = undefined;
        };
    },
    prepareContext(context) {
        pendingTrustedContext = { ...context };
        authorizationGeneration += 1;
        activateRelayContext(undefined);
    },
    updateContext(context, options = {}) {
        pendingTrustedContext = context ? { ...context } : undefined;
        const generation = ++authorizationGeneration;
        if (context?.sessionId &&
            context.trusted &&
            !context.needsBind &&
            authorizedSessionId === context.sessionId) {
            activateRelayContext(context);
            return;
        }
        activateRelayContext(undefined);
        if (context?.sessionId && context.trusted && !context.needsBind) {
            void restorePairingAuthorization(context, generation, options.verifiedLink === true);
        }
    },
    async authorizePairing(sessionId) {
        try {
            await syncAuthorization.authorize(sessionId);
        }
        catch (error) {
            transportLog.warn('sync_authorization_write_failed', {
                status: 'error',
                errorCode: authorizationErrorCode(error),
            });
            throw error;
        }
        authorizedSessionId = sessionId;
        lifecycle.mobileLinkConfirmed();
        const context = pendingTrustedContext;
        if (context?.sessionId === sessionId && context.trusted && !context.needsBind) {
            authorizationGeneration += 1;
            activateRelayContext(context);
        }
    },
    async clearPairingAuthorization() {
        await clearRelayPairingAuthorization();
    },
    subscribeLinkTermination(listener) {
        linkTerminationListeners.add(listener);
        return () => linkTerminationListeners.delete(listener);
    },
    setActivity(mode) {
        lifecycle.setActivity(mode);
    },
    suspend() {
        commandProcessor.cancelPendingAttachments(currentAccountScope);
        artifactSync.cancel(currentAccountScope);
        stopHistorySyncScheduling();
        lifecycle.suspend();
    },
    resume() {
        startHistorySyncScheduling();
        lifecycle.resume();
        scheduleInitialHistorySync();
    },
    stop() {
        authorizationGeneration += 1;
        pendingTrustedContext = undefined;
        commandProcessor.cancelPendingAttachments(currentAccountScope);
        artifactSync.cancel(currentAccountScope);
        stopHistorySyncScheduling();
        currentAccountScope = undefined;
        lifecycle.stop();
    },
    getState() {
        return lifecycle.getState();
    },
    getDiagnosticSnapshot() {
        return diagnostics.getSnapshot();
    },
};
async function prepareCompletedConversationForMobile(event) {
    await syncTerminalArtifactPlacement(event);
    if (!isCurrentAccountScope(event.accountScope))
        return;
    try {
        await historySync.syncCompletedConversation(event.accountScope, event.localConversationId, historySyncController?.signal);
    }
    catch (error) {
        if (!isAbortError(error))
            await handleHistorySyncFailure(error);
    }
}
async function syncDeliveredCompletedConversations(accountScope, signal) {
    if (!isCurrentAccountScope(accountScope))
        return;
    const completions = await eventOutbox.listDeliveredCompletionStates(accountScope);
    for (const completion of completions) {
        if (signal?.aborted || !isCurrentAccountScope(accountScope))
            return;
        if (!completion.localConversationId)
            continue;
        try {
            const synced = await historySync.syncCompletedConversation(accountScope, completion.localConversationId, signal);
            if (!synced)
                continue;
            if (signal?.aborted || !isCurrentAccountScope(accountScope))
                return;
            await eventOutbox.markCompletionStateSynced(accountScope, completion.clientEventId);
        }
        catch (error) {
            if (isAbortError(error))
                return;
            await handleHistorySyncFailure(error);
        }
    }
}
async function flushEventOutboxAndCompletedStates(accountScope, signal) {
    let flushError;
    try {
        await eventOutbox.flush(accountScope, signal);
    }
    catch (error) {
        flushError = error;
    }
    await syncDeliveredCompletedConversations(accountScope, signal);
    if (flushError)
        throw flushError;
}
async function handleHistorySyncFailure(error) {
    if (isAbortError(error))
        return;
    historyLog.warn('history_sync_failed', {
        status: 'error',
        errorCode: error instanceof Error
            ? error.message.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 80)
            : 'UNKNOWN',
    });
    if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error))
        await handleRelayConnectionTerminated();
}
async function syncTerminalArtifactPlacement(event) {
    if (!isCurrentAccountScope(event.accountScope))
        return;
    if (event.event.kind !== 'done' || !event.event.changeSet?.operationId)
        return;
    try {
        const conversation = await localConversationReader.findById(event.localConversationId);
        if (!conversation)
            return;
        await artifactSync.syncHistoricalConversation({
            accountScope: event.accountScope,
            conversationId: event.conversationId,
            localConversationId: event.localConversationId,
            artifactAnchors: conversation.artifactAnchors,
            operationId: event.event.changeSet.operationId,
        });
    }
    catch (error) {
        if (isAbortError(error))
            return;
        artifactLog.warn('terminal_placement_sync_failed', {
            status: 'error',
            errorCode: error instanceof Error
                ? error.message.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 80)
                : 'UNKNOWN',
            conversationId: event.conversationId,
            localConversationId: event.localConversationId,
            executionId: event.executionId,
        });
    }
}
function reportRetentionFailure(error) {
    if (isAbortError(error))
        return;
    historyLog.warn('retention_cleanup_failed', {
        status: 'error',
        errorCode: error instanceof Error
            ? error.message.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 80)
            : 'UNKNOWN',
    });
}
function isAbortError(error) {
    return (error !== null && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
}
async function ignoreNonTerminalRecoveryError(operation) {
    try {
        await operation();
    }
    catch (error) {
        if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error))
            throw error;
    }
}
function resolveOwnerWebContentsId() {
    const candidates = electron_1.webContents
        .getAllWebContents()
        .filter(contents => !contents.isDestroyed() && contents.getType() === 'window');
    const preferred = candidates.find(contents => {
        const url = contents.getURL();
        return !url.includes('/electron/quick-bar') && !url.includes('/electron/desktop-pet');
    });
    return preferred?.id || candidates[0]?.id;
}
function resolveCurrentWorkspaceDir() {
    const ownerWebContentsId = resolveOwnerWebContentsId();
    const owner = ownerWebContentsId ? electron_1.webContents.fromId(ownerWebContentsId) : undefined;
    if (!owner || owner.isDestroyed())
        return undefined;
    const match = /\/chat\/([^/?#]+)/.exec(owner.getURL());
    if (!match)
        return undefined;
    const sessionId = decodeURIComponent(match[1]);
    const state = boxAgentManager_1.boxAgentManager.getConversationState(sessionId);
    return state.selectedWorkspaceDir || state.workspaceDir;
}
//# sourceMappingURL=index.js.map