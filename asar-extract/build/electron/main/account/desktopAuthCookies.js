"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DESKTOP_AUTH_COOKIE_ORIGIN = void 0;
exports.getDesktopAuthCookie = getDesktopAuthCookie;
exports.setDesktopAuthCookie = setDesktopAuthCookie;
const electron_1 = require("electron");
exports.DESKTOP_AUTH_COOKIE_ORIGIN = (process.env.NEXT_PUBLIC_DESKTOP_REMOTE_MAIN_SITE_URL ||
    process.env.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN ||
    process.env.NEXT_PUBLIC_MAIN_SITE_URL ||
    'https://xiaohuanxiong.com').replace(/\/+$/, '');
async function getDesktopAuthCookie(name) {
    const cookies = await electron_1.session.defaultSession.cookies.get({
        url: `${exports.DESKTOP_AUTH_COOKIE_ORIGIN}/`,
        name,
    });
    return cookies[0];
}
async function setDesktopAuthCookie(name, value, previous) {
    const secure = new URL(exports.DESKTOP_AUTH_COOKIE_ORIGIN).protocol === 'https:';
    await electron_1.session.defaultSession.cookies.set({
        url: `${exports.DESKTOP_AUTH_COOKIE_ORIGIN}/`,
        name,
        value,
        path: previous?.path || '/',
        secure,
        httpOnly: previous?.httpOnly ?? false,
        sameSite: previous?.sameSite,
        expirationDate: Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60,
    });
}
//# sourceMappingURL=desktopAuthCookies.js.map