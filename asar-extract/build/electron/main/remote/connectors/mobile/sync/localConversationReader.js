"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalConversationReader = void 0;
const localApi_1 = require("../../../../api/localApi");
const DEFAULT_INTERNAL_BASE_URL = 'http://localhost:44218';
const EXPORT_PATH = '/api/web/office/v3/sessions/mobile-relay/export';
const EXPORT_PAGE_SIZE = 1;
class LocalConversationReader {
    options;
    fetchImpl;
    constructor(options = {}) {
        this.options = options;
        this.fetchImpl = options.fetchImpl || fetch;
    }
    async listAll(options = {}) {
        const conversations = [];
        for await (const page of this.listPages(options))
            conversations.push(...page);
        return conversations;
    }
    async *listPages(options = {}) {
        let offset = 0;
        while (true) {
            const page = await this.readPage(offset, options.signal);
            yield page.conversations;
            offset += page.conversations.length;
            if (offset >= page.total || page.conversations.length === 0)
                return;
        }
    }
    async findById(localConversationId, options = {}) {
        const page = await this.readPage(0, options.signal, localConversationId);
        return page.conversations[0];
    }
    async listDeletions(options = {}) {
        const payload = await this.request('/api/web/office/v3/sessions/mobile-relay/deletions?limit=100', { method: 'GET', signal: options.signal });
        const deletions = isRecord(payload.data) && Array.isArray(payload.data.deletions) ? payload.data.deletions : [];
        return deletions.filter(isLocalRelayDeletion);
    }
    async acknowledgeDeletions(localConversationIds, options = {}) {
        if (!localConversationIds.length)
            return;
        await this.request('/api/web/office/v3/sessions/mobile-relay/deletions', {
            method: 'POST',
            signal: options.signal,
            body: JSON.stringify({ local_conversation_ids: localConversationIds }),
        });
    }
    async readPage(offset, signal, localConversationId) {
        const url = new URL(EXPORT_PATH, this.options.baseUrl || DEFAULT_INTERNAL_BASE_URL);
        url.searchParams.set('paging.limit', String(localConversationId ? 1 : EXPORT_PAGE_SIZE));
        url.searchParams.set('paging.offset', String(offset));
        if (localConversationId) {
            url.searchParams.set('local_conversation_id', localConversationId);
        }
        const response = this.options.fetchImpl
            ? await this.fetchImpl(url, {
                headers: { 'x-internal-electron': 'true' },
                signal,
            })
            : await (0, localApi_1.requestDesktopLocalApi)(`${url.pathname}${url.search}`, { signal });
        if (!response.ok)
            throw new Error(`LOCAL_CONVERSATION_EXPORT_FAILED:${response.status}`);
        const payload = (await response.json());
        if (payload.code !== 0) {
            throw new Error(`LOCAL_CONVERSATION_EXPORT_FAILED:${payload.code ?? 'unknown'}`);
        }
        const conversations = Array.isArray(payload.data?.conversations)
            ? payload.data.conversations.filter(isLocalRelayConversation)
            : [];
        return {
            conversations,
            total: Math.max(conversations.length, Number(payload.data?.paging?.total) || 0),
        };
    }
    async request(pathname, init) {
        const requestInit = {
            ...init,
            headers: {
                ...(init.body ? { 'Content-Type': 'application/json' } : {}),
                'x-internal-electron': 'true',
            },
        };
        const response = this.options.fetchImpl
            ? await this.fetchImpl(new URL(pathname, this.options.baseUrl || DEFAULT_INTERNAL_BASE_URL), requestInit)
            : await (0, localApi_1.requestDesktopLocalApi)(pathname, requestInit);
        if (!response.ok)
            throw new Error(`LOCAL_CONVERSATION_CHANGE_FAILED:${response.status}`);
        const payload = (await response.json());
        if (payload.code !== 0) {
            throw new Error(`LOCAL_CONVERSATION_CHANGE_FAILED:${payload.code ?? 'unknown'}`);
        }
        return payload;
    }
}
exports.LocalConversationReader = LocalConversationReader;
function isLocalRelayConversation(value) {
    if (!value || typeof value !== 'object')
        return false;
    const candidate = value;
    return (typeof candidate.localConversationId === 'string' &&
        Boolean(candidate.metadata) &&
        typeof candidate.metadata === 'object' &&
        Boolean(candidate.snapshot) &&
        typeof candidate.snapshot === 'object');
}
function isLocalRelayDeletion(value) {
    if (!isRecord(value))
        return false;
    return (typeof value.localConversationId === 'string' &&
        typeof value.deletedAt === 'string' &&
        value.reason === 'desktop_local_deleted');
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=localConversationReader.js.map