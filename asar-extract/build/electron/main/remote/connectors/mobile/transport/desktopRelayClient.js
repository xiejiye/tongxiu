"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeviceLinkUnavailableError = void 0;
exports.readDeviceLinkUnavailableCode = readDeviceLinkUnavailableCode;
exports.isDeviceLinkUnavailableError = isDeviceLinkUnavailableError;
class DeviceLinkUnavailableError extends Error {
    code;
    name = 'DeviceLinkUnavailableError';
    constructor(code, message = code) {
        super(message);
        this.code = code;
    }
}
exports.DeviceLinkUnavailableError = DeviceLinkUnavailableError;
function readDeviceLinkUnavailableCode(error) {
    if (error instanceof DeviceLinkUnavailableError)
        return error.code;
    const root = isRecord(error) ? error : {};
    const data = isRecord(root.data) ? root.data : {};
    const values = [
        root.message,
        root.code,
        root.error_code,
        data.message,
        data.code,
        data.error_code,
    ];
    if (values.some(value => matchesDeviceLinkCode(value, 'DEVICE_LINK_REQUIRED', 200813))) {
        return 'DEVICE_LINK_REQUIRED';
    }
    if (values.some(value => matchesDeviceLinkCode(value, 'DEVICE_LINK_REVOKED', 200814))) {
        return 'DEVICE_LINK_REVOKED';
    }
    return undefined;
}
function matchesDeviceLinkCode(value, symbolicCode, businessCode) {
    if (value === businessCode)
        return true;
    if (typeof value !== 'string')
        return false;
    const normalized = value.trim();
    if (normalized.toUpperCase() === symbolicCode || normalized === String(businessCode))
        return true;
    return new RegExp(`(?:^|_)CODE_${businessCode}(?:_|$)`, 'i').test(normalized);
}
function isDeviceLinkUnavailableError(error) {
    return Boolean(readDeviceLinkUnavailableCode(error));
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=desktopRelayClient.js.map