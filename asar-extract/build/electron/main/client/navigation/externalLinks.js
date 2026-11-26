"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientExternalLink = clientExternalLink;
/** Native validation is independent of renderer link classification. */
function clientExternalLink(value) {
    if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u0020\u007f]/.test(value))
        throw new Error('外部链接无效');
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error('只支持不含登录凭据的 HTTP 或 HTTPS 链接');
    return url.href;
}
//# sourceMappingURL=externalLinks.js.map