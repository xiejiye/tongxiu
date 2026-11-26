"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerReferenceHandlers = registerReferenceHandlers;
function registerReferenceHandlers(dependencies) {
    const { dataSources, handle, ownedSession, sessionWorkspaces } = dependencies;
    handle('desktop-client:search-local-references', async (payload, check) => {
        await ownedSession(payload, check);
        return dataSources.searchReferences(payload.query, check);
    });
    handle('desktop-client:materialize-references', async (payload, check) => {
        const id = await ownedSession(payload, check), workspace = sessionWorkspaces.get(id);
        if (!workspace)
            throw new Error('请先建立当前会话工作区');
        return dataSources.materializeReferences(payload.references, id, workspace, check);
    });
}
//# sourceMappingURL=registerReferenceHandlers.js.map