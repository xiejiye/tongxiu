"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listExternalHistory = listExternalHistory;
exports.readExternalHistory = readExternalHistory;
exports.renameExternalHistory = renameExternalHistory;
exports.deleteExternalHistory = deleteExternalHistory;
const external_session_1 = require("../../../../shared/client/external-session");
const localApi_1 = require("../../api/localApi");
const historyStore_1 = require("../../remote/agent/historyStore");
async function request(id, suffix = '', init) {
    if (!(0, external_session_1.isExternalSessionId)(id))
        throw new Error('Invalid external session');
    const response = await (0, localApi_1.requestDesktopLocalApi)(`/api/web/office/v3/sessions/${id}${suffix}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'x-internal-electron': 'true' },
    });
    if (!response.ok)
        throw new Error(`External history request failed (${response.status})`);
    const body = await response.json();
    if (body && typeof body === 'object' && 'code' in body) {
        if (body.code !== 0)
            throw new Error('External history request failed');
        return body.data;
    }
    return body;
}
function session(value) {
    if (!(0, external_session_1.isExternalSessionId)(value.id))
        throw new Error('Invalid external session record');
    return {
        id: value.id,
        readonly: true,
        title: typeof value.title === 'string' ? value.title : '',
        source: typeof value.source === 'string' ? value.source : value.id.split('-')[1],
        ...Object.fromEntries(['created_at', 'updated_at', 'last_chatted_at'].flatMap(key => typeof value[key] === 'string' ? [[key, value[key]]] : [])),
    };
}
async function listExternalHistory(storage, offset) {
    const result = await storage.listExternalSessions({ offset, limit: 100 });
    return {
        ...result,
        sessions: result.sessions.filter(value => (0, external_session_1.isExternalSessionId)(value.id)).map(session),
    };
}
async function readExternalHistory(storage, id, limit, offset) {
    if (!(0, external_session_1.isExternalSessionId)(id))
        throw new Error('Invalid external session');
    // A missing session is terminal: never read another store as a fallback.
    if (!(await storage.getSession(id)))
        throw new Error('External history request failed (404)');
    return storage.getMessagePage(id, limit, offset);
}
async function renameExternalHistory(id, title) {
    await request(id);
    await request(id, '', { method: 'PATCH', body: JSON.stringify({ title }) });
    return session(await request(id));
}
async function deleteExternalHistory(id) {
    await request(id);
    await (0, historyStore_1.deleteExternalSessions)([id]);
    return { deleted: 1 };
}
//# sourceMappingURL=externalHistory.js.map