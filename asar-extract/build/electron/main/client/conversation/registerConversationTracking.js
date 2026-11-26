"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerConversationTracking = registerConversationTracking;
const fields = new Set([
    'runtime',
    'websearch',
    'deepthink',
    'upload_file_id',
    'knowledge',
    'all_knowledge',
    'character',
    'quick_entry',
    'first_round',
    'module',
    'skill_type',
    'break',
    'chat_surface',
    'user_input',
    'upload_file_names',
    'at_file_names',
    'total_tokens',
]);
const eventNames = new Set(['chat_bot_chat', 'chat_bot_chat_detail', 'chat_break_off']);
/** Relay only bounded conversation events to the authenticated main renderer's existing SDK. */
function registerConversationTracking({ handle, ownedSession, identity, deliver, }) {
    const delivered = new Set();
    handle('desktop-client:track-conversation', async (payload, check) => {
        if (process.env.NEXT_PUBLIC_IS_TOB === 'true' || !deliver)
            return;
        if (typeof payload.runId !== 'string' ||
            !payload.runId ||
            payload.runId.length > 200 ||
            !Array.isArray(payload.events) ||
            !payload.events.length ||
            payload.events.length > 2)
            throw new Error('Invalid conversation tracking event');
        const events = payload.events.map(event => {
            if (!event ||
                !eventNames.has(event.name) ||
                !event.props ||
                typeof event.props !== 'object' ||
                Array.isArray(event.props))
                throw new Error('Invalid conversation tracking event');
            const props = { agent_type: 'local' };
            for (const [key, value] of Object.entries(event.props)) {
                if (!fields.has(key))
                    continue;
                if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
                    props[key] = value;
                else if (typeof value === 'string')
                    props[key] = Array.from(value)
                        .slice(0, key === 'user_input' ? 80 : 255)
                        .join('');
            }
            if (!['local_agent', 'quick_bar'].includes(String(props.chat_surface)))
                throw new Error('Invalid conversation tracking surface');
            return { name: event.name, props };
        });
        const sessionId = await ownedSession(payload, check);
        check();
        const owner = identity();
        if (!owner.accountId)
            return;
        const pending = events.filter(event => {
            const key = JSON.stringify([
                owner.accountId,
                owner.officeIdentity,
                sessionId,
                payload.runId,
                event.name,
            ]);
            if (delivered.has(key))
                return false;
            delivered.add(key);
            return true;
        });
        if (pending.length)
            deliver({ ...owner, events: pending });
        while (delivered.size > 4096)
            delivered.delete(delivered.values().next().value);
    });
}
//# sourceMappingURL=registerConversationTracking.js.map