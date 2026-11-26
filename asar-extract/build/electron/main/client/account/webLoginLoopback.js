"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startDesktopLoginLoopback = startDesktopLoginLoopback;
const node_crypto_1 = require("node:crypto");
const node_http_1 = require("node:http");
const web_login_1 = require("../../../../shared/client/web-login");
function escapeHtml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[character]);
}
function parseCallback(rawUrl, authority, state) {
    try {
        if (!rawUrl.startsWith('/auth/callback?') || rawUrl.length > 8192)
            return null;
        const url = new URL(rawUrl, `http://${authority}`);
        const receivedState = url.searchParams.get('state') || '';
        const code = url.searchParams.get('code') || '';
        if (url.origin !== `http://${authority}` ||
            url.pathname !== '/auth/callback' ||
            url.hash ||
            [...url.searchParams.keys()].some(key => !['code', 'state'].includes(key)) ||
            url.searchParams.getAll('state').length !== 1 ||
            url.searchParams.getAll('code').length !== 1 ||
            !/^[a-f0-9]{64}$/.test(receivedState) ||
            !(0, node_crypto_1.timingSafeEqual)(Buffer.from(receivedState), Buffer.from(state)) ||
            !code.trim() ||
            code.length > 4096 ||
            // eslint-disable-next-line no-control-regex -- Reject decoded control characters in authorization codes.
            /[\x00-\x1f\x7f]/.test(code))
            return null;
        return code;
    }
    catch {
        return null;
    }
}
/** OAuth 服务不回传本机 state；一次性随机路径承担当前请求的绑定。 */
function parseOAuthCallback(raw, authority, callbackPath) {
    try {
        if (!raw.startsWith(`${callbackPath}?`) || raw.length > 8192)
            return null;
        const url = new URL(raw, `http://${authority}`);
        const codes = [...url.searchParams.entries()];
        if (url.origin !== `http://${authority}` ||
            url.pathname !== callbackPath ||
            url.hash ||
            codes.length !== 1 ||
            !['authorization_code', 'code'].includes(codes[0][0]))
            return null;
        const code = codes[0][1];
        // eslint-disable-next-line no-control-regex
        if (!code.trim() || code.length > 4096 || /[\x00-\x1f\x7f]/.test(code))
            return null;
        return code.trim();
    }
    catch {
        return null;
    }
}
/** Temporary, single-use receiver. Never serves credentials or accepts a remote bind address. */
async function startDesktopLoginLoopback(options) {
    const language = (0, web_login_1.webLoginLanguage)(options.language);
    const copy = web_login_1.webLoginResources[language].callback;
    const state = (0, node_crypto_1.randomBytes)(32).toString('hex');
    const callbackPath = options.oauth ? `/oauth/callback/${state}` : '/auth/callback';
    const controller = new AbortController();
    let consumed = false;
    let stopped = false;
    let authority = '';
    let resolveResult;
    const result = new Promise(resolve => {
        resolveResult = resolve;
    });
    const respond = (response, status, message, sent) => {
        response.writeHead(status, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': `default-src 'none'; frame-ancestors 'none'; base-uri 'none'${options.renderResult ? "; img-src data:; style-src 'unsafe-inline'" : ''}`,
            'X-Content-Type-Options': 'nosniff',
            Connection: 'close',
        });
        response.end(options.renderResult?.({ status, message, language }) ??
            `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${escapeHtml(copy.title)}</title><h1>${escapeHtml(message)}</h1><p>${escapeHtml(copy.returnToApp)}</p></html>`, sent);
    };
    const finish = (value, destroyConnections = false) => {
        if (stopped)
            return;
        stopped = true;
        clearTimeout(timer);
        controller.abort();
        options.signal.removeEventListener('abort', cancel);
        server.close();
        if (destroyConnections)
            server.closeAllConnections();
        resolveResult(value);
    };
    const cancel = () => finish({ success: false, reason: 'canceled' }, true);
    const server = (0, node_http_1.createServer)({ maxHeaderSize: 8192 }, async (request, response) => {
        if (request.method !== 'GET' ||
            request.headers.host !== authority ||
            request.socket.remoteAddress !== '127.0.0.1' ||
            (request.headers.origin && request.headers.origin !== options.authorizationOrigin) ||
            (request.headers['sec-fetch-dest'] && request.headers['sec-fetch-dest'] !== 'document') ||
            !request.url?.startsWith('/') ||
            request.url.startsWith('//') ||
            request.url.length > 8192) {
            respond(response, 403, copy.invalid);
            return;
        }
        const code = options.oauth
            ? parseOAuthCallback(request.url, authority, callbackPath)
            : parseCallback(request.url, authority, state);
        if (code === null) {
            respond(response, 400, copy.invalid);
            return;
        }
        if (consumed || stopped) {
            respond(response, 409, copy.used);
            return;
        }
        consumed = true;
        try {
            await options.onCode(code, controller.signal);
            if (stopped)
                return;
            // 内嵌品牌图片可能超过 socket 缓冲区；结果页写完后再关闭一次性服务。
            respond(response, 200, copy.success, () => finish({ success: true }));
        }
        catch {
            if (stopped)
                return;
            respond(response, 502, copy.failed, () => finish({ success: false, reason: 'failed' }));
        }
    });
    server.maxConnections = 8;
    server.headersTimeout = 5000;
    server.requestTimeout = 10000;
    server.setTimeout(20000, socket => socket.destroy());
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.removeListener('error', reject);
            resolve();
        });
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
        server.close();
        throw new Error('Loopback unavailable');
    }
    authority = `127.0.0.1:${address.port}`;
    server.on('error', () => finish({ success: false, reason: 'failed' }, true));
    options.signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => finish({ success: false, reason: 'timeout' }, true), options.timeoutMs ?? 300000);
    timer.unref();
    if (options.signal.aborted)
        cancel();
    return { redirect: `http://${authority}${callbackPath}`, state, result };
}
//# sourceMappingURL=webLoginLoopback.js.map