"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDesktopOnlineExternalUrl = exports.getDesktopOnlineExternalBaseUrl = exports.getDesktopOnlineExternalOrigin = exports.isLocalHttpOrigin = exports.normalizeOrigin = void 0;
const DEFAULT_DESKTOP_ONLINE_EXTERNAL_ORIGIN = 'https://xiaohuanxiong.com';
const getDesktopOnlineRoutePrefix = () => {
    const prefix = process.env.NEXT_PUBLIC_DESKTOP_REMOTE_ROUTE_PREFIX ?? '/work';
    return `/${prefix}`.replace(/\/{2,}/g, '/').replace(/\/$/, '');
};
const normalizeOrigin = (origin) => {
    return origin?.replace(/\/+$/, '') || '';
};
exports.normalizeOrigin = normalizeOrigin;
const isLocalHttpOrigin = (origin) => {
    return /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/.*)?$/i.test(origin);
};
exports.isLocalHttpOrigin = isLocalHttpOrigin;
const getDesktopOnlineExternalOrigin = () => {
    const candidates = [
        process.env.NEXT_PUBLIC_DESKTOP_REMOTE_MAIN_SITE_URL,
        process.env.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN,
        process.env.NEXT_PUBLIC_MAIN_SITE_URL,
    ];
    const remoteOrigin = candidates
        .map(exports.normalizeOrigin)
        .find(origin => origin && !(0, exports.isLocalHttpOrigin)(origin));
    return remoteOrigin || DEFAULT_DESKTOP_ONLINE_EXTERNAL_ORIGIN;
};
exports.getDesktopOnlineExternalOrigin = getDesktopOnlineExternalOrigin;
const getDesktopOnlineExternalBaseUrl = () => `${(0, exports.getDesktopOnlineExternalOrigin)()}${getDesktopOnlineRoutePrefix()}`;
exports.getDesktopOnlineExternalBaseUrl = getDesktopOnlineExternalBaseUrl;
/** Apply the remote route prefix once, as Office's addRoutePrefix does. */
const getDesktopOnlineExternalUrl = (pathname) => {
    const url = new URL(pathname, `${(0, exports.getDesktopOnlineExternalOrigin)()}/`);
    if (/^[a-z][a-z\d+.-]*:/i.test(pathname) || pathname.startsWith('//'))
        return url.href;
    const prefix = getDesktopOnlineRoutePrefix();
    if (prefix && url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) {
        url.pathname = `${prefix}${url.pathname}`;
    }
    return url.href;
};
exports.getDesktopOnlineExternalUrl = getDesktopOnlineExternalUrl;
//# sourceMappingURL=desktopOnlineOrigin.js.map