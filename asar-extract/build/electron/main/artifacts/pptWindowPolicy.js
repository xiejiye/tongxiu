"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isSameOriginPptWindowUrl = isSameOriginPptWindowUrl;
exports.createPptWindowOpenHandlerResponse = createPptWindowOpenHandlerResponse;
const PPT_ROUTE_PATTERN = /^\/ppt\/[^/]+\/?$/;
function isSameOriginPptWindowUrl(targetUrl, openerUrl) {
    try {
        const target = new URL(targetUrl);
        const opener = new URL(openerUrl);
        const isSameOrigin = target.protocol === opener.protocol && target.host === opener.host;
        return isSameOrigin && PPT_ROUTE_PATTERN.test(target.pathname);
    }
    catch {
        return false;
    }
}
function createPptWindowOpenHandlerResponse({ targetUrl, openerUrl, preloadPath, session, }) {
    if (!isSameOriginPptWindowUrl(targetUrl, openerUrl)) {
        return { action: 'allow' };
    }
    return {
        action: 'allow',
        overrideBrowserWindowOptions: {
            webPreferences: {
                preload: preloadPath,
                contextIsolation: true,
                nodeIntegration: false,
                session,
            },
        },
    };
}
//# sourceMappingURL=pptWindowPolicy.js.map