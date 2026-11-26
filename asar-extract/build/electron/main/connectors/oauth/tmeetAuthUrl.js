"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findTrustedTmeetAuthUrl = findTrustedTmeetAuthUrl;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
function findTrustedTmeetAuthUrl(text) {
    for (const match of text.matchAll(URL_PATTERN)) {
        const candidate = match[0].replace(/[),.;\]]+$/, '');
        try {
            const url = new URL(candidate);
            if (url.protocol === 'https:' && url.hostname.toLowerCase() === 'meeting.tencent.com') {
                return url.toString();
            }
        }
        catch {
            // Never open an untrusted URL emitted by a child process.
        }
    }
    return null;
}
//# sourceMappingURL=tmeetAuthUrl.js.map