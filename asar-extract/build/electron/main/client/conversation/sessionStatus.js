"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sessionStatus = sessionStatus;
/** Match restored conversation status; live running state takes precedence. */
function sessionStatus(busy, messages) {
    if (busy)
        return 'running';
    const last = [...messages].reverse().find(message => message.role === 'assistant');
    if (!last)
        return 'pending';
    const contents = Array.isArray(last.contents) ? last.contents : [];
    let status;
    for (const part of contents) {
        const content = part.content;
        if (content &&
            typeof content === 'object' &&
            !Array.isArray(content) &&
            'status' in content &&
            typeof content.status === 'string') {
            status = content.status;
            break;
        }
    }
    if (!status)
        return contents.length ? 'complete' : 'pending';
    if (status === 'running')
        return 'interrupted';
    if (status === 'cancelling')
        return 'cancelled';
    return ['complete', 'error', 'cancelled', 'interrupted', 'paused'].includes(status)
        ? status
        : 'pending';
}
//# sourceMappingURL=sessionStatus.js.map