"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.subscribeLocalChatMutations = subscribeLocalChatMutations;
exports.notifyLocalChatMutation = notifyLocalChatMutation;
const listeners = new Set();
function subscribeLocalChatMutations(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
function notifyLocalChatMutation(mutation) {
    for (const listener of listeners) {
        try {
            listener(mutation);
        }
        catch {
            // Local persistence must not fail because an optional observer failed.
        }
    }
}
//# sourceMappingURL=localChatMutationEvents.js.map