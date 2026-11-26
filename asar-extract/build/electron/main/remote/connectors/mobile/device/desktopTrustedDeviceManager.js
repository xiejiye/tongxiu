"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopTrustedDeviceManager = void 0;
const desktopTrustedDeviceApi_1 = require("./desktopTrustedDeviceApi");
class DesktopAuthenticationRequiredError extends Error {
    constructor() {
        super('authentication required');
        this.name = 'DesktopAuthenticationRequiredError';
    }
}
class DesktopTrustedDeviceManager {
    deps;
    state = { status: 'stopped' };
    listeners = new Set();
    context;
    activeSessionId;
    workingSessionId;
    generation = 0;
    abortController;
    heartbeatTimer;
    started = false;
    disposed = false;
    constructor(deps) {
        this.deps = deps;
    }
    start() {
        if (this.started || this.disposed)
            return;
        this.started = true;
        this.reconcile();
    }
    updateContext(context) {
        const contextChanged = !this.context ||
            this.context.sessionId !== context.sessionId ||
            this.context.needsBind !== context.needsBind ||
            this.context.trusted !== context.trusted;
        this.context = { ...context };
        this.reconcile(contextChanged);
    }
    clearContext() {
        this.context = undefined;
        this.activeSessionId = undefined;
        this.cancelGeneration();
        this.setState({ status: 'stopped' });
    }
    stop() {
        this.activeSessionId = undefined;
        this.cancelGeneration();
        this.setState({ status: 'stopped' });
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.started = false;
        this.stop();
        this.listeners.clear();
    }
    getState() {
        return { ...this.state };
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    reconcile(contextChanged = false) {
        if (!this.started || this.disposed)
            return;
        if (!this.context) {
            this.activeSessionId = undefined;
            this.cancelGeneration();
            this.setState({ status: 'waiting_for_context' });
            return;
        }
        const { sessionId, needsBind, trusted } = this.context;
        if (this.activeSessionId === sessionId || this.workingSessionId === sessionId) {
            if (!contextChanged)
                return;
            this.activeSessionId = undefined;
            this.cancelGeneration();
        }
        if (this.activeSessionId || this.workingSessionId) {
            this.activeSessionId = undefined;
            this.cancelGeneration();
        }
        if (needsBind) {
            this.startSession(sessionId, true);
            return;
        }
        if (trusted) {
            this.startSession(sessionId, false);
            return;
        }
        this.setState({ status: 'waiting_for_trusted_device' });
    }
    startSession(sessionId, needsBind) {
        this.cancelGeneration();
        const generation = this.generation;
        const controller = new AbortController();
        this.abortController = controller;
        this.workingSessionId = sessionId;
        void this.initializeSession(sessionId, needsBind, generation, controller);
    }
    cancelGeneration() {
        this.generation += 1;
        this.abortController?.abort();
        this.abortController = undefined;
        this.workingSessionId = undefined;
        if (this.heartbeatTimer)
            clearTimeout(this.heartbeatTimer);
        this.heartbeatTimer = undefined;
    }
    isCurrent(sessionId, generation, controller) {
        return (this.started &&
            !this.disposed &&
            this.context?.sessionId === sessionId &&
            generation === this.generation &&
            !controller.signal.aborted);
    }
    async initializeSession(sessionId, needsBind, generation, controller) {
        try {
            const identity = await this.deps.getIdentity();
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            if (needsBind) {
                this.setState({ status: 'binding', clientPlatform: identity.clientPlatform });
                await this.bindWithOneRefresh(identity, controller.signal);
            }
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            this.activeSessionId = sessionId;
            await this.runHeartbeat(identity, sessionId, generation, controller, !needsBind);
        }
        catch (error) {
            if (this.isTerminalError(error)) {
                this.handleTerminalError(error, sessionId, generation, controller);
                return;
            }
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            this.setState({
                status: 'degraded',
                clientPlatform: this.state.clientPlatform,
                message: this.safeMessage(error),
            });
            this.scheduleInitializationRetry(sessionId, needsBind, generation, controller);
        }
    }
    scheduleInitializationRetry(sessionId, needsBind, generation, controller) {
        if (!this.isCurrent(sessionId, generation, controller))
            return;
        this.heartbeatTimer = setTimeout(() => {
            this.heartbeatTimer = undefined;
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            void this.initializeSession(sessionId, needsBind, generation, controller);
        }, this.deps.heartbeatIntervalMs ?? 60_000);
    }
    async bindWithOneRefresh(identity, signal) {
        let accessToken = await this.deps.auth.getAccessToken();
        try {
            await this.deps.api.bindCurrentDevice({ identity, accessToken, signal });
        }
        catch (error) {
            if (!this.isUnauthorized(error))
                throw error;
            accessToken = await this.refreshAccessToken();
            await this.deps.api.bindCurrentDevice({ identity, accessToken, signal });
        }
    }
    async runHeartbeat(identity, sessionId, generation, controller, refreshDeviceMetadata = false) {
        let retryDeviceMetadataRefresh = refreshDeviceMetadata;
        try {
            if (refreshDeviceMetadata) {
                try {
                    await this.bindWithOneRefresh(identity, controller.signal);
                    retryDeviceMetadataRefresh = false;
                }
                catch (error) {
                    if (this.isFatalMetadataRefreshError(error))
                        throw error;
                }
            }
            await this.heartbeatWithOneRefresh(identity, controller.signal);
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            this.workingSessionId = sessionId;
            this.setState({
                status: 'trusted',
                clientPlatform: identity.clientPlatform,
                lastHeartbeatAt: (this.deps.now || (() => new Date()))().toISOString(),
            });
            this.scheduleHeartbeat(identity, sessionId, generation, controller, retryDeviceMetadataRefresh);
        }
        catch (error) {
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            if (this.isDeviceMismatch(error)) {
                this.finishGeneration();
                this.setState({
                    status: 'device_mismatch',
                    clientPlatform: identity.clientPlatform,
                    message: this.safeMessage(error),
                });
                return;
            }
            if (error instanceof DesktopAuthenticationRequiredError ||
                this.isUnauthorized(error) ||
                this.safeMessage(error) === 'authentication required') {
                this.finishGeneration();
                this.setState({
                    status: 'authentication_required',
                    clientPlatform: identity.clientPlatform,
                    message: '登录态已失效，请重新登录',
                });
                return;
            }
            this.setState({
                status: 'degraded',
                clientPlatform: identity.clientPlatform,
                message: this.safeMessage(error),
            });
            this.scheduleHeartbeat(identity, sessionId, generation, controller, retryDeviceMetadataRefresh);
        }
    }
    async heartbeatWithOneRefresh(identity, signal) {
        let accessToken = await this.deps.auth.getAccessToken();
        try {
            await this.deps.api.heartbeat({ identity, accessToken, signal });
        }
        catch (error) {
            if (!this.isUnauthorized(error))
                throw error;
            accessToken = await this.refreshAccessToken();
            await this.deps.api.heartbeat({ identity, accessToken, signal });
        }
    }
    scheduleHeartbeat(identity, sessionId, generation, controller, refreshDeviceMetadata = false) {
        if (!this.isCurrent(sessionId, generation, controller))
            return;
        this.heartbeatTimer = setTimeout(() => {
            this.heartbeatTimer = undefined;
            if (!this.isCurrent(sessionId, generation, controller))
                return;
            void this.runHeartbeat(identity, sessionId, generation, controller, refreshDeviceMetadata);
        }, this.deps.heartbeatIntervalMs ?? 60_000);
    }
    handleTerminalError(error, sessionId, generation, controller) {
        if (!this.isCurrent(sessionId, generation, controller))
            return;
        const clientPlatform = this.state.clientPlatform;
        this.finishGeneration();
        if (this.isDeviceMismatch(error)) {
            this.setState({
                status: 'device_mismatch',
                clientPlatform,
                message: this.safeMessage(error),
            });
            return;
        }
        if (error instanceof DesktopAuthenticationRequiredError ||
            this.isUnauthorized(error) ||
            this.safeMessage(error) === 'authentication required') {
            this.setState({
                status: 'authentication_required',
                clientPlatform,
                message: '登录态已失效，请重新登录',
            });
            return;
        }
        this.setState({ status: 'error', clientPlatform, message: this.safeMessage(error) });
    }
    finishGeneration() {
        this.activeSessionId = undefined;
        this.workingSessionId = undefined;
        this.abortController = undefined;
        if (this.heartbeatTimer)
            clearTimeout(this.heartbeatTimer);
        this.heartbeatTimer = undefined;
    }
    isUnauthorized(error) {
        return error instanceof desktopTrustedDeviceApi_1.DesktopTrustedDeviceApiError && error.status === 401;
    }
    async refreshAccessToken() {
        try {
            return await this.deps.auth.getAccessToken({ refreshIfNeeded: true });
        }
        catch {
            throw new DesktopAuthenticationRequiredError();
        }
    }
    isDeviceMismatch(error) {
        return (error instanceof desktopTrustedDeviceApi_1.DesktopTrustedDeviceApiError && error.code === 'device_session_mismatch');
    }
    isFatalMetadataRefreshError(error) {
        return this.isTerminalError(error);
    }
    isTerminalError(error) {
        return (error instanceof DesktopAuthenticationRequiredError ||
            this.isUnauthorized(error) ||
            this.isDeviceMismatch(error) ||
            this.safeMessage(error) === 'authentication required');
    }
    safeMessage(error) {
        return error instanceof Error ? error.message : '可信设备请求失败';
    }
    setState(state) {
        this.state = state;
        for (const listener of this.listeners) {
            try {
                listener(this.getState());
            }
            catch {
                // State observers cannot interrupt the trusted-device lifecycle.
            }
        }
    }
}
exports.DesktopTrustedDeviceManager = DesktopTrustedDeviceManager;
//# sourceMappingURL=desktopTrustedDeviceManager.js.map