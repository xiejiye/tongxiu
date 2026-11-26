"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerSidebarPinsIpc = registerSidebarPinsIpc;
function registerSidebarPinsIpc(ipcMain, store) {
    ipcMain.handle('sidebar-pins:get', () => store.read());
    ipcMain.handle('sidebar-pins:set', (_event, params = {}) => store.write(params.items));
}
//# sourceMappingURL=sidebarPinsIpc.js.map