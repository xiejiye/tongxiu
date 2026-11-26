"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDesktopLoginCallback = isDesktopLoginCallback;
exports.desktopLoginCode = desktopLoginCode;
exports.desktopLoginUrl = desktopLoginUrl;
exports.createWebLogin = createWebLogin;
const node_crypto_1 = require("node:crypto");
const accountRequests_1 = require("./accountRequests");
const webLoginLoopback_1 = require("./webLoginLoopback");
const web_login_1 = require("../../../../shared/client/web-login");
function isDesktopLoginCallback(raw) {
    try {
        const url = new URL(raw);
        return (url.protocol === 'office-raccoon:' && url.hostname === 'auth' && url.pathname === '/callback');
    }
    catch {
        return false;
    }
}
function desktopLoginCode(raw) {
    if (!isDesktopLoginCallback(raw))
        throw new Error('登录回调地址无效');
    const url = new URL(raw), values = url.searchParams.getAll('code');
    if (url.username ||
        url.password ||
        url.port ||
        url.hash ||
        values.length !== 1 ||
        !values[0].trim() ||
        values[0].length > 8192)
        throw new Error('授权回调缺少有效 code，请重新登录。');
    return values[0].trim();
}
function desktopLoginUrl(base, language = 'zh') {
    const url = new URL('/authorize', base);
    if (url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        !(url.hostname === 'xiaohuanxiong.com' || url.hostname.endsWith('.xiaohuanxiong.com')))
        throw new Error('网页登录地址无效');
    url.search = new URLSearchParams({
        login_source: 'desktop',
        appname: web_login_1.webLoginResources[(0, web_login_1.webLoginLanguage)(language)].appName,
    }).toString();
    return url.toString();
}
/** Current profile owns the code exchange; never sends codes or tokens to renderer events. */
function createWebLogin(options) {
    let status = { phase: 'idle' }, retired = false, generation = 0;
    const seen = new Set();
    const pending = new Set();
    let loopbackAttempt;
    let callbackWait;
    function clearCallbackWait() {
        if (!callbackWait)
            return;
        clearTimeout(callbackWait.timer);
        callbackWait.finish();
        callbackWait = undefined;
    }
    const snapshot = () => structuredClone(status);
    const publish = (value) => {
        if (value.phase !== 'waiting' || value.mode === 'loopback')
            clearCallbackWait();
        status = value;
        options.emit?.(snapshot());
        return snapshot();
    };
    const check = (owner) => {
        if (retired || generation !== owner)
            throw new Error('登录请求已关闭');
    };
    function cancelLoopback() {
        loopbackAttempt?.abort();
        loopbackAttempt = undefined;
    }
    function compatibilityFailure(owner, reason = 'failed') {
        if (retired || generation !== owner)
            return;
        const copy = web_login_1.webLoginResources[(0, web_login_1.webLoginLanguage)(options.language?.())].compatibility;
        publish({ phase: 'error', mode: 'loopback', compatibilityError: reason, error: copy[reason] });
    }
    function track(task) {
        pending.add(task);
        void task.finally(() => pending.delete(task)).catch(() => { });
    }
    async function startLoopback(owner, guard) {
        const attempt = new AbortController();
        loopbackAttempt = attempt;
        let url = options.oauthUrl
            ? new URL(options.loginUrl)
            : new URL(desktopLoginUrl(options.loginUrl, options.language?.()));
        const receiver = await (0, webLoginLoopback_1.startDesktopLoginLoopback)({
            signal: attempt.signal,
            authorizationOrigin: url.origin,
            timeoutMs: options.loopbackTimeoutMs ?? (options.oauthUrl ? 600000 : undefined),
            oauth: Boolean(options.oauthUrl),
            renderResult: options.renderResult,
            language: options.language?.(),
            onCode: async (code, signal) => {
                const current = () => {
                    check(owner);
                    guard();
                    attempt.signal.throwIfAborted();
                    signal.throwIfAborted();
                };
                current();
                const digest = (0, node_crypto_1.createHash)('sha256').update(code).digest('hex');
                if (seen.has(digest))
                    throw new Error('Authorization code already used');
                seen.add(digest);
                if (seen.size > 32)
                    seen.delete(seen.values().next().value);
                publish({ phase: 'exchanging', mode: 'loopback' });
                try {
                    const account = await options.authenticate(code, current);
                    current();
                    publish({ phase: 'complete', account });
                }
                catch (reason) {
                    if (!retired && generation === owner && !attempt.signal.aborted && !signal.aborted)
                        publish({
                            phase: 'error',
                            mode: 'loopback',
                            compatibilityError: 'failed',
                            error: web_login_1.webLoginResources[(0, web_login_1.webLoginLanguage)(options.language?.())].compatibility.failed,
                            ...(reason instanceof accountRequests_1.AccountRequestError && reason.businessCode
                                ? { errorCode: reason.businessCode }
                                : {}),
                        });
                    throw new Error('Authorization code exchange failed');
                }
            },
        });
        check(owner);
        guard();
        if (options.oauthUrl)
            url = new URL(options.oauthUrl(receiver.redirect));
        else {
            url.searchParams.set('desktop_callback', 'loopback');
            url.searchParams.set('redirect', receiver.redirect);
            url.searchParams.set('state', receiver.state);
        }
        publish({ phase: 'waiting', mode: 'loopback' });
        // Return the status promptly so cancellation never waits on an external launcher.
        track((async () => {
            try {
                await Promise.race([options.open(url.href), receiver.result]);
                const result = await receiver.result;
                if (!result.success && status.phase !== 'error')
                    compatibilityFailure(owner, result.reason === 'timeout' ? 'timeout' : 'failed');
            }
            catch {
                compatibilityFailure(owner);
            }
            finally {
                attempt.abort();
                if (loopbackAttempt === attempt)
                    loopbackAttempt = undefined;
            }
        })());
        return snapshot();
    }
    return {
        snapshot,
        async start(guard, mode) {
            guard();
            if (retired)
                throw new Error('登录请求已关闭');
            if (mode &&
                !options.preferLoopback &&
                !['linux', 'win32'].includes(options.platform || process.platform))
                throw new Error('Compatibility sign-in is only available on Windows and Linux');
            if (mode === 'cancel-loopback') {
                if (loopbackAttempt) {
                    generation++;
                    cancelLoopback();
                    publish({ phase: 'idle' });
                }
                return snapshot();
            }
            if (status.phase === 'opening' || status.phase === 'exchanging')
                return snapshot();
            if (mode === 'loopback' && loopbackAttempt)
                return snapshot();
            const owner = ++generation;
            cancelLoopback();
            publish({ phase: 'opening', ...(mode ? { mode } : {}) });
            try {
                if (mode === 'loopback' || options.preferLoopback)
                    return await startLoopback(owner, guard);
                if (!(await options.ensureProtocol())) {
                    check(owner);
                    return publish({ phase: 'idle' });
                }
                check(owner);
                guard();
                // Publish before opening: a fast OS callback must not be overwritten by waiting.
                publish({ phase: 'waiting' });
                const callbackFinished = new Promise(finish => {
                    const timer = setTimeout(() => {
                        if (!retired && generation === owner && status.phase === 'waiting' && !status.mode)
                            publish({
                                phase: 'error',
                                callbackError: 'timeout',
                                error: web_login_1.webLoginResources[(0, web_login_1.webLoginLanguage)(options.language?.())].callbackTimeout,
                            });
                    }, 300000);
                    timer.unref();
                    callbackWait = { timer, finish };
                });
                // Release the account mutation queue and renderer promptly, even if the OS
                // launcher stalls. Callback completion or cancellation also settles this task.
                track((async () => {
                    try {
                        await Promise.race([
                            options.open(desktopLoginUrl(options.loginUrl, options.language?.())),
                            callbackFinished,
                        ]);
                        check(owner);
                        guard();
                    }
                    catch {
                        if (!retired && owner === generation && status.phase === 'waiting' && !status.mode)
                            publish({ phase: 'error', error: '无法打开网页登录，请重试。' });
                    }
                })());
                return snapshot();
            }
            catch {
                if (mode === 'loopback' || options.preferLoopback) {
                    if (owner === generation)
                        cancelLoopback();
                    compatibilityFailure(owner);
                    return snapshot();
                }
                if (!retired && owner === generation)
                    return publish({ phase: 'error', error: '无法打开网页登录，请重试。' });
                return snapshot();
            }
        },
        handle(raw) {
            // A delayed protocol launch from an earlier attempt cannot replace active loopback login.
            if (options.preferLoopback || loopbackAttempt)
                return Promise.resolve(false);
            if (!isDesktopLoginCallback(raw))
                return Promise.resolve(false);
            const task = (async () => {
                if (retired || status.phase === 'exchanging')
                    return true;
                let code;
                try {
                    code = desktopLoginCode(raw);
                }
                catch {
                    publish({ phase: 'error', error: '授权回调无效，请重新发起网页登录。' });
                    return true;
                }
                const digest = (0, node_crypto_1.createHash)('sha256').update(code).digest('hex');
                if (seen.has(digest))
                    return true;
                seen.add(digest);
                if (seen.size > 32)
                    seen.delete(seen.values().next().value);
                const owner = ++generation;
                cancelLoopback();
                publish({ phase: 'exchanging' });
                try {
                    const account = await options.authenticate(code, () => check(owner));
                    check(owner);
                    publish({ phase: 'complete', account });
                }
                catch (reason) {
                    if (!retired && owner === generation)
                        publish({
                            phase: 'error',
                            error: '网页登录未完成或授权码已失效，请重新登录。',
                            ...(reason instanceof accountRequests_1.AccountRequestError && reason.businessCode
                                ? { errorCode: reason.businessCode }
                                : {}),
                        });
                }
                return true;
            })();
            track(task);
            return task;
        },
        reset() {
            generation++;
            cancelLoopback();
            if (!retired)
                publish({ phase: 'idle' });
        },
        retire() {
            retired = true;
            generation++;
            clearCallbackWait();
            cancelLoopback();
        },
        async settled() {
            await Promise.allSettled([...pending]);
        },
    };
}
//# sourceMappingURL=webLogin.js.map