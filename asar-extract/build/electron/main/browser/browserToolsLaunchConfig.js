"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PLAYWRIGHT_MCP_EXECUTE_TIMEOUT_SECONDS = exports.PLAYWRIGHT_MCP_NAVIGATION_TIMEOUT_MS = void 0;
exports.resolvePlaywrightMcpExecuteTimeout = resolvePlaywrightMcpExecuteTimeout;
exports.buildBundledPlaywrightMcpArgs = buildBundledPlaywrightMcpArgs;
exports.PLAYWRIGHT_MCP_NAVIGATION_TIMEOUT_MS = 30_000;
exports.PLAYWRIGHT_MCP_EXECUTE_TIMEOUT_SECONDS = 45;
const PREVIOUS_PLAYWRIGHT_MCP_EXECUTE_TIMEOUT_SECONDS = 60;
function resolvePlaywrightMcpExecuteTimeout(existing) {
    if (existing == null || existing === PREVIOUS_PLAYWRIGHT_MCP_EXECUTE_TIMEOUT_SECONDS) {
        return exports.PLAYWRIGHT_MCP_EXECUTE_TIMEOUT_SECONDS;
    }
    return existing;
}
/** Build an ephemeral Playwright MCP launch instead of sharing a disk profile. */
function buildBundledPlaywrightMcpArgs({ bootstrapPath, scriptPath, browserPath, }) {
    return [
        bootstrapPath,
        scriptPath,
        ...(browserPath ? ['--executable-path', browserPath] : []),
        '--headless',
        '--isolated',
        '--caps',
        'vision',
        '--timeout-navigation',
        String(exports.PLAYWRIGHT_MCP_NAVIGATION_TIMEOUT_MS),
    ];
}
//# sourceMappingURL=browserToolsLaunchConfig.js.map