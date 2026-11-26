"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isMobileRelaySessionId = isMobileRelaySessionId;
exports.isExternalSessionId = isExternalSessionId;
exports.isExternalSessionRecord = isExternalSessionRecord;
/** Mobile Relay persists interactive local conversations under reserved IDs. */
function isMobileRelaySessionId(value) {
    return typeof value === 'string' && /^remote-mobile-[a-z0-9-]+$/i.test(value);
}
/** External conversations keep their remote identity in the shared local history store. */
function isExternalSessionId(value) {
    return (typeof value === 'string' &&
        /^remote-(?:weixin|wecom|lark|dingtalk|local_http)-[a-f0-9]+$/i.test(value));
}
function isExternalSessionRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const record = value;
    return (isExternalSessionId(record.id) &&
        record.readonly === true &&
        typeof record.source === 'string' &&
        record.id.toLowerCase().startsWith(`remote-${record.source.toLowerCase()}-`));
}
//# sourceMappingURL=external-session.js.map