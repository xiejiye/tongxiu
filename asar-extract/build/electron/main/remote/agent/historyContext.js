"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildHistoryContext = buildHistoryContext;
function safeStringify(value) {
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value);
    }
    catch {
        return String(value);
    }
}
function hasContent(content) {
    if (content == null)
        return false;
    if (typeof content === 'string')
        return content.trim().length > 0;
    return safeStringify(content).trim().length > 0;
}
function buildHistoryContext(messages, options = {}) {
    const limit = Math.max(1, options.limit ?? 6);
    const usableMessages = messages
        .filter(message => message.role === 'user' || message.role === 'assistant')
        .filter(message => !options.excludeRunId || message.runId !== options.excludeRunId)
        .filter(message => message.status !== 'streaming')
        .filter(message => hasContent(message.content))
        .slice(-limit);
    return usableMessages
        .map(message => {
        const roleLabel = message.role === 'user' ? '用户' : '助手';
        const type = typeof message.type === 'string' ? message.type : 'text';
        return `${roleLabel}:\n${type}: ${safeStringify(message.content)}`;
    })
        .join('\n\n');
}
//# sourceMappingURL=historyContext.js.map