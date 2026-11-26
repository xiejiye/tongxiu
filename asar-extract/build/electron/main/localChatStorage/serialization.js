"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeLocalChatPayload = serializeLocalChatPayload;
exports.parseLocalChatPayload = parseLocalChatPayload;
exports.toTimestamp = toTimestamp;
exports.isVisibleHistoryMessage = isVisibleHistoryMessage;
exports.belongsToSameDisplayGroup = belongsToSameDisplayGroup;
exports.buildHistoryDisplayGroup = buildHistoryDisplayGroup;
const citations_1 = require("../../../shared/client/citations");
function serializeLocalChatPayload(value) {
    try {
        return JSON.stringify(value);
    }
    catch {
        throw new Error('LOCAL_CHAT_MESSAGE_SERIALIZATION_FAILED');
    }
}
function parseLocalChatPayload(value) {
    if (typeof value !== 'string')
        throw new Error('LOCAL_HISTORY_ROW_CORRUPT');
    try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('LOCAL_HISTORY_ROW_CORRUPT');
        }
        return parsed;
    }
    catch {
        throw new Error('LOCAL_HISTORY_ROW_CORRUPT');
    }
}
function toTimestamp(value, fallback = Date.now()) {
    if (typeof value === 'number' && Number.isFinite(value))
        return Math.floor(value);
    if (value instanceof Date) {
        const timestamp = value.getTime();
        return Number.isFinite(timestamp) ? timestamp : fallback;
    }
    if (value &&
        typeof value === 'object' &&
        '$$date' in value &&
        typeof value.$$date === 'number') {
        const timestamp = value.$$date;
        return Number.isFinite(timestamp) ? Math.floor(timestamp) : fallback;
    }
    const timestamp = value == null ? Number.NaN : new Date(String(value)).getTime();
    return Number.isFinite(timestamp) ? timestamp : fallback;
}
function isVisibleHistoryMessage(message) {
    return message.role !== 'tool' && !(message.role === 'assistant' && message.tool_calls);
}
function belongsToSameDisplayGroup(previous, next) {
    if ((previous.role !== 'user' && previous.role !== 'assistant') || previous.role !== next.role) {
        return false;
    }
    return !previous.turn_id || !next.turn_id || String(previous.turn_id) === String(next.turn_id);
}
function toHistoryContent(message) {
    return {
        content: message.content == null ||
            typeof message.content === 'string' ||
            typeof message.content === 'object'
            ? (message.content ?? '')
            : String(message.content),
        type: message.type,
        turn_id: message.turn_id,
        uuid: message.uuid,
        file_status: message.file_status,
        usage_metadata: message.usage_metadata,
        ...(message.citationSources !== undefined
            ? { citationSources: (0, citations_1.readCitationSources)(message.citationSources) }
            : {}),
    };
}
function buildHistoryDisplayGroup(messages) {
    const first = messages[0];
    if (!first)
        return null;
    const attachments = messages.flatMap(message => Array.isArray(message.attachments) ? message.attachments : []);
    const defaultSessionFiles = messages.flatMap(message => Array.isArray(message.default_session_files) ? message.default_session_files : []);
    if (first.role !== 'user' && first.role !== 'assistant') {
        return {
            ...first,
            contents: first.content ? [toHistoryContent(first)] : [],
            ...(attachments.length ? { attachments } : {}),
            ...(defaultSessionFiles.length ? { default_session_files: defaultSessionFiles } : {}),
        };
    }
    return {
        role: first.role,
        type: first.type,
        turn_id: first.turn_id,
        message_config: first.message_config,
        usage_metadata: first.usage_metadata,
        contents: messages.map(toHistoryContent),
        ...(attachments.length ? { attachments } : {}),
        ...(defaultSessionFiles.length ? { default_session_files: defaultSessionFiles } : {}),
    };
}
//# sourceMappingURL=serialization.js.map