"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachScenarioExamplesPageLoadSync = attachScenarioExamplesPageLoadSync;
exports.refreshScenarioExamplesAfterAuthChange = refreshScenarioExamplesAfterAuthChange;
function attachScenarioExamplesPageLoadSync(eventSource, sync, onStarted) {
    eventSource.on('did-finish-load', () => {
        onStarted?.();
        void sync().catch(() => undefined);
    });
}
function refreshScenarioExamplesAfterAuthChange(accessToken, refresh) {
    if (!accessToken?.trim())
        return;
    void refresh().catch(() => undefined);
}
//# sourceMappingURL=auto-refresh.js.map