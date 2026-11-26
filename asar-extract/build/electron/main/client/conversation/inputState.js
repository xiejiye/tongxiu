"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientInputState = createClientInputState;
const node_path_1 = __importDefault(require("node:path"));
const external_session_1 = require("../../../../shared/client/external-session");
const inputHistoryStore_1 = require("../../conversation/inputHistoryStore");
function createClientInputState(options) {
    const store = new inputHistoryStore_1.InputHistoryStore({
        filePath: node_path_1.default.join(options.userData, 'input-history.json'),
    });
    store.initialize(); // Preserve Office's transient input-history lifecycle, including restart cleanup.
    const queues = new Map();
    function ordered(payload, operation) {
        if (typeof payload.sessionId !== 'string' ||
            (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(payload.sessionId) &&
                !(0, external_session_1.isExternalSessionId)(payload.sessionId) &&
                !(0, external_session_1.isMobileRelaySessionId)(payload.sessionId)))
            throw new Error('无效的会话 ID');
        const id = payload.sessionId;
        const current = (queues.get(id) || Promise.resolve()).catch(() => { }).then(operation);
        queues.set(id, current);
        void current
            .finally(() => {
            if (queues.get(id) === current)
                queues.delete(id);
        })
            .catch(() => { });
        return current;
    }
    return {
        register(handle) {
            handle('desktop-client:restore-input-attachments', (payload, check) => ordered(payload, async () => {
                const id = await options.ownedSession(payload, check);
                await options.attachments.restoreDraft(id, payload.fileIds);
                check();
                return { restored: true };
            }));
            handle('desktop-client:get-input-state', (payload, check) => ordered(payload, async () => {
                const id = await options.ownedSession(payload, check), scope = `session:${id}`;
                const history = await options.storage.getMessagePage(id, 12, 0);
                check();
                const messages = history.messages
                    .filter(message => message.role === 'user')
                    .map(message => ({
                    content: (message.contents || [])
                        .filter((part) => part.type === 'text' && typeof part.content === 'string')
                        .map((part) => part.content)
                        .join('\n')
                        .trim(),
                    createdAt: 0,
                }))
                    .filter(message => message.content);
                const state = await store.initializeMessages(scope, messages);
                const attachments = await options.attachments.listDraft(id);
                check();
                return { ...state, attachments };
            }));
            handle('desktop-client:save-input-draft', (payload, check) => ordered(payload, async () => {
                const id = await options.ownedSession(payload, check);
                await store.saveDraft(`session:${id}`, payload.content);
                check();
                return { saved: true };
            }));
            handle('desktop-client:record-input-sent', (payload, check) => ordered(payload, async () => {
                const id = await options.ownedSession(payload, check);
                const preserveDraft = payload.preserveDraft === true;
                const preserveFileIds = preserveDraft ? payload.preserveFileIds : [];
                if (preserveDraft)
                    await options.attachments.restoreDraft(id, preserveFileIds);
                await options.attachments.markAccepted(id, payload.fileIds);
                if (preserveDraft)
                    await options.attachments.restoreDraft(id, preserveFileIds);
                const state = await store.recordSent(`session:${id}`, payload.content, preserveDraft);
                check();
                return state;
            }));
        },
        async close() {
            await Promise.allSettled([...queues.values()]);
            await store.shutdownAndDelete();
        },
    };
}
//# sourceMappingURL=inputState.js.map