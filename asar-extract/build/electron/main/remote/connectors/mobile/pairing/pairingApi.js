"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopPairingApi = exports.DesktopPairingApiError = void 0;
const node_crypto_1 = require("node:crypto");
const desktopTrustedDeviceApi_1 = require("../device/desktopTrustedDeviceApi");
const PAIRING_STATUSES = new Set([
    'pending',
    'confirmed',
    'expired',
    'canceled',
]);
const DEFAULT_PAIRING_REQUEST_TIMEOUT_MS = 15_000;
const PAIRING_SCAN_CLIENT_KINDS = new Set([
    'mobile_app',
    'mini_program',
    'any',
]);
function trimTrailingSlash(value) {
    return value.replace(/\/+$/, '');
}
class DesktopPairingApiError extends Error {
    status;
    code;
    constructor(message, details = {}) {
        super(message);
        this.name = 'DesktopPairingApiError';
        this.status = details.status;
        this.code = details.code;
    }
    toJSON() {
        return { name: this.name, message: this.message, status: this.status, code: this.code };
    }
}
exports.DesktopPairingApiError = DesktopPairingApiError;
class DesktopPairingApi {
    baseUrl;
    fetchImpl;
    randomUUID;
    timeoutMs;
    constructor(options = {}) {
        this.baseUrl = trimTrailingSlash(options.baseUrl || (0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)());
        this.fetchImpl = options.fetchImpl || fetch;
        this.randomUUID = options.randomUUID || node_crypto_1.randomUUID;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_PAIRING_REQUEST_TIMEOUT_MS;
    }
    async createPairing(request) {
        const payload = await this.request('/device_pairings', request, 'POST', {
            scan_client_kind: request.scanClientKind,
        });
        const pairingId = this.readRequiredString(payload, 'pairing_id', 'pairingId');
        const qrNonce = this.readRequiredString(payload, 'qr_nonce', 'qrNonce');
        const expiresAt = this.readRequiredString(payload, 'expires_at', 'expiresAt');
        const status = this.readRequiredString(payload, 'status');
        const scanClientKind = this.readScanClientKind(payload);
        if (!pairingId ||
            !qrNonce ||
            !expiresAt ||
            Number.isNaN(Date.parse(expiresAt)) ||
            scanClientKind !== request.scanClientKind ||
            status !== 'pending') {
            throw new DesktopPairingApiError('服务器返回的配对数据无效', {
                code: 'invalid_pairing_response',
            });
        }
        return { pairingId, qrNonce, expiresAt, scanClientKind, status };
    }
    async getCurrentPairing(request) {
        const payload = await this.request('/device_pairings/current', request, 'GET');
        if (payload.has_active_pairing === false)
            return undefined;
        if (payload.has_active_pairing !== true)
            throw this.invalidPairingResponse();
        const pairing = this.readRecord(payload.pairing);
        if (!pairing)
            throw this.invalidPairingResponse();
        const pairingId = this.readRequiredString(pairing, 'pairing_id', 'pairingId');
        const expiresAt = this.readRequiredString(pairing, 'expires_at', 'expiresAt');
        const status = this.readRequiredString(pairing, 'status');
        const scanClientKind = this.readScanClientKind(pairing);
        if (!pairingId ||
            !expiresAt ||
            Number.isNaN(Date.parse(expiresAt)) ||
            !scanClientKind ||
            status !== 'pending') {
            throw this.invalidPairingResponse();
        }
        return { pairingId, expiresAt, scanClientKind, status };
    }
    async getPairingStatus(pairingId, request) {
        const payload = await this.request(`/device_pairings/${encodeURIComponent(pairingId)}/status`, request, 'GET');
        return this.readPairingStatus(payload);
    }
    async cancelPairing(pairingId, request) {
        const payload = await this.request(`/device_pairings/${encodeURIComponent(pairingId)}/cancel`, request, 'POST');
        return this.readPairingStatus(payload);
    }
    async request(endpoint, request, method, requestBody) {
        const body = method === 'POST' ? JSON.stringify(requestBody || {}) : undefined;
        const controller = new AbortController();
        let rejectInterruption;
        let interrupted = false;
        const interruption = new Promise((_resolve, reject) => {
            rejectInterruption = reject;
        });
        const interrupt = (reason) => {
            if (interrupted)
                return;
            interrupted = true;
            controller.abort(reason);
            rejectInterruption(reason);
        };
        const abortFromCaller = () => {
            interrupt(request.signal?.reason ?? new DOMException('This operation was aborted', 'AbortError'));
        };
        if (request.signal?.aborted)
            abortFromCaller();
        else
            request.signal?.addEventListener('abort', abortFromCaller, { once: true });
        const timeout = setTimeout(() => interrupt(new DesktopPairingApiError('配对请求超时，请重试', { code: 'request_timeout' })), this.timeoutMs);
        try {
            return await Promise.race([
                (async () => {
                    const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
                        method,
                        headers: {
                            Authorization: `Bearer ${request.accessToken}`,
                            'Content-Type': 'application/json',
                            'X-Client-Platform': request.identity.clientPlatform,
                            'X-Client-Device-ID': request.identity.clientDeviceId,
                            'X-Client-Version': request.identity.clientVersion,
                            'X-Request-Id': this.randomUUID(),
                        },
                        body,
                        signal: controller.signal,
                    });
                    const rawPayload = await this.readJson(response);
                    if (interrupted)
                        throw controller.signal.reason;
                    const code = this.readServerCode(rawPayload);
                    if (!response.ok || (code !== undefined && code !== '0')) {
                        throw new DesktopPairingApiError(this.readMessage(rawPayload) || `配对请求失败（HTTP ${response.status}）`, { status: response.status, code });
                    }
                    return this.unwrapData(rawPayload);
                })(),
                interruption,
            ]);
        }
        finally {
            clearTimeout(timeout);
            request.signal?.removeEventListener('abort', abortFromCaller);
        }
    }
    async readJson(response) {
        try {
            const payload = (await response.json());
            return payload && typeof payload === 'object' && !Array.isArray(payload)
                ? payload
                : {};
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
        const data = payload.data;
        return data && typeof data === 'object' && !Array.isArray(data)
            ? data
            : payload;
    }
    readRecord(value) {
        return value && typeof value === 'object' && !Array.isArray(value)
            ? value
            : undefined;
    }
    readScanClientKind(payload) {
        const value = this.readRequiredString(payload, 'scan_client_kind', 'scanClientKind');
        return value && PAIRING_SCAN_CLIENT_KINDS.has(value)
            ? value
            : undefined;
    }
    readPairingStatus(payload) {
        const status = this.readRequiredString(payload, 'status');
        if (!status || !PAIRING_STATUSES.has(status)) {
            throw this.invalidPairingResponse('服务器返回的配对状态无效');
        }
        return status;
    }
    invalidPairingResponse(message = '服务器返回的配对数据无效') {
        return new DesktopPairingApiError(message, { code: 'invalid_pairing_response' });
    }
    readRequiredString(payload, ...keys) {
        for (const key of keys) {
            const value = payload[key];
            if (typeof value === 'string' && value.trim())
                return value.trim();
        }
        return undefined;
    }
    readServerCode(payload) {
        if (payload.code === undefined || payload.code === null)
            return undefined;
        return String(payload.code);
    }
    readMessage(payload) {
        return typeof payload.message === 'string' && payload.message.trim()
            ? payload.message.trim()
            : undefined;
    }
}
exports.DesktopPairingApi = DesktopPairingApi;
//# sourceMappingURL=pairingApi.js.map