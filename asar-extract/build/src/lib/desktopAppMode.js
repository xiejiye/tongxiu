"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DESKTOP_APP_MODE_LOCAL_ONLY = exports.DESKTOP_APP_MODE_ONLINE_PLUS = void 0;
exports.normalizeDesktopAppMode = normalizeDesktopAppMode;
exports.getDesktopAppMode = getDesktopAppMode;
exports.isDesktopOnlinePlusMode = isDesktopOnlinePlusMode;
exports.isDesktopClientAuthEnabled = isDesktopClientAuthEnabled;
exports.isDesktopTokenBridgeEnabled = isDesktopTokenBridgeEnabled;
exports.canStartDesktopLogin = canStartDesktopLogin;
exports.isDesktopLocalOnlyMode = isDesktopLocalOnlyMode;
exports.shouldUseLocalLargeFeatureByDefault = shouldUseLocalLargeFeatureByDefault;
exports.DESKTOP_APP_MODE_ONLINE_PLUS = 'online_plus';
exports.DESKTOP_APP_MODE_LOCAL_ONLY = 'local_only';
function normalizeDesktopAppMode(value) {
    if (value === exports.DESKTOP_APP_MODE_ONLINE_PLUS) {
        return exports.DESKTOP_APP_MODE_ONLINE_PLUS;
    }
    return exports.DESKTOP_APP_MODE_LOCAL_ONLY;
}
function getDesktopAppMode() {
    return normalizeDesktopAppMode(process.env.NEXT_PUBLIC_DESKTOP_APP_MODE);
}
function isDesktopOnlinePlusMode() {
    return (process.env.NEXT_PUBLIC_IS_ELECTRON === 'true' &&
        getDesktopAppMode() === exports.DESKTOP_APP_MODE_ONLINE_PLUS);
}
function isDesktopClientAuthEnabled() {
    return isDesktopOnlinePlusMode() && process.env.NEXT_PUBLIC_DESKTOP_CLIENT_AUTH === 'true';
}
function isDesktopTokenBridgeEnabled() {
    return isDesktopOnlinePlusMode() && process.env.NEXT_PUBLIC_DESKTOP_TOKEN_BRIDGE === 'true';
}
function canStartDesktopLogin() {
    return isDesktopClientAuthEnabled() && isDesktopTokenBridgeEnabled();
}
function isDesktopLocalOnlyMode() {
    return (process.env.NEXT_PUBLIC_IS_ELECTRON === 'true' &&
        getDesktopAppMode() === exports.DESKTOP_APP_MODE_LOCAL_ONLY);
}
function shouldUseLocalLargeFeatureByDefault() {
    return isDesktopLocalOnlyMode();
}
//# sourceMappingURL=desktopAppMode.js.map