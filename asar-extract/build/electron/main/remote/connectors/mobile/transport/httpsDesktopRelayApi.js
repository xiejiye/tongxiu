"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HttpsDesktopRelayApi = exports.DesktopRelayHttpsError = void 0;
const node_crypto_1 = require("node:crypto");
class DesktopRelayHttpsError extends Error {
    details;
    constructor(message, details) {
        super(message);
        this.details = details;
        this.name = 'DesktopRelayHttpsError';
    }
    get operation() {
        return this.details.operation;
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
            operation: this.operation,
            status: this.status,
            code: this.code,
        };
    }
}
exports.DesktopRelayHttpsError = DesktopRelayHttpsError;
class HttpsDesktopRelayApi {
    options;
    baseURL;
    fetchImpl;
    randomUUID;
    constructor(options) {
        this.options = options;
        this.baseURL = new URL(options.baseURL).origin;
        this.fetchImpl = options.fetchImpl || fetch;
        this.randomUUID = options.randomUUID || node_crypto_1.randomUUID;
    }
    getAttachmentDownloadUrl(attachmentId, options = {}) {
        return this.request('get_attachment_download_url', 'GET', `/api/web/desktop/v1/conversation-relay/attachments/${encodeURIComponent(attachmentId)}/download-url`, undefined, options.signal);
    }
    getConversationSyncState(request, options = {}) {
        return this.request('get_conversation_sync_state', 'POST', '/api/web/desktop/v1/conversation-relay/conversations/sync-state', request, options.signal);
    }
    async request(operation, method, path, body, signal) {
        const [identity, accessToken] = await Promise.all([
            this.options.getIdentity(),
            this.options.getAccessToken(),
        ]);
        let response;
        try {
            response = await this.fetchImpl(`${this.baseURL}${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                    'X-Client-Platform': identity.clientPlatform,
                    'X-Client-Device-ID': identity.clientDeviceId,
                    'X-Client-Version': identity.clientVersion,
                    'X-Request-Id': `desktop-relay-https-${this.randomUUID()}`,
                },
                ...(body ? { body: JSON.stringify(body) } : {}),
                signal,
            });
        }
        catch (error) {
            this.options.onDiagnostic?.({
                kind: 'https_request_failed',
                message: error instanceof Error ? error.message : '桌面会话 Relay HTTPS 网络请求失败',
                operation,
            });
            throw error;
        }
        const payload = await readJson(response);
        const code = readServerCode(payload);
        if (!response.ok || (code !== undefined && code !== '0')) {
            const error = new DesktopRelayHttpsError(readString(payload.message) || `桌面会话 Relay HTTPS 请求失败（HTTP ${response.status}）`, { operation, status: response.status, code });
            this.options.onDiagnostic?.({
                kind: 'https_request_failed',
                message: error.message,
                operation,
                status: error.status,
                code: error.code,
            });
            throw error;
        }
        const data = isRecord(payload.data) ? payload.data : payload;
        return data;
    }
}
exports.HttpsDesktopRelayApi = HttpsDesktopRelayApi;
async function readJson(response) {
    try {
        const payload = (await response.json());
        return isRecord(payload) ? payload : {};
    }
    catch {
        return {};
    }
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function readServerCode(payload) {
    if (payload.code === undefined || payload.code === null)
        return undefined;
    return String(payload.code);
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
//# sourceMappingURL=httpsDesktopRelayApi.js.map