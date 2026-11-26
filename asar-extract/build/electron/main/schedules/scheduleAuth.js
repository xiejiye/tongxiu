"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerDesktopAccessTokenProvider = registerDesktopAccessTokenProvider;
exports.getAuthApiUrl = getAuthApiUrl;
exports.ensureScheduleBoxAgentAuthFresh = ensureScheduleBoxAgentAuthFresh;
exports.getFreshDesktopAccessToken = getFreshDesktopAccessToken;
exports.getDesktopAccessToken = getDesktopAccessToken;
exports.prepareBoxAgentAuthForWarmup = prepareBoxAgentAuthForWarmup;
const electron_log_1 = __importDefault(require("electron-log"));
const jwt_decode_1 = require("jwt-decode");
const iamToken_1 = require("../../../shared/client/iamToken");
const desktopAuthState_1 = require("../account/desktopAuthState");
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
class AuthRefreshError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
const TOKEN_REFRESH_WINDOW_SECONDS = 300;
const AUTH_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_REMOTE_AUTH_API_PREFIX = '/api/web/auth/v1';
const COOKIE_URL_FALLBACK = 'https://xiaohuanxiong.com';
const TRANSIENT_AUTH_FILE_ERROR_CODES = new Set(['EACCES', 'EBUSY', 'EEXIST', 'EPERM']);
const AUTH_FILE_RETRY_DELAYS_MS = [20, 50, 100, 200];
const trimTrailingSlash = (value) => value.replace(/\/+$/, '');
let refreshInFlight = null;
let tokenProvider;
let providerRevision = 0;
/** The desktop host owns token rotation and persistence for all native consumers. */
function registerDesktopAccessTokenProvider(provider) {
    tokenProvider = provider;
    const owner = ++providerRevision;
    return () => {
        if (providerRevision === owner) {
            tokenProvider = undefined;
            providerRevision++;
        }
    };
}
function authOwnerCheck(initial) {
    const owner = providerRevision;
    return (expected = initial) => {
        const current = (0, desktopAuthState_1.readDesktopAuthState)();
        if (owner !== providerRevision ||
            ['accessToken', 'refreshToken', 'officeIdentity', 'officeOrgName', 'officeOrgRole'].some(field => current[field] !== expected[field]))
            throw new Error('登录态刷新失败，请稍后重试');
    };
}
const delay = (delayMs) => new Promise(resolve => setTimeout(resolve, delayMs));
async function retryTransientAuthFileOperation(operation) {
    for (let attempt = 0;; attempt += 1) {
        try {
            return await operation();
        }
        catch (error) {
            const code = error?.code || '';
            const retryDelayMs = AUTH_FILE_RETRY_DELAYS_MS[attempt];
            if (!TRANSIENT_AUTH_FILE_ERROR_CODES.has(code) || retryDelayMs === undefined) {
                throw error;
            }
            await delay(retryDelayMs);
        }
    }
}
function getAccessTokenState(token) {
    try {
        const { exp } = (0, jwt_decode_1.jwtDecode)(token);
        if (!exp)
            return { state: 'needs-refresh' };
        const now = Math.floor(Date.now() / 1000);
        if (now + ((0, iamToken_1.isIamToken)(token) ? 0 : TOKEN_REFRESH_WINDOW_SECONDS) >= exp) {
            return { state: 'needs-refresh' };
        }
        return { state: 'ready' };
    }
    catch {
        return { state: 'needs-refresh' };
    }
}
function getRemoteAuthOrigin() {
    return trimTrailingSlash(process.env.NEXT_PUBLIC_DESKTOP_REMOTE_MAIN_SITE_URL ||
        process.env.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN ||
        process.env.NEXT_PUBLIC_MAIN_SITE_URL ||
        process.env.NEXT_PUBLIC_SERVERSIDE_API_URL ||
        '');
}
function getAuthApiUrl() {
    const explicitAuthApi = process.env.NEXT_PUBLIC_DESKTOP_REMOTE_AUTH_API_PREFIX || '';
    const legacyAuthApi = process.env.NEXT_PUBLIC_AUTH_API_PREFIX || '';
    const prefix = explicitAuthApi ||
        (legacyAuthApi.startsWith('http://') || legacyAuthApi.startsWith('https://')
            ? legacyAuthApi
            : DEFAULT_REMOTE_AUTH_API_PREFIX);
    if (prefix.startsWith('http://') || prefix.startsWith('https://')) {
        return trimTrailingSlash(prefix);
    }
    const remoteAuthOrigin = getRemoteAuthOrigin() || COOKIE_URL_FALLBACK;
    return `${remoteAuthOrigin}${prefix.startsWith('/') ? prefix : `/${prefix}`}`;
}
async function refreshAccessToken(refreshToken) {
    const controller = new AbortController();
    const cancelled = new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('登录态刷新失败，请稍后重试')), {
            once: true,
        });
    });
    const timer = setTimeout(() => controller.abort(), AUTH_REQUEST_TIMEOUT_MS);
    try {
        return await Promise.race([
            cancelled,
            (async () => {
                const response = await fetch(`${getAuthApiUrl()}/refresh`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refresh_token: refreshToken }),
                    signal: controller.signal,
                });
                if (!response.ok)
                    throw new AuthRefreshError(`刷新登录态失败（HTTP ${response.status}）`, response.status);
                return (await response.json());
            })(),
        ]);
    }
    finally {
        clearTimeout(timer);
    }
}
async function ensureScheduleBoxAgentAuthFresh() {
    const desktopAuthState = (0, desktopAuthState_1.readDesktopAuthState)();
    const accessToken = desktopAuthState.accessToken?.trim() || '';
    if (tokenProvider) {
        const token = await tokenProvider();
        if (!token)
            throw new Error('登录态已过期，请重新登录');
        return { refreshed: token !== accessToken, synced: true };
    }
    const check = authOwnerCheck(desktopAuthState);
    if (accessToken) {
        const tokenState = getAccessTokenState(accessToken);
        if (tokenState.state === 'ready') {
            await retryTransientAuthFileOperation(() => {
                check();
                return (0, boxAgentConfig_1.syncBoxAgentAuth)(accessToken);
            });
            return { refreshed: false, synced: true };
        }
    }
    if (refreshInFlight) {
        return refreshInFlight;
    }
    refreshInFlight = refreshAndSyncScheduleAuth();
    try {
        return await refreshInFlight;
    }
    finally {
        refreshInFlight = null;
    }
}
async function getFreshDesktopAccessToken() {
    if (tokenProvider) {
        const token = await tokenProvider((0, desktopAuthState_1.readDesktopAuthState)().accessToken);
        if (!token)
            throw new Error('登录态已过期，请重新登录');
        return token;
    }
    refreshInFlight ||= refreshAndSyncScheduleAuth();
    try {
        await refreshInFlight;
    }
    finally {
        refreshInFlight = null;
    }
    const accessToken = (0, desktopAuthState_1.readDesktopAuthState)().accessToken?.trim() || '';
    if (!accessToken) {
        throw new Error('登录态已过期，请重新登录');
    }
    return accessToken;
}
async function getDesktopAccessToken() {
    if (tokenProvider) {
        const token = await tokenProvider();
        if (!token)
            throw new Error('登录态已过期，请重新登录');
        return token;
    }
    const accessToken = (0, desktopAuthState_1.readDesktopAuthState)().accessToken?.trim() || '';
    if (accessToken) {
        const tokenState = getAccessTokenState(accessToken);
        if (tokenState.state === 'ready') {
            return accessToken;
        }
    }
    return getFreshDesktopAccessToken();
}
async function prepareBoxAgentAuthForWarmup(_options = {}) {
    const desktopAuthState = (0, desktopAuthState_1.readDesktopAuthState)();
    const accessToken = desktopAuthState.accessToken?.trim() || '';
    if (tokenProvider) {
        try {
            const token = await tokenProvider();
            return token
                ? { status: 'ready', refreshed: token !== accessToken, synced: true }
                : { status: 'missing', refreshed: false, synced: false };
        }
        catch (error) {
            return {
                status: 'failed',
                refreshed: false,
                synced: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    const check = authOwnerCheck(desktopAuthState);
    if (accessToken) {
        const tokenState = getAccessTokenState(accessToken);
        if (tokenState.state === 'ready') {
            try {
                await retryTransientAuthFileOperation(() => {
                    check();
                    return (0, boxAgentConfig_1.syncBoxAgentAuth)(accessToken);
                });
                return { status: 'ready', refreshed: false, synced: true };
            }
            catch (error) {
                electron_log_1.default.warn('[desktop-auth] failed to sync ready access token', {
                    error: error instanceof Error ? error.message : String(error),
                });
                return {
                    status: 'failed',
                    refreshed: false,
                    synced: false,
                    error: '本地登录状态同步失败，请稍后重试',
                };
            }
        }
    }
    if (refreshInFlight) {
        try {
            const result = await refreshInFlight;
            return { status: 'ready', ...result };
        }
        catch (error) {
            if (error instanceof Error && error.message.includes('登录态已过期')) {
                return { status: 'missing', refreshed: false, synced: false };
            }
            return {
                status: 'failed',
                refreshed: false,
                synced: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    refreshInFlight = refreshAndSyncScheduleAuth();
    try {
        const result = await refreshInFlight;
        return { status: 'ready', ...result };
    }
    catch (error) {
        if (error instanceof Error && error.message.includes('登录态已过期')) {
            return { status: 'missing', refreshed: false, synced: false };
        }
        electron_log_1.default.warn('box-agent 预热刷新登录态失败', {
            error: error instanceof Error ? error.message : String(error),
        });
        return {
            status: 'failed',
            refreshed: false,
            synced: false,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    finally {
        refreshInFlight = null;
    }
}
async function refreshAndSyncScheduleAuth() {
    const desktopAuthState = (0, desktopAuthState_1.readDesktopAuthState)();
    const check = authOwnerCheck(desktopAuthState);
    const refreshToken = desktopAuthState.refreshToken?.trim() || '';
    if (!refreshToken) {
        throw new Error('登录态已过期，请重新登录');
    }
    let refreshPayload;
    try {
        refreshPayload = await refreshAccessToken(refreshToken);
    }
    catch (error) {
        check();
        electron_log_1.default.warn('[scheduleManager] refresh access token failed', {
            error: error instanceof Error ? error.message : String(error),
        });
        if (error instanceof AuthRefreshError && error.status === 401) {
            await retryTransientAuthFileOperation(() => {
                check();
                return (0, boxAgentConfig_1.clearBoxAgentAuth)();
            });
            throw new Error('登录态已过期，请重新登录');
        }
        throw new Error('登录态刷新失败，请稍后重试');
    }
    check();
    const nextAccessToken = refreshPayload.data?.access_token?.trim() || '';
    const nextRefreshToken = refreshPayload.data?.refresh_token?.trim() || '';
    if (!nextAccessToken) {
        throw new Error('登录态刷新失败：服务器未返回新的 token');
    }
    const nextTokenState = getAccessTokenState(nextAccessToken);
    if (nextTokenState.state === 'needs-refresh') {
        throw new Error('登录态刷新失败：服务器返回的 token 不可用');
    }
    const rotated = {
        ...desktopAuthState,
        accessToken: nextAccessToken,
        ...(nextRefreshToken ? { refreshToken: nextRefreshToken } : {}),
    };
    await retryTransientAuthFileOperation(() => {
        check();
        return (0, desktopAuthState_1.updateDesktopAuthState)({
            accessToken: nextAccessToken,
            ...(nextRefreshToken ? { refreshToken: nextRefreshToken } : {}),
        });
    });
    await retryTransientAuthFileOperation(() => {
        check(rotated);
        return (0, boxAgentConfig_1.syncBoxAgentAuth)(nextAccessToken);
    });
    return { refreshed: true, synced: true };
}
//# sourceMappingURL=scheduleAuth.js.map