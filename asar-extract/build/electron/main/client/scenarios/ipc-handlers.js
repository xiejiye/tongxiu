"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerScenarioHandlers = registerScenarioHandlers;
const prepare_capabilities_1 = require("./prepare-capabilities");
function registerScenarioHandlers(dependencies) {
    const { handle, scenarioCache, scenarioPreviews, capabilities } = dependencies;
    handle('desktop-client:prepare-scenario-capabilities', async (payload, check, event) => {
        if (typeof payload.exampleId !== 'string' || typeof payload.install !== 'boolean')
            throw new Error('Invalid scenario request');
        if (payload.requestId !== undefined &&
            (typeof payload.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.requestId)))
            throw new Error('Invalid scenario request');
        const requestId = payload.requestId;
        // 进度是通知，不是安装结果；只向当前请求的窗口发送，关闭窗口时仍允许 Main 清理。
        const progress = (update) => {
            if (!requestId)
                return;
            try {
                check();
                event.sender.send('desktop-client:scenario-install-progress', { requestId, ...update });
            }
            catch {
                // A closed window or expired session must not interrupt installation cleanup.
            }
        };
        const snapshot = await scenarioCache.snapshot();
        check();
        const example = snapshot?.categories
            .flatMap(category => category.examples)
            .find(value => value.id === payload.exampleId);
        if (!example)
            throw new Error('Scenario is no longer available');
        if (!payload.install)
            return (0, prepare_capabilities_1.prepareScenarioCapabilities)(example, false, check);
        return capabilities.runConfigurationMutation(check, () => {
            progress({ phase: 'checking' });
            return (0, prepare_capabilities_1.prepareScenarioCapabilities)(example, true, check, progress);
        });
    });
    handle('desktop-client:get-scenario-examples', async (_payload, check) => {
        const snapshot = await scenarioCache.snapshot();
        check();
        return snapshot;
    });
    handle('desktop-client:download-scenario-artifact', async (payload, check) => {
        const result = await scenarioCache.downloadArtifact(payload.address);
        check();
        return result;
    });
    handle('desktop-client:read-scenario-asset', async (payload, check) => {
        const asset = await scenarioCache.asset(payload.fileName);
        check();
        return asset;
    });
    handle('desktop-client:open-scenario-preview', (payload, check) => scenarioPreviews.open(payload.fileName, check));
    handle('desktop-client:close-scenario-preview', payload => scenarioPreviews.revoke(payload.id));
    handle('desktop-client:refresh-scenario-examples', async (_payload, check) => {
        const result = await scenarioCache.refresh();
        check();
        return result;
    });
}
//# sourceMappingURL=ipc-handlers.js.map