"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerBrowserGateway = registerBrowserGateway;
const boxAgentManager_1 = require("../../agent/boxAgentManager");
function registerBrowserGateway(dependencies) {
    const { handle, options } = dependencies;
    if (options.browserGateway) {
        handle('desktop-client:get-browser-gateway-status', () => options.browserGateway.getStatus());
        handle('desktop-client:set-browser-gateway-enabled', async (payload) => {
            if (typeof payload.enabled !== 'boolean')
                throw new Error('浏览器能力开关无效');
            const status = await options.browserGateway.setEnabled(payload.enabled);
            const agentStatus = boxAgentManager_1.boxAgentManager.getStatus();
            if (agentStatus.initialized || agentStatus.childRunning) {
                const reconciled = await boxAgentManager_1.boxAgentManager.reconcileMcpSource('system');
                if (!reconciled.success)
                    throw new Error(reconciled.error || '浏览器能力刷新失败');
            }
            boxAgentManager_1.boxAgentManager.refreshEnvironmentContext('browser-gateway setting changed');
            return status;
        });
    }
}
//# sourceMappingURL=registerBrowserGateway.js.map