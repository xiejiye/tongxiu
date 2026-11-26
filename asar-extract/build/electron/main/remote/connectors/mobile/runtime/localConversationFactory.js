"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalConversationFactory = void 0;
const conversationMappingStore_1 = require("../mapping/conversationMappingStore");
const localApi_1 = require("../../../../api/localApi");
const DEFAULT_INTERNAL_BASE_URL = 'http://localhost:44218';
class LocalConversationFactory {
    options;
    fetchImpl;
    constructor(options = {}) {
        this.options = options;
        this.fetchImpl = options.fetchImpl || fetch;
    }
    async ensureConversation(input) {
        if (!/^remote-mobile-[a-zA-Z0-9-]+$/.test(input.localConversationId)) {
            throw new Error('INVALID_MOBILE_RELAY_SESSION_ID');
        }
        const workspaceHint = (0, conversationMappingStore_1.validateWorkspaceHint)(input.workspaceHint);
        const now = (this.options.now?.() || new Date()).toISOString();
        const response = await this.request('/api/web/office/v3/sessions/mobile-relay/upsert', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                id: input.localConversationId,
                title: buildTitle(input.titleHint),
                created_at: now,
                updated_at: now,
                last_chatted_at: now,
                available: true,
                project_uuid: '',
                doc_uid: '',
                chat_type: 'agent',
                name: 'raccoon',
                user_id: 'mobile-relay',
                description: '移动端创建的本地 Agent 对话',
                character_setting: { name: 'raccoon', detail_setting: '' },
                language: 'zh-CN',
                character_setting_code: '',
                files: '',
                source: 'mobile',
                readonly: false,
                remote_created: true,
                ...(workspaceHint ? { workspace_hint: workspaceHint } : {}),
                ...(input.workspaceDir ? { workspace_dir: input.workspaceDir } : {}),
            }),
        });
        if (!response.ok) {
            throw new Error(`LOCAL_CONVERSATION_UPSERT_FAILED:${response.status}`);
        }
        const payload = (await response.json());
        if (payload.code !== 0) {
            throw new Error(`LOCAL_CONVERSATION_UPSERT_FAILED:${payload.code ?? 'unknown'}`);
        }
        return {
            localConversationId: input.localConversationId,
            created: payload.message !== 'already_exists',
        };
    }
    request(pathname, init) {
        if (this.options.fetchImpl) {
            return this.fetchImpl(`${this.options.baseUrl || DEFAULT_INTERNAL_BASE_URL}${pathname}`, {
                ...init,
                headers: { ...init.headers, 'x-internal-electron': 'true' },
            });
        }
        return (0, localApi_1.requestDesktopLocalApi)(pathname, init);
    }
}
exports.LocalConversationFactory = LocalConversationFactory;
function buildTitle(value) {
    const title = value.replace(/\s+/g, ' ').trim();
    if (!title)
        return '移动端新会话';
    return title.length > 32 ? `${title.slice(0, 32)}...` : title;
}
//# sourceMappingURL=localConversationFactory.js.map