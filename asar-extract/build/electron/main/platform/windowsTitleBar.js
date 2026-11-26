"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WINDOWS_TITLE_BAR_DARK_SYMBOL_COLOR = exports.WINDOWS_TITLE_BAR_LIGHT_SYMBOL_COLOR = exports.WINDOWS_TITLE_BAR_HEIGHT = void 0;
exports.getWindowsTitleBarOverlayOptions = getWindowsTitleBarOverlayOptions;
exports.getWindowsTitleBarWindowOptions = getWindowsTitleBarWindowOptions;
exports.getWindowsApplicationMenuItemId = getWindowsApplicationMenuItemId;
exports.normalizeWindowsApplicationMenuPopupRequest = normalizeWindowsApplicationMenuPopupRequest;
exports.WINDOWS_TITLE_BAR_HEIGHT = 36;
exports.WINDOWS_TITLE_BAR_LIGHT_SYMBOL_COLOR = '#1f1f1f';
exports.WINDOWS_TITLE_BAR_DARK_SYMBOL_COLOR = '#f2f2f2';
const WINDOWS_APPLICATION_MENU_IDS = new Set([
    'file',
    'edit',
    'view',
    'window',
]);
function normalizeZoomFactor(value) {
    return Number.isFinite(value) && value > 0 ? value : 1;
}
function getWindowsTitleBarOverlayOptions(isDark, zoomFactor = 1) {
    return {
        color: '#00000000',
        symbolColor: isDark
            ? exports.WINDOWS_TITLE_BAR_DARK_SYMBOL_COLOR
            : exports.WINDOWS_TITLE_BAR_LIGHT_SYMBOL_COLOR,
        height: Math.round(exports.WINDOWS_TITLE_BAR_HEIGHT * normalizeZoomFactor(zoomFactor)),
    };
}
function getWindowsTitleBarWindowOptions(platform) {
    if (platform !== 'win32')
        return {};
    return {
        titleBarStyle: 'hidden',
        titleBarOverlay: getWindowsTitleBarOverlayOptions(false),
        autoHideMenuBar: true,
    };
}
function getWindowsApplicationMenuItemId(menuId) {
    return `windows-application-menu-${menuId}`;
}
function normalizeWindowsApplicationMenuPopupRequest(value) {
    if (!value || typeof value !== 'object')
        return null;
    const request = value;
    const menuId = request.menuId;
    const x = request.x;
    const y = request.y;
    if (typeof menuId !== 'string' ||
        !WINDOWS_APPLICATION_MENU_IDS.has(menuId) ||
        typeof x !== 'number' ||
        !Number.isFinite(x) ||
        typeof y !== 'number' ||
        !Number.isFinite(y)) {
        return null;
    }
    return {
        menuId: menuId,
        x: Math.max(0, Math.round(x)),
        y: Math.max(0, Math.round(y)),
    };
}
//# sourceMappingURL=windowsTitleBar.js.map