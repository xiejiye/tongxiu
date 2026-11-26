"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTrustedLarkAuthUrl = isTrustedLarkAuthUrl;
exports.findTrustedLarkAuthUrl = findTrustedLarkAuthUrl;
const TRUSTED_LARK_AUTH_HOSTS = new Set([
    'accounts.feishu.cn',
    'accounts.larksuite.com',
    'open.feishu.cn',
    'open.larksuite.com',
]);
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
const TRAILING_URL_PUNCTUATION = /[),.;\]]+$/;
function normalizeUrlCandidate(candidate) {
    return candidate.replace(TRAILING_URL_PUNCTUATION, '');
}
function isTrustedLarkAuthUrl(rawUrl) {
    try {
        const parsed = new URL(normalizeUrlCandidate(rawUrl));
        return (parsed.protocol === 'https:' && TRUSTED_LARK_AUTH_HOSTS.has(parsed.hostname.toLowerCase()));
    }
    catch {
        return false;
    }
}
function findTrustedLarkAuthUrl(text) {
    for (const match of text.matchAll(URL_PATTERN)) {
        const url = normalizeUrlCandidate(match[0]);
        if (isTrustedLarkAuthUrl(url))
            return url;
    }
    return null;
}
//# sourceMappingURL=larkAuthUrl.js.map