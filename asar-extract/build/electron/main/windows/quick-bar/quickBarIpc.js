"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.refreshQuickBarWindow = refreshQuickBarWindow;
exports.resizeQuickBarWindow = resizeQuickBarWindow;
exports.registerQuickBarIpc = registerQuickBarIpc;
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const quickBarWindow_1 = require("./quickBarWindow");
function refreshQuickBarWindow(window) {
    if (!window || window.isDestroyed()) {
        return;
    }
    try {
        window.webContents.reloadIgnoringCache();
    }
    catch (error) {
        electron_log_1.default.warn('刷新 Quick Bar 窗口失败:', error);
    }
}
function resizeQuickBarWindow(window, height) {
    if (!window || window.isDestroyed())
        return;
    const clamped = (0, quickBarWindow_1.clampQuickBarHeight)(height);
    const [width] = window.getSize();
    window.setSize(width, clamped);
}
function toIpcError(error, fallback) {
    return error instanceof Error ? error.message : fallback || String(error);
}
// 保留原始错误供旧调用方使用，界面依据稳定代码选择中、英、日文案。
function captureErrorCode(error) {
    return error instanceof Error && error.message === '当前没有可用的活跃窗口上下文'
        ? 'NO_ACTIVE_WINDOW'
        : 'SELECTION_FAILED';
}
function registerQuickBarIpc(ipcMain, deps) {
    const assertSender = (event) => {
        deps.assertSender?.(event);
    };
    const hide = (event) => {
        assertSender(event);
        deps.getQuickBarWindow()?.hide();
    };
    const show = async (event) => {
        assertSender(event);
        await deps.refreshSourceContext?.();
        assertSender(event);
        deps.showQuickBar();
    };
    const setHeight = (event, height) => {
        assertSender(event);
        if (typeof height !== 'number' || !Number.isFinite(height))
            return;
        resizeQuickBarWindow(deps.getQuickBarWindow(), height);
    };
    const navigate = async (event, params) => {
        assertSender(event);
        try {
            const path = String(params?.path || '').trim();
            if (!path) {
                throw new Error('缺少目标路径');
            }
            await deps.navigateMainWindowTo(path);
            assertSender(event);
            return { success: true };
        }
        catch (error) {
            electron_log_1.default.warn('Quick Bar 导航失败:', error);
            return {
                success: false,
                error: toIpcError(error, 'Quick Bar 导航失败'),
            };
        }
    };
    const openSettings = async (event, params) => {
        assertSender(event);
        try {
            const tab = typeof params?.tab === 'string'
                ? params.tab
                : undefined;
            if (deps.isDesktopOnlinePlusMode()) {
                deps.openPageSettingsModal(tab);
                return { success: true };
            }
            deps.openSettingsWindow(tab);
            deps.getQuickBarWindow()?.hide();
            return { success: true };
        }
        catch (error) {
            electron_log_1.default.warn('Quick Bar 打开设置失败:', error);
            return {
                success: false,
                error: toIpcError(error, '打开设置失败'),
            };
        }
    };
    const refreshAuthState = (event) => {
        assertSender(event);
        refreshQuickBarWindow(deps.getQuickBarWindow());
    };
    const readClipboardText = async (event) => {
        assertSender(event);
        return { text: electron_1.clipboard.readText() || '' };
    };
    const getContext = async (event) => {
        assertSender(event);
        return { context: deps.getQuickBarSourceContext() };
    };
    let captureTail = Promise.resolve();
    let captureGeneration = 0;
    const captureSelection = async (event, params) => {
        assertSender(event);
        const generation = ++captureGeneration;
        const run = async () => {
            assertSender(event);
            const context = deps.getQuickBarSourceContext();
            if (generation !== captureGeneration)
                return { success: false, text: '', method: 'none', context };
            const automatic = params?.automatic === true;
            const window = deps.getQuickBarWindow();
            const restoreFocus = () => {
                // Closing the panel while a capture is pending must stay closed.
                if (!automatic &&
                    generation === captureGeneration &&
                    window &&
                    deps.getQuickBarWindow() === window &&
                    !window.isDestroyed() &&
                    window.isVisible()) {
                    deps.refocusQuickBar();
                }
            };
            if (!automatic)
                deps.setQuickBarAutoCapturing(true);
            try {
                const result = deps.isQuickBarSourceMainWindow()
                    ? await deps.captureSelectionFromMainWindow().then(text => ({
                        text,
                        context,
                        method: text ? 'ax' : 'none',
                    }))
                    : await deps.captureSelectedTextFromApp(context, { allowClipboardFallback: !automatic });
                assertSender(event);
                if (generation !== captureGeneration)
                    return { success: false, text: '', method: 'none', context };
                return {
                    success: !result.permissionDenied && !!result.text,
                    ...result,
                };
            }
            catch (error) {
                return {
                    success: false,
                    text: '',
                    method: 'none',
                    error: toIpcError(error, '读取选中文本失败，请检查系统辅助功能/自动化权限'),
                    errorCode: captureErrorCode(error),
                    context: deps.getQuickBarSourceContext(),
                };
            }
            finally {
                if (!automatic) {
                    deps.endAutoCapture();
                    // Revalidate even on a failed capture before touching window focus.
                    assertSender(event);
                    restoreFocus();
                }
            }
        };
        // Serialize native capture (including clipboard fallback), retaining the latest opening.
        const result = captureTail.then(run, run);
        captureTail = result.then(() => { }, () => { });
        return result;
    };
    const checkPermission = (event) => {
        assertSender(event);
        return deps.checkAccessibilityPermission();
    };
    const openPermissionSettings = async (event) => {
        assertSender(event);
        try {
            await deps.openAccessibilitySettings();
            assertSender(event);
            return { success: true };
        }
        catch (error) {
            return {
                success: false,
                error: toIpcError(error, '打开系统设置失败'),
            };
        }
    };
    const getShortcutSettings = async (event) => {
        assertSender(event);
        if (!deps.getShortcutSettings)
            throw new Error('Quick Bar 快捷键服务不可用');
        const value = await deps.getShortcutSettings();
        assertSender(event);
        return value;
    };
    const updateShortcutSettings = async (event, patch) => {
        assertSender(event);
        if (!deps.updateShortcutSettings)
            throw new Error('Quick Bar 快捷键服务不可用');
        const value = await deps.updateShortcutSettings(patch);
        assertSender(event);
        return value;
    };
    ipcMain.on('quick-bar:hide', hide);
    ipcMain.handle('quick-bar:show', show);
    ipcMain.on('quick-bar:set-height', setHeight);
    ipcMain.handle('quick-bar:navigate', navigate);
    ipcMain.handle('quick-bar:open-settings', openSettings);
    ipcMain.on('quick-bar:refresh-auth-state', refreshAuthState);
    ipcMain.handle('quick-bar:read-clipboard-text', readClipboardText);
    ipcMain.handle('quick-bar:get-context', getContext);
    ipcMain.handle('quick-bar:capture-selection', captureSelection);
    ipcMain.handle('quick-bar:check-permission', checkPermission);
    ipcMain.handle('quick-bar:open-permission-settings', openPermissionSettings);
    ipcMain.handle('quick-bar:get-shortcut-settings', getShortcutSettings);
    ipcMain.handle('quick-bar:update-shortcut-settings', updateShortcutSettings);
    return () => {
        ipcMain.removeListener('quick-bar:hide', hide);
        ipcMain.removeHandler('quick-bar:show');
        ipcMain.removeListener('quick-bar:set-height', setHeight);
        ipcMain.removeHandler('quick-bar:navigate');
        ipcMain.removeHandler('quick-bar:open-settings');
        ipcMain.removeListener('quick-bar:refresh-auth-state', refreshAuthState);
        ipcMain.removeHandler('quick-bar:read-clipboard-text');
        ipcMain.removeHandler('quick-bar:get-context');
        ipcMain.removeHandler('quick-bar:capture-selection');
        ipcMain.removeHandler('quick-bar:check-permission');
        ipcMain.removeHandler('quick-bar:open-permission-settings');
        ipcMain.removeHandler('quick-bar:get-shortcut-settings');
        ipcMain.removeHandler('quick-bar:update-shortcut-settings');
    };
}
//# sourceMappingURL=quickBarIpc.js.map