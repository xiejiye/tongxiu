"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopAIGlassesPairingManager = void 0;
const pairingApi_1 = require("./pairingApi");
class DesktopAIGlassesPairingManager {
    deps;
    state = { status: 'idle' };
    listeners = new Set();
    active;
    generation = 0;
    controller;
    pollTimer;
    pollFailureCount = 0;
    operation;
    disposed = false;
    constructor(deps) {
        this.deps = deps;
    }
    create() {
        return this.runExclusive(() => this.runCreate());
    }
    recoverCurrent() {
        if (this.state.status !== 'idle')
            return Promise.resolve(this.getState());
        return this.runExclusive(() => this.runRecoverCurrent());
    }
    getState() {
        return { ...this.state };
    }
    async cancel() {
        if (this.state.status === 'processing' || this.state.status === 'confirmed') {
            return this.getState();
        }
        const active = this.active;
        if (!active || (this.state.status !== 'pending' && this.state.status !== 'error')) {
            this.stopLocalWork();
            this.setState({ status: 'canceled', target: 'ai_glasses' });
            return this.getState();
        }
        this.stopLocalWork();
        const { controller, generation } = this.startOperation();
        try {
            const pairing = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.cancelPairing(active.pairingId, {
                identity: active.identity,
                accessToken,
                signal: controller.signal,
            }));
            if (this.isCurrent(generation, controller))
                this.applyPairing(pairing, active.identity);
        }
        catch (error) {
            if (this.hasServerCode(error, '200817')) {
                try {
                    const pairing = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(active.pairingId, {
                        identity: active.identity,
                        accessToken,
                        signal: controller.signal,
                    }));
                    if (this.isCurrent(generation, controller))
                        this.applyPairing(pairing, active.identity);
                }
                catch {
                    if (this.isCurrent(generation, controller)) {
                        this.active = active;
                        this.setState({ status: 'processing', target: 'ai_glasses' });
                        this.schedulePoll(2_000);
                    }
                }
            }
            else if (this.isCurrent(generation, controller)) {
                this.active = active;
                this.setState({
                    status: 'error',
                    target: 'ai_glasses',
                    errorMessage: this.safeMessage(error),
                });
            }
        }
        return this.getState();
    }
    async reset() {
        if (this.disposed)
            return;
        if (this.state.status === 'pending')
            await this.cancel();
        this.stopLocalWork();
        await this.clearRecoveryRecord();
        this.setState({ status: 'idle' });
    }
    dispose() {
        this.disposed = true;
        this.stopLocalWork();
        this.listeners.clear();
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    runExclusive(operation) {
        if (this.disposed)
            return Promise.resolve(this.getState());
        if (this.operation)
            return this.operation;
        const promise = operation();
        this.operation = promise;
        void promise.finally(() => {
            if (this.operation === promise)
                this.operation = undefined;
        });
        return promise;
    }
    async runCreate() {
        if (!this.isTrusted()) {
            this.setState({ status: 'trusted_device_required', target: 'ai_glasses' });
            return this.getState();
        }
        this.stopLocalWork();
        const { controller, generation } = this.startOperation();
        this.setState({ status: 'creating', target: 'ai_glasses' });
        try {
            const identity = await this.deps.getIdentity();
            let pairing;
            try {
                pairing = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.createPairing({ identity, accessToken, signal: controller.signal }));
            }
            catch (error) {
                if (!this.hasServerCode(error, '200801'))
                    throw error;
                const current = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getCurrentPairing({ identity, accessToken, signal: controller.signal }));
                if (!current)
                    throw error;
                pairing = current;
            }
            if (this.isCurrent(generation, controller))
                this.applyPairing(pairing, identity);
        }
        catch (error) {
            if (this.isCurrent(generation, controller)) {
                this.finish({
                    status: 'error',
                    target: 'ai_glasses',
                    errorMessage: this.safeMessage(error),
                });
            }
        }
        return this.getState();
    }
    async runRecoverCurrent() {
        if (!this.isTrusted())
            return this.getState();
        const { controller, generation } = this.startOperation();
        try {
            const identity = await this.deps.getIdentity();
            const stored = await this.deps.recoveryStore?.get();
            if (stored) {
                try {
                    const recovered = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(stored.pairingId, {
                        identity,
                        accessToken,
                        signal: controller.signal,
                    }));
                    if (!this.isCurrent(generation, controller))
                        return this.getState();
                    this.applyPairing({
                        ...recovered,
                        qrText: recovered.qrText || stored.qrText,
                        expiresAt: recovered.expiresAt || stored.expiresAt,
                    }, identity);
                    return this.getState();
                }
                catch (error) {
                    if (this.isRetryable(error)) {
                        this.active = { pairingId: stored.pairingId, identity };
                        this.setState({
                            status: 'error',
                            target: 'ai_glasses',
                            qrText: stored.qrText,
                            expiresAt: stored.expiresAt,
                            errorMessage: this.safeMessage(error),
                        });
                        this.schedulePoll(4_000);
                        return this.getState();
                    }
                    await this.clearRecoveryRecord();
                    this.ensureCurrent(generation, controller);
                }
            }
            const pairing = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getCurrentPairing({ identity, accessToken, signal: controller.signal }));
            if (!this.isCurrent(generation, controller))
                return this.getState();
            if (pairing)
                this.applyPairing(pairing, identity);
            else
                this.stopLocalWork();
        }
        catch {
            this.stopLocalWork();
        }
        return this.getState();
    }
    applyPairing(pairing, identity) {
        this.clearPollTimer();
        this.pollFailureCount = 0;
        this.active = { pairingId: pairing.pairingId, identity };
        const state = {
            status: pairing.status,
            target: 'ai_glasses',
            qrText: pairing.status === 'pending' ? pairing.qrText || this.state.qrText : undefined,
            expiresAt: pairing.expiresAt,
            failureCode: pairing.failureCode,
            retryable: pairing.retryable,
            errorMessage: pairing.status === 'failed' ? this.failureMessage(pairing.failureCode) : undefined,
        };
        if (this.isExpired(pairing)) {
            this.finish({ status: 'expired', target: 'ai_glasses' });
            return;
        }
        this.setState(state);
        if (pairing.status === 'pending' || pairing.status === 'processing') {
            void this.deps.recoveryStore
                ?.save({
                pairingId: pairing.pairingId,
                qrText: pairing.qrText || this.state.qrText,
                expiresAt: pairing.expiresAt,
            })
                .catch(() => undefined);
            this.schedulePoll(pairing.pollIntervalMs);
        }
        else {
            void this.clearRecoveryRecord();
            this.stopLocalWork();
        }
    }
    schedulePoll(delayMs) {
        const active = this.active;
        const controller = this.controller;
        const generation = this.generation;
        if (!active || !controller || !this.isCurrent(generation, controller))
            return;
        this.pollTimer = setTimeout(() => void this.poll(active, generation, controller), delayMs);
    }
    async poll(active, generation, controller) {
        try {
            const pairing = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(active.pairingId, {
                identity: active.identity,
                accessToken,
                signal: controller.signal,
            }));
            if (this.isCurrent(generation, controller))
                this.applyPairing(pairing, active.identity);
        }
        catch (error) {
            if (!this.isCurrent(generation, controller))
                return;
            this.pollFailureCount += 1;
            if (this.isRetryable(error) && this.pollFailureCount < 3)
                this.schedulePoll(4_000);
            else
                this.finish({
                    status: 'error',
                    target: 'ai_glasses',
                    errorMessage: this.safeMessage(error),
                });
        }
    }
    startOperation() {
        const controller = new AbortController();
        this.controller = controller;
        return { controller, generation: this.generation };
    }
    async requestWithOneRefresh(generation, controller, request) {
        this.ensureCurrent(generation, controller);
        let accessToken = await this.deps.auth.getAccessToken();
        this.ensureCurrent(generation, controller);
        try {
            return await request(accessToken);
        }
        catch (error) {
            if (!(error instanceof pairingApi_1.DesktopPairingApiError) || error.status !== 401)
                throw error;
            accessToken = await this.deps.auth.getAccessToken({ refreshIfNeeded: true });
            this.ensureCurrent(generation, controller);
            return request(accessToken);
        }
    }
    ensureCurrent(generation, controller) {
        if (!this.isCurrent(generation, controller))
            throw new DOMException('Aborted', 'AbortError');
    }
    isCurrent(generation, controller) {
        return (!this.disposed &&
            generation === this.generation &&
            this.controller === controller &&
            !controller.signal.aborted);
    }
    isTrusted() {
        return this.deps.getTrustedDeviceState().status === 'trusted';
    }
    isExpired(pairing) {
        return Boolean(pairing.status === 'pending' &&
            pairing.expiresAt &&
            Date.parse(pairing.expiresAt) <= this.now().getTime());
    }
    stopLocalWork() {
        this.generation += 1;
        this.clearPollTimer();
        this.controller?.abort();
        this.controller = undefined;
        this.active = undefined;
        this.pollFailureCount = 0;
    }
    clearPollTimer() {
        if (this.pollTimer)
            clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
    }
    finish(state) {
        if (state.status !== 'error')
            void this.clearRecoveryRecord();
        this.stopLocalWork();
        this.setState(state);
    }
    setState(state) {
        this.state = state;
        for (const listener of this.listeners) {
            try {
                listener(this.getState());
            }
            catch {
                // Observers cannot interrupt the pairing lifecycle.
            }
        }
    }
    hasServerCode(error, code) {
        return error instanceof pairingApi_1.DesktopPairingApiError && error.code === code;
    }
    isRetryable(error) {
        if (!(error instanceof pairingApi_1.DesktopPairingApiError))
            return true;
        if (error.code === 'request_timeout')
            return true;
        return error.status === 429 || (error.status !== undefined && error.status >= 500);
    }
    safeMessage(error) {
        if (this.hasServerCode(error, '200802'))
            return '此电脑已连接其他设备，请先解除现有连接。';
        if (this.hasServerCode(error, '200818'))
            return '当前账号无权连接这副 AI 眼镜。';
        return error instanceof Error && error.message ? error.message : 'AI 眼镜配对失败';
    }
    failureMessage(failureCode) {
        if (failureCode === 'desktop_unavailable')
            return '桌面端暂不可用，请稍后重新连接。';
        if (failureCode === 'desktop_already_bound') {
            return '此电脑已连接其他设备，请先解除现有连接。';
        }
        if (failureCode === 'service_unavailable')
            return '连接服务暂时不可用，请稍后再试。';
        return 'AI 眼镜连接失败，请重新生成二维码。';
    }
    now() {
        return (this.deps.now || (() => new Date()))();
    }
    async clearRecoveryRecord() {
        await this.deps.recoveryStore?.clear().catch(() => undefined);
    }
}
exports.DesktopAIGlassesPairingManager = DesktopAIGlassesPairingManager;
//# sourceMappingURL=aiGlassesPairingManager.js.map