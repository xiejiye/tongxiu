"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopTrustedDeviceApi = exports.DesktopTrustedDeviceApiError = void 0;
exports.resolveDesktopAuthApiBaseUrl = resolveDesktopAuthApiBaseUrl;
const node_crypto_1 = require("node:crypto");
const DEFAULT_AUTH_ORIGIN = 'https://xiaohuanxiong.com';
const DEFAULT_AUTH_PREFIX = '/api/web/auth/v1';
function trimTrailingSlash(value) {
    return value.replace(/\/+$/, '');
}
function resolveDesktopAuthApiBaseUrl(environment = process.env) {
    const trustedDevicePrefix = environment.NEXT_PUBLIC_DESKTOP_TRUSTED_DEVICE_AUTH_API_PREFIX?.trim() || '';
    if (/^https?:\/\//.test(trustedDevicePrefix)) {
        return trimTrailingSlash(trustedDevicePrefix);
    }
    const explicitPrefix = environment.NEXT_PUBLIC_DESKTOP_REMOTE_AUTH_API_PREFIX?.trim() || '';
    const legacyPrefix = environment.NEXT_PUBLIC_AUTH_API_PREFIX?.trim() || '';
    const prefix = explicitPrefix || (/^https?:\/\//.test(legacyPrefix) ? legacyPrefix : DEFAULT_AUTH_PREFIX);
    if (/^https?:\/\//.test(prefix))
        return trimTrailingSlash(prefix);
    const origin = trimTrailingSlash(environment.NEXT_PUBLIC_DESKTOP_REMOTE_MAIN_SITE_URL?.trim() ||
        environment.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN?.trim() ||
        environment.NEXT_PUBLIC_MAIN_SITE_URL?.trim() ||
        DEFAULT_AUTH_ORIGIN);
    return `${origin}${prefix.startsWith('/') ? prefix : `/${prefix}`}`;
}
class DesktopTrustedDeviceApiError extends Error {
    details;
    constructor(message, details = {}) {
        super(message);
        this.details = details;
        this.name = 'DesktopTrustedDeviceApiError';
    }
    get status() {
        return this.details.status;
    }
    get code() {
        return this.details.code;
    }
    toJSON() {
        return {
            name: this.name,
            message: this.message,
            status: this.status,
            code: this.code,
            endpoint: this.details.endpoint,
            requestId: this.details.requestId,
            serverDetails: this.details.serverDetails,
        };
    }
}
exports.DesktopTrustedDeviceApiError = DesktopTrustedDeviceApiError;
class DesktopTrustedDeviceApi {
    baseUrl;
    fetchImpl;
    randomUUID;
    onRequestFailure;
    constructor(options = {}) {
        this.baseUrl = trimTrailingSlash(options.baseUrl || resolveDesktopAuthApiBaseUrl());
        this.fetchImpl = options.fetchImpl || fetch;
        this.randomUUID = options.randomUUID || node_crypto_1.randomUUID;
        this.onRequestFailure = options.onRequestFailure || (() => undefined);
    }
    async bindCurrentDevice(request) {
        const payload = await this.request('/devices_current_bind', request, {
            body: JSON.stringify({
                client_device_id_source: 'unknown',
                client_device_id: request.identity.clientDeviceId,
                client_platform: request.identity.clientPlatform,
                client_version: request.identity.clientVersion,
                device_name: request.identity.deviceName,
                os: request.identity.os,
                os_version: request.identity.osVersion,
                application: 'desktop',
                push_permission: 'unknown',
            }),
        });
        const deviceId = typeof payload.device_id === 'string' ? payload.device_id.trim() : '';
        if (!deviceId) {
            throw new DesktopTrustedDeviceApiError('服务器未返回可信设备 ID', {
                code: 'invalid_device_response',
            });
        }
        return { deviceId };
    }
    async heartbeat(request) {
        await this.request('/devices_current_heartbeat', request);
    }
    async request(endpoint, request, init = {}) {
        const requestId = this.randomUUID();
        const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${request.accessToken}`,
                'Content-Type': 'application/json',
                'X-Client-Platform': request.identity.clientPlatform,
                'X-Client-Device-ID': request.identity.clientDeviceId,
                'X-Client-Version': request.identity.clientVersion,
                'X-Request-Id': requestId,
            },
            signal: request.signal,
            ...init,
        });
        const rawPayload = await this.readJson(response);
        const serverCode = this.readServerCode(rawPayload);
        if (!response.ok || (serverCode !== undefined && serverCode !== '0')) {
            const error = new DesktopTrustedDeviceApiError(this.readMessage(rawPayload) || `可信设备请求失败（HTTP ${response.status}）`, {
                status: response.status,
                code: serverCode,
                endpoint,
                requestId,
                serverDetails: this.readServerDetails(rawPayload),
            });
            this.onRequestFailure(error.toJSON());
            throw error;
        }
        return this.unwrapData(rawPayload);
    }
    async readJson(response) {
        try {
            const payload = (await response.json());
            return payload && typeof payload === 'object' && !Array.isArray(payload)
                ? payload
                : {};
        }
        catch {
            return {};
        }
    }
    unwrapData(payload) {
        const data = payload.data;
        return data && typeof data === 'object' && !Array.isArray(data)
            ? data
            : payload;
    }
    readServerCode(payload) {
        if (payload.code === undefined || payload.code === null)
            return undefined;
        return String(payload.code);
    }
    readMessage(payload) {
        return typeof payload.message === 'string' ? payload.message : undefined;
    }
    readServerDetails(payload) {
        const details = payload.details;
        if (typeof details === 'string') {
            try {
                const parsed = JSON.parse(details);
                if (parsed && typeof parsed === 'object') {
                    return JSON.stringify(this.redactServerDetailValue(parsed)).slice(0, 2_000);
                }
            }
            catch {
                // Plain diagnostic text is sanitized below.
            }
            return this.sanitizeServerDetails(details);
        }
        if (!details || typeof details !== 'object')
            return undefined;
        try {
            return JSON.stringify(this.redactServerDetailValue(details)).slice(0, 2_000);
        }
        catch {
            return undefined;
        }
    }
    redactServerDetailValue(value, depth = 0) {
        if (depth >= 8)
            return '[TRUNCATED]';
        if (Array.isArray(value)) {
            return value.slice(0, 100).map(item => this.redactServerDetailValue(item, depth + 1));
        }
        if (!value || typeof value !== 'object') {
            return typeof value === 'string' ? this.sanitizeServerDetails(value) : value;
        }
        return Object.fromEntries(Object.entries(value)
            .slice(0, 100)
            .map(([key, item]) => [
            key,
            /^(authorization|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|cookie|set-cookie|password|client[_-]?secret|secret)$/i.test(key)
                ? '[REDACTED]'
                : this.redactServerDetailValue(item, depth + 1),
        ]));
    }
    sanitizeServerDetails(value) {
        return value
            .replace(/["']?\bauthorization\b["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\r\n,;}]+)/gi, 'authorization=[REDACTED]')
            .replace(/["']?\b(access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|cookie|password|client[_-]?secret|secret)\b["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1=[REDACTED]')
            .replace(/\bBearer\s+[^\s,;}"]+/gi, 'Bearer [REDACTED]')
            .slice(0, 2_000);
    }
}
exports.DesktopTrustedDeviceApi = DesktopTrustedDeviceApi;
//# sourceMappingURL=desktopTrustedDeviceApi.js.map