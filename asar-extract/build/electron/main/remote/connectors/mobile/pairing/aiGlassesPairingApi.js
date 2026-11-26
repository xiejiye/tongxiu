"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopAIGlassesPairingApi = void 0;
const node_crypto_1 = require("node:crypto");
const desktopTrustedDeviceApi_1 = require("../device/desktopTrustedDeviceApi");
const pairingApi_1 = require("./pairingApi");
const STATUSES = new Set([
    'pending',
    'processing',
    'confirmed',
    'canceled',
    'expired',
    'failed',
]);
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_INTERVAL_MS = 2_000;
function trimTrailingSlash(value) {
    return value.replace(/\/+$/, '');
}
class DesktopAIGlassesPairingApi {
    baseUrl;
    fetchImpl;
    randomUUID;
    timeoutMs;
    constructor(options = {}) {
        this.baseUrl = trimTrailingSlash(options.baseUrl || (0, desktopTrustedDeviceApi_1.resolveDesktopAuthApiBaseUrl)());
        this.fetchImpl = options.fetchImpl || fetch;
        this.randomUUID = options.randomUUID || node_crypto_1.randomUUID;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    }
    async createPairing(request) {
        return this.readPairing(await this.request('/ai_glasses/pairings', request, 'POST'), true);
    }
    async getCurrentPairing(request) {
        const payload = await this.request('/ai_glasses/pairings/current', request, 'GET');
        if (payload.has_active_pairing === false)
            return undefined;
        if (payload.has_active_pairing !== true)
            throw this.invalidResponse();
        const pairing = this.readRecord(payload.pairing);
        if (!pairing)
            throw this.invalidResponse();
        return this.readPairing(pairing, true);
    }
    async getPairingStatus(pairingId, request) {
        return this.readPairing(await this.request(`/ai_glasses/pairings/${encodeURIComponent(pairingId)}/status`, request, 'GET'));
    }
    async cancelPairing(pairingId, request) {
        return this.readPairing(await this.request(`/ai_glasses/pairings/${encodeURIComponent(pairingId)}/cancel`, request, 'POST'));
    }
    async request(endpoint, request, method) {
        const controller = new AbortController();
        const abortFromCaller = () => controller.abort(request.signal?.reason);
        if (request.signal?.aborted)
            abortFromCaller();
        else
            request.signal?.addEventListener('abort', abortFromCaller, { once: true });
        let timedOut = false;
        const timeout = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, this.timeoutMs);
        try {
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
                signal: controller.signal,
            });
            const rawPayload = await this.readJson(response);
            const code = this.readServerCode(rawPayload);
            if (!response.ok || (code !== undefined && code !== '0')) {
                throw new pairingApi_1.DesktopPairingApiError(this.readString(rawPayload, 'message') ||
                    `AI 眼镜配对请求失败（HTTP ${response.status}）`, { status: response.status, code });
            }
            return this.unwrapData(rawPayload);
        }
        catch (error) {
            if (timedOut) {
                throw new pairingApi_1.DesktopPairingApiError('AI 眼镜配对请求超时，请重试', {
                    code: 'request_timeout',
                });
            }
            throw error;
        }
        finally {
            clearTimeout(timeout);
            request.signal?.removeEventListener('abort', abortFromCaller);
        }
    }
    readPairing(payload, requirePendingQr = false) {
        const pairingId = this.readString(payload, 'pairing_id', 'pairingId');
        const status = this.readString(payload, 'status');
        const qrText = this.readString(payload, 'qr_content', 'qrContent');
        const expiresAt = this.readString(payload, 'expires_at', 'expiresAt');
        const pollInterval = payload.poll_interval_ms ?? payload.pollIntervalMs;
        const pollIntervalMs = typeof pollInterval === 'number' && Number.isFinite(pollInterval) && pollInterval > 0
            ? Math.min(pollInterval, 30_000)
            : DEFAULT_POLL_INTERVAL_MS;
        if (!pairingId ||
            !status ||
            !STATUSES.has(status) ||
            (expiresAt !== undefined && Number.isNaN(Date.parse(expiresAt))) ||
            (requirePendingQr && status === 'pending' && !qrText)) {
            throw this.invalidResponse();
        }
        return {
            pairingId,
            qrText,
            status,
            expiresAt,
            pollIntervalMs,
            failureCode: this.readString(payload, 'failure_code', 'failureCode'),
            retryable: typeof payload.retryable === 'boolean' ? payload.retryable : undefined,
        };
    }
    async readJson(response) {
        try {
            return this.readRecord((await response.json())) || {};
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
    readString(payload, ...keys) {
        for (const key of keys) {
            const value = payload[key];
            if (typeof value === 'string' && value.trim())
                return value.trim();
        }
        return undefined;
    }
    readServerCode(payload) {
        return payload.code === undefined || payload.code === null ? undefined : String(payload.code);
    }
    invalidResponse() {
        return new pairingApi_1.DesktopPairingApiError('服务器返回的 AI 眼镜配对数据无效', {
            code: 'invalid_ai_glasses_pairing_response',
        });
    }
}
exports.DesktopAIGlassesPairingApi = DesktopAIGlassesPairingApi;
//# sourceMappingURL=aiGlassesPairingApi.js.map