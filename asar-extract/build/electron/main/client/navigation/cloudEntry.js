"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveClientCloudEntry = resolveClientCloudEntry;
const DEFAULT_CLOUD_ORIGIN = 'https://xiaohuanxiong.com';
/** Resolve the product's fixed Web entry; renderer never supplies a destination URL. */
function resolveClientCloudEntry(environment = {}) {
    const raw = (environment.NEXT_PUBLIC_MAIN_SITE_URL || DEFAULT_CLOUD_ORIGIN).trim();
    let url;
    try {
        url = new URL(raw);
    }
    catch {
        return DEFAULT_CLOUD_ORIGIN;
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
        return DEFAULT_CLOUD_ORIGIN;
    const host = url.hostname.toLowerCase();
    if (host !== 'xiaohuanxiong.com' && !host.endsWith('.xiaohuanxiong.com'))
        return DEFAULT_CLOUD_ORIGIN;
    return url.origin;
}
//# sourceMappingURL=cloudEntry.js.map