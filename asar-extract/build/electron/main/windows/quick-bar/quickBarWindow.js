"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QUICK_BAR_POST_CAPTURE_GRACE_MS = exports.QUICK_BAR_MAX_HEIGHT = exports.QUICK_BAR_MIN_HEIGHT = exports.QUICK_BAR_WIDTH = exports.QUICK_BAR_PANEL_MAX_HEIGHT = exports.QUICK_BAR_PANEL_MIN_HEIGHT = exports.QUICK_BAR_PANEL_WIDTH = exports.QUICK_BAR_WINDOW_INSET = void 0;
exports.getQuickBarRouteUrl = getQuickBarRouteUrl;
exports.clampQuickBarHeight = clampQuickBarHeight;
exports.getQuickBarPosition = getQuickBarPosition;
exports.shouldHideQuickBarOnBlur = shouldHideQuickBarOnBlur;
exports.focusQuickBarWindow = focusQuickBarWindow;
exports.handleQuickBarEditShortcut = handleQuickBarEditShortcut;
exports.QUICK_BAR_WINDOW_INSET = 8;
exports.QUICK_BAR_PANEL_WIDTH = 680;
exports.QUICK_BAR_PANEL_MIN_HEIGHT = 98;
exports.QUICK_BAR_PANEL_MAX_HEIGHT = 540;
exports.QUICK_BAR_WIDTH = exports.QUICK_BAR_PANEL_WIDTH + exports.QUICK_BAR_WINDOW_INSET * 2;
exports.QUICK_BAR_MIN_HEIGHT = exports.QUICK_BAR_PANEL_MIN_HEIGHT + exports.QUICK_BAR_WINDOW_INSET * 2;
exports.QUICK_BAR_MAX_HEIGHT = exports.QUICK_BAR_PANEL_MAX_HEIGHT + exports.QUICK_BAR_WINDOW_INSET * 2;
exports.QUICK_BAR_POST_CAPTURE_GRACE_MS = 500;
function getQuickBarRouteUrl(localAppUrl) {
    const url = new URL(localAppUrl);
    const origin = url.origin === 'null' ? `${url.protocol}//${url.host}` : url.origin;
    // The static renderer uses trailingSlash export; retaining the slash lets the
    // shell protocol resolve the route to its index.html without a redirect.
    return `${origin}/electron/quick-bar/`;
}
function clampQuickBarHeight(height) {
    const panelHeight = Math.max(exports.QUICK_BAR_PANEL_MIN_HEIGHT, Math.min(Math.round(height), exports.QUICK_BAR_PANEL_MAX_HEIGHT));
    return panelHeight + exports.QUICK_BAR_WINDOW_INSET * 2;
}
function getQuickBarPosition(workArea) {
    return {
        x: Math.round(workArea.x + (workArea.width - exports.QUICK_BAR_WIDTH) / 2),
        y: Math.round(workArea.y + workArea.height * 0.28),
    };
}
function shouldHideQuickBarOnBlur({ autoCapturing, now, suppressUntil, }) {
    if (autoCapturing)
        return false;
    return now >= suppressUntil;
}
function focusQuickBarWindow(window) {
    window.show();
    window.focus();
    window.webContents.focus();
}
function handleQuickBarEditShortcut(input, webContents) {
    if (input.type !== 'keyDown')
        return;
    if (!(input.meta || input.control))
        return;
    const key = input.key.toLowerCase();
    if (key === 'v')
        webContents.paste();
    else if (key === 'c')
        webContents.copy();
    else if (key === 'x')
        webContents.cut();
    else if (key === 'a')
        webContents.selectAll();
    else if (key === 'z')
        input.shift ? webContents.redo() : webContents.undo();
}
//# sourceMappingURL=quickBarWindow.js.map