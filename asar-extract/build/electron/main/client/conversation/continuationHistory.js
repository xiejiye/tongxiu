"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.continuationHistory = continuationHistory;
/** Adapt both native Office text records and this client's persisted stage snapshots. */
function continuationHistory(page) {
    return page.messages.map(message => ({
        role: String(message.role || ''),
        stages: (Array.isArray(message.contents) ? message.contents : []).flatMap((part) => {
            if (typeof part.content === 'string')
                return [
                    {
                        type: String(part.type || (message.role === 'user' ? 'text' : 'generate')),
                        content: part.content,
                    },
                ];
            if (part.content && typeof part.content === 'object' && Array.isArray(part.content.stages))
                return part.content.stages.filter((stage) => stage && typeof stage.type === 'string');
            return [];
        }),
    }));
}
//# sourceMappingURL=continuationHistory.js.map