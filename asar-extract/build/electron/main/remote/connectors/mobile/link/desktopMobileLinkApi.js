"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopMobileLinkApi = exports.DesktopMobileLinkApiError = void 0;
exports.resolveDesktopMobileLinkApiBaseUrl = resolveDesktopMobileLinkApiBaseUrl;
const desktopTrustedDeviceApi_1 = require("../device/desktopTrustedDeviceApi");
const DEFAULT_TIMEOUT_MS = 15_000;
const MOBILE_LINK_PATH = '/device-link/mobile';
const MOBILE_APP_CLIENT_PLATFORMS = new Set([
    'app-ios',
    'app-android',
    'mobile-ios',
    'mobile-android',
]);
function trimTrailingSlash(value) {
    return value.replace(/\/+$/, '');
}
function resolveDesktopMobileLinkApiBaseUrl(environment = process.env) {
    const authBaseUrl = new URL((0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)(environment));
    return `${authBaseUrl.origin}/api/web/desktop/v1`;
}
class DesktopMobileLinkApiError extends Error {
    status;
    code;
    constructor(message, details = {}) {
        super(message);
        this.name = 'DesktopMobileLinkApiError';
        this.status = details.status;
        this.code = details.code;
    }
}
exports.DesktopMobileLinkApiError = DesktopMobileLinkApiError;
class DesktopMobileLinkApi {
    baseUrl;
    fetchImpl;
    timeoutMs;
    constructor(options = {}) {
        this.baseUrl = trimTrailingSlash(options.baseUrl || resolveDesktopMobileLinkApiBaseUrl());
        this.fetchImpl = options.fetchImpl || fetch;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    }
    async getStatus(request) {
        const payload = await this.request('GET', request);
        if (payload.bound === false)
            return { bound: false };
        if (payload.bound !== true)
            throw this.invalidResponse();
        const mobile = this.readRecord(payload.mobile);
        if (!mobile)
            throw this.invalidResponse();
        return { bound: true, mobile: this.readMobile(mobile) };
    }
    async unlink(request) {
        const payload = await this.request('DELETE', request);
        if (typeof payload.unlinked !== 'boolean')
            throw this.invalidResponse();
        return { bound: false };
    }
    async request(method, request) {
        const controller = new AbortController();
        const abortFromCaller = () => controller.abort(request.signal?.reason);
        if (request.signal?.aborted)
            abortFromCaller();
        else
            request.signal?.addEventListener('abort', abortFromCaller, { once: true });
        const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
        const url = `${this.baseUrl}${MOBILE_LINK_PATH}`;
        try {
            const response = await this.fetchImpl(url, {
                method,
                headers: {
                    Authorization: `Bearer ${request.accessToken}`,
                    'X-Client-Platform': request.clientPlatform,
                },
                signal: controller.signal,
            });
            const rawPayload = await this.readJson(response);
            const code = this.readServerCode(rawPayload);
            const ok = response.ok && (code === undefined || code === '0');
            if (!ok) {
                throw new DesktopMobileLinkApiError(this.readString(rawPayload, 'message') ||
                    `移动设备授权请求失败（HTTP ${response.status}）`, { status: response.status, code });
            }
            return this.unwrapData(rawPayload);
        }
        finally {
            clearTimeout(timeout);
            request.signal?.removeEventListener('abort', abortFromCaller);
        }
    }
    readMobile(payload) {
        const activeSessionCount = this.readNonNegativeInteger(payload.active_session_count);
        const application = this.readString(payload, 'application');
        const clientPlatform = this.readString(payload, 'client_platform');
        const clientVersion = this.readString(payload, 'client_version');
        const deviceName = this.readString(payload, 'device_name');
        const os = this.readString(payload, 'os');
        const osVersion = this.readString(payload, 'os_version');
        const clientKind = clientPlatform ? this.readClientKind(clientPlatform) : undefined;
        if (activeSessionCount === undefined ||
            !application ||
            !clientPlatform ||
            (!clientVersion && clientKind !== 'ai_glasses') ||
            (!deviceName && clientKind !== 'ai_glasses') ||
            (!os && clientKind !== 'ai_glasses') ||
            (!osVersion && clientKind !== 'ai_glasses')) {
            throw this.invalidResponse();
        }
        return {
            activeSessionCount,
            application,
            clientKind: clientKind || 'unknown',
            clientPlatform,
            clientVersion: clientVersion || '',
            deviceName: deviceName || '',
            lastSeenAt: this.readString(payload, 'last_seen_at'),
            linkedAt: this.readString(payload, 'linked_at'),
            os: os || '',
            osVersion: osVersion || '',
        };
    }
    readClientKind(clientPlatform) {
        const normalized = clientPlatform.trim().toLowerCase();
        if (normalized === 'ai-glasses')
            return 'ai_glasses';
        if (normalized === 'miniapp-wechat')
            return 'mini_program';
        if (MOBILE_APP_CLIENT_PLATFORMS.has(normalized))
            return 'mobile_app';
        return 'unknown';
    }
    async readJson(response) {
        try {
            const payload = (await response.json());
            return this.readRecord(payload) || {};
        }
        catch (error) {
            if (error?.name === 'AbortError')
                throw error;
            if (error instanceof SyntaxError)
                return {};
            throw error;
        }
    }
    unwrapData(payload) {
        return this.readRecord(payload.data) || payload;
    }
    readRecord(value) {
        return value && typeof value === 'object' && !Array.isArray(value)
            ? value
            : undefined;
    }
    readString(payload, key) {
        const value = payload[key];
        return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    }
    readNonNegativeInteger(value) {
        return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
    }
    readServerCode(payload) {
        if (payload.code === undefined || payload.code === null)
            return undefined;
        return String(payload.code);
    }
    invalidResponse() {
        return new DesktopMobileLinkApiError('服务器返回的移动设备授权数据无效', {
            code: 'invalid_mobile_link_response',
        });
    }
}
exports.DesktopMobileLinkApi = DesktopMobileLinkApi;
//# sourceMappingURL=desktopMobileLinkApi.js.map