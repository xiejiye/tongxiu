"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initializeClientMcpConfig = initializeClientMcpConfig;
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const browserGatewayManager_1 = require("../../browser/browserGatewayManager");
const browserToolsManager_1 = require("../../browser/browserToolsManager");
const cuaHost_1 = require("../../computer-use/cuaHost");
const dbConnectionManager_1 = require("../../data-sources/dbConnectionManager");
/** Runs in the background after profile binding and daemon startup.
 * File writers stay serial; configuration mutations and the watcher wait for completion.
 * This also prepares the CUA daemon, but never starts an ACP session or connects user MCP servers.
 */
async function initializeClientMcpConfig(signal) {
    // Each writer updates the same system file. Await each one before starting the next.
    // Match the desktop's best-effort startup: a missing optional browser bundle must
    // not prevent other system entries or the settings window from becoming available.
    for (const [source, initialize] of [
        ['managed', () => (0, boxAgentConfig_1.syncBoxAgentMcpConfig)({ signal })],
        ['database', () => (0, dbConnectionManager_1.migrateSavedMysqlMcpEntries)()],
        ['playwright', () => (0, browserToolsManager_1.syncBrowserMcpConfig)()],
        ['browser-gateway', () => (0, browserGatewayManager_1.syncBrowserGatewayMcpConfig)()],
        [
            'computer-use',
            async () => {
                await (0, cuaHost_1.initializeCuaHost)();
                if (!signal?.aborted)
                    (0, cuaHost_1.syncCuaMcpConfig)();
            },
        ],
    ]) {
        if (signal?.aborted)
            return;
        try {
            await initialize();
        }
        catch (error) {
            console.warn(`[desktop-client] ${source} MCP configuration initialization failed`, error instanceof Error ? error.message : String(error));
        }
    }
}
//# sourceMappingURL=mcpStartup.js.map