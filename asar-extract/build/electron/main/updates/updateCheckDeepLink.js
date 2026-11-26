"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEEP_LINK_PROTOCOL = void 0;
exports.normalizeManualUpdateCheckSource = normalizeManualUpdateCheckSource;
exports.parseUpdateCheckDeepLink = parseUpdateCheckDeepLink;
exports.findDeepLinkUrl = findDeepLinkUrl;
exports.DEEP_LINK_PROTOCOL = 'office-raccoon';
function normalizeManualUpdateCheckSource(value) {
    return value === 'settings' || value === 'notification' ? value : 'sidebar';
}
function parseUpdateCheckDeepLink(rawUrl) {
    try {
        const url = new URL(rawUrl);
        if (url.protocol !== `${exports.DEEP_LINK_PROTOCOL}:` ||
            url.hostname !== 'check-update' ||
            (url.pathname !== '' && url.pathname !== '/')) {
            return null;
        }
        return {
            type: 'check-update',
            source: 'notification',
        };
    }
    catch {
        return null;
    }
}
function findDeepLinkUrl(commandLine) {
    return commandLine.find(arg => arg.startsWith(`${exports.DEEP_LINK_PROTOCOL}://`)) || null;
}
//# sourceMappingURL=updateCheckDeepLink.js.map