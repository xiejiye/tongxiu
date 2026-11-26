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
exports.getChromiumBrowsersDir = getChromiumBrowsersDir;
exports.getPythonChromiumExecutable = getPythonChromiumExecutable;
exports.getPythonChromiumEnv = getPythonChromiumEnv;
exports.onChromiumRuntimeProgress = onChromiumRuntimeProgress;
exports.getChromiumRuntimeState = getChromiumRuntimeState;
exports.installChromiumRuntime = installChromiumRuntime;
exports.cancelChromiumRuntimeInstall = cancelChromiumRuntimeInstall;
exports.requestChromiumRuntimeCapability = requestChromiumRuntimeCapability;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const indexedBrowserDownloads_1 = require("./indexedBrowserDownloads");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
function getChromiumBrowsersDir() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(), 'browsers');
}
function browserBundle() {
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'browser-tools')
        : path.join(electron_1.app.getAppPath(), 'build-resources', 'browser-tools');
}
function headlessExecutable(browserDir) {
    const target = (0, indexedBrowserDownloads_1.resolveBrowserResourceTarget)();
    const relative = target.startsWith('darwin-')
        ? `chrome-headless-shell-mac-${target.slice(7)}/chrome-headless-shell`
        : target.startsWith('win32-')
            ? 'chrome-headless-shell-win64/chrome-headless-shell.exe'
            : target === 'linux-arm64'
                ? 'chrome-linux/headless_shell'
                : 'chrome-headless-shell-linux64/chrome-headless-shell';
    return path.join(browserDir, relative);
}
function getPythonChromiumExecutable() {
    try {
        const registry = JSON.parse(fs.readFileSync(path.join(browserBundle(), 'node_modules/playwright-core/browsers.json'), 'utf8'));
        const revision = registry.browsers.find((item) => item.name === 'chromium-headless-shell')?.revision;
        if (!/^\d+$/.test(String(revision)))
            return null;
        return headlessExecutable(path.join(getChromiumBrowsersDir(), `chromium_headless_shell-${revision}`));
    }
    catch {
        return null;
    }
}
// Python Skills honor the installed executable; hosted Node Skills still launch
// through the Electron adapter. Never inject a missing expected installation path.
function getPythonChromiumEnv() {
    const executable = resolveInstalledChromiumExecutable() || '';
    return {
        PLAYWRIGHT_BROWSERS_PATH: getChromiumBrowsersDir(),
        PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: executable,
        BOX_AGENT_PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: executable,
    };
}
let state = {
    revision: 0,
    phase: 'idle',
    available: false,
    downloaded: 0,
    total: 0,
};
const listeners = new Set();
let pending;
let controller;
function publish(update) {
    state = { ...state, ...update, revision: state.revision + 1 };
    for (const listener of listeners) {
        try {
            listener({ ...state });
        }
        catch {
            /* A closed window cannot interrupt installation. */
        }
    }
    return { ...state };
}
function onChromiumRuntimeProgress(listener) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
function isCompleteExecutable(executable) {
    try {
        fs.accessSync(executable, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
        return fs.statSync(executable).isFile() && fs.statSync(completionMarker(executable)).isFile();
    }
    catch {
        return false;
    }
}
function resolveInstalledChromiumExecutable(executable = getPythonChromiumExecutable(), allowCachedRevision = true) {
    if (executable && isCompleteExecutable(executable))
        return executable;
    if (allowCachedRevision) {
        try {
            const browsersDir = getChromiumBrowsersDir();
            const cached = fs
                .readdirSync(browsersDir)
                .filter(dir => /^chromium_headless_shell-\d+$/.test(dir))
                .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
            for (const dir of cached) {
                const candidate = headlessExecutable(path.join(browsersDir, dir));
                if (isCompleteExecutable(candidate))
                    return candidate;
            }
        }
        catch {
            /* A missing cache is not an installed browser. */
        }
    }
    return null;
}
async function probe(allowCachedRevision = true) {
    const executable = getPythonChromiumExecutable();
    if (resolveInstalledChromiumExecutable(executable, allowCachedRevision))
        return true;
    if (!executable)
        throw new Error('CHROMIUM_BUNDLE_UNAVAILABLE');
    return false;
}
function completionMarker(executable) {
    return path.join(path.dirname(path.dirname(executable)), 'INSTALLATION_COMPLETE');
}
async function getChromiumRuntimeState() {
    if (pending)
        return { ...state };
    const revision = state.revision;
    try {
        const available = await probe();
        if (revision !== state.revision)
            return { ...state };
        return publish({
            available,
            ...(state.phase === 'unavailable' ? { phase: 'idle' } : {}),
        });
    }
    catch {
        if (revision !== state.revision)
            return { ...state };
        return publish({ available: false, phase: 'unavailable' });
    }
}
function installWithBundledPlaywright(host, signal) {
    return new Promise((resolve, reject) => {
        const env = {
            ...process.env,
            ...getPythonChromiumEnv(),
            PLAYWRIGHT_DOWNLOAD_HOST: host,
            // Installing an optional capability must not garbage-collect other browser versions.
            PLAYWRIGHT_SKIP_BROWSER_GC: '1',
            ELECTRON_RUN_AS_NODE: '1',
        };
        delete env.PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST;
        delete env.PLAYWRIGHT_FFMPEG_DOWNLOAD_HOST;
        const bundle = browserBundle();
        const child = (0, windowsProcessJob_1.spawnAppProcess)(process.execPath, [
            path.join(bundle, 'bootstrap.js'),
            path.join(bundle, 'node_modules/playwright/cli.js'),
            'install',
            'chromium',
            '--force',
        ], {
            env,
            stdio: ['ignore', 'ignore', 'ignore'],
            windowsHide: true,
            detached: process.platform !== 'win32',
        });
        let timedOut = false;
        const stop = () => {
            if (!child.pid)
                return;
            if (process.platform === 'win32') {
                (0, node_child_process_1.execFile)('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => { });
            }
            else {
                try {
                    process.kill(-child.pid, 'SIGKILL');
                }
                catch {
                    /* Already exited. */
                }
            }
        };
        const timer = setTimeout(() => {
            timedOut = true;
            stop();
        }, 180_000);
        const cleanup = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
        };
        signal.addEventListener('abort', stop, { once: true });
        if (signal.aborted)
            stop();
        child.once('error', error => {
            cleanup();
            reject(error);
        });
        child.once('close', code => {
            cleanup();
            if (code === 0 && !signal.aborted && !timedOut)
                resolve();
            else
                reject(new Error('CHROMIUM_INSTALL_FAILED'));
        });
    });
}
function installChromiumRuntime() {
    if (pending)
        return pending;
    const abort = new AbortController();
    controller = abort;
    publish({ phase: 'checking', downloaded: 0, total: 0 });
    pending = Promise.resolve().then(async () => {
        let mirror;
        try {
            if (await probe())
                return publish({ phase: 'done', available: true });
            const bundle = browserBundle();
            if (!fs.existsSync(path.join(bundle, 'bootstrap.js')) ||
                !fs.existsSync(path.join(bundle, 'node_modules/playwright/cli.js')))
                throw new Error('CHROMIUM_BUNDLE_UNAVAILABLE');
            abort.signal.throwIfAborted();
            publish({ phase: 'downloading' });
            mirror = await (0, indexedBrowserDownloads_1.startIndexedBrowserDownloads)((0, runtimeResourceIndex_1.getRuntimeResourceClient)(), (0, indexedBrowserDownloads_1.resolveBrowserResourceTarget)(), abort.signal, (downloaded, total) => {
                // Network chunks can arrive thousands of times per second; only publish visible progress.
                if (total !== state.total ||
                    Math.floor((downloaded * 100) / Math.max(1, total)) !==
                        Math.floor((state.downloaded * 100) / Math.max(1, state.total))) {
                    publish({ downloaded, total });
                }
            });
            abort.signal.throwIfAborted();
            publish({ phase: 'installing' });
            // A previous marker must not certify a partially overwritten browser after cancellation.
            const executable = getPythonChromiumExecutable();
            if (!executable)
                throw new Error('CHROMIUM_BUNDLE_UNAVAILABLE');
            fs.rmSync(completionMarker(executable), { force: true });
            await installWithBundledPlaywright(mirror.host, abort.signal);
            if (!(await probe(false)))
                throw new Error('CHROMIUM_INSTALL_INVALID');
            abort.signal.throwIfAborted();
            return publish({ phase: 'done', available: true });
        }
        catch {
            return publish({ phase: abort.signal.aborted ? 'cancelled' : 'error', available: false });
        }
        finally {
            await mirror?.close();
            controller = undefined;
            pending = undefined;
        }
    });
    return pending;
}
function cancelChromiumRuntimeInstall() {
    controller?.abort();
}
/** Python Playwright only; Electron and its MCP connection are separate capabilities. */
async function requestChromiumRuntimeCapability(action) {
    const current = await (action === 'ensure'
        ? installChromiumRuntime()
        : getChromiumRuntimeState());
    const installing = ['checking', 'downloading', 'installing'].includes(current.phase);
    const status = installing
        ? 'installing'
        : current.available
            ? 'ready'
            : current.phase === 'unavailable'
                ? 'unavailable'
                : ['error', 'cancelled'].includes(current.phase)
                    ? 'failed'
                    : 'missing';
    const executable = status === 'ready' ? resolveInstalledChromiumExecutable() : null;
    return {
        capability: 'chromium',
        status,
        installationReady: status === 'ready',
        installerRunning: installing,
        components: [{ id: 'python-chromium', ready: status === 'ready' }],
        progress: [{ ...current }],
        error: status === 'failed' || status === 'unavailable'
            ? `CHROMIUM_${current.phase.toUpperCase()}`
            : null,
        environments: executable ? [{ path: executable, source: 'host' }] : [],
    };
}
//# sourceMappingURL=chromiumRuntime.js.map