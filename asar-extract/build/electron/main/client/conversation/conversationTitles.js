"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createConversationTitles = createConversationTitles;
const conversation_title_1 = require("../../../../shared/client/conversation-title");
const localAgentTitle_1 = require("../../agent/localAgentTitle");
const boundedTitle = (value) => (0, localAgentTitle_1.normalizeLocalAgentTitle)(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 32);
/** Session-owned title writes. Model latency never holds the manual-rename lock. */
function createConversationTitles(storage, runner, binding) {
    const writes = new Map();
    const pending = new Map();
    function write(id, operation) {
        const result = (writes.get(id) || Promise.resolve()).catch(() => { }).then(operation);
        writes.set(id, result);
        void result
            .finally(() => {
            if (writes.get(id) === result)
                writes.delete(id);
        })
            .catch(() => { });
        return result;
    }
    return {
        rename(id, title, check) {
            return write(id, async () => {
                check();
                return storage.updateSession(id, { title, clientTitleManual: true });
            });
        },
        ensure(id, runId, check) {
            const existing = pending.get(id);
            if (existing)
                return existing;
            const result = (async () => {
                const page = await storage.getMessagePage(id, 1, 0);
                check();
                if (!page.paging.total)
                    return;
                const first = await storage.getMessagePage(id, 1, page.paging.total - 1);
                check();
                const message = first.messages[0];
                const source = message?.contents?.[0]?.content;
                if (message?.role !== 'user' ||
                    message.turn_id !== runId ||
                    typeof source !== 'string' ||
                    !source.trim())
                    return;
                const record = await write(id, async () => {
                    const current = await storage.getSession(id);
                    check();
                    if (!current ||
                        current.available === false ||
                        current.clientTitleManual ||
                        current.clientTitleRun ||
                        !(0, conversation_title_1.isGenericConversationTitle)(String(current.title || '')))
                        return;
                    const title = boundedTitle((0, localAgentTitle_1.fallbackLocalAgentTitleFromInput)(source));
                    if (!(await storage.updateSession(id, { title, clientTitleRun: runId })))
                        return;
                    const storedBinding = current.clientBinding?.modelBinding;
                    return {
                        title,
                        modelBinding: storedBinding && typeof storedBinding === 'object' && !Array.isArray(storedBinding)
                            ? storedBinding
                            : undefined,
                    };
                });
                if (!record)
                    return;
                const modelBinding = binding(id) || record.modelBinding;
                const generated = await (0, localAgentTitle_1.generateLocalAgentTitle)(runner, source.slice(0, 12000), id, {
                    turnId: runId,
                    title: record.title,
                    ...(modelBinding ? { modelBinding } : {}),
                });
                return write(id, async () => {
                    const current = await storage.getSession(id);
                    check();
                    if (!current ||
                        current.available === false ||
                        current.clientTitleManual ||
                        current.clientTitleRun !== runId)
                        return;
                    const title = boundedTitle(generated.title) || record.title;
                    if (current.title !== title && !(await storage.updateSession(id, { title })))
                        return;
                    return title;
                });
            })();
            pending.set(id, result);
            void result
                .finally(() => {
                if (pending.get(id) === result)
                    pending.delete(id);
            })
                .catch(() => { });
            return result;
        },
    };
}
//# sourceMappingURL=conversationTitles.js.map