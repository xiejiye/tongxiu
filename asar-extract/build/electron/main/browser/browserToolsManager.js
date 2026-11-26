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
exports.checkNpx = checkNpx;
exports.augmentEnvWithNpxPath = augmentEnvWithNpxPath;
exports.prewarmNpxPath = prewarmNpxPath;
exports.ensureNpxCached = ensureNpxCached;
exports.getPlaywrightMcpProfileDir = getPlaywrightMcpProfileDir;
exports.getBrowserToolsBrowsersDir = getBrowserToolsBrowsersDir;
exports.checkChromium = checkChromium;
exports.getChromiumExecutableCandidates = getChromiumExecutableCandidates;
exports.getChromiumHeadlessShellCandidates = getChromiumHeadlessShellCandidates;
exports.getBrowserToolsBrowserExecutable = getBrowserToolsBrowserExecutable;
exports.getBrowserToolsManagedBrowserExecutable = getBrowserToolsManagedBrowserExecutable;
exports.checkHtmlExportHost = checkHtmlExportHost;
exports.getBrowserToolsEnvOverrides = getBrowserToolsEnvOverrides;
exports.getBrowserToolsStatus = getBrowserToolsStatus;
exports.syncBrowserMcpConfig = syncBrowserMcpConfig;
exports.onBrowserToolsInstallProgress = onBrowserToolsInstallProgress;
exports.requestBrowserRuntimeCapability = requestBrowserRuntimeCapability;
exports.isBrowserToolsPreparationBlocked = isBrowserToolsPreparationBlocked;
exports.prepareBrowserTools = prepareBrowserTools;
exports.cancelChromiumInstall = cancelChromiumInstall;
exports.setBrowserMcpEnabled = setBrowserMcpEnabled;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const util_1 = require("util");
const electron_1 = require("electron");
const agentBrowserSessions_1 = require("./agentBrowserSessions");
const browserInstallProgress_1 = require("./browserInstallProgress");
const browserToolsLaunchConfig_1 = require("./browserToolsLaunchConfig");
const browserToolsPreference_1 = require("./browserToolsPreference");
const chromiumRuntime_1 = require("./chromiumRuntime");
const electronBrowserRuntime_1 = require("./electronBrowserRuntime");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const whichOutput_1 = require("../platform/whichOutput");
const runtimeDiagnostics_1 = require("../runtimes/runtimeDiagnostics");
const execAsync = (0, util_1.promisify)(child_process_1.exec);
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
// Retained for legacy cache diagnostics; current browser jobs use Electron.
const BROWSERS_DIR = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'browsers');
const MCP_CONFIG_DIR = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config');
const MCP_CONFIG_PATH = path.join(MCP_CONFIG_DIR, 'mcp.system.json');
const BROWSER_TOOLS_BUNDLE_DIR = 'browser-tools';
const PLAYWRIGHT_PROFILE_SUBDIR = path.join('browser-tools', 'playwright-profile', 'default');
// ── Shell 执行（与 cliManager.ts 完全对齐） ─────────────────────────────────
function parseShellCommand(cmd) {
    if (/[|&;<>$`\\'"(){}[\]*?!]/.test(cmd))
        return null;
    const parts = cmd.trim().split(/\s+/).filter(Boolean);
    return parts.length > 0 ? parts : null;
}
function execDirect(binary, args) {
    return execFileAsync(binary, args, {
        timeout: 8000,
        env: process.env,
        maxBuffer: 1024 * 1024,
    });
}
function execViaShell(cmd, timeoutMs = 8000) {
    if (process.platform === 'win32') {
        return execAsync(cmd, { timeout: timeoutMs });
    }
    const userShell = process.env.SHELL || os.userInfo().shell || '/bin/zsh';
    return execAsync(`${userShell} -lc ${JSON.stringify(cmd)}`, { timeout: timeoutMs });
}
function shellExec(cmd) {
    const parts = parseShellCommand(cmd);
    if (!parts || process.platform === 'win32') {
        return execViaShell(cmd);
    }
    const [binary, ...args] = parts;
    return execDirect(binary, args).catch(() => execViaShell(cmd));
}
// ── npx / Node 检测 ──────────────────────────────────────────────────────
// 复用 cliManager 里 lark-cli 等 Node CLI 的探测策略：先 `which npx`（走 login shell
// 加载 ~/.zshrc，拿到 nvm/volta/fnm 下的 Node），再尝试 `npx --version` 拿版本号。
let cachedNpxDir = null;
async function checkNpx() {
    const whichCmd = process.platform === 'win32' ? 'where npx' : 'which npx';
    let npxPath = null;
    try {
        const { stdout } = await shellExec(whichCmd);
        npxPath = (0, whichOutput_1.pickExecutableFromWhichOutput)(stdout);
    }
    catch {
        /* 未安装 */
    }
    if (!npxPath) {
        cachedNpxDir = null;
        return { available: false, path: null, version: null };
    }
    cachedNpxDir = path.dirname(npxPath);
    let version = null;
    try {
        const { stdout, stderr } = await shellExec('npx --version');
        version = ((stdout || '') + (stderr || '')).trim() || null;
    }
    catch {
        /* 有路径但执行失败 —— 仍视为 available，版本置 null */
    }
    return { available: true, path: npxPath, version };
}
/**
 * 把检测到的 npx 所在目录追加到 env.PATH 前。
 * 用于 boxAgentManager.createAgentEnv —— Finder 启动的 Electron process.env.PATH 极简，
 * 不包含 ~/.nvm/.../bin，直接继承会导致 box-agent-acp spawn `npx -y @playwright/mcp`
 * 时 ENOENT。
 *
 * 若尚未检测过 npx，这里做一次同步 best-effort 检测（不 await，依赖 checkNpx 已经被调用过，
 * 缓存会命中）。检测失败则保持 env 不变。
 */
function augmentEnvWithNpxPath(env) {
    if (!cachedNpxDir)
        return env;
    const sep = path.delimiter;
    const existing = env.PATH || '';
    if (existing.split(sep).includes(cachedNpxDir))
        return env;
    return { ...env, PATH: existing ? `${cachedNpxDir}${sep}${existing}` : cachedNpxDir };
}
let prewarmPromise = null;
/** 预热 npx 路径缓存（app ready 时调一次即可），供后续 augmentEnvWithNpxPath 使用。*/
async function prewarmNpxPath() {
    if (!prewarmPromise) {
        prewarmPromise = checkNpx()
            .then(() => undefined)
            .catch(() => undefined);
    }
    return prewarmPromise;
}
/**
 * 保证 npx 路径至少尝试检测过一次 —— 供 boxAgentManager 在 spawn 子进程前 await，
 * 避免 prewarm 未完成时 cachedNpxDir 还是 null、MCP 启动 ENOENT。
 */
async function ensureNpxCached() {
    await prewarmNpxPath();
}
// ── 内置 Playwright MCP runtime ─────────────────────────────────────────
function getBrowserToolsBundlePath() {
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, BROWSER_TOOLS_BUNDLE_DIR)
        : path.join(electron_1.app.getAppPath(), 'build-resources', BROWSER_TOOLS_BUNDLE_DIR);
}
function getPlaywrightMcpProfileDir() {
    return path.join(electron_1.app.getPath('userData'), PLAYWRIGHT_PROFILE_SUBDIR);
}
function getBrowserToolsBrowsersDir() {
    return BROWSERS_DIR;
}
function resolveBundledPackageBin(npmPackage, binaryName) {
    const bundlePath = getBrowserToolsBundlePath();
    const packageJsonPath = path.join(bundlePath, 'node_modules', npmPackage, 'package.json');
    const bootstrapPath = path.join(bundlePath, 'bootstrap.js');
    if (!fs.existsSync(packageJsonPath) || !fs.existsSync(bootstrapPath))
        return null;
    try {
        const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
        const binField = pkg.bin;
        const entry = typeof binField === 'string'
            ? binField
            : (binField?.[binaryName] ?? Object.values(binField ?? {})[0]);
        if (typeof entry !== 'string')
            return null;
        const scriptPath = path.join(path.dirname(packageJsonPath), entry);
        if (!fs.existsSync(scriptPath))
            return null;
        return { scriptPath, bootstrapPath, packageJsonPath };
    }
    catch {
        return null;
    }
}
function resolvePlaywrightMcpRuntime() {
    const resolved = resolveBundledPackageBin('@playwright/mcp', 'playwright-mcp');
    if (!resolved) {
        return {
            available: false,
            path: null,
            version: null,
            error: `浏览器能力组件缺失，请重新安装应用。（${getBrowserToolsBundlePath()}）`,
        };
    }
    try {
        const pkg = JSON.parse(fs.readFileSync(resolved.packageJsonPath, 'utf8'));
        return {
            available: true,
            path: resolved.scriptPath,
            version: typeof pkg.version === 'string' ? pkg.version : null,
            error: null,
        };
    }
    catch {
        return { available: true, path: resolved.scriptPath, version: null, error: null };
    }
}
function getBundledMcpLaunchConfig() {
    const resolved = resolveBundledPackageBin('@playwright/mcp', 'playwright-mcp');
    if (!resolved)
        return null;
    // The MCP SDK keeps its public tools; only its browser launch backend changes.
    // User-owned Chrome sessions remain on the independent Browser Connector route.
    return {
        command: process.execPath,
        args: (0, browserToolsLaunchConfig_1.buildBundledPlaywrightMcpArgs)({
            bootstrapPath: resolved.bootstrapPath,
            scriptPath: path.join((0, electronBrowserRuntime_1.getElectronBrowserRuntimeDir)(), 'mcp.cjs'),
        }),
        env: {
            ELECTRON_RUN_AS_NODE: '1',
            PLAYWRIGHT_BROWSERS_PATH: BROWSERS_DIR,
            ...(0, electronBrowserRuntime_1.getElectronBrowserRuntimeEnv)(),
            ...(0, agentBrowserSessions_1.getAgentBrowserEnvOverrides)(),
        },
    };
}
function checkChromium() {
    if (isBrowserToolsPreparationBlocked())
        return { installed: false, path: null };
    const runtime = (0, electronBrowserRuntime_1.getElectronBrowserRuntimeStatus)();
    return { installed: runtime.available, path: runtime.path };
}
function getChromiumExecutableCandidates(browserDir, platform = process.platform) {
    if (platform === 'darwin') {
        return [
            path.join(browserDir, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
            path.join(browserDir, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
            path.join(browserDir, 'chrome-mac', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
            path.join(browserDir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
            path.join(browserDir, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        ];
    }
    if (platform === 'win32') {
        return [
            path.join(browserDir, 'chrome-win64', 'chrome.exe'),
            path.join(browserDir, 'chrome-win', 'chrome.exe'),
        ];
    }
    return [
        path.join(browserDir, 'chrome-linux64', 'chrome'),
        path.join(browserDir, 'chrome-linux', 'chrome'),
    ];
}
function getChromiumHeadlessShellCandidates(browserDir, platform = process.platform) {
    if (platform === 'darwin') {
        return [
            path.join(browserDir, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
            path.join(browserDir, 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
            path.join(browserDir, 'chrome-headless-shell-mac', 'chrome-headless-shell'),
        ];
    }
    if (platform === 'win32') {
        return [
            path.join(browserDir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
            path.join(browserDir, 'chrome-headless-shell-win', 'chrome-headless-shell.exe'),
        ];
    }
    return [
        path.join(browserDir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        path.join(browserDir, 'chrome-headless-shell-linux', 'chrome-headless-shell'),
        path.join(browserDir, 'chrome-linux', 'headless_shell'),
    ];
}
function resolveBrowserExecutable() {
    if (isBrowserToolsPreparationBlocked())
        return { available: false, path: null, source: null };
    const runtime = (0, electronBrowserRuntime_1.getElectronBrowserRuntimeStatus)();
    return {
        available: runtime.available,
        path: runtime.path,
        source: runtime.available ? 'electron' : null,
    };
}
function getBrowserToolsBrowserExecutable() {
    return resolveBrowserExecutable();
}
function getBrowserToolsManagedBrowserExecutable() {
    return resolveBrowserExecutable();
}
function checkHtmlExportHost() {
    return checkChromium();
}
function getBrowserToolsEnvOverrides() {
    return {
        ...(0, electronBrowserRuntime_1.getElectronBrowserRuntimeEnv)(),
        ...(0, chromiumRuntime_1.getPythonChromiumEnv)(),
        // Browser MCP continues to use the Electron adapter, independently of Python Skills.
        BOX_AGENT_BROWSER_EXECUTABLE_PATH: '',
        AGENT_BROWSER_EXECUTABLE_PATH: '',
    };
}
// ── mcp.json 读写 ────────────────────────────────────────────────────────
function readMcpConfig() {
    if (!fs.existsSync(MCP_CONFIG_PATH)) {
        return { json: {}, existed: false };
    }
    try {
        const json = JSON.parse(fs.readFileSync(MCP_CONFIG_PATH, 'utf8'));
        return { json: json ?? {}, existed: true };
    }
    catch {
        return { json: {}, existed: true };
    }
}
function isPlaywrightEnabled(json) {
    const pw = json?.mcpServers?.playwright;
    if (!pw)
        return false;
    return pw.disabled !== true;
}
// ── 公共 API ─────────────────────────────────────────────────────────────
async function getBrowserToolsStatus() {
    const npx = await checkNpx();
    const playwrightMcp = resolvePlaywrightMcpRuntime();
    const browser = resolveBrowserExecutable();
    const chromium = checkChromium();
    const htmlExportHost = checkHtmlExportHost();
    if (isBrowserToolsPreparationBlocked()) {
        browser.available = false;
        chromium.installed = false;
        htmlExportHost.installed = false;
    }
    const { json } = readMcpConfig();
    const mcpEnabled = !isBrowserToolsPreparationBlocked() && isPlaywrightEnabled(json);
    const profileDir = getPlaywrightMcpProfileDir();
    return {
        npx,
        playwrightMcp,
        browser,
        chromium,
        htmlExportHost,
        mcpEnabled,
        enabledPreference: (0, browserToolsPreference_1.resolveBrowserToolsEnabledPreference)(json?.mcpServers?.playwright),
        configPath: MCP_CONFIG_PATH,
        browsersDir: BROWSERS_DIR,
        profileDir,
    };
}
function writeBrowserMcpConfig(enabled) {
    fs.mkdirSync(MCP_CONFIG_DIR, { recursive: true });
    const profileDir = getPlaywrightMcpProfileDir();
    fs.mkdirSync(profileDir, { recursive: true });
    const launch = getBundledMcpLaunchConfig();
    const { json } = readMcpConfig();
    const nextEnabled = (0, browserToolsPreference_1.resolveBrowserToolsEnabledPreference)(json?.mcpServers?.playwright, enabled);
    const browserAvailable = resolveBrowserExecutable().available && checkHtmlExportHost().installed;
    json.mcpServers = json.mcpServers || {};
    const existing = json.mcpServers.playwright || {};
    json.mcpServers.playwright = {
        ...existing,
        description: 'Built-in browser - Browser automation using the client Electron Chromium runtime. Independent of the user-browser extension connector and its paused state.',
        // Core desktop capability: visible without connector selection or tool_search.
        alwaysLoad: true,
        command: launch?.command ?? existing.command,
        args: launch?.args ?? existing.args,
        env: {
            ...(existing.env ?? {}),
            ...(launch?.env ?? {}),
        },
        raccoonEnabledPreference: nextEnabled,
        disabled: !(nextEnabled && launch && browserAvailable),
        connect_timeout: existing.connect_timeout ?? 15,
        execute_timeout: (0, browserToolsLaunchConfig_1.resolvePlaywrightMcpExecuteTimeout)(existing.execute_timeout),
    };
    // 与 syncBoxAgentMcpConfig 保持一致的 4 空格缩进
    fs.writeFileSync(MCP_CONFIG_PATH, JSON.stringify(json, null, 4), 'utf8');
}
async function syncBrowserMcpConfig(enabled) {
    writeBrowserMcpConfig(enabled);
    return getBrowserToolsStatus();
}
// ── 内置浏览器准备 ────────────────────────────────────────────────────────
// Compatibility install IPC now verifies resources supplied with the application.
// Browser preparation verifies the bundled Electron host and never downloads Chromium.
let installCancelled = false;
let installationFailed = false;
let installPromise = null;
let reportInstallProgress;
let installProgress = null;
const installLog = [];
const installListeners = new Set();
function onBrowserToolsInstallProgress(listener) {
    installListeners.add(listener);
    return () => {
        installListeners.delete(listener);
    };
}
function browserInstallLogPath() {
    return path.join(electron_1.app.getPath('logs'), 'browser-tools-install.log');
}
function publishInstallProgress(progress) {
    const safe = progress.stage === 'downloading'
        ? { ...progress, line: (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(progress.line).slice(-2000) }
        : progress.stage === 'error'
            ? { ...progress, error: (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(progress.error).slice(-2000) }
            : { ...progress };
    installProgress = safe;
    const line = `[${new Date().toISOString()}] ${JSON.stringify(safe)}`;
    installLog.push(line);
    while (installLog.length > 20)
        installLog.shift();
    try {
        const file = browserInstallLogPath();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, line + '\n', 'utf8');
    }
    catch {
        /* Diagnostics must not stop an installation. */
    }
    for (const listener of installListeners) {
        try {
            listener(safe);
        }
        catch {
            /* One closed renderer must not affect other callers. */
        }
    }
}
/** Installation readiness is independent of the MCP connection reported by the Agent. */
async function requestBrowserRuntimeCapability(action) {
    let details = await getBrowserToolsStatus();
    const ready = () => details.playwrightMcp.available &&
        details.browser.available &&
        details.htmlExportHost.installed;
    if (action === 'ensure' && !ready()) {
        try {
            await prepareBrowserTools();
        }
        catch {
            /* Return the recorded failure below. */
        }
        details = await getBrowserToolsStatus();
    }
    return {
        capability: 'browser',
        status: installPromise
            ? 'installing'
            : ready()
                ? 'ready'
                : installationFailed || installCancelled
                    ? 'failed'
                    : 'missing',
        installationReady: ready(),
        installerRunning: Boolean(installPromise),
        components: [
            { id: 'playwright-mcp', ready: details.playwrightMcp.available },
            { id: 'electron-browser', ready: details.browser.available },
        ],
        progress: installProgress ? [{ ...installProgress }] : [],
        error: installProgress?.stage === 'error'
            ? installProgress.error
            : details.playwrightMcp.error
                ? (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(details.playwrightMcp.error)
                : null,
        logPath: browserInstallLogPath(),
        logTail: installLog.join('\n').slice(-8192),
        mcpEnabled: details.mcpEnabled,
        enabledPreference: details.enabledPreference,
        environments: [details.browser.path, details.htmlExportHost.path]
            .filter((value) => Boolean(value))
            .map(value => ({ path: value, source: 'host' })),
    };
}
function isBrowserToolsPreparationBlocked() {
    return Boolean(installPromise || installCancelled || installationFailed);
}
/** Compatibility IPC name: preparation now verifies bundled Electron resources, never downloads a browser. */
function prepareBrowserTools(onProgress = () => { }) {
    if (installPromise)
        return installPromise;
    installCancelled = false;
    const progress = (0, browserInstallProgress_1.createBrowserInstallProgressReporter)((event) => {
        if (installCancelled && event.stage !== 'error')
            return;
        publishInstallProgress(event);
        try {
            onProgress(event);
        }
        catch {
            /* A closed caller must not interrupt preparation. */
        }
    });
    reportInstallProgress = progress;
    const pending = Promise.resolve()
        .then(() => {
        progress({ stage: 'starting' });
        const runtime = (0, electronBrowserRuntime_1.getElectronBrowserRuntimeStatus)();
        if (installCancelled || !runtime.available || !resolvePlaywrightMcpRuntime().available) {
            installationFailed = true;
            const error = 'ELECTRON_BROWSER_RUNTIME_UNAVAILABLE';
            progress({ stage: 'error', error });
            return { success: false, error };
        }
        installationFailed = false;
        installPromise = null;
        writeBrowserMcpConfig();
        progress({ stage: 'done' });
        return { success: true };
    })
        .finally(() => {
        if (installPromise === pending)
            installPromise = null;
        if (reportInstallProgress === progress)
            reportInstallProgress = undefined;
    });
    installPromise = pending;
    return pending;
}
function cancelChromiumInstall() {
    if (!installPromise)
        return;
    installCancelled = true;
    reportInstallProgress?.({ stage: 'error', error: 'ELECTRON_BROWSER_PREPARATION_CANCELLED' });
}
async function setBrowserMcpEnabled(enabled) {
    return syncBrowserMcpConfig(enabled);
}
//# sourceMappingURL=browserToolsManager.js.map