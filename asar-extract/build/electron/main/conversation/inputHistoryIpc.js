"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerInputHistoryIpc = registerInputHistoryIpc;
function registerInputHistoryIpc(ipcMain, store) {
    ipcMain.handle('input-history:get', (_event, params = {}) => {
        return store.get(params.scope);
    });
    ipcMain.handle('input-history:record-sent', (_event, params = {}) => {
        return store.recordSent(params.scope, params.content);
    });
    ipcMain.handle('input-history:initialize-messages', (_event, params = {}) => {
        return store.initializeMessages(params.scope, params.messages);
    });
    ipcMain.handle('input-history:save-draft', (_event, params = {}) => {
        return store.saveDraft(params.scope, params.content);
    });
}
//# sourceMappingURL=inputHistoryIpc.js.map