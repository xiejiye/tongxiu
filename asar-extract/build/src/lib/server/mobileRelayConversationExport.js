"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isRelayEligibleSession = isRelayEligibleSession;
exports.buildMobileRelayConversationExport = buildMobileRelayConversationExport;
exports.sanitizeText = sanitizeText;
const mobileRelayArtifactAnchors_1 = require("./mobileRelayArtifactAnchors");
const actionHint_1 = require("../agent/actionHint");
const MAX_PREVIEW_BYTES = 4 * 1024;
const MAX_SNAPSHOT_UPLOAD_BYTES = 10 * 1024 * 1024;
// Leave room for the HTTP request envelope and metadata surrounding the snapshot.
const SNAPSHOT_ENVELOPE_HEADROOM_BYTES = 16 * 1024;
const MAX_SNAPSHOT_BYTES = MAX_SNAPSHOT_UPLOAD_BYTES - SNAPSHOT_ENVELOPE_HEADROOM_BYTES;
const VISIBLE_TEXT_CONTENT_TYPES = new Set([
    'change_set',
    'code',
    'display_result',
    'error',
    'execution',
    'file',
    'follow_up_questions',
    'generate',
    'generated',
    'image',
    'infographic',
    'message_ask_user',
    'plot',
    'restore_result',
    'text',
    'think_summary',
    'user_decision',
    'web_search',
    'web_search_summary',
]);
function isRelayEligibleSession(session) {
    return (typeof session?.id === 'string' &&
        Boolean(session.id.trim()) &&
        session.chat_type === 'agent' &&
        session.available !== false &&
        session.readonly !== true &&
        (!session.source || session.source === 'mobile'));
}
function buildMobileRelayConversationExport(session, history) {
    const rawMessages = Array.isArray(history?.messages) ? history.messages : [];
    const summary = sanitizeText(session.history_compact_summary || '', MAX_PREVIEW_BYTES);
    const snapshot = buildSnapshot(rawMessages, summary);
    const latestRaw = [...rawMessages]
        .reverse()
        .find(message => message?.role === 'user' || message?.role === 'assistant');
    const latestMessagePreview = readMessagePreview(snapshot.recent_messages.at(-1));
    const lastActiveAt = toIsoString(session.last_chatted_at || session.updated_at || history?.updated_at || session.created_at);
    const latestUpdatedAt = toIsoString(latestRaw?.updatedAt || latestRaw?.updated_at || history?.updated_at || lastActiveAt);
    const localLatestMessageId = readMessageId(latestRaw);
    const title = sanitizeText(session.title || '新会话', 512) || '新会话';
    return {
        localConversationId: session.id,
        artifactAnchors: (0, mobileRelayArtifactAnchors_1.buildMobileRelayArtifactAnchors)(rawMessages),
        metadata: {
            desktop_local_conversation_id: session.id,
            title,
            summary,
            last_message_preview: latestMessagePreview,
            last_active_at: lastActiveAt,
            status: 'waiting_input',
            execution_state: 'waiting_input',
            history_sync_status: 'snapshot',
            visibility: 'visible',
            ...(localLatestMessageId ? { local_latest_message_id: localLatestMessageId } : {}),
            ...(latestUpdatedAt ? { local_latest_message_updated_at: latestUpdatedAt } : {}),
            local_message_count: rawMessages.length,
            metadata: {
                schema_version: 2,
                chat_type: 'agent',
                origin: session.source === 'mobile' ? 'mobile' : 'desktop',
                attachment_count: snapshot.attachment_count,
            },
        },
        snapshot,
    };
}
function buildSnapshot(messages, summary) {
    const attachmentCount = countAttachments(messages);
    const baseSnapshot = {
        schema_version: 2,
        summary,
        recent_messages: [],
        attachment_count: attachmentCount,
    };
    const baseBytes = jsonBytes(baseSnapshot);
    const recentReverse = [];
    let usedBytes = baseBytes;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        const normalized = normalizeMessage(messages[index]);
        if (!normalized)
            continue;
        const additionalBytes = jsonBytes(normalized) + (recentReverse.length ? 1 : 0);
        if (usedBytes + additionalBytes <= MAX_SNAPSHOT_BYTES) {
            recentReverse.push(normalized);
            usedBytes += additionalBytes;
            continue;
        }
        // Always retain as much of the latest visible message as the snapshot permits.
        if (!recentReverse.length) {
            const fitted = fitMessageToBudget(normalized, MAX_SNAPSHOT_BYTES - baseBytes);
            if (fitted)
                recentReverse.push(fitted);
        }
        break;
    }
    return { ...baseSnapshot, recent_messages: mergeAdjacentMessages(recentReverse.reverse()) };
}
function mergeAdjacentMessages(messages) {
    const merged = [];
    for (const message of messages) {
        const previous = merged.at(-1);
        if (previous && previous.role === message.role && previous.turn_id === message.turn_id) {
            for (const content of message.contents)
                previous.contents.push(content);
        }
        else {
            merged.push(message);
        }
    }
    return merged;
}
function normalizeMessage(message) {
    if (message?.role !== 'user' && message?.role !== 'assistant')
        return undefined;
    if (message.role === 'assistant' && message.tool_calls)
        return undefined;
    const contents = Array.isArray(message.contents)
        ? message.contents
        : [{ type: message.type, content: message.content, turn_id: message.turn_id }];
    const normalizedReverse = [];
    let normalizedBytes = 2;
    for (let index = contents.length - 1; index >= 0; index -= 1) {
        const item = contents[index];
        const type = normalizeContentType(item?.type || message.type || 'text');
        if (!isVisibleTextContentType(type))
            continue;
        const remainingBytes = MAX_SNAPSHOT_BYTES - normalizedBytes - 1_024;
        if (remainingBytes <= 0)
            break;
        const content = sanitizeSnapshotValue(item?.content, remainingBytes);
        if (!hasSnapshotContent(content))
            continue;
        const contentTurnId = readOptionalString(item?.turn_id || message.turn_id);
        const uuid = readOptionalString(item?.uuid || item?.messageId || message.uuid);
        const fileStatus = readOptionalString(item?.file_status || message.file_status);
        const normalized = {
            type,
            content,
            ...(contentTurnId ? { turn_id: sanitizeIdentifier(contentTurnId) } : {}),
            ...(uuid ? { uuid: sanitizeIdentifier(uuid) } : {}),
            ...(fileStatus ? { file_status: sanitizeIdentifier(fileStatus) } : {}),
        };
        const additionalBytes = jsonBytes(normalized) + (normalizedReverse.length ? 1 : 0);
        if (normalizedBytes + additionalBytes > MAX_SNAPSHOT_BYTES)
            break;
        normalizedReverse.push(normalized);
        normalizedBytes += additionalBytes;
    }
    const normalizedContents = normalizedReverse.reverse();
    if (!normalizedContents.length)
        return undefined;
    const turnId = readOptionalString(message.turn_id || contents[0]?.turn_id);
    return {
        role: message.role,
        contents: normalizedContents,
        ...(turnId ? { turn_id: sanitizeIdentifier(turnId) } : {}),
    };
}
function fitMessageToBudget(message, maxBytes) {
    const fitted = { ...message, contents: [] };
    const baseBytes = jsonBytes(fitted);
    if (baseBytes >= maxBytes)
        return undefined;
    let usedBytes = baseBytes;
    for (let index = message.contents.length - 1; index >= 0; index -= 1) {
        const content = message.contents[index];
        const additionalBytes = jsonBytes(content) + (fitted.contents.length ? 1 : 0);
        if (usedBytes + additionalBytes <= maxBytes) {
            fitted.contents.push(content);
            usedBytes += additionalBytes;
            continue;
        }
        if (!fitted.contents.length) {
            const marker = {
                ...content,
                content: { content_omitted: true, reason: 'snapshot_size_limit' },
            };
            if (typeof content.content === 'string') {
                marker.content = fitStringContentToJsonBudget(marker, content.content, maxBytes - baseBytes);
                if (baseBytes + jsonBytes(marker) > maxBytes) {
                    marker.content = { content_omitted: true, reason: 'snapshot_size_limit' };
                }
            }
            if (baseBytes + jsonBytes(marker) <= maxBytes)
                fitted.contents.push(marker);
        }
        break;
    }
    if (!fitted.contents.length)
        return undefined;
    fitted.contents.reverse();
    return fitted;
}
function fitStringContentToJsonBudget(content, value, maxBytes) {
    let low = 0;
    let high = value.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        content.content = `${value.slice(0, middle)}...`;
        if (jsonBytes(content) <= maxBytes)
            low = middle;
        else
            high = middle - 1;
    }
    return low < value.length ? `${value.slice(0, low)}...` : value;
}
function countAttachments(messages) {
    let count = 0;
    for (const message of messages) {
        if (Array.isArray(message?.attachments))
            count += message.attachments.length;
        else if (Array.isArray(message?.default_session_files)) {
            count += message.default_session_files.length;
        }
        if (!Array.isArray(message?.contents)) {
            if (isAttachmentType(normalizeContentType(message?.type)))
                count += 1;
            continue;
        }
        for (const item of message.contents) {
            if (isAttachmentType(normalizeContentType(item?.type || message.type)))
                count += 1;
        }
    }
    return count;
}
function extractText(value) {
    if (typeof value === 'string')
        return value;
    if (!value || typeof value !== 'object')
        return '';
    const record = value;
    for (const key of ['text', 'content', 'message']) {
        if (typeof record[key] === 'string')
            return record[key];
    }
    return '';
}
function isAttachmentType(type) {
    return /^(file|image|audio|video|attachment)/.test(type);
}
function isVisibleTextContentType(type) {
    return VISIBLE_TEXT_CONTENT_TYPES.has(type);
}
function normalizeContentType(value) {
    return (String(value || 'text')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '')
        .slice(0, 64) || 'text');
}
const SENSITIVE_SNAPSHOT_KEYS = new Set([
    'authorization',
    'proxyauthorization',
    'cookie',
    'setcookie',
    'xapikey',
    'apikey',
    'accesstoken',
    'refreshtoken',
    'idtoken',
    'password',
    'passwd',
    'clientsecret',
    'secret',
    'privatekey',
]);
function isSensitiveSnapshotKey(key) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    return (SENSITIVE_SNAPSHOT_KEYS.has(normalized) ||
        /(?:token|secret|password|passwd|privatekey|apikey|authorization|cookie)$/.test(normalized));
}
function sanitizeSnapshotValue(value, maxBytes, depth = 0) {
    if (depth > 20 || maxBytes <= 0)
        return undefined;
    if (typeof value === 'string')
        return sanitizeText(value, maxBytes);
    if (typeof value === 'number' || typeof value === 'boolean' || value === null)
        return value;
    if (Array.isArray(value)) {
        const sanitized = [];
        let usedBytes = 2;
        for (const item of value) {
            const next = sanitizeSnapshotValue(item, maxBytes - usedBytes, depth + 1);
            if (next === undefined)
                continue;
            const additionalBytes = jsonBytes(next) + (sanitized.length ? 1 : 0);
            if (usedBytes + additionalBytes > maxBytes)
                break;
            sanitized.push(next);
            usedBytes += additionalBytes;
        }
        return sanitized;
    }
    if (!value || typeof value !== 'object')
        return undefined;
    const sanitized = {};
    let usedBytes = 2;
    let entryCount = 0;
    for (const [key, item] of Object.entries(value)) {
        if (isSensitiveSnapshotKey(key)) {
            const hiddenValue = '[凭据已隐藏]';
            const additionalBytes = jsonBytes(key) + 1 + jsonBytes(hiddenValue) + (entryCount ? 1 : 0);
            if (usedBytes + additionalBytes > maxBytes)
                break;
            sanitized[key] = hiddenValue;
            usedBytes += additionalBytes;
            entryCount += 1;
            continue;
        }
        if (key === 'data' && value.type === 'image') {
            const additionalBytes = jsonBytes('data_omitted') + 1 + jsonBytes(true) + (entryCount ? 1 : 0);
            if (usedBytes + additionalBytes > maxBytes)
                break;
            sanitized.data_omitted = true;
            usedBytes += additionalBytes;
            entryCount += 1;
            continue;
        }
        const keyBytes = jsonBytes(key) + 1 + (entryCount ? 1 : 0);
        const next = sanitizeSnapshotValue(item, maxBytes - usedBytes - keyBytes, depth + 1);
        if (next === undefined)
            continue;
        const additionalBytes = keyBytes + jsonBytes(next);
        if (usedBytes + additionalBytes > maxBytes)
            break;
        sanitized[key] = next;
        usedBytes += additionalBytes;
        entryCount += 1;
    }
    return sanitized;
}
function hasSnapshotContent(value) {
    if (typeof value === 'string')
        return Boolean(value);
    if (Array.isArray(value))
        return value.length > 0;
    return value !== undefined && value !== null && typeof value === 'object';
}
function readMessagePreview(message) {
    if (!message)
        return '';
    return sanitizeText(message.contents
        .map(item => extractText(item.content))
        .filter(Boolean)
        .join('\n'), MAX_PREVIEW_BYTES);
}
function sanitizeText(value, maxBytes = MAX_PREVIEW_BYTES) {
    if (typeof value !== 'string')
        return '';
    const withoutActionHints = (0, actionHint_1.extractActionHints)((0, actionHint_1.stripPartialActionHint)(value)).cleaned;
    const sanitized = withoutActionHints
        .replace(/!\[([^\]]*)\]\(local-file:\/\/[^)]+\)/g, (_match, label) => label.trim() ? `[${label.trim()}]` : '[本地文件]')
        .replace(/local-file:\/\/[^\s)"'`]+/g, '[本地文件]')
        .replace(/(^|[\s("'`])(?:\/(?:Users|home|private|var|tmp|opt|etc|Volumes)\/[^\s)"'`]+|[A-Za-z]:\\[^\s)"'`]+)/g, (_match, prefix) => `${prefix}[本地路径]`)
        .replace(/\b(?:Bearer\s+)?(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9._-]+)\b/gi, '[凭据已隐藏]')
        .replace(/\b(authorization|cookie|x-api-key|api[_-]?key|access[_-]?token|refresh[_-]?token|password)\s*[:=]\s*\S+/gi, '$1: [凭据已隐藏]')
        .replace(/\u0000/g, '')
        .trim();
    return truncateUtf8(sanitized, maxBytes);
}
function truncateUtf8(value, maxBytes) {
    if (maxBytes <= 3)
        return '';
    if (new TextEncoder().encode(value).byteLength <= maxBytes)
        return value;
    let low = 0;
    let high = value.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (new TextEncoder().encode(value.slice(0, middle)).byteLength <= maxBytes - 3)
            low = middle;
        else
            high = middle - 1;
    }
    return `${value.slice(0, low)}...`;
}
function jsonBytes(value) {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}
function sanitizeIdentifier(value) {
    return value.replace(/[^a-zA-Z0-9:._-]/g, '').slice(0, 255);
}
function readMessageId(message) {
    return readOptionalString(message?.messageId ||
        message?.externalMessageId ||
        message?.uuid ||
        message?.turn_id ||
        message?.messageSeq);
}
function readOptionalString(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function toIsoString(value) {
    if (!value)
        return new Date(0).toISOString();
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}
//# sourceMappingURL=mobileRelayConversationExport.js.map