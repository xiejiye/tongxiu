"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopPairingManager = void 0;
const pairingApi_1 = require("./pairingApi");
const pairingPayload_1 = require("./pairingPayload");
class StalePairingOperationError extends Error {
}
class TrustedDeviceRequiredError extends Error {
}
class PairingConfirmedDuringCancellationError extends Error {
}
class DesktopPairingManager {
    deps;
    state = { status: 'idle' };
    listeners = new Set();
    pendingCancelTargets = new Map();
    pairingId;
    identity;
    expiresAt;
    generation = 0;
    abortController;
    pollTimer;
    pollFailureCount = 0;
    createPromise;
    createPromiseScanClientKind;
    disposed = false;
    constructor(deps) {
        this.deps = deps;
    }
    create(scanClientKind = 'mobile_app') {
        if (this.disposed)
            return Promise.resolve(this.getState());
        if (this.state.status === 'creating' && this.createPromise) {
            if (this.createPromiseScanClientKind === scanClientKind)
                return this.createPromise;
            return this.createPromise.then(() => this.create(scanClientKind));
        }
        let resolveCreate;
        let rejectCreate;
        const createPromise = new Promise((resolve, reject) => {
            resolveCreate = resolve;
            rejectCreate = reject;
        });
        this.createPromise = createPromise;
        this.createPromiseScanClientKind = scanClientKind;
        void this.runCreate(scanClientKind).then(resolveCreate, rejectCreate);
        void createPromise.then(() => this.clearCreatePromise(createPromise), () => this.clearCreatePromise(createPromise));
        return createPromise;
    }
    async runCreate(scanClientKind) {
        if (this.disposed)
            return this.getState();
        this.rememberActivePairingForCancellation();
        const previousPairings = [...this.pendingCancelTargets.values()];
        this.stopLocalWork();
        if (!this.isTrusted()) {
            this.setState({ status: 'trusted_device_required' });
            return this.getState();
        }
        const { controller, generation } = this.startOperation();
        this.setState({ status: 'creating', target: scanClientKind, scanClientKind });
        try {
            for (const previousPairing of previousPairings) {
                const previousStatus = await this.bestEffortCancel(previousPairing, generation, controller);
                if (previousStatus === 'confirmed') {
                    throw new PairingConfirmedDuringCancellationError();
                }
                this.ensureOperationCanRequest(generation, controller);
            }
            this.ensureOperationCanRequest(generation, controller);
            const identity = await this.deps.getIdentity();
            this.ensureOperationCanRequest(generation, controller);
            const pairing = await this.createPairingWithRecovery(identity, scanClientKind, generation, controller);
            if (!this.isCurrent(generation, controller))
                return this.getState();
            this.pairingId = pairing.pairingId;
            this.identity = identity;
            this.expiresAt = pairing.expiresAt;
            this.pollFailureCount = 0;
            const qrText = (0, pairingPayload_1.buildPairingQrText)(pairing);
            if ((0, pairingPayload_1.isPairingExpired)(pairing.expiresAt, this.now())) {
                this.finishTerminal({ status: 'expired' });
                return this.getState();
            }
            this.setState({
                status: 'pending',
                target: pairing.scanClientKind,
                scanClientKind: pairing.scanClientKind,
                qrText,
                expiresAt: pairing.expiresAt,
            });
            this.schedulePoll(generation, controller, this.pollIntervalMs);
        }
        catch (error) {
            this.handleOperationError(error, generation, controller);
        }
        return this.getState();
    }
    getState() {
        return { ...this.state };
    }
    async cancelCurrent() {
        if (this.disposed)
            return this.getState();
        this.stopLocalWork();
        if (!this.isTrusted()) {
            this.setState({ status: 'trusted_device_required' });
            return this.getState();
        }
        const { controller, generation } = this.startOperation();
        try {
            const identity = await this.deps.getIdentity();
            const current = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getCurrentPairing({ identity, accessToken, signal: controller.signal }));
            if (!current) {
                this.finishTerminal({ status: 'canceled' });
                return this.getState();
            }
            let status;
            try {
                status = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.cancelPairing(current.pairingId, {
                    identity,
                    accessToken,
                    signal: controller.signal,
                }));
            }
            catch (cancelError) {
                try {
                    const currentStatus = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(current.pairingId, {
                        identity,
                        accessToken,
                        signal: controller.signal,
                    }));
                    if (currentStatus === 'confirmed')
                        status = currentStatus;
                    else
                        throw cancelError;
                }
                catch {
                    throw cancelError;
                }
            }
            if (this.isCurrent(generation, controller))
                this.finishTerminal({ status });
        }
        catch (error) {
            this.handleOperationError(error, generation, controller);
        }
        return this.getState();
    }
    async cancel() {
        if (this.disposed)
            return this.getState();
        if (this.state.status === 'confirmed')
            return this.getState();
        this.rememberActivePairingForCancellation();
        const previousPairings = [...this.pendingCancelTargets.values()];
        this.stopLocalWork();
        const cancelOperation = previousPairings.length > 0 ? this.startOperation() : undefined;
        this.setState({ status: 'canceled' });
        await this.cancelPreviousPairings(previousPairings, cancelOperation, true);
        return this.getState();
    }
    async reset() {
        if (this.disposed)
            return;
        this.rememberActivePairingForCancellation();
        const previousPairings = [...this.pendingCancelTargets.values()];
        this.stopLocalWork();
        const cancelOperation = previousPairings.length > 0 ? this.startOperation() : undefined;
        this.setState({ status: 'idle' });
        await this.cancelPreviousPairings(previousPairings, cancelOperation);
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.stopLocalWork();
        this.pendingCancelTargets.clear();
        this.listeners.clear();
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    get pollIntervalMs() {
        return this.deps.pollIntervalMs ?? 2_000;
    }
    getActivePairing() {
        if (this.state.status !== 'pending' || !this.pairingId || !this.identity)
            return undefined;
        return { pairingId: this.pairingId, identity: this.identity };
    }
    rememberActivePairingForCancellation() {
        const activePairing = this.getActivePairing();
        if (activePairing)
            this.pendingCancelTargets.set(activePairing.pairingId, activePairing);
    }
    startOperation() {
        const controller = new AbortController();
        this.abortController = controller;
        return { controller, generation: this.generation };
    }
    isCurrent(generation, controller) {
        return (!this.disposed &&
            generation === this.generation &&
            this.abortController === controller &&
            !controller.signal.aborted);
    }
    isTrusted() {
        return this.deps.getTrustedDeviceState().status === 'trusted';
    }
    ensureOperationCanRequest(generation, controller) {
        if (!this.isCurrent(generation, controller))
            throw new StalePairingOperationError();
        if (!this.isTrusted())
            throw new TrustedDeviceRequiredError();
    }
    async requestWithOneRefresh(generation, controller, request) {
        this.ensureOperationCanRequest(generation, controller);
        let accessToken = await this.deps.auth.getAccessToken();
        this.ensureOperationCanRequest(generation, controller);
        try {
            return await request(accessToken);
        }
        catch (error) {
            if (!this.isUnauthorized(error))
                throw error;
            this.ensureOperationCanRequest(generation, controller);
            accessToken = await this.deps.auth.getAccessToken({ refreshIfNeeded: true });
            this.ensureOperationCanRequest(generation, controller);
            return request(accessToken);
        }
    }
    async createPairingWithRecovery(identity, scanClientKind, generation, controller) {
        let recoveredActivePairing = false;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                return await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.createPairing({
                    identity,
                    accessToken,
                    scanClientKind,
                    signal: controller.signal,
                }));
            }
            catch (error) {
                if (this.hasServerCode(error, '200801') && !recoveredActivePairing) {
                    recoveredActivePairing = true;
                    const current = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getCurrentPairing({
                        identity,
                        accessToken,
                        signal: controller.signal,
                    }));
                    if (current) {
                        const currentStatus = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.cancelPairing(current.pairingId, {
                            identity,
                            accessToken,
                            signal: controller.signal,
                        }));
                        if (currentStatus === 'confirmed') {
                            throw new PairingConfirmedDuringCancellationError();
                        }
                    }
                    continue;
                }
                if (this.hasServerCode(error, '200803') && attempt < 2) {
                    await this.waitForRetry(300 * (attempt + 1), generation, controller);
                    continue;
                }
                throw error;
            }
        }
        throw new pairingApi_1.DesktopPairingApiError('配对创建暂时繁忙，请稍后重试。', {
            code: '200803',
        });
    }
    waitForRetry(delayMs, generation, controller) {
        return new Promise((resolve, reject) => {
            const onAbort = () => {
                clearTimeout(timer);
                reject(new StalePairingOperationError());
            };
            const timer = setTimeout(() => {
                controller.signal.removeEventListener('abort', onAbort);
                try {
                    this.ensureOperationCanRequest(generation, controller);
                    resolve();
                }
                catch (error) {
                    reject(error);
                }
            }, delayMs);
            controller.signal.addEventListener('abort', onAbort, { once: true });
        });
    }
    async cancelPreviousPairings(previousPairings, operation, applyRemoteStatus = false) {
        if (!operation || this.disposed)
            return;
        const { controller, generation } = operation;
        let remoteTerminalStatus;
        for (const previousPairing of previousPairings) {
            const remoteStatus = await this.bestEffortCancel(previousPairing, generation, controller);
            if (remoteStatus === 'confirmed')
                remoteTerminalStatus = remoteStatus;
            else if (remoteStatus !== 'pending' && remoteStatus && !remoteTerminalStatus) {
                remoteTerminalStatus = remoteStatus;
            }
            if (!this.isCurrent(generation, controller))
                break;
        }
        if (!this.isCurrent(generation, controller))
            return;
        this.abortController = undefined;
        if (applyRemoteStatus && remoteTerminalStatus) {
            this.setState({ status: remoteTerminalStatus });
        }
    }
    async bestEffortCancel(previousPairing, generation, controller) {
        try {
            return await this.requestWithOneRefresh(generation, controller, accessToken => {
                this.pendingCancelTargets.delete(previousPairing.pairingId);
                return this.deps.api.cancelPairing(previousPairing.pairingId, {
                    identity: previousPairing.identity,
                    accessToken,
                    signal: controller.signal,
                });
            });
        }
        catch (error) {
            if (error instanceof pairingApi_1.DesktopPairingApiError && error.status === 409) {
                try {
                    return await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(previousPairing.pairingId, {
                        identity: previousPairing.identity,
                        accessToken,
                        signal: controller.signal,
                    }));
                }
                catch {
                    // A conflict recheck is best-effort too; retain the local cancellation on failure.
                }
            }
            // Local cancellation must win even when the remote best-effort request fails.
            return undefined;
        }
    }
    clearCreatePromise(createPromise) {
        if (this.createPromise !== createPromise)
            return;
        this.createPromise = undefined;
        this.createPromiseScanClientKind = undefined;
    }
    schedulePoll(generation, controller, delayMs) {
        if (!this.isCurrent(generation, controller) || !this.expiresAt)
            return;
        const expiresInMs = Date.parse(this.expiresAt) - this.now().getTime();
        this.pollTimer = setTimeout(() => {
            this.pollTimer = undefined;
            if (!this.isCurrent(generation, controller))
                return;
            void this.poll(generation, controller);
        }, Math.max(0, Math.min(delayMs, expiresInMs)));
    }
    scheduleExpirationWatchdog(generation, controller, expiresAt) {
        const expiresInMs = Date.parse(expiresAt) - this.now().getTime();
        this.pollTimer = setTimeout(() => {
            this.pollTimer = undefined;
            if (!this.isCurrent(generation, controller))
                return;
            this.finishTerminal({ status: 'expired' });
        }, Math.max(0, expiresInMs));
    }
    async poll(generation, controller) {
        const pairingId = this.pairingId;
        const identity = this.identity;
        const expiresAt = this.expiresAt;
        if (!this.isCurrent(generation, controller) || !pairingId || !identity || !expiresAt)
            return;
        if ((0, pairingPayload_1.isPairingExpired)(expiresAt, this.now())) {
            this.finishTerminal({ status: 'expired' });
            return;
        }
        this.scheduleExpirationWatchdog(generation, controller, expiresAt);
        try {
            const status = await this.requestWithOneRefresh(generation, controller, accessToken => this.deps.api.getPairingStatus(pairingId, {
                identity,
                accessToken,
                signal: controller.signal,
            }));
            if (!this.isCurrent(generation, controller))
                return;
            if ((0, pairingPayload_1.isPairingExpired)(expiresAt, this.now())) {
                this.finishTerminal({ status: 'expired' });
                return;
            }
            this.clearPollTimer();
            if (status !== 'pending') {
                this.finishTerminal({ status });
                return;
            }
            this.pollFailureCount = 0;
            this.schedulePoll(generation, controller, this.pollIntervalMs);
        }
        catch (error) {
            if (!this.isCurrent(generation, controller))
                return;
            if ((0, pairingPayload_1.isPairingExpired)(expiresAt, this.now())) {
                this.finishTerminal({ status: 'expired' });
                return;
            }
            this.clearPollTimer();
            if (error instanceof TrustedDeviceRequiredError) {
                this.finishTerminal({ status: 'trusted_device_required' });
                return;
            }
            if (!this.isRetryablePollError(error)) {
                this.finishTerminal({ status: 'error', errorMessage: this.safeMessage(error) });
                return;
            }
            this.pollFailureCount += 1;
            if (this.pollFailureCount >= 3) {
                this.finishTerminal({ status: 'error', errorMessage: this.safeMessage(error) });
                return;
            }
            this.schedulePoll(generation, controller, this.pollIntervalMs * 2 ** this.pollFailureCount);
        }
    }
    handleOperationError(error, generation, controller) {
        if (!this.isCurrent(generation, controller))
            return;
        if (error instanceof PairingConfirmedDuringCancellationError) {
            this.finishTerminal({ status: 'confirmed' });
            return;
        }
        if (error instanceof TrustedDeviceRequiredError) {
            this.finishTerminal({ status: 'trusted_device_required' });
            return;
        }
        this.finishTerminal({
            status: 'error',
            errorMessage: this.safeMessage(error),
        });
    }
    finishTerminal(state) {
        this.stopLocalWork();
        this.setState(state);
    }
    stopLocalWork() {
        this.generation += 1;
        this.clearPollTimer();
        this.abortController?.abort();
        this.abortController = undefined;
        this.pairingId = undefined;
        this.identity = undefined;
        this.expiresAt = undefined;
        this.pollFailureCount = 0;
    }
    clearPollTimer() {
        if (this.pollTimer)
            clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
    }
    isUnauthorized(error) {
        return error instanceof pairingApi_1.DesktopPairingApiError && error.status === 401;
    }
    hasServerCode(error, code) {
        return error instanceof pairingApi_1.DesktopPairingApiError && error.code === code;
    }
    isRetryablePollError(error) {
        if (!(error instanceof pairingApi_1.DesktopPairingApiError))
            return true;
        if (error.code === 'request_timeout')
            return true;
        return error.status === 429 || (error.status !== undefined && error.status >= 500);
    }
    now() {
        return (this.deps.now || (() => new Date()))();
    }
    safeMessage(error) {
        if (this.hasServerCode(error, '200802')) {
            return '此电脑已连接移动设备，请先解除现有连接。';
        }
        if (this.hasServerCode(error, '200803')) {
            return '连接状态正在同步，请稍后重试。';
        }
        if (error instanceof pairingApi_1.DesktopPairingApiError &&
            error.status !== undefined &&
            error.status >= 500) {
            return '服务暂时不可用，请稍后重试。';
        }
        return error instanceof Error && error.message ? error.message : '配对请求失败';
    }
    setState(state) {
        this.state = state;
        for (const listener of this.listeners) {
            try {
                listener(this.getState());
            }
            catch {
                // State observers cannot interrupt the pairing lifecycle.
            }
        }
    }
}
exports.DesktopPairingManager = DesktopPairingManager;
//# sourceMappingURL=pairingManager.js.map