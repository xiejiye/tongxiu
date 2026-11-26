"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelayLifecycle = void 0;
const desktopRelayClient_1 = require("../transport/desktopRelayClient");
class RelayLifecycle {
    deps;
    context;
    trustedState = { status: 'stopped' };
    state = { status: 'stopped' };
    activity = 'active';
    generation = 0;
    suspended = false;
    explicitlyStopped = false;
    linkTerminated = false;
    startingSessionId;
    startingController;
    reconnectTimer;
    active;
    constructor(deps) {
        this.deps = deps;
    }
    updateContext(context) {
        if (context && !this.context)
            this.linkTerminated = false;
        this.context = context ? { ...context } : undefined;
        this.explicitlyStopped = false;
        void this.reconcile();
    }
    mobileLinkConfirmed() {
        this.linkTerminated = false;
    }
    trustedStateChanged(state) {
        this.trustedState = { ...state };
        void this.reconcile();
    }
    setActivity(mode) {
        this.activity = mode;
        this.active?.poller.setMode(mode);
    }
    suspend() {
        if (this.suspended)
            return;
        this.suspended = true;
        void this.reconcile();
    }
    resume() {
        if (!this.suspended || this.explicitlyStopped)
            return;
        this.suspended = false;
        void this.reconcile();
    }
    stop() {
        this.explicitlyStopped = true;
        this.suspended = false;
        void this.stopTransport();
        this.publishState({ status: 'stopped' });
    }
    getState() {
        return { ...this.state };
    }
    async reconcile() {
        const desiredSessionId = this.isTrustedReady() ? this.context?.sessionId : undefined;
        if (!this.explicitlyStopped &&
            !this.suspended &&
            desiredSessionId &&
            (this.active?.sessionId === desiredSessionId || this.startingSessionId === desiredSessionId)) {
            return;
        }
        const generation = ++this.generation;
        this.clearReconnectTimer();
        this.abortStartingGeneration();
        if (this.explicitlyStopped) {
            await this.stopActiveTransport();
            if (generation === this.generation)
                this.publishState({ status: 'stopped' });
            return;
        }
        if (this.suspended) {
            await this.stopActiveTransport();
            if (generation === this.generation)
                this.publishState({ status: 'offline' });
            return;
        }
        if (!this.context) {
            await this.stopActiveTransport();
            if (generation === this.generation)
                this.publishState({ status: 'waiting_for_auth' });
            return;
        }
        if (this.linkTerminated) {
            await this.stopActiveTransport();
            if (generation === this.generation)
                this.publishState({ status: 'waiting_for_mobile_link' });
            return;
        }
        if (!this.isTrustedReady()) {
            await this.stopActiveTransport();
            if (generation === this.generation) {
                this.publishState({ status: 'waiting_for_trusted_device' });
            }
            return;
        }
        const sessionId = this.context.sessionId;
        await this.stopActiveTransport();
        if (generation !== this.generation || !this.isTrustedReady())
            return;
        await this.startSession(sessionId, generation);
    }
    async startSession(sessionId, generation) {
        this.clearReconnectTimer();
        const controller = new AbortController();
        this.startingSessionId = sessionId;
        this.startingController = controller;
        this.publishState({ status: 'recovering' });
        try {
            await this.deps.recovery.syncLocalState(controller.signal);
            if (!this.isCurrentStart(sessionId, generation, controller))
                return;
            await this.deps.recovery.flushEventOutbox(controller.signal);
            if (!this.isCurrentStart(sessionId, generation, controller))
                return;
            const client = this.deps.createClient();
            const accountScope = this.deps.accountScopeForSession?.(sessionId);
            const commandSink = (command, context) => {
                if (!this.isCurrentGeneration(sessionId, generation, controller))
                    return;
                return this.deps.commandSink(command, {
                    ...context,
                    ...(accountScope ? { accountScope } : {}),
                });
            };
            let poller;
            let connectionTerminated = false;
            const onConnectionTerminated = () => {
                connectionTerminated = true;
                return this.handleConnectionTerminated(sessionId, generation, {
                    client,
                    poller,
                    controller,
                });
            };
            poller = this.deps.createPoller(client, commandSink, onConnectionTerminated);
            poller.setMode(this.activity);
            poller.start();
            await poller.pollNow();
            if (!this.isCurrentStart(sessionId, generation, controller)) {
                if (!connectionTerminated) {
                    poller.stop();
                    await client.disconnect();
                }
                return;
            }
            this.active = { sessionId, generation, client, poller, controller };
            this.startingSessionId = undefined;
            this.startingController = undefined;
            this.publishState({ status: 'connecting' });
            void client
                .connect({
                onCommand: commandSink,
                onConnectionStateChange: state => {
                    if (this.active?.generation === generation && generation === this.generation) {
                        if (state.status === 'connected')
                            this.clearReconnectTimer();
                        this.publishState(state);
                    }
                },
                onRecoveryRequested: () => {
                    if (this.active?.generation === generation && generation === this.generation) {
                        this.requestActiveRecovery(sessionId, generation, client, poller, controller);
                    }
                },
                onConnectionTerminated: () => {
                    if (this.active?.generation === generation && generation === this.generation) {
                        void onConnectionTerminated();
                    }
                },
            })
                .catch(error => {
                if (this.active?.generation !== generation || generation !== this.generation)
                    return;
                this.publishState(classifyConnectionError(error));
                this.scheduleReconnect(sessionId, generation);
            });
        }
        catch (error) {
            if (!this.isCurrentStart(sessionId, generation, controller))
                return;
            this.startingSessionId = undefined;
            this.startingController = undefined;
            if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error)) {
                this.linkTerminated = true;
                controller.abort();
                this.publishState({ status: 'waiting_for_mobile_link' });
                await Promise.resolve(this.deps.onConnectionTerminated?.()).catch(() => undefined);
                return;
            }
            this.publishState(classifyConnectionError(error));
        }
    }
    async stopTransport() {
        this.generation += 1;
        this.clearReconnectTimer();
        this.abortStartingGeneration();
        await this.stopActiveTransport();
    }
    requestActiveRecovery(sessionId, generation, client, poller, controller) {
        const active = this.active;
        if (!active || active.generation !== generation || generation !== this.generation)
            return;
        if (active.recovery) {
            active.recovery.requested = true;
            return;
        }
        const recovery = { requested: false, promise: Promise.resolve() };
        recovery.promise = this.runActiveRecoveryLoop(sessionId, generation, client, poller, controller, recovery).finally(() => {
            if (this.active?.generation === generation && this.active.recovery === recovery) {
                this.active.recovery = undefined;
            }
        });
        active.recovery = recovery;
    }
    async runActiveRecoveryLoop(sessionId, generation, client, poller, controller, recovery) {
        do {
            recovery.requested = false;
            await this.runActiveRecovery(sessionId, generation, client, poller, controller);
            if (controller.signal.aborted ||
                this.active?.generation !== generation ||
                generation !== this.generation) {
                return;
            }
        } while (recovery.requested);
    }
    async runActiveRecovery(sessionId, generation, client, poller, controller) {
        try {
            await this.runRecoveryStep(() => this.deps.recovery.syncLocalState(controller.signal));
            await this.runRecoveryStep(() => this.deps.recovery.flushEventOutbox(controller.signal));
            await poller.pollNow();
        }
        catch (error) {
            if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error)) {
                await this.handleConnectionTerminated(sessionId, generation, {
                    client,
                    poller,
                    controller,
                });
            }
        }
    }
    async runRecoveryStep(operation) {
        try {
            await operation();
        }
        catch (error) {
            if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error))
                throw error;
        }
    }
    async handleConnectionTerminated(sessionId, generation, transport) {
        const isActive = this.active?.generation === generation;
        const isStarting = this.isCurrentStart(sessionId, generation, transport.controller);
        if ((!isActive && !isStarting) ||
            generation !== this.generation ||
            this.context?.sessionId !== sessionId) {
            return;
        }
        this.linkTerminated = true;
        this.generation += 1;
        this.clearReconnectTimer();
        this.abortStartingGeneration();
        if (isActive) {
            await this.stopActiveTransport();
        }
        else {
            transport.controller.abort();
            transport.poller.stop();
            await transport.client.disconnect();
        }
        this.publishState({ status: 'waiting_for_mobile_link' });
        await Promise.resolve(this.deps.onConnectionTerminated?.()).catch(() => undefined);
    }
    abortStartingGeneration() {
        this.startingController?.abort();
        this.startingController = undefined;
        this.startingSessionId = undefined;
    }
    async stopActiveTransport() {
        const active = this.active;
        this.active = undefined;
        if (!active)
            return;
        active.controller.abort();
        active.poller.stop();
        await active.client.disconnect();
    }
    scheduleReconnect(sessionId, generation) {
        this.clearReconnectTimer();
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = undefined;
            void this.restartSession(sessionId, generation);
        }, 5_000);
    }
    async restartSession(sessionId, generation) {
        if (this.active?.generation !== generation ||
            generation !== this.generation ||
            this.context?.sessionId !== sessionId ||
            this.explicitlyStopped ||
            this.suspended ||
            !this.isTrustedReady()) {
            return;
        }
        await this.stopActiveTransport();
        if (generation !== this.generation || !this.isTrustedReady())
            return;
        await this.startSession(sessionId, generation);
    }
    clearReconnectTimer() {
        if (this.reconnectTimer)
            clearTimeout(this.reconnectTimer);
        this.reconnectTimer = undefined;
    }
    isTrustedReady() {
        return Boolean(this.context?.sessionId &&
            !this.linkTerminated &&
            this.context.trusted &&
            !this.context.needsBind &&
            this.trustedState.status === 'trusted');
    }
    isCurrentStart(sessionId, generation, controller) {
        return (generation === this.generation &&
            this.startingSessionId === sessionId &&
            this.context?.sessionId === sessionId &&
            !controller.signal.aborted &&
            this.isTrustedReady());
    }
    isCurrentGeneration(sessionId, generation, controller) {
        return (generation === this.generation &&
            this.context?.sessionId === sessionId &&
            !controller.signal.aborted &&
            !this.explicitlyStopped &&
            !this.suspended &&
            this.isTrustedReady() &&
            (this.startingController === controller || this.active?.generation === generation));
    }
    publishState(state) {
        this.state = state;
        this.deps.onStateChange?.({ ...state });
    }
}
exports.RelayLifecycle = RelayLifecycle;
function classifyConnectionError(error) {
    const message = error instanceof Error ? error.message : 'relay transport failed';
    if (/authentication|unauthorized|登录态/i.test(message)) {
        return { status: 'authentication_required' };
    }
    if (/network|offline|fetch failed/i.test(message))
        return { status: 'offline' };
    return { status: 'error', kind: 'transport_failed', message };
}
//# sourceMappingURL=relayLifecycle.js.map