"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_AGENT_CONTINUATION_SCHEMA = void 0;
exports.supportsLocalAgentContinuation = supportsLocalAgentContinuation;
exports.buildLocalAgentSessionContinuation = buildLocalAgentSessionContinuation;
const SessionRoleEnum = { USER: 'user', ASSISTANT: 'assistant' };
const SessionStateEnum = { TEXT: 'text', GENERATE: 'generate' };
exports.LOCAL_AGENT_CONTINUATION_SCHEMA = 'officev3-session-continuation/v1';
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_TOTAL_CHARS = 48_000;
const semanticText = (message) => {
    const allowedTypes = message.role === SessionRoleEnum.USER
        ? new Set([SessionStateEnum.TEXT])
        : new Set([SessionStateEnum.GENERATE]);
    return message.stages
        .filter(stage => allowedTypes.has(stage.type) && typeof stage.content === 'string')
        .map(stage => String(stage.content).trim())
        .filter(Boolean)
        .join('\n\n');
};
function supportsLocalAgentContinuation(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta))
        return false;
    const capabilities = meta.capabilities;
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
        return false;
    }
    const versions = capabilities.session_continuation_versions;
    return Array.isArray(versions) && versions.includes(1);
}
function buildLocalAgentSessionContinuation({ productSessionId, messages, artifactIntent, sourceTaskId, }) {
    if (!productSessionId)
        return null;
    const semantic = messages
        .map(message => ({
        role: message.role === SessionRoleEnum.USER
            ? 'user'
            : message.role === SessionRoleEnum.ASSISTANT
                ? 'assistant'
                : null,
        content: semanticText(message),
    }))
        .filter((message) => message.role !== null && Boolean(message.content))
        .slice(-MAX_MESSAGES);
    if (!semantic.length)
        return null;
    let totalChars = 0;
    let truncated = semantic.length < messages.length;
    const bounded = [];
    semantic.forEach(message => {
        const remaining = MAX_TOTAL_CHARS - totalChars;
        if (remaining <= 0) {
            truncated = true;
            return;
        }
        const limit = Math.min(MAX_MESSAGE_CHARS, remaining);
        const content = message.content.slice(0, limit);
        if (content.length < message.content.length)
            truncated = true;
        bounded.push({ role: message.role, content });
        totalChars += content.length;
    });
    if (!bounded.length)
        return null;
    const targetTaskId = artifactIntent?.mode === 'edit_existing' ? artifactIntent.target.taskId : undefined;
    return {
        schema_version: exports.LOCAL_AGENT_CONTINUATION_SCHEMA,
        product_session_id: productSessionId,
        reason: artifactIntent?.mode === 'edit_existing' && targetTaskId !== sourceTaskId
            ? 'artifact_binding_changed'
            : 'acp_epoch_recreated',
        ...(sourceTaskId ? { source_task_id: sourceTaskId } : {}),
        ...(targetTaskId ? { target_task_id: targetTaskId } : {}),
        messages: bounded,
        truncated,
    };
}
//# sourceMappingURL=sessionContinuation.js.map