"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listExternalSessions = listExternalSessions;
exports.listExternalSessionIds = listExternalSessionIds;
exports.beginExternalRunHistory = beginExternalRunHistory;
exports.updateExternalAssistantMessage = updateExternalAssistantMessage;
exports.persistExternalRunHistory = persistExternalRunHistory;
exports.syncExternalConversationMessages = syncExternalConversationMessages;
exports.hasPersistedExternalMessage = hasPersistedExternalMessage;
exports.buildHistoryContextPrompt = buildHistoryContextPrompt;
exports.getPersistedExternalSessionBinding = getPersistedExternalSessionBinding;
exports.persistExternalSessionModelBinding = persistExternalSessionModelBinding;
exports.deleteExternalSessions = deleteExternalSessions;
const electron_log_1 = __importDefault(require("electron-log"));
const localApi_1 = require("../../api/localApi");
const security_1 = require("../security");
const externalSessionBinding_1 = require("./externalSessionBinding");
function internalHeaders(extra) {
    return { 'Content-Type': 'application/json', 'x-internal-electron': 'true', ...extra };
}
async function fetchInternalApi(pathname, init) {
    return (0, localApi_1.requestDesktopLocalApi)(pathname, {
        ...init,
        headers: internalHeaders(init.headers),
    });
}
function buildQuery(params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '')
            return;
        searchParams.set(key, String(value));
    });
    const query = searchParams.toString();
    return query ? `?${query}` : '';
}
async function fetchInternalData(pathname, init = { method: 'GET' }) {
    const res = await fetchInternalApi(pathname, init);
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] internal API failed: ${res.status} ${text}`);
    }
    const payload = (await res.json());
    if (payload.code !== 0) {
        throw new Error(`[external-history] internal API returned ${payload.code}: ${payload.message}`);
    }
    return payload.data;
}
function buildSessionTitle(text, fallback) {
    const firstLine = text.replace(/\s+/g, ' ').trim();
    if (!firstLine)
        return fallback;
    return firstLine.length > 32 ? `${firstLine.slice(0, 32)}...` : firstLine;
}
function buildRequestDisplayText(request) {
    const attachmentLines = (request.attachments || []).map(attachment => {
        const name = attachment.name || attachment.path || attachment.url || '未命名文件';
        const meta = [attachment.mime, attachment.size ? `${attachment.size} bytes` : '']
            .filter(Boolean)
            .join(', ');
        return `- ${name}${meta ? ` (${meta})` : ''}`;
    });
    if (attachmentLines.length === 0)
        return request.text;
    return [request.text, '附件：', ...attachmentLines].filter(Boolean).join('\n');
}
function getSourceDescription(source) {
    if (source === 'weixin')
        return '微信远程 Agent 对话';
    if (source === 'wecom')
        return '企业微信远程 Agent 对话';
    if (source === 'lark')
        return '飞书远程 Agent 对话';
    if (source === 'dingtalk')
        return '钉钉远程 Agent 对话';
    return '外部远程 Agent 对话';
}
function buildSessionRecord(request, desktopSessionId, now, userDisplayText) {
    const title = buildSessionTitle(userDisplayText, '外部对话');
    return {
        id: desktopSessionId,
        title,
        created_at: now,
        updated_at: now,
        available: true,
        project_uuid: '',
        doc_uid: '',
        chat_type: 'agent',
        name: 'raccoon',
        user_id: request.accountId || 'external',
        description: getSourceDescription(request.source),
        character_setting: {
            name: 'raccoon',
            detail_setting: '',
        },
        language: 'zh-CN',
        last_chatted_at: now,
        character_setting_code: '',
        files: '',
        source: request.source,
        readonly: true,
        externalConversationId: request.externalConversationId,
        externalUserId: request.externalUserId,
        externalUserName: request.externalUserName,
        connectorAccountId: request.connectorAccountId,
        externalTenantId: request.externalTenantId,
    };
}
async function upsertExternalSessionViaHttp(request, desktopSessionId, now, userDisplayText) {
    const title = buildSessionTitle(userDisplayText, '外部对话');
    const { sessions } = await fetchInternalData(`/api/web/office/v3/sessions/external${buildQuery({
        session_id: desktopSessionId,
        'paging.limit': 1,
        'paging.offset': 0,
    })}`);
    const existingSession = sessions[0];
    if (existingSession) {
        const keepTitle = existingSession.title && existingSession.title !== '新会话' ? existingSession.title : title;
        const res = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
                title: keepTitle,
                updated_at: now.toISOString(),
                last_chatted_at: now.toISOString(),
                source: request.source,
                readonly: true,
                externalConversationId: request.externalConversationId,
                externalUserId: request.externalUserId,
                externalUserName: request.externalUserName,
                connectorAccountId: request.connectorAccountId,
                externalTenantId: request.externalTenantId,
            }),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`[external-history] PATCH session failed: ${res.status} ${text}`);
        }
        return;
    }
    // 创建新 session：POST /sessions/upsert（外部专用路由）
    const sessionRecord = buildSessionRecord(request, desktopSessionId, now, userDisplayText);
    const res = await fetchInternalApi('/api/web/office/v3/sessions/upsert', {
        method: 'POST',
        body: JSON.stringify(sessionRecord),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] POST session upsert failed: ${res.status} ${text}`);
    }
}
async function listExternalSessions(params = {}) {
    const limit = Math.max(1, Number(params.limit) || 100);
    const offset = Math.max(0, Number(params.offset) || 0);
    return fetchInternalData(`/api/web/office/v3/sessions/external${buildQuery({
        'paging.limit': limit,
        'paging.offset': offset,
        query_title: params.query?.trim(),
    })}`);
}
async function listExternalSessionIds() {
    const data = await fetchInternalData(`/api/web/office/v3/sessions/external${buildQuery({ ids_only: true })}`);
    return data.sessionIds;
}
async function beginExternalRunHistory({ request, runId, desktopSessionId, }) {
    const now = new Date();
    const userDisplayText = buildRequestDisplayText(request);
    const externalIdempotencyKey = (0, security_1.createExternalIdempotencyKey)(request);
    await upsertExternalSessionViaHttp(request, desktopSessionId, now, userDisplayText);
    if (await hasPersistedExternalMessage(request)) {
        return {
            created: false,
            userMessageSeq: 0,
            assistantMessageSeq: 0,
        };
    }
    const userTurnId = `${request.source}_user_${request.externalMessageId}`;
    const assistantTurnId = `${request.source}_assistant_${runId}`;
    const messages = [
        {
            role: 'user',
            type: 'text',
            content: userDisplayText,
            turn_id: userTurnId,
            uuid: userTurnId,
            messageSeq: 0,
            messageId: request.externalMessageId,
            status: 'done',
            externalMessageId: request.externalMessageId,
            externalIdempotencyKey,
            runId,
            source: request.source,
        },
        {
            role: 'assistant',
            type: 'generate',
            content: '',
            turn_id: assistantTurnId,
            uuid: assistantTurnId,
            messageSeq: 0,
            messageId: assistantTurnId,
            status: 'streaming',
            message_config: {
                deep_think: false,
                enable_web_search: false,
                skill_template_codes: [],
            },
            externalMessageId: request.externalMessageId,
            externalIdempotencyKey,
            runId,
            source: request.source,
        },
    ];
    // 通过 HTTP 写入消息：POST /sessions/[id]/messages
    const res = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ messages, assignMessageSeq: true }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] POST messages failed: ${res.status} ${text}`);
    }
    return {
        created: true,
        userMessageSeq: 0,
        assistantMessageSeq: 0,
    };
}
async function updateExternalAssistantMessage({ desktopSessionId, runId, content, citationSources, status = 'streaming', errorMessage, }) {
    const res = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}/messages`, {
        method: 'PATCH',
        body: JSON.stringify({ runId, content, status, errorMessage, citationSources }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] PATCH messages failed: ${res.status} ${text}`);
    }
}
async function persistExternalRunHistory({ request, runId, desktopSessionId, responseText, errorMessage, }) {
    const now = new Date();
    const assistantText = errorMessage || responseText.trim();
    const userDisplayText = buildRequestDisplayText(request);
    if (!userDisplayText && !assistantText)
        return;
    const externalIdempotencyKey = (0, security_1.createExternalIdempotencyKey)(request);
    const userTurnId = `${request.source}_user_${request.externalMessageId}`;
    const assistantTurnId = `${request.source}_assistant_${runId}`;
    const title = buildSessionTitle(userDisplayText, '外部对话');
    if (await hasPersistedExternalMessage(request)) {
        electron_log_1.default.info('[external-history] skip duplicated external message', {
            ...(0, security_1.getExternalAuditFields)(request),
            externalIdempotencyKey,
            desktopSessionId,
        });
        return;
    }
    const { sessions } = await fetchInternalData(`/api/web/office/v3/sessions/external${buildQuery({
        session_id: desktopSessionId,
        'paging.limit': 1,
        'paging.offset': 0,
    })}`);
    const existingSession = sessions[0];
    if (existingSession) {
        const keepTitle = existingSession.title && existingSession.title !== '新会话' ? existingSession.title : title;
        const patchRes = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
                title: keepTitle,
                updated_at: now.toISOString(),
                last_chatted_at: now.toISOString(),
                source: existingSession.source ?? request.source,
                readonly: true,
                externalConversationId: existingSession.externalConversationId ?? request.externalConversationId,
                externalUserId: existingSession.externalUserId ?? request.externalUserId,
                externalUserName: existingSession.externalUserName ?? request.externalUserName,
                connectorAccountId: existingSession.connectorAccountId ?? request.connectorAccountId,
                externalTenantId: existingSession.externalTenantId ?? request.externalTenantId,
            }),
        });
        if (!patchRes.ok) {
            const text = await patchRes.text().catch(() => '');
            throw new Error(`[external-history] PATCH session failed: ${patchRes.status} ${text}`);
        }
    }
    else {
        const sessionRecord = buildSessionRecord(request, desktopSessionId, now, userDisplayText);
        const postRes = await fetchInternalApi('/api/web/office/v3/sessions/upsert', {
            method: 'POST',
            body: JSON.stringify(sessionRecord),
        });
        if (!postRes.ok) {
            const text = await postRes.text().catch(() => '');
            throw new Error(`[external-history] POST session upsert failed: ${postRes.status} ${text}`);
        }
    }
    const messages = [
        {
            role: 'user',
            type: 'text',
            content: userDisplayText,
            turn_id: userTurnId,
            uuid: userTurnId,
            messageSeq: 0,
            messageId: request.externalMessageId,
            status: 'done',
            externalMessageId: request.externalMessageId,
            externalIdempotencyKey,
            runId,
            source: request.source,
        },
        {
            role: 'assistant',
            type: errorMessage ? 'error' : 'generate',
            content: assistantText || '本地 Agent 已完成，但没有返回可展示文本。',
            turn_id: assistantTurnId,
            uuid: assistantTurnId,
            messageSeq: 0,
            messageId: assistantTurnId,
            status: errorMessage ? 'error' : 'done',
            message_config: {
                deep_think: false,
                enable_web_search: false,
                skill_template_codes: [],
            },
            externalMessageId: request.externalMessageId,
            externalIdempotencyKey,
            runId,
            source: request.source,
        },
    ];
    // 通过 HTTP 写入消息
    const msgRes = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ messages, assignMessageSeq: true }),
    });
    if (!msgRes.ok) {
        const text = await msgRes.text().catch(() => '');
        throw new Error(`[external-history] POST messages failed: ${msgRes.status} ${text}`);
    }
    electron_log_1.default.info('[external-history] persisted external run history', {
        ...(0, security_1.getExternalAuditFields)(request),
        runId,
        desktopSessionId,
        outputLength: assistantText.length,
    });
}
async function syncExternalConversationMessages({ source, accountId, externalConversationId, lastSyncedMessageSeq, }) {
    return fetchInternalData(`/api/web/office/v3/sessions/external/messages${buildQuery({
        source,
        account_id: accountId,
        external_conversation_id: externalConversationId,
        last_synced_message_seq: Number(lastSyncedMessageSeq) || 0,
    })}`);
}
async function hasPersistedExternalMessage(request) {
    const externalIdempotencyKey = (0, security_1.createExternalIdempotencyKey)(request);
    const data = await fetchInternalData(`/api/web/office/v3/sessions/external/messages${buildQuery({
        external_idempotency_key: externalIdempotencyKey,
    })}`);
    return data.exists;
}
async function buildHistoryContextPrompt(desktopSessionId, options = {}) {
    const data = await fetchInternalData(`/api/web/office/v3/sessions/external/messages${buildQuery({
        session_id: desktopSessionId,
        history_context: true,
        exclude_run_id: options.excludeRunId,
    })}`);
    return data.context;
}
async function getPersistedExternalSessionBinding(desktopSessionId) {
    const data = await fetchInternalData(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}`);
    return (0, externalSessionBinding_1.externalSessionBinding)(data);
}
async function persistExternalSessionModelBinding(desktopSessionId, modelBinding, session) {
    const data = await fetchInternalData(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}`);
    const workspaceBinding = {
        ...(data.workspace_binding || {}),
        version: 1,
        workspaceDir: session.workspaceDir,
        workspaceInputKind: 'session_workspace',
        artifactMode: session.artifactMode || 'output',
        ...(session.artifactRootDir ? { artifactRootDir: session.artifactRootDir } : {}),
        ...(session.projectRootDir ? { projectRootDir: session.projectRootDir } : {}),
        modelBinding,
    };
    const res = await fetchInternalApi(`/api/web/office/v3/sessions/${encodeURIComponent(desktopSessionId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
            workspace_dir: session.workspaceDir,
            workspace_binding: workspaceBinding,
        }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] PATCH model binding failed: ${res.status} ${text}`);
    }
}
async function deleteExternalSessions(sessionIds) {
    if (!sessionIds.length)
        return;
    const res = await fetchInternalApi('/api/web/office/v3/sessions/batch_delete', {
        method: 'DELETE',
        body: JSON.stringify({ session_ids: sessionIds }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`[external-history] DELETE sessions failed: ${res.status} ${text}`);
    }
}
//# sourceMappingURL=historyStore.js.map