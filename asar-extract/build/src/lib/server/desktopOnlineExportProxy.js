"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDesktopOnlineExportTarget = getDesktopOnlineExportTarget;
exports.proxyDesktopOnlineExportRequest = proxyDesktopOnlineExportRequest;
const desktopAppMode_1 = require("../desktopAppMode");
const desktopOnlineOrigin_1 = require("../desktopOnlineOrigin");
// 固定白名单，避免把本地 Next 服务变成任意地址代理。
const DESKTOP_ONLINE_EXPORT_PATHS = new Set([
    '/api/docx',
    '/api/pdf',
    '/api/pptx',
    '/api/screenshot',
]);
const REQUEST_HEADERS_TO_FORWARD = [
    'accept',
    'accept-language',
    'content-type',
    'user-agent',
];
const RESPONSE_HEADERS_TO_FORWARD = [
    'cache-control',
    'content-disposition',
    'content-type',
];
function getDesktopOnlineExportTarget(pathname, requestOrigin, options) {
    if (!(options?.desktopClient || (0, desktopAppMode_1.isDesktopOnlinePlusMode)()) ||
        !DESKTOP_ONLINE_EXPORT_PATHS.has(pathname)) {
        return null;
    }
    const remoteOrigin = (0, desktopOnlineOrigin_1.getDesktopOnlineExternalOrigin)();
    if (!remoteOrigin || (0, desktopOnlineOrigin_1.normalizeOrigin)(requestOrigin) === remoteOrigin) {
        return null;
    }
    return (0, desktopOnlineOrigin_1.getDesktopOnlineExternalUrl)(pathname);
}
async function proxyDesktopOnlineExportRequest(request, pathname, options) {
    // online_plus 的渲染页仍在 localhost；服务端转发可复用线上导出能力并避开浏览器 CORS。
    const target = getDesktopOnlineExportTarget(pathname, new URL(request.url).origin, options);
    if (!target) {
        return null;
    }
    const headers = new Headers();
    for (const name of REQUEST_HEADERS_TO_FORWARD) {
        const value = request.headers.get(name);
        if (value)
            headers.set(name, value);
    }
    headers.set('x-officev3-desktop-export-proxy', 'true');
    try {
        const upstream = await fetch(target, {
            method: request.method,
            headers,
            body: await request.arrayBuffer(),
            redirect: 'manual',
        });
        const responseHeaders = new Headers();
        for (const name of RESPONSE_HEADERS_TO_FORWARD) {
            const value = upstream.headers.get(name);
            if (value)
                responseHeaders.set(name, value);
        }
        responseHeaders.set('x-officev3-export-source', 'online');
        return new Response(upstream.body, {
            status: upstream.status,
            statusText: upstream.statusText,
            headers: responseHeaders,
        });
    }
    catch (error) {
        console.error('[desktop-online-export] 线上导出请求失败', { pathname, target, error });
        return Response.json({
            message: '线上导出服务连接失败，请检查网络后重试',
            error: error instanceof Error ? error.message : String(error),
        }, { status: 502, headers: { 'x-officev3-export-source': 'online' } });
    }
}
//# sourceMappingURL=desktopOnlineExportProxy.js.map