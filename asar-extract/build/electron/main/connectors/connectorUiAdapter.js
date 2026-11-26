"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerConnectorUiAdapter = registerConnectorUiAdapter;
function registerConnectorUiAdapter(ipcMain, service, onStatesChanged) {
    const notifyStatesChanged = () => {
        try {
            onStatesChanged();
        }
        catch {
            // Notification failure must not replace the operation result or its error.
            console.warn('[connectors] state broadcast failed');
        }
    };
    ipcMain.handle('connectors:get-configs', async () => ({
        success: true,
        configs: service.getConfigs(),
    }));
    ipcMain.handle('connectors:get-states', async () => ({
        success: true,
        states: await service.refreshStates(),
        initialized: service.isInitializationComplete(),
    }));
    ipcMain.handle('connectors:connect', async (_event, params = {}) => {
        try {
            return {
                success: true,
                state: await service.connect(String(params.connectorId || ''), params.input),
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
        finally {
            notifyStatesChanged();
        }
    });
    ipcMain.handle('connectors:disconnect', async (_event, params = {}) => {
        try {
            return { success: true, state: await service.disconnect(String(params.connectorId || '')) };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
        finally {
            notifyStatesChanged();
        }
    });
    ipcMain.handle('connectors:set-enabled', async (_event, params = {}) => {
        try {
            return {
                success: true,
                state: await service.setEnabled(String(params.connectorId || ''), params.enabled === true),
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
        finally {
            notifyStatesChanged();
        }
    });
    ipcMain.handle('connectors:cancel-connect', async (_event, params = {}) => {
        try {
            return { success: true, state: service.cancelConnect(String(params.connectorId || '')) };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
        finally {
            notifyStatesChanged();
        }
    });
}
//# sourceMappingURL=connectorUiAdapter.js.map