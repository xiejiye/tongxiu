"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findTrustedKdocsAuthUrl = findTrustedKdocsAuthUrl;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
function findTrustedKdocsAuthUrl(text) {
    for (const match of text.matchAll(URL_PATTERN)) {
        try {
            const url = new URL(match[0].replace(/[),.;\]]+$/, ''));
            if (url.protocol === 'https:' &&
                url.hostname === 'mcp-center.wps.cn' &&
                url.pathname === '/kdocs-auth/auth-guide' &&
                /^[0-9a-f-]{36}$/i.test(url.searchParams.get('auth_code') ?? ''))
                return url.toString();
        }
        catch {
            /* Never open an untrusted CLI-supplied URL. */
        }
    }
    return null;
}
//# sourceMappingURL=kdocsAuthUrl.js.map