"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalConversationHistory = void 0;
const localApi_1 = require("../../../../api/localApi");
const DEFAULT_INTERNAL_BASE_URL = 'http://localhost:44218';
const HISTORY_PATH = '/api/web/office/v3/sessions/mobile-relay/history';
class LocalConversationHistory {
    options;
    fetchImpl;
    constructor(options = {}) {
        this.options = options;
        this.fetchImpl = options.fetchImpl || fetch;
    }
    async begin(input) {
        const response = await this.request(HISTORY_PATH, {
            method: 'POST',
            body: JSON.stringify({
                operation: 'begin',
                ...input,
            }),
        });
        return { created: isRecord(response.data) && response.data.created === true };
    }
    async finalize(input) {
        await this.request(HISTORY_PATH, {
            method: 'POST',
            body: JSON.stringify({
                operation: 'finalize',
                ...input,
            }),
        });
    }
    async request(pathname, init) {
        const requestInit = {
            ...init,
            headers: { 'Content-Type': 'application/json', 'x-internal-electron': 'true' },
        };
        const response = this.options.fetchImpl
            ? await this.fetchImpl(`${this.options.baseUrl || DEFAULT_INTERNAL_BASE_URL}${pathname}`, requestInit)
            : await (0, localApi_1.requestDesktopLocalApi)(pathname, requestInit);
        if (!response.ok)
            throw new Error(`LOCAL_CONVERSATION_HISTORY_FAILED:${response.status}`);
        const payload = (await response.json());
        if (payload.code !== 0) {
            throw new Error(`LOCAL_CONVERSATION_HISTORY_FAILED:${payload.code ?? 'unknown'}`);
        }
        return payload;
    }
}
exports.LocalConversationHistory = LocalConversationHistory;
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=localConversationHistory.js.map