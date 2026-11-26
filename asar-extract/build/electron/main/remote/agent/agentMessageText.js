"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractAgentMessageText = extractAgentMessageText;
function textFromBlock(block) {
    if (!block || typeof block !== 'object')
        return '';
    const record = block;
    if (typeof record.text === 'string')
        return record.text;
    if (record.type === 'text' && typeof record.content === 'string')
        return record.content;
    return '';
}
function extractAgentMessageText(event) {
    if (event.kind !== 'session/update')
        return '';
    const update = event.update;
    if (update?.sessionUpdate !== 'agent_message_chunk')
        return '';
    const rawContent = update.content ?? update.message?.content;
    if (typeof rawContent === 'string')
        return rawContent;
    const blocks = Array.isArray(rawContent)
        ? rawContent
        : rawContent && typeof rawContent === 'object'
            ? [rawContent]
            : [];
    return blocks.map(textFromBlock).filter(Boolean).join('');
}
//# sourceMappingURL=agentMessageText.js.map