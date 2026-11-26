"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueDesktopLogin = queueDesktopLogin;
exports.openDesktopLogin = openDesktopLogin;
exports.finishDesktopLogin = finishDesktopLogin;
const electron_1 = require("electron");
const desktopAuthState_1 = require("./desktopAuthState");
const iamToken_1 = require("../../../shared/client/iamToken");
const scheduleAuth_1 = require("../schedules/scheduleAuth");
const DESKTOP_AUTH_PARAMS = new URLSearchParams({
    login_source: 'desktop',
    appname: '办公小浣熊客户端',
});
const DESKTOP_AUTH_PATH = '/authorize';
const TIMEOUT_MS = 15_000;
/** 后端约定：授权码不存在、过期或已消费。 */
const AUTHORIZATION_CODE_NOT_FOUND = 200035;
let pendingCode = null;
let loggingIn = false;
function getDesktopAuthUrl() {
    const url = new URL(DESKTOP_AUTH_PATH, process.env.NEXT_PUBLIC_LOGIN_URL);
    url.search = DESKTOP_AUTH_PARAMS.toString();
    return url.toString();
}
/** 从客户端回调深链中取出一次性登录 code。 */
function parseDesktopLoginCode(rawUrl) {
    try {
        const url = new URL(rawUrl);
        if (url.protocol !== 'office-raccoon:' ||
            url.hostname !== 'auth' ||
            url.pathname !== '/callback') {
            return null;
        }
        return url.searchParams.get('code')?.trim() || '';
    }
    catch {
        return null;
    }
}
/** 用 code 换取 token，并写入既有桌面登录态。 */
async function exchangeDesktopLoginCode(code) {
    const url = `${(0, scheduleAuth_1.getAuthApiUrl)()}/login_with_authorization_code`;
    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ authorization_code: code }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    }
    catch (error) {
        console.warn('[desktop-auth] token exchange request failed', {
            url,
            errorName: error instanceof Error ? error.name : undefined,
            errorMessage: error instanceof Error ? error.message : String(error),
        });
        throw error;
    }
    const responseText = await response.text();
    let payload = {};
    let invalidJson = false;
    try {
        payload = responseText ? JSON.parse(responseText) : {};
    }
    catch {
        invalidJson = true;
    }
    const data = payload.data;
    if (payload.code === AUTHORIZATION_CODE_NOT_FOUND ||
        !response.ok ||
        !data?.access_token ||
        payload.code !== 0 ||
        ((0, iamToken_1.isIamToken)(data.access_token)
            ? !(0, iamToken_1.iamTokenIsValid)(data.access_token, process.env.NEXT_PUBLIC_IAM_ISSUER ||
                `${new URL(process.env.NEXT_PUBLIC_LOGIN_URL).host}/iam`)
            : !data.refresh_token)) {
        console.warn('[desktop-auth] token exchange rejected', {
            url,
            httpStatus: response.status,
            httpStatusText: response.statusText,
            responseCode: payload.code,
            responseMessage: payload.message,
            requestId: response.headers.get('x-request-id'),
            contentType: response.headers.get('content-type'),
            responseBodyLength: responseText.length,
            invalidJson,
            hasAccessToken: Boolean(data?.access_token),
            hasRefreshToken: Boolean(data?.refresh_token),
        });
        if (payload.code === AUTHORIZATION_CODE_NOT_FOUND) {
            throw new Error('授权码已失效，请重新发起网页登录。');
        }
        throw new Error(payload.message === 'internal_server_error'
            ? '登录服务异常，请稍后重试。'
            : payload.message || '登录服务暂时不可用，请稍后重试。');
    }
    const { access_token: accessToken, office_identity: officeIdentity, office_org_name: officeOrgName, office_org_role: officeOrgRole, } = data;
    await (0, desktopAuthState_1.updateDesktopAuthState)({
        accessToken,
        refreshToken: (0, iamToken_1.isIamToken)(accessToken) ? undefined : data.refresh_token,
        officeIdentity,
        officeOrgName,
        officeOrgRole,
    });
}
/** 接收回调深链；兑换前以最新 code 为准，兑换中保留当前请求。 */
function queueDesktopLogin(rawUrl) {
    const code = parseDesktopLoginCode(rawUrl);
    if (code === null)
        return false;
    if (!loggingIn) {
        pendingCode = code;
    }
    return true;
}
/** 在系统浏览器打开固定的网页登录页；尚未兑换 code 时允许重新发起。 */
async function openDesktopLogin() {
    if (loggingIn) {
        await electron_1.dialog.showMessageBox({
            type: 'info',
            title: '网页登录进行中',
            message: '请在浏览器中完成登录。',
            buttons: ['知道了'],
            defaultId: 0,
            noLink: true,
        });
        return { success: false, error: 'desktop login already in progress' };
    }
    try {
        await electron_1.shell.openExternal(getDesktopAuthUrl());
        return { success: true };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn('[desktop-auth] failed to open web login', { error: message });
        await electron_1.dialog.showMessageBox({
            type: 'warning',
            title: '无法打开登录页',
            message: '请检查网络后重试。',
            buttons: ['知道了'],
            defaultId: 0,
            noLink: true,
        });
        return { success: false, error: message };
    }
}
/** 兑换已暂存的 code，成功后通知调用方恢复主窗口。 */
async function finishDesktopLogin(onSuccess) {
    if (loggingIn || pendingCode === null)
        return;
    const code = pendingCode;
    pendingCode = null;
    loggingIn = true;
    try {
        if (!code) {
            throw new Error('授权回调缺少 code');
        }
        await exchangeDesktopLoginCode(code);
        onSuccess();
    }
    catch (error) {
        const message = error instanceof DOMException && error.name === 'TimeoutError'
            ? '网页登录请求超时，请检查网络后重试。'
            : error instanceof Error
                ? error.message
                : '网页登录未完成，请重新发起登录。';
        console.warn('[desktop-auth] web login failed', {
            error: message,
        });
        await electron_1.dialog.showMessageBox({
            type: 'warning',
            title: '网页登录失败',
            message,
            buttons: ['知道了'],
            defaultId: 0,
            noLink: true,
        });
    }
    finally {
        loggingIn = false;
    }
}
//# sourceMappingURL=desktopLogin.js.map