"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.desktopTrustedDevice = void 0;
exports.getDesktopDeviceIdentity = getDesktopDeviceIdentity;
const node_os_1 = __importDefault(require("node:os"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const desktopDeviceIdentity_1 = require("./desktopDeviceIdentity");
const desktopTrustedDeviceApi_1 = require("./desktopTrustedDeviceApi");
const desktopTrustedDeviceManager_1 = require("./desktopTrustedDeviceManager");
const enterprise_1 = require("../../../../../../shared/client/enterprise");
const scheduleAuth_1 = require("../../../../schedules/scheduleAuth");
const trustedDeviceApi = new desktopTrustedDeviceApi_1.DesktopTrustedDeviceApi({
    onRequestFailure(details) {
        electron_log_1.default.warn('[mobile-remote][trusted-device] request failed', details);
    },
});
let identityStore;
async function getDesktopDeviceIdentity() {
    identityStore ||= new desktopDeviceIdentity_1.DesktopDeviceIdentityStore({
        userDataPath: (0, desktopDeviceIdentity_1.resolveDesktopDeviceIdentityDataPath)({
            appDataPath: electron_1.app.getPath('appData'),
            enterpriseId: enterprise_1.enterprise.enterpriseId,
        }),
        appVersion: electron_1.app.getVersion(),
        platform: process.platform,
        hostname: node_os_1.default.hostname(),
        osRelease: node_os_1.default.release(),
    });
    return identityStore.getIdentity();
}
const trustedDeviceManager = new desktopTrustedDeviceManager_1.DesktopTrustedDeviceManager({
    auth: {
        getAccessToken(options = {}) {
            return options.refreshIfNeeded ? (0, scheduleAuth_1.getFreshDesktopAccessToken)() : (0, scheduleAuth_1.getDesktopAccessToken)();
        },
    },
    getIdentity: getDesktopDeviceIdentity,
    api: trustedDeviceApi,
});
trustedDeviceManager.subscribe(state => {
    const details = {
        status: state.status,
        clientPlatform: state.clientPlatform,
        lastHeartbeatAt: state.lastHeartbeatAt,
        message: state.message,
    };
    if (state.status === 'degraded' ||
        state.status === 'authentication_required' ||
        state.status === 'device_mismatch' ||
        state.status === 'error') {
        electron_log_1.default.warn('[mobile-remote][trusted-device] state changed', details);
    }
});
exports.desktopTrustedDevice = {
    syncContext(context) {
        trustedDeviceManager.start();
        trustedDeviceManager.updateContext(context);
        return trustedDeviceManager.getState();
    },
    clearContext() {
        trustedDeviceManager.clearContext();
        return trustedDeviceManager.getState();
    },
    stop() {
        trustedDeviceManager.stop();
    },
    getState() {
        return trustedDeviceManager.getState();
    },
    subscribe(listener) {
        return trustedDeviceManager.subscribe(listener);
    },
};
//# sourceMappingURL=index.js.map