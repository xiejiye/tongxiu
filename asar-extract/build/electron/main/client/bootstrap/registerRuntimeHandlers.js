"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerRuntimeHandlers = registerRuntimeHandlers;
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const browserToolsManager_1 = require("../../browser/browserToolsManager");
const chromiumRuntime_1 = require("../../browser/chromiumRuntime");
const cuaHost_1 = require("../../computer-use/cuaHost");
const hyperframesRuntimeManager_1 = require("../../runtimes/hyperframesRuntimeManager");
const hyperframesRuntimeProvisioner_1 = require("../../runtimes/hyperframesRuntimeProvisioner");
const renderRuntimeInstaller_1 = require("../../runtimes/renderRuntimeInstaller");
const renderRuntimeManager_1 = require("../../runtimes/renderRuntimeManager");
const runtimeLocation_1 = require("../../runtimes/runtimeLocation");
const runtimeProvisionController_1 = require("../../runtimes/runtimeProvisionController");
const runtimeArtifact_1 = require("../artifacts/runtimeArtifact");
const RUNTIME_COMPONENT_IDS = new Set([
    'python',
    'node',
    'git',
    'python-packages',
    'node-packages',
]);
function runtimeComponents(value) {
    if (value === undefined)
        return undefined;
    if (!Array.isArray(value) || !value.every(id => RUNTIME_COMPONENT_IDS.has(id))) {
        throw new Error('运行时组件参数无效');
    }
    return value;
}
function reconcileSystemMcp(reason) {
    // Installation/config persistence must not wait for optional MCP connections.
    void (async () => {
        const status = boxAgentManager_1.boxAgentManager.getStatus();
        if (status.initialized || status.childRunning) {
            const reconciled = await boxAgentManager_1.boxAgentManager.reconcileMcpSource('system');
            if (!reconciled.success)
                throw new Error(reconciled.error || '系统能力刷新失败');
        }
        await boxAgentManager_1.boxAgentManager.refreshEnvironmentContext(reason);
    })().catch(error => console.warn('[browser-tools] background MCP refresh failed', error));
}
let unsubscribeRenderProgress;
let unsubscribeBrowserProgress;
let unsubscribeChromiumProgress;
let initialRenderStatusStarted = false;
function registerRuntimeHandlers(dependencies) {
    const { handle } = dependencies;
    unsubscribeChromiumProgress?.();
    unsubscribeChromiumProgress = (0, chromiumRuntime_1.onChromiumRuntimeProgress)(progress => {
        for (const window of electron_1.BrowserWindow.getAllWindows()) {
            if (!window.isDestroyed())
                window.webContents.send('chromium-runtime:progress', progress);
        }
    });
    handle('chromium-runtime:get-state', () => (0, chromiumRuntime_1.getChromiumRuntimeState)());
    handle('chromium-runtime:install', () => (0, chromiumRuntime_1.installChromiumRuntime)());
    handle('chromium-runtime:cancel', () => {
        (0, chromiumRuntime_1.cancelChromiumRuntimeInstall)();
        return { ok: true };
    });
    unsubscribeBrowserProgress?.();
    unsubscribeBrowserProgress = (0, browserToolsManager_1.onBrowserToolsInstallProgress)(progress => {
        if (progress.stage === 'starting' || progress.stage === 'done' || progress.stage === 'error')
            reconcileSystemMcp(`browser installation: ${progress.stage}`);
        for (const window of electron_1.BrowserWindow.getAllWindows()) {
            if (!window.isDestroyed())
                window.webContents.send('browser-tools:install-progress', progress);
        }
    });
    handle('computer-use:get-status', () => (0, cuaHost_1.getCuaStatus)());
    handle('computer-use:recheck', async () => {
        const status = await (0, cuaHost_1.recheckCuaHost)();
        await boxAgentManager_1.boxAgentManager.applyRuntimeEnvironment('computer-use permissions rechecked');
        return status;
    });
    handle('computer-use:set-enabled', async (payload) => {
        if (typeof payload.enabled !== 'boolean')
            throw new Error('Invalid computer-use switch');
        await (0, cuaHost_1.initializeCuaHost)();
        await (0, cuaHost_1.setCuaEnabled)(payload.enabled);
        const refreshAgent = async () => {
            // CUA's MCP definition and environment-backed endpoint change together.
            // Reload both through the runtime revision; reconciling the old process first
            // compares the new definition against its old managed CUA service.
            await boxAgentManager_1.boxAgentManager.applyRuntimeEnvironment('computer-use switch changed');
        };
        if (payload.enabled) {
            await refreshAgent();
        }
        else {
            // The daemon is already stopped. Let unrelated active work settle safely.
            void refreshAgent().catch(error => console.warn('[computer-use] background Agent refresh failed', error));
        }
        return (0, cuaHost_1.getCuaStatus)();
    });
    handle('computer-use:install', async (_payload, _check, event) => {
        await (0, cuaHost_1.initializeCuaHost)();
        return (0, cuaHost_1.installCua)(progress => {
            if (!event.sender.isDestroyed())
                event.sender.send('computer-use:install-progress', progress);
        });
    });
    handle('computer-use:cancel-install', () => {
        (0, cuaHost_1.cancelCuaInstall)();
        return { ok: true };
    });
    handle('computer-use:permission', async (payload) => {
        if (payload.target !== 'accessibility' && payload.target !== 'screen')
            throw new Error('Invalid CUA permission target');
        await (0, cuaHost_1.requestCuaPermission)(payload.target);
        return (0, cuaHost_1.getCuaStatus)();
    });
    handle('runtime:detect', async (payload) => [
        (0, runtimeArtifact_1.runtimeArtifactStatus)((0, runtimeLocation_1.getAcpRuntimeDir)()),
        ...(await (0, runtimeProvisionController_1.detectRuntime)({ refresh: payload.refresh === true })),
    ]);
    handle('runtime:provision', async (payload) => {
        const artifact = (0, runtimeArtifact_1.runtimeArtifactStatus)((0, runtimeLocation_1.getAcpRuntimeDir)());
        if (!artifact.ready)
            throw new Error(artifact.detail);
        if (payload.force !== undefined && typeof payload.force !== 'boolean') {
            throw new Error('运行时安装参数无效');
        }
        await (0, runtimeProvisionController_1.provisionRuntime)({
            force: payload.force === true,
            components: runtimeComponents(payload.components),
        });
        // Tool runtimes refresh through runtime_environment; installing them must not block chats
        // behind a process restart. The next Agent launch picks up the full environment.
        boxAgentManager_1.boxAgentManager.refreshRuntimeEnvironment('runtime provisioned', { restartAgent: false });
        return { ok: true };
    });
    handle('runtime:cancel', () => {
        (0, runtimeProvisionController_1.cancelProvision)();
        return { ok: true };
    });
    handle('runtime:is-provisioning', () => (0, runtimeProvisionController_1.isProvisioning)());
    handle('runtime:get-provision-state', async (payload) => {
        if (!(0, runtimeProvisionController_1.isRuntimePreparationBlocked)())
            await (0, runtimeProvisionController_1.detectRuntime)({ refresh: payload.refresh === true });
        const state = (0, runtimeProvisionController_1.getRuntimeProvisionState)();
        return {
            ...state,
            components: [(0, runtimeArtifact_1.runtimeArtifactStatus)((0, runtimeLocation_1.getAcpRuntimeDir)()), ...state.components],
        };
    });
    handle('runtime:open-log', async () => {
        await (0, runtimeProvisionController_1.openProvisionLog)();
        return { ok: true };
    });
    handle('runtime:open-runtime-dir', async () => {
        await (0, runtimeProvisionController_1.openRuntimeDir)();
        return { ok: true };
    });
    handle('browser-tools:get-status', () => (0, browserToolsManager_1.getBrowserToolsStatus)());
    handle('browser-tools:install', () => (0, browserToolsManager_1.prepareBrowserTools)());
    handle('browser-tools:cancel-install', () => {
        (0, browserToolsManager_1.cancelChromiumInstall)();
        return { ok: true };
    });
    handle('browser-tools:set-enabled', async (payload) => {
        if (typeof payload.enabled !== 'boolean')
            throw new Error('浏览器能力开关无效');
        const status = await (0, browserToolsManager_1.setBrowserMcpEnabled)(payload.enabled);
        reconcileSystemMcp('browser-tools setting changed');
        return status;
    });
    handle('hyperframes-runtime:get-status', () => (0, hyperframesRuntimeManager_1.getHyperFramesRuntimeStatus)());
    handle('hyperframes-runtime:install', async (_payload, _check, event) => {
        const result = await (0, hyperframesRuntimeProvisioner_1.installHyperFramesRuntime)(progress => {
            if (!event.sender.isDestroyed()) {
                event.sender.send('hyperframes-runtime:install-progress', progress);
            }
        });
        if (result.success)
            boxAgentManager_1.boxAgentManager.refreshRuntimeEnvironment('hyperframes runtime provisioned');
        return result;
    });
    handle('hyperframes-runtime:cancel-install', () => {
        (0, hyperframesRuntimeProvisioner_1.cancelHyperFramesRuntimeInstall)();
        return { ok: true };
    });
    handle('hyperframes-runtime:is-installing', () => (0, hyperframesRuntimeProvisioner_1.isHyperFramesRuntimeInstalling)());
    unsubscribeRenderProgress?.();
    unsubscribeRenderProgress = (0, renderRuntimeInstaller_1.onRenderRuntimeInstallProgress)(state => {
        // 安装任务结束后由主进程更新快照；关闭设置页时也能保留最新结果。
        if (!state.running && state.outcome !== 'idle')
            void (0, renderRuntimeManager_1.getRenderRuntimeStatus)().catch(error => console.warn('[render-runtime] status refresh failed', error));
        if (state.outcome === 'done' && !state.running)
            boxAgentManager_1.boxAgentManager.refreshRuntimeEnvironment('render runtime provisioned');
        for (const window of electron_1.BrowserWindow.getAllWindows()) {
            if (!window.isDestroyed())
                window.webContents.send('render-runtime:install-progress', state);
        }
    });
    handle('render-runtime:install', () => (0, renderRuntimeInstaller_1.installRenderRuntime)());
    handle('render-runtime:cancel-install', () => {
        (0, renderRuntimeInstaller_1.cancelRenderRuntimeInstall)();
        return { ok: true };
    });
    handle('render-runtime:install-state', () => (0, renderRuntimeInstaller_1.getRenderRuntimeInstallState)());
    handle('render-runtime:get-status', () => (0, renderRuntimeManager_1.getRenderRuntimeStatus)());
    handle('render-runtime:get-status-snapshot', () => (0, renderRuntimeManager_1.getRenderRuntimeStatusSnapshot)());
    handle('render-runtime:open-download-page', async (payload) => {
        if (payload.target !== undefined &&
            payload.target !== 'libreoffice' &&
            payload.target !== 'poppler') {
            throw new Error('渲染组件下载目标无效');
        }
        const status = await (0, renderRuntimeManager_1.getRenderRuntimeStatus)();
        const url = payload.target === 'poppler'
            ? status.downloadUrls.popplerInfo
            : status.downloadUrls.libreOffice;
        await electron_1.shell.openExternal(url);
        return { ok: true, url };
    });
    handle('render-runtime:open-runtime-directory', async () => {
        const dir = (0, renderRuntimeManager_1.ensureRenderRuntimeDir)();
        const error = await electron_1.shell.openPath(dir);
        return error ? { ok: false, error, dir } : { ok: true, dir };
    });
    // 启动时预热一次轻量快照，不阻塞窗口；重新注册 IPC 或切换设置页不能重复检测。
    if (!initialRenderStatusStarted) {
        initialRenderStatusStarted = true;
        const startedAt = Date.now();
        electron_log_1.default.info('[render-runtime] startup detection started');
        void (async () => {
            const status = await (0, renderRuntimeManager_1.getRenderRuntimeStatus)();
            electron_log_1.default.info('[render-runtime] startup detection completed', {
                elapsedMs: Date.now() - startedAt,
                nativeRenderingReady: status.nativeRenderingReady,
            });
        })().catch(error => electron_log_1.default.warn('[render-runtime] startup detection failed', error));
    }
}
//# sourceMappingURL=registerRuntimeHandlers.js.map