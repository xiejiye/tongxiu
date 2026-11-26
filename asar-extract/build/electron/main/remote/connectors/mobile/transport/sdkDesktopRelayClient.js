"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SdkDesktopRelayClient = void 0;
exports.loadRelaySdk = loadRelaySdk;
const node_crypto_1 = require("node:crypto");
const desktopRelayClient_1 = require("./desktopRelayClient");
const desktopRelayTypes_1 = require("./desktopRelayTypes");
const RELAY_SDK_PACKAGE = '@sensecode/desktop-conversation-relay-sdk';
const nativeDynamicImport = new Function('specifier', 'return import(specifier)');
function loadRelaySdk() {
    return nativeDynamicImport(RELAY_SDK_PACKAGE);
}
class SdkDesktopRelayClient {
    options;
    state = { status: 'stopped' };
    sdkClientPromise;
    subscription;
    subscriptionStart;
    connectPromise;
    rejectPendingRegistration;
    generation = 0;
    reconnectAttempt = 0;
    constructor(options) {
        this.options = options;
    }
    connect(options) {
        if (this.connectPromise)
            return this.connectPromise;
        const generation = ++this.generation;
        this.reconnectAttempt = 0;
        this.publishState({ status: 'connecting' }, options.onConnectionStateChange);
        this.connectPromise = this.startConnection(generation, options).catch(error => {
            if (generation === this.generation)
                this.connectPromise = undefined;
            throw error;
        });
        return this.connectPromise;
    }
    async disconnect() {
        const hadActiveConnection = Boolean(this.connectPromise || this.subscription);
        if (!hadActiveConnection && this.state.status === 'stopped')
            return;
        this.generation += 1;
        const subscription = this.subscription;
        const subscriptionStart = this.subscriptionStart;
        this.subscription = undefined;
        this.subscriptionStart = undefined;
        this.connectPromise = undefined;
        const rejectRegistration = this.rejectPendingRegistration;
        this.rejectPendingRegistration = undefined;
        rejectRegistration?.(new Error('relay connection stopped'));
        subscription?.close();
        await subscriptionStart?.catch(() => undefined);
        this.state = { status: 'stopped' };
    }
    async listPendingCommands(options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        let response;
        try {
            response = await client.listPendingCommands(options.limit ?? 100, {
                requestID: `desktop-recovery-${(0, node_crypto_1.randomUUID)()}`,
            });
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'PENDING_COMMAND_LIST');
        }
        throwIfAborted(options.signal);
        const responseRecord = isRecord(response) ? response : {};
        const payload = isRecord(responseRecord.data) ? responseRecord.data : responseRecord;
        const commands = Array.isArray(payload.commands) ? payload.commands : [];
        return commands.flatMap(command => {
            const normalized = (0, desktopRelayTypes_1.normalizeRelayCommand)(command);
            if (normalized)
                return [normalized];
            this.diagnostic('invalid_command', 'ignored malformed pending relay command');
            return [];
        });
    }
    async ackCommand(commandId, ack, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        try {
            await client.ackCommand(commandId, {
                status: ack.status,
                ...(ack.ackPayload ? { ack_payload: { ...ack.ackPayload } } : {}),
                ...(ack.desktopLocalConversationId
                    ? { desktop_local_conversation_id: ack.desktopLocalConversationId }
                    : {}),
                ...(ack.errorCode ? { error_code: ack.errorCode } : {}),
                ...(ack.errorMessage ? { error_message: ack.errorMessage } : {}),
            }, { requestID: `desktop-ack-${(0, node_crypto_1.randomUUID)()}` });
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'COMMAND_ACK');
        }
        throwIfAborted(options.signal);
    }
    async appendConversationEvent(conversationId, event, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        const request = {
            client_event_id: event.clientEventId,
            type: event.type,
            ...(event.origin ? { origin: event.origin } : {}),
            payload: { ...event.payload },
            ...(event.desktopCreatedAt ? { desktop_created_at: event.desktopCreatedAt } : {}),
        };
        try {
            const responses = await client.appendEvents(conversationId, request, {
                requestID: `desktop-event-${(0, node_crypto_1.randomUUID)()}`,
            });
            throwIfAborted(options.signal);
            return normalizeEventReceipt(responses[0], false);
        }
        catch (error) {
            if (readHttpStatus(error) !== 409) {
                throw toRelayRequestDiagnostic(error, 'EVENT_APPEND');
            }
            return normalizeEventReceipt(error.data, true);
        }
    }
    async syncConversation(request, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        let response;
        try {
            response = await client.syncConversation(request, {
                requestID: `desktop-history-${(0, node_crypto_1.randomUUID)()}`,
            });
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'CONVERSATION_SYNC');
        }
        throwIfAborted(options.signal);
        const conversationId = readConversationId(response);
        if (!conversationId)
            throw new Error('RELAY_SYNC_CONVERSATION_ID_MISSING');
        return { conversationId };
    }
    async markConversationDeleted(request, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        let response;
        try {
            response = await client.markConversationDeleted(request, {
                requestID: `desktop-history-delete-${(0, node_crypto_1.randomUUID)()}`,
            });
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'CONVERSATION_DELETE');
        }
        throwIfAborted(options.signal);
        return { conversationId: readConversationId(response) };
    }
    async uploadSnapshot(conversationId, snapshot, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        try {
            await client.uploadSnapshot(conversationId, snapshot, {
                requestID: `desktop-snapshot-${(0, node_crypto_1.randomUUID)()}`,
            });
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'SNAPSHOT_UPLOAD');
        }
        throwIfAborted(options.signal);
    }
    async createConversationArtifact(conversationId, artifact, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        try {
            const response = await client.createArtifactUpload(conversationId, artifact, {
                requestID: `desktop-artifact-create-${(0, node_crypto_1.randomUUID)()}`,
            });
            throwIfAborted(options.signal);
            return readArtifactUploadResponse(response);
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'ARTIFACT_CREATE');
        }
    }
    async markArtifactUploaded(artifactId, request = {}, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        try {
            const response = await client.markArtifactUploaded(artifactId, request, {
                requestID: `desktop-artifact-uploaded-${(0, node_crypto_1.randomUUID)()}`,
            });
            throwIfAborted(options.signal);
            return readArtifactItem(response);
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'ARTIFACT_UPLOADED');
        }
    }
    async updateArtifactStatus(artifactId, request, options = {}) {
        throwIfAborted(options.signal);
        const client = await this.ensureSdkClient();
        throwIfAborted(options.signal);
        try {
            const response = await client.updateArtifactStatus(artifactId, request, {
                requestID: `desktop-artifact-status-${(0, node_crypto_1.randomUUID)()}`,
            });
            throwIfAborted(options.signal);
            return readArtifactItem(response);
        }
        catch (error) {
            throw toRelayRequestDiagnostic(error, 'ARTIFACT_STATUS');
        }
    }
    getConnectionState() {
        return { ...this.state };
    }
    async startConnection(generation, options) {
        const client = await this.ensureSdkClient();
        if (generation !== this.generation)
            return;
        let initialRegistrationSettled = false;
        let socketRegistered = false;
        let connectionTerminated = false;
        let settleRegistration;
        let rejectRegistration;
        const registration = new Promise((resolve, reject) => {
            settleRegistration = resolve;
            rejectRegistration = reject;
        });
        this.rejectPendingRegistration = rejectRegistration;
        const subscription = client.connectRelay({
            authMode: 'header',
            onOpen: () => {
                if (generation !== this.generation || socketRegistered)
                    return;
                this.publishState({ status: 'connecting' }, options.onConnectionStateChange);
            },
            onRegisterAck: envelope => {
                if (generation !== this.generation || socketRegistered)
                    return;
                if (envelope.status !== 'ok') {
                    subscription.close();
                    const error = new Error('relay registration rejected');
                    this.publishState({ status: 'error', kind: 'registration_rejected', message: error.message }, options.onConnectionStateChange);
                    if (!initialRegistrationSettled) {
                        initialRegistrationSettled = true;
                        this.rejectPendingRegistration = undefined;
                        rejectRegistration(error);
                    }
                    return;
                }
                socketRegistered = true;
                this.reconnectAttempt = 0;
                this.publishState({
                    status: 'connected',
                    serverConnectionId: readOptionalString(envelope.server_connection_id),
                    connectedAt: (this.options.now || (() => new Date()))().toISOString(),
                }, options.onConnectionStateChange);
                if (!initialRegistrationSettled) {
                    initialRegistrationSettled = true;
                    this.rejectPendingRegistration = undefined;
                    settleRegistration();
                }
                options.onRecoveryRequested();
            },
            onCommand: command => {
                if (generation !== this.generation)
                    return;
                const normalized = (0, desktopRelayTypes_1.normalizeRelayCommand)(command);
                if (!normalized) {
                    this.diagnostic('invalid_command', 'ignored malformed WSS relay command');
                    return;
                }
                void Promise.resolve(options.onCommand(normalized, { source: 'wss' })).catch(() => {
                    this.diagnostic('command_sink_failed', 'relay command sink rejected an observed command');
                });
            },
            onConnectionTerminated: () => {
                if (generation !== this.generation || connectionTerminated)
                    return;
                connectionTerminated = true;
                socketRegistered = false;
                const error = new desktopRelayClient_1.DeviceLinkUnavailableError('DEVICE_LINK_REVOKED');
                this.publishState({ status: 'waiting_for_mobile_link' }, options.onConnectionStateChange);
                this.diagnostic('device_link_revoked', 'relay device link was revoked');
                if (!initialRegistrationSettled) {
                    initialRegistrationSettled = true;
                    this.rejectPendingRegistration = undefined;
                    rejectRegistration(error);
                }
                void Promise.resolve(options.onConnectionTerminated()).catch(() => {
                    this.diagnostic('connection_termination_sink_failed', 'relay connection termination sink rejected the event');
                });
            },
            onClose: () => {
                if (generation !== this.generation)
                    return;
                socketRegistered = false;
                if (connectionTerminated)
                    return;
                this.reconnectAttempt += 1;
                this.publishState({ status: 'reconnecting', attempt: this.reconnectAttempt }, options.onConnectionStateChange);
            },
            onError: () => {
                if (generation !== this.generation)
                    return;
                this.diagnostic('transport_error', 'relay WebSocket transport reported an error');
            },
        });
        this.subscription = subscription;
        this.subscriptionStart = Promise.resolve(subscription.start()).then(undefined, error => {
            if (generation === this.generation && !initialRegistrationSettled) {
                initialRegistrationSettled = true;
                this.rejectPendingRegistration = undefined;
                rejectRegistration(toSafeError(error, 'relay transport stopped before registration'));
            }
        });
        await registration;
    }
    ensureSdkClient() {
        this.sdkClientPromise ||= this.createSdkClient();
        return this.sdkClientPromise;
    }
    async createSdkClient() {
        const [sdk, identity] = await Promise.all([
            (this.options.loadSdk || loadRelaySdk)(),
            this.options.getIdentity(),
        ]);
        return sdk.createRelayClient({
            mode: 'desktop',
            baseURL: new URL(this.options.baseURL).origin,
            platform: identity.clientPlatform,
            clientDeviceID: identity.clientDeviceId,
            clientVersion: identity.clientVersion,
            getAccessToken: this.options.getAccessToken,
            WebSocketImpl: this.options.WebSocketImpl,
        });
    }
    publishState(state, listener) {
        this.state = state;
        listener({ ...state });
    }
    diagnostic(kind, message) {
        this.options.onDiagnostic?.({ kind, message });
    }
}
exports.SdkDesktopRelayClient = SdkDesktopRelayClient;
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function readOptionalString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function readConversationId(value) {
    const root = isRecord(value) ? value : {};
    const data = isRecord(root.data) ? root.data : root;
    const conversation = isRecord(data.conversation) ? data.conversation : data;
    return readOptionalString(conversation.conversation_id);
}
function readArtifactUploadResponse(value) {
    const root = isRecord(value) ? value : {};
    const data = isRecord(root.data) ? root.data : root;
    return {
        ...(isRecord(data.artifact) ? { artifact: data.artifact } : {}),
        ...(isRecord(data.upload) ? { upload: data.upload } : {}),
    };
}
function readArtifactItem(value) {
    const root = isRecord(value) ? value : {};
    const data = isRecord(root.data) ? root.data : root;
    return (isRecord(data.artifact) ? data.artifact : data);
}
const RELAY_VALIDATION_FIELDS = [
    'desktop_local_conversation_id',
    'title',
    'summary',
    'last_message_preview',
    'last_active_at',
    'status',
    'execution_state',
    'history_sync_status',
    'visibility',
    'metadata_hash',
    'snapshot_hash',
    'snapshot_version',
    'source_message_count',
    'conversation_id',
    'client_event_id',
    'type',
    'origin',
    'payload',
    'desktop_created_at',
    'delta',
    'content',
    'source_artifact_id',
    'source_turn_id',
    'source_message_id',
    'source_message_index',
    'source_message_type',
    'placement_confidence',
];
function toRelayRequestDiagnostic(error, operation) {
    if (isAbortError(error)) {
        return error instanceof Error
            ? error
            : new DOMException('The operation was aborted', 'AbortError');
    }
    const root = isRecord(error) ? error : {};
    const data = isRecord(root.data) ? root.data : {};
    const status = readDiagnosticScalar(root.status) || 'UNKNOWN';
    const code = [data.code, data.error_code, root.code, root.error_code]
        .map(readDiagnosticScalar)
        .find(Boolean);
    const linkCode = (0, desktopRelayClient_1.readDeviceLinkUnavailableCode)(error);
    const message = readOptionalString(data.message)?.toLowerCase() || '';
    const field = RELAY_VALIDATION_FIELDS.find(candidate => message.includes(candidate));
    const parts = [
        operation,
        `HTTP_${status}`,
        ...(code ? [`CODE_${sanitizeDiagnosticToken(code)}`] : []),
        ...(field ? [`FIELD_${field}`] : []),
    ];
    const diagnostic = parts.join('_');
    if (linkCode)
        return new desktopRelayClient_1.DeviceLinkUnavailableError(linkCode, diagnostic);
    return new Error(diagnostic);
}
function isAbortError(error) {
    return (error !== null && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
}
function readDiagnosticScalar(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
    return readOptionalString(value);
}
function sanitizeDiagnosticToken(value) {
    return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'UNKNOWN';
}
function throwIfAborted(signal) {
    if (signal?.aborted)
        throw new DOMException('The operation was aborted', 'AbortError');
}
function toSafeError(error, fallback) {
    return error instanceof Error ? new Error(error.message) : new Error(fallback);
}
function normalizeEventReceipt(value, duplicate) {
    const root = isRecord(value) ? value : {};
    const data = isRecord(root.data) ? root.data : root;
    const event = isRecord(data.event) ? data.event : data;
    const eventId = readOptionalString(event.event_id);
    const seq = typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : undefined;
    if (!eventId || seq === undefined)
        throw new Error('relay event response is missing event_id/seq');
    return { eventId, seq, duplicate };
}
function readHttpStatus(error) {
    if (!isRecord(error))
        return undefined;
    return typeof error.status === 'number' ? error.status : undefined;
}
//# sourceMappingURL=sdkDesktopRelayClient.js.map