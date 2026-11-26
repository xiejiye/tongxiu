"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDecisionAlarms = createDecisionAlarms;
/** Host-owned one-shot clocks. They do not choose an option or authorize a continuation. */
function createDecisionAlarms() {
    const entries = new Map();
    const settled = new Map();
    const remember = (key, promise) => {
        settled.delete(key);
        settled.set(key, promise);
        while (settled.size > 2_048)
            settled.delete(settled.keys().next().value);
    };
    let closed = false;
    const keyFor = (sessionId, requestId) => {
        if (typeof requestId !== 'string' || !requestId || requestId.length > 512)
            throw new Error('Invalid decision request');
        return JSON.stringify([sessionId, requestId]);
    };
    return {
        wait(sessionId, requestId, deadlineAt) {
            if (closed)
                throw new Error('Decision alarms closed');
            if (typeof deadlineAt !== 'number' ||
                !Number.isSafeInteger(deadlineAt) ||
                deadlineAt < 0 ||
                deadlineAt - Date.now() > 2 ** 31 - 1)
                throw new Error('Invalid decision deadline');
            const key = keyFor(sessionId, requestId);
            const existing = entries.get(key);
            if (existing)
                return existing.promise;
            const completed = settled.get(key);
            if (completed) {
                settled.delete(key);
                settled.set(key, completed);
                return completed;
            }
            if (entries.size >= 10_000)
                throw new Error('Too many decision alarms');
            let resolvePromise;
            const promise = new Promise(resolve => {
                resolvePromise = resolve;
            });
            const finish = (due) => {
                const entry = entries.get(key);
                if (!entry)
                    return;
                clearTimeout(entry.timer);
                entries.delete(key);
                remember(key, promise);
                resolvePromise(due);
            };
            const timer = setTimeout(() => finish(true), Math.max(0, deadlineAt - Date.now()));
            timer.unref?.();
            entries.set(key, { at: deadlineAt, promise, finish, timer });
            return promise;
        },
        cancel(sessionId, requestId) {
            const entry = entries.get(keyFor(sessionId, requestId));
            if (entry) {
                clearTimeout(entry.timer);
                entry.finish(false);
            }
        },
        retire() {
            closed = true;
            for (const entry of entries.values()) {
                clearTimeout(entry.timer);
                entry.finish(false);
            }
            entries.clear();
            settled.clear();
        },
    };
}
//# sourceMappingURL=decisionAlarms.js.map