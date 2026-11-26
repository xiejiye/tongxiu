"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.remoteGatewayManager = void 0;
const dingtalkConnector_1 = require("./connectors/dingtalk/dingtalkConnector");
const larkConnector_1 = require("./connectors/lark/larkConnector");
const device_1 = require("./connectors/mobile/device");
const link_1 = require("./connectors/mobile/link");
const pairing_1 = require("./connectors/mobile/pairing");
const relay_1 = require("./connectors/mobile/relay");
const wecomConnector_1 = require("./connectors/wecom/wecomConnector");
const weixinConnector_1 = require("./connectors/weixin/weixinConnector");
const externalMessageGateway_1 = require("./gateway/externalMessageGateway");
const MOBILE_LINK_REVALIDATION_INTERVAL_MS = 30_000;
class RemoteGatewayManager {
    lastTrustedMobileSessionId;
    mobileTrustedDeviceContext;
    verifiedMobileLinkSessionId;
    mobileLinkValidationGeneration = 0;
    mobileLinkValidation;
    mobileLinkRevalidationTimer;
    constructor() {
        relay_1.desktopMobileRelay.subscribeLinkTermination(() => {
            this.invalidateMobileLinkValidation();
            void pairing_1.desktopPairing.reset();
        });
        device_1.desktopTrustedDevice.subscribe(state => {
            if (state.status !== 'trusted')
                return;
            const context = this.mobileTrustedDeviceContext;
            if (!context || (context.trusted && !context.needsBind))
                return;
            this.activateTrustedMobileContext({
                sessionId: context.sessionId,
                needsBind: false,
                trusted: true,
            });
        });
        pairing_1.desktopPairing.subscribe(state => {
            if (state.status !== 'confirmed')
                return;
            const context = this.mobileTrustedDeviceContext;
            if (context?.trusted && !context.needsBind) {
                this.mobileLinkValidationGeneration += 1;
                this.verifiedMobileLinkSessionId = context.sessionId;
                void relay_1.desktopMobileRelay.authorizePairing(context.sessionId).catch(() => undefined);
            }
        });
    }
    startWeixinConnector(options) {
        weixinConnector_1.weixinConnector.start(options);
    }
    stopWeixinConnector() {
        weixinConnector_1.weixinConnector.stop();
    }
    startLarkConnector(options) {
        larkConnector_1.larkConnector.start(options);
    }
    stopLarkConnector() {
        larkConnector_1.larkConnector.stop();
    }
    startWecomConnector(options) {
        wecomConnector_1.wecomConnector.start(options);
    }
    stopWecomConnector() {
        wecomConnector_1.wecomConnector.stop();
    }
    startDingtalkConnector(options) {
        dingtalkConnector_1.dingtalkConnector.start(options);
    }
    stopDingtalkConnector() {
        dingtalkConnector_1.dingtalkConnector.stop();
    }
    getWeixinStatus() {
        return weixinConnector_1.weixinConnector.getStatus();
    }
    startWeixinLogin() {
        return weixinConnector_1.weixinConnector.startLogin();
    }
    pollWeixinLogin(sessionKey) {
        return weixinConnector_1.weixinConnector.pollLogin(sessionKey);
    }
    disconnectWeixin(accountId) {
        return weixinConnector_1.weixinConnector.disconnect(accountId);
    }
    getLarkStatus() {
        return larkConnector_1.larkConnector.getStatus();
    }
    saveLarkConfig(params) {
        return larkConnector_1.larkConnector.saveConfig(params);
    }
    disconnectLark() {
        return larkConnector_1.larkConnector.disconnect();
    }
    getWecomStatus() {
        return wecomConnector_1.wecomConnector.getStatus();
    }
    saveWecomConfig(params) {
        return wecomConnector_1.wecomConnector.saveConfig(params);
    }
    disconnectWecom() {
        return wecomConnector_1.wecomConnector.disconnect();
    }
    getDingtalkStatus() {
        return dingtalkConnector_1.dingtalkConnector.getStatus();
    }
    saveDingtalkConfig(params) {
        return dingtalkConnector_1.dingtalkConnector.saveConfig(params);
    }
    disconnectDingtalk() {
        return dingtalkConnector_1.dingtalkConnector.disconnect();
    }
    syncMobileTrustedDeviceContext(context) {
        this.mobileTrustedDeviceContext = { ...context };
        const state = device_1.desktopTrustedDevice.syncContext(context);
        if (context.needsBind || !context.trusted) {
            this.invalidateMobileLinkValidation();
            relay_1.desktopMobileRelay.updateContext(undefined);
            void pairing_1.desktopPairing.reset();
        }
        else {
            this.activateTrustedMobileContext(context);
        }
        return state;
    }
    clearMobileTrustedDeviceContext() {
        this.lastTrustedMobileSessionId = undefined;
        this.mobileTrustedDeviceContext = undefined;
        this.invalidateMobileLinkValidation();
        relay_1.desktopMobileRelay.updateContext(undefined);
        void pairing_1.desktopPairing.reset();
        return device_1.desktopTrustedDevice.clearContext();
    }
    getMobileTrustedDeviceState() {
        return device_1.desktopTrustedDevice.getState();
    }
    getMobileRelayDiagnostics() {
        return relay_1.desktopMobileRelay.getDiagnosticSnapshot();
    }
    async createMobilePairing(target = 'mobile_app') {
        return pairing_1.desktopPairing.create(target);
    }
    getMobilePairingState() {
        return pairing_1.desktopPairing.getState();
    }
    cancelMobilePairing() {
        return pairing_1.desktopPairing.cancel();
    }
    async getMobileLinkState() {
        const context = this.mobileTrustedDeviceContext;
        const generation = ++this.mobileLinkValidationGeneration;
        const state = await link_1.desktopMobileLink.getStatus();
        if (generation !== this.mobileLinkValidationGeneration ||
            this.mobileTrustedDeviceContext?.sessionId !== context?.sessionId) {
            return state;
        }
        if (state.bound && context?.trusted && !context.needsBind) {
            this.verifiedMobileLinkSessionId = context.sessionId;
            relay_1.desktopMobileRelay.updateContext(context, { verifiedLink: true });
            this.scheduleMobileLinkRevalidation(context);
        }
        else if (!state.bound) {
            await this.handleMobileUnlinked();
        }
        return state;
    }
    async unlinkMobileDevice() {
        const state = await link_1.desktopMobileLink.unlink();
        this.invalidateMobileLinkValidation();
        await relay_1.desktopMobileRelay.clearPairingAuthorization();
        await pairing_1.desktopPairing.reset();
        return state;
    }
    subscribeMobilePairingState(listener) {
        return pairing_1.desktopPairing.subscribe(listener);
    }
    suspendMobileRelay() {
        relay_1.desktopMobileRelay.suspend();
    }
    resumeMobileRelay() {
        const context = this.mobileTrustedDeviceContext;
        if (!context?.trusted || context.needsBind) {
            relay_1.desktopMobileRelay.resume();
            return;
        }
        this.verifiedMobileLinkSessionId = undefined;
        relay_1.desktopMobileRelay.prepareContext(context);
        void this.verifyMobileLink(context, true);
    }
    setMobileRelayActivity(mode) {
        relay_1.desktopMobileRelay.setActivity(mode);
    }
    resetForAccountChange() {
        this.clearMobileTrustedDeviceContext();
        this.stopRuntime();
        externalMessageGateway_1.externalMessageGateway.resetForAccountChange();
    }
    stopAll() {
        this.stopRuntime();
        pairing_1.desktopPairing.dispose();
        externalMessageGateway_1.externalMessageGateway.stop();
    }
    stopRuntime() {
        this.lastTrustedMobileSessionId = undefined;
        this.mobileTrustedDeviceContext = undefined;
        this.invalidateMobileLinkValidation();
        this.stopWeixinConnector();
        this.stopLarkConnector();
        this.stopWecomConnector();
        this.stopDingtalkConnector();
        relay_1.desktopMobileRelay.stop();
        device_1.desktopTrustedDevice.stop();
    }
    invalidateMobileLinkValidation() {
        this.mobileLinkValidationGeneration += 1;
        this.verifiedMobileLinkSessionId = undefined;
        this.mobileLinkValidation = undefined;
        if (this.mobileLinkRevalidationTimer)
            clearTimeout(this.mobileLinkRevalidationTimer);
        this.mobileLinkRevalidationTimer = undefined;
    }
    activateTrustedMobileContext(context) {
        this.mobileTrustedDeviceContext = { ...context };
        if (this.lastTrustedMobileSessionId && this.lastTrustedMobileSessionId !== context.sessionId) {
            void pairing_1.desktopPairing.reset();
        }
        this.lastTrustedMobileSessionId = context.sessionId;
        if (this.verifiedMobileLinkSessionId === context.sessionId) {
            relay_1.desktopMobileRelay.updateContext(context);
            this.scheduleMobileLinkRevalidation(context);
            return;
        }
        relay_1.desktopMobileRelay.prepareContext(context);
        void this.verifyMobileLink(context);
    }
    verifyMobileLink(context, resumeAfterValidation = false) {
        const active = this.mobileLinkValidation;
        if (active?.sessionId === context.sessionId) {
            if (!resumeAfterValidation)
                return active.promise;
            return active.promise.finally(() => this.resumeRelayForCurrentContext(context));
        }
        const generation = ++this.mobileLinkValidationGeneration;
        const promise = link_1.desktopMobileLink
            .getStatus()
            .then(async (state) => {
            if (!this.isCurrentMobileLinkValidation(context, generation))
                return;
            if (!state.bound) {
                await this.handleMobileUnlinked();
                return;
            }
            this.verifiedMobileLinkSessionId = context.sessionId;
            relay_1.desktopMobileRelay.updateContext(context, { verifiedLink: true });
        })
            .catch(() => undefined)
            .finally(() => {
            if (this.mobileLinkValidation?.promise === promise) {
                this.mobileLinkValidation = undefined;
            }
            if (this.isVerifiedMobileLinkContext(context)) {
                this.scheduleMobileLinkRevalidation(context);
            }
            if (resumeAfterValidation)
                this.resumeRelayForCurrentContext(context);
        });
        this.mobileLinkValidation = { sessionId: context.sessionId, promise };
        return promise;
    }
    isCurrentMobileLinkValidation(context, generation) {
        return (generation === this.mobileLinkValidationGeneration &&
            this.mobileTrustedDeviceContext?.sessionId === context.sessionId &&
            this.mobileTrustedDeviceContext.trusted &&
            !this.mobileTrustedDeviceContext.needsBind);
    }
    isVerifiedMobileLinkContext(context) {
        return (this.verifiedMobileLinkSessionId === context.sessionId &&
            this.mobileTrustedDeviceContext?.sessionId === context.sessionId &&
            this.mobileTrustedDeviceContext.trusted &&
            !this.mobileTrustedDeviceContext.needsBind);
    }
    scheduleMobileLinkRevalidation(context) {
        if (!this.isVerifiedMobileLinkContext(context))
            return;
        if (this.mobileLinkRevalidationTimer)
            clearTimeout(this.mobileLinkRevalidationTimer);
        this.mobileLinkRevalidationTimer = setTimeout(() => {
            this.mobileLinkRevalidationTimer = undefined;
            if (!this.isVerifiedMobileLinkContext(context))
                return;
            void this.verifyMobileLink(context);
        }, MOBILE_LINK_REVALIDATION_INTERVAL_MS);
    }
    async handleMobileUnlinked() {
        // An unbound device can still be pairing. Only a lost established link resets pairing.
        const wasBound = Boolean(this.verifiedMobileLinkSessionId);
        this.invalidateMobileLinkValidation();
        await Promise.allSettled([
            relay_1.desktopMobileRelay.clearPairingAuthorization(),
            ...(wasBound ? [pairing_1.desktopPairing.reset()] : []),
        ]);
    }
    resumeRelayForCurrentContext(context) {
        if (this.mobileTrustedDeviceContext?.sessionId === context.sessionId &&
            this.mobileTrustedDeviceContext.trusted &&
            !this.mobileTrustedDeviceContext.needsBind) {
            relay_1.desktopMobileRelay.resume();
        }
    }
}
exports.remoteGatewayManager = new RemoteGatewayManager();
//# sourceMappingURL=index.js.map