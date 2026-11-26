"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBrowserGatewayStatus = getBrowserGatewayStatus;
exports.syncBrowserGatewayMcpConfig = syncBrowserGatewayMcpConfig;
exports.setBrowserGatewayMcpEnabled = setBrowserGatewayMcpEnabled;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const browserConnectorDaemon_1 = require("./browserConnectorDaemon");
const browserConnectorRelease_1 = require("./browserConnectorRelease");
const electronBrowserRuntime_1 = require("./electronBrowserRuntime");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
/**
 * Registers the bundled `browser-gateway` MCP server into box-agent's
 * `~/.box-agent/config/mcp.json`, mirroring the Playwright MCP integration in
 * `browserToolsManager.ts` — but much simpler (no Chromium / profile / locks).
 *
 * The gateway's default read path is the user's REAL browser via the connector
 * extension (Electron daemon ↔ MV3 extension). Playwright is explicit-only and
 * NOT bundled here; if a Playwright read is attempted without it, the gateway
 * degrades to a structured `source_unavailable` (never crashes). This manager
 * also injects the daemon URL + per-session token into the gateway's env.
 */
const MCP_CONFIG_DIR = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config');
const MCP_CONFIG_PATH = path.join(MCP_CONFIG_DIR, 'mcp.system.json');
const AUDIT_LOG_PATH = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'logs', 'browser-gateway-audit.jsonl');
const BROWSER_GATEWAY_BUNDLE_DIR = 'browser-gateway';
const MCP_SERVER_KEY = 'browser-gateway';
// ── runtime resolution ─────────────────────────────────────────────────────
function getBrowserGatewayBundlePath() {
    // Packaged: shipped under Resources/browser-gateway.
    // Dev: the repo source package itself (its built dist/ + bootstrap.js).
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, BROWSER_GATEWAY_BUNDLE_DIR)
        : path.join(electron_1.app.getAppPath(), BROWSER_GATEWAY_BUNDLE_DIR);
}
function resolveBrowserGatewayEntry() {
    const bundlePath = getBrowserGatewayBundlePath();
    const bootstrapPath = path.join(bundlePath, 'bootstrap.js');
    const scriptPath = path.join(bundlePath, 'dist', 'index.js');
    if (!fs.existsSync(bootstrapPath) || !fs.existsSync(scriptPath))
        return null;
    return { bootstrapPath, scriptPath };
}
function getBrowserGatewayLaunchConfig() {
    const entry = resolveBrowserGatewayEntry();
    if (!entry)
        return null;
    const env = {
        ELECTRON_RUN_AS_NODE: '1',
        BROWSER_GATEWAY_AUDIT_LOG: AUDIT_LOG_PATH,
        ...(0, electronBrowserRuntime_1.getElectronBrowserRuntimeEnv)(),
    };
    // Inject the daemon URL+token so the gateway's DaemonConnectorSource can reach
    // the real browser (omitted if the daemon isn't up — gateway then degrades to
    // a structured extension_not_connected).
    const daemon = (0, browserConnectorDaemon_1.getDaemonConnectionInfo)();
    if (daemon) {
        env.BROWSER_GATEWAY_DAEMON_URL = daemon.url;
        env.BROWSER_GATEWAY_DAEMON_TOKEN = daemon.token;
    }
    return {
        command: process.execPath,
        args: [entry.bootstrapPath, entry.scriptPath],
        env,
    };
}
// ── mcp.json read/merge/write ────────────────────────────────────────────────
function readMcpConfig() {
    if (!fs.existsSync(MCP_CONFIG_PATH))
        return {};
    try {
        const json = JSON.parse(fs.readFileSync(MCP_CONFIG_PATH, 'utf8'));
        return json ?? {};
    }
    catch {
        return {};
    }
}
function isGatewayEnabled(json) {
    const entry = json?.mcpServers?.[MCP_SERVER_KEY];
    if (!entry)
        return false;
    return entry.disabled !== true;
}
function minTimeoutSeconds(value, minSeconds) {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) && n > minSeconds ? n : minSeconds;
}
// ── public API ───────────────────────────────────────────────────────────────
function getBrowserGatewayStatus() {
    const daemon = (0, browserConnectorDaemon_1.getDaemonStatus)();
    return {
        runtimeAvailable: resolveBrowserGatewayEntry() !== null,
        mcpEnabled: isGatewayEnabled(readMcpConfig()),
        daemonRunning: daemon.daemonRunning,
        extensionConnected: daemon.extensionConnected,
        installGuideUrl: browserConnectorRelease_1.INSTALL_GUIDE_URL,
        diagnostics: {
            paused: daemon.paused,
            lastSeenAt: daemon.lastSeenAt,
            extensionVersion: daemon.extensionVersion,
            browser: daemon.browser,
            port: daemon.port,
            lastError: daemon.lastError,
            lastRead: daemon.lastRead,
        },
    };
}
/**
 * Write ONLY the `browser-gateway` entry into mcp.json, preserving every other
 * server (incl. `playwright`). 4-space indent matches the other config writers.
 */
async function syncBrowserGatewayMcpConfig(enabled) {
    fs.mkdirSync(MCP_CONFIG_DIR, { recursive: true });
    const launch = getBrowserGatewayLaunchConfig();
    const json = readMcpConfig();
    const nextEnabled = enabled ?? isGatewayEnabled(json);
    const runtimeAvailable = launch !== null;
    // If the runtime is missing and we weren't asked to enable, leave config alone.
    if (!runtimeAvailable && !nextEnabled) {
        return getBrowserGatewayStatus();
    }
    json.mcpServers = json.mcpServers || {};
    const existing = json.mcpServers[MCP_SERVER_KEY] || {};
    json.mcpServers[MCP_SERVER_KEY] = {
        ...existing,
        description: "Browser Gateway - user_browser_* tools access the user's existing browser tabs, login state, cookies, extensions, and intranet environment through the browser connector. Follow Box-Agent's shared Web Access Routing policy to select a channel. Keep snapshots, refs, tabs, cookies, and sessions within this namespace. user_browser_submit requires explicit confirmation; password/file fields and sensitive domains stay blocked. Returns extension_not_connected/connector_paused for this connector only; these states do not describe the independent browser or public-page fetch tools.",
        command: launch?.command ?? existing.command,
        args: launch?.args ?? existing.args,
        env: {
            ...(existing.env ?? {}),
            ...(launch?.env ?? {}),
        },
        disabled: !(nextEnabled && runtimeAvailable),
        connect_timeout: existing.connect_timeout ?? 15,
        execute_timeout: minTimeoutSeconds(existing.execute_timeout, 90),
    };
    fs.writeFileSync(MCP_CONFIG_PATH, JSON.stringify(json, null, 4), 'utf8');
    return getBrowserGatewayStatus();
}
async function setBrowserGatewayMcpEnabled(enabled) {
    return syncBrowserGatewayMcpConfig(enabled);
}
//# sourceMappingURL=browserGatewayManager.js.map