"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isExternalDesktopSessionId = isExternalDesktopSessionId;
const EXTERNAL_DESKTOP_SESSION_ID_PATTERN = /^remote-(weixin|wecom|lark|dingtalk|local_http)-/;
function isExternalDesktopSessionId(sessionId) {
    return EXTERNAL_DESKTOP_SESSION_ID_PATTERN.test(String(sessionId || '').trim());
}
//# sourceMappingURL=sessionIds.js.map