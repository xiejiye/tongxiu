"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCuaHostEnv = getCuaHostEnv;
exports.syncCuaMcpConfig = syncCuaMcpConfig;
exports.initializeCuaHost = initializeCuaHost;
exports.getCuaStatus = getCuaStatus;
exports.setCuaEnabled = setCuaEnabled;
exports.stopCuaDaemon = stopCuaDaemon;
exports.recheckCuaHost = recheckCuaHost;
exports.requestCuaPermission = requestCuaPermission;
exports.installCua = installCua;
exports.cancelCuaInstall = cancelCuaInstall;
exports.closeCuaHost = closeCuaHost;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const cuaInstaller_1 = require("./cuaInstaller");
const cuaRelease_1 = require("./cuaRelease");
const cuaSharedResource_1 = require("./cuaSharedResource");
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const appshotManager_1 = require("../windows/appshotManager");
// One explicit application owner, shared by startup, IPC and shutdown.
let child;
let endpoint;
let socketDirectory;
let preference = { enabled: false, directory: '' };
let initialized = false;
let preferenceLoaded = false;
let daemonReady = false;
let closing = false;
let lastError = null;
let installController;
let installProgress = null;
let installPromise;
let queue = Promise.resolve();
const root = () => node_path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(), 'computer-use');
const configPath = () => node_path_1.default.join(root(), 'settings.json');
function serial(operation) {
    const next = queue.then(operation, operation);
    queue = next.catch(() => undefined);
    return next;
}
function driverPath() {
    const override = process.env.RACCOON_CUA_DRIVER_PATH;
    if (override) {
        if (!node_path_1.default.isAbsolute(override))
            throw new Error('RACCOON_CUA_DRIVER_PATH must be absolute');
        return override;
    }
    const shared = (0, cuaSharedResource_1.sharedCuaDriver)();
    if (shared && (0, node_fs_1.existsSync)(shared))
        return shared;
    if (preference.directory)
        return (0, cuaInstaller_1.cuaExecutable)(node_path_1.default.join(root(), preference.directory));
    return process.platform === 'darwin'
        ? '/Applications/CuaDriver.app/Contents/MacOS/cua-driver'
        : '';
}
function permissions() {
    return process.platform === 'darwin'
        ? {
            accessibility: electron_1.systemPreferences.isTrustedAccessibilityClient(false),
            screenRecording: electron_1.systemPreferences.getMediaAccessStatus('screen') === 'granted',
        }
        : { accessibility: null, screenRecording: null };
}
const allowed = () => {
    const value = permissions();
    return value.accessibility !== false && value.screenRecording !== false;
};
function command(file, args, timeout = 5000) {
    return new Promise((resolve, reject) => (0, windowsProcessJob_1.execAppFile)(file, args, { timeout, windowsHide: true, maxBuffer: 256 * 1024 }, (error, stdout, stderr) => error ? reject(new Error(String(stderr || error.message))) : resolve(stdout)));
}
async function verify(driver, deadline = Infinity) {
    const budget = (maximum) => {
        const remaining = deadline - performance.now();
        if (remaining <= 0)
            throw new Error('CUA daemon readiness timed out');
        return Math.max(1, Math.floor(Math.min(maximum, remaining)));
    };
    const version = await command(driver, ['--version'], budget(5000));
    if (!new RegExp(`\\b${cuaRelease_1.CUA_VERSION.replaceAll('.', '\\.')}\\b`).test(version))
        throw new Error(`CUA driver must be version ${cuaRelease_1.CUA_VERSION}`);
    if (process.platform === 'darwin') {
        const bundle = node_path_1.default.dirname(node_path_1.default.dirname(node_path_1.default.dirname(driver)));
        await command('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], budget(20_000));
        await command('/usr/sbin/spctl', ['--assess', '--type', 'execute', bundle], budget(20_000));
    }
}
async function save() {
    await (0, promises_1.mkdir)(root(), { recursive: true, mode: 0o700 });
    const temp = `${configPath()}.${(0, node_crypto_1.randomUUID)()}.tmp`;
    try {
        await (0, promises_1.writeFile)(temp, JSON.stringify(preference), { mode: 0o600, flag: 'wx' });
        await (0, promises_1.rename)(temp, configPath());
    }
    finally {
        await (0, promises_1.rm)(temp, { force: true });
    }
}
// Connection metadata is available before the daemon starts. Keep the endpoint
// stable during background startup and retries so an already-running ACP can reconnect.
function prepareCuaHost() {
    if (closing)
        return;
    if (!preferenceLoaded) {
        preferenceLoaded = true;
        try {
            const saved = JSON.parse((0, node_fs_1.readFileSync)(configPath(), 'utf8'));
            if (typeof saved.enabled !== 'boolean' ||
                typeof saved.directory !== 'string' ||
                (saved.directory && !(0, cuaRelease_1.isCuaDirectory)(saved.directory)))
                throw new Error('Invalid CUA settings');
            preference = saved;
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                lastError = String(error);
        }
    }
    if (preference.enabled && !endpoint) {
        socketDirectory = (0, node_fs_1.mkdtempSync)(node_path_1.default.join(node_os_1.default.tmpdir(), 'rc-cua-'));
        endpoint =
            process.platform === 'win32'
                ? `\\\\.\\pipe\\rc-cua-${(0, node_crypto_1.randomUUID)()}`
                : node_path_1.default.join(socketDirectory, 'driver.sock');
    }
}
function getCuaHostEnv() {
    try {
        prepareCuaHost();
        return {
            BOX_AGENT_CUA_RUNTIME_CONFIG: JSON.stringify(preference.enabled && !closing
                ? {
                    enabled: true,
                    mode: 'external',
                    driver_path: driverPath() || 'cua-driver',
                    endpoint: endpoint || node_path_1.default.join(node_os_1.default.tmpdir(), `cua-unavailable-${process.pid}.sock`),
                }
                : { enabled: false, mode: 'standalone' }),
        };
    }
    catch (error) {
        // Optional desktop preparation must not prevent an ordinary ACP launch.
        lastError = String(error);
        return { BOX_AGENT_CUA_RUNTIME_CONFIG: JSON.stringify({ enabled: false, mode: 'standalone' }) };
    }
}
function syncCuaMcpConfig() {
    const existing = (0, boxAgentConfig_1.readBoxAgentSystemMcpConfig)();
    const data = JSON.parse(existing.content);
    data.mcpServers ||= {};
    if (!preference.enabled) {
        if (data.mcpServers['computer-use'])
            data.mcpServers['computer-use'].disabled = true;
    }
    else {
        data.mcpServers['computer-use'] = {
            command: driverPath() || 'cua-driver',
            args: ['mcp', '--socket', endpoint, '--embedded'],
            disabled: false,
        };
    }
    (0, boxAgentConfig_1.writeBoxAgentSystemMcpConfig)(JSON.stringify(data));
}
async function stopChild(preserveEndpoint = false) {
    daemonReady = false;
    const owned = child;
    if (owned && owned.exitCode === null && owned.signalCode === null && owned.pid) {
        await new Promise((resolve, reject) => {
            const done = () => {
                clearTimeout(kill);
                clearTimeout(deadline);
                resolve();
            };
            const kill = setTimeout(() => owned.kill('SIGKILL'), 5000);
            const deadline = setTimeout(() => {
                owned.removeListener('exit', done);
                reject(new Error('CUA daemon did not exit'));
            }, 8000);
            owned.once('exit', done);
            owned.kill('SIGTERM');
        });
    }
    // Only clean our mkdtemp directory after the owned process has exited.
    // On a shutdown timeout retain ownership and the endpoint for a later retry.
    child = undefined;
    if (preserveEndpoint) {
        // A dead Unix daemon can leave its socket behind. Remove only our own
        // socket, after confirmed exit, and retain its private parent directory.
        if (socketDirectory && endpoint === node_path_1.default.join(socketDirectory, 'driver.sock'))
            await (0, promises_1.rm)(endpoint, { force: true });
        return;
    }
    if (socketDirectory)
        await (0, promises_1.rm)(socketDirectory, { recursive: true, force: true });
    socketDirectory = undefined;
    endpoint = undefined;
}
async function startChild() {
    prepareCuaHost();
    if (closing || !preference.enabled || !allowed())
        return;
    const driver = driverPath();
    if (!driver || !(0, node_fs_1.existsSync)(driver))
        throw new Error('CUA driver is not installed');
    if (child && child.exitCode === null && child.signalCode === null)
        return;
    const deadline = performance.now() + 10_000;
    await verify(driver, deadline);
    if (closing)
        return;
    await stopChild(true);
    if (closing)
        return;
    const preparedEndpoint = endpoint;
    if (!preparedEndpoint)
        throw new Error('CUA endpoint is unavailable');
    const owned = (0, windowsProcessJob_1.spawnAppProcess)(driver, ['serve', '--embedded', '--socket', preparedEndpoint], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
        env: { ...process.env, CUA_DRIVER_EMBEDDED: '1' },
    });
    child = owned;
    let failure;
    owned.on('error', error => {
        failure = error;
        if (child === owned) {
            lastError = error.message;
            daemonReady = false;
        }
    });
    owned.once('exit', () => {
        if (child === owned) {
            daemonReady = false;
            if (!closing && preference.enabled)
                lastError = 'CUA daemon exited';
        }
    });
    owned.stderr?.on('data', chunk => console.warn('[cua-daemon]', String(chunk).slice(0, 2048)));
    try {
        while (performance.now() < deadline) {
            if (closing || failure || owned.exitCode !== null || owned.signalCode !== null)
                throw failure || new Error('CUA daemon exited before readiness');
            const output = await command(driver, ['status', '--socket', preparedEndpoint], Math.max(1, Math.floor(Math.min(5000, deadline - performance.now())))).catch(() => '');
            if (performance.now() >= deadline)
                break;
            if (/daemon is running/i.test(output)) {
                if (closing || failure || owned.exitCode !== null || owned.signalCode !== null)
                    throw failure || new Error('CUA daemon exited before readiness');
                daemonReady = true;
                lastError = null;
                return;
            }
            await new Promise(resolve => setTimeout(resolve, Math.min(100, deadline - performance.now())));
        }
        throw new Error('CUA daemon readiness timed out');
    }
    catch (error) {
        await stopChild(true);
        throw error;
    }
}
async function initializeCuaHost() {
    return serial(async () => {
        if (initialized)
            return;
        initialized = true;
        try {
            await startChild();
        }
        catch (error) {
            lastError = String(error);
        }
    });
}
async function getCuaStatus() {
    prepareCuaHost();
    const driver = driverPath();
    let version = null;
    let installed = false;
    if (driver && (0, node_fs_1.existsSync)(driver)) {
        version =
            (await command(driver, ['--version']).catch(() => '')).match(/\d+\.\d+\.\d+/)?.[0] || null;
        if (version === cuaRelease_1.CUA_VERSION)
            installed = await verify(driver).then(() => true, () => false);
    }
    return {
        enabled: preference.enabled,
        installed,
        version,
        source: process.env.RACCOON_RUNTIME_CDN_BASE_URL?.trim() ? 'cdn' : 'official',
        platform: process.platform,
        permissions: permissions(),
        daemonReady: daemonReady && !!child && child.exitCode === null && child.signalCode === null,
        installing: !!installPromise,
        progress: installProgress,
        error: lastError,
    };
}
async function setCuaEnabled(enabled) {
    return serial(async () => {
        try {
            if (closing || installPromise)
                throw new Error('CUA runtime is busy');
            prepareCuaHost();
            const previousEnabled = preference.enabled;
            preference.enabled = enabled;
            try {
                await save();
            }
            catch (error) {
                preference.enabled = previousEnabled;
                throw error;
            }
            try {
                if (enabled)
                    await startChild();
            }
            catch (error) {
                lastError = String(error);
            }
            syncCuaMcpConfig();
        }
        finally {
            // Keep revocation in this transaction so a later enable cannot reuse
            // the child or endpoint that this switch is about to retire.
            if (!enabled)
                await stopChild();
        }
    });
}
async function stopCuaDaemon() {
    await serial(stopChild);
}
async function recheckCuaHost() {
    await initializeCuaHost();
    await serial(async () => {
        if (preference.enabled && allowed()) {
            try {
                await startChild();
            }
            catch (error) {
                lastError = String(error);
            }
            syncCuaMcpConfig();
        }
        if (preference.enabled && !allowed())
            await stopChild(true);
    });
    return getCuaStatus();
}
async function requestCuaPermission(target) {
    if (process.platform !== 'darwin')
        return;
    if (target === 'accessibility')
        (0, appshotManager_1.requestAccessibilityPermission)();
    else
        await (0, appshotManager_1.requestScreenCapturePermission)();
    await electron_1.shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${target === 'accessibility' ? 'Accessibility' : 'ScreenCapture'}`);
}
function installCua(onProgress) {
    if (installPromise)
        return installPromise;
    if (closing)
        return Promise.resolve({ success: false, error: 'CUA runtime is closing' });
    if (preference.enabled || child)
        return Promise.resolve({
            success: false,
            error: 'Disable computer-use before installing the driver',
        });
    installController = new AbortController();
    const controller = installController;
    const timer = setTimeout(() => controller.abort(new Error('CUA installation timed out')), 300_000);
    const progress = (value) => {
        installProgress = value;
        onProgress(value);
    };
    const operation = (async () => {
        try {
            const shared = (0, cuaSharedResource_1.sharedCuaDriver)();
            if (shared && (0, node_fs_1.existsSync)(shared)) {
                const valid = await verify(shared).then(() => true, () => false);
                controller.signal.throwIfAborted();
                if (valid) {
                    lastError = null;
                    progress({ stage: 'done' });
                    return { success: true };
                }
            }
            const directory = await (0, cuaInstaller_1.installCuaDriver)((0, cuaSharedResource_1.cuaSharedRoot)(), controller.signal, progress, verify);
            await (0, cuaSharedResource_1.publishSharedCua)(directory);
            const previousDirectory = preference.directory;
            preference.directory = '';
            try {
                await save();
            }
            catch (error) {
                preference.directory = previousDirectory;
                throw error;
            }
            lastError = null;
            progress({ stage: 'done' });
            return { success: true };
        }
        catch (error) {
            lastError = String(error);
            progress({ stage: 'error', error: lastError });
            return { success: false, error: lastError };
        }
        finally {
            clearTimeout(timer);
            installController = undefined;
            installPromise = undefined;
        }
    })();
    installPromise = operation;
    return operation;
}
function cancelCuaInstall() {
    installController?.abort(new Error('CUA installation cancelled'));
}
async function closeCuaHost() {
    closing = true;
    cancelCuaInstall();
    await installPromise;
    await serial(stopChild);
}
//# sourceMappingURL=cuaHost.js.map