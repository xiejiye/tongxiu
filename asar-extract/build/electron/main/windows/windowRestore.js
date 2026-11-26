"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.restoreOrCreateMainWindow = restoreOrCreateMainWindow;
exports.hideWindowToTray = hideWindowToTray;
async function restoreOrCreateMainWindow({ getWindow, createWindow, }) {
    const mainWindow = getWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
        await createWindow();
        const createdWindow = getWindow();
        if (!createdWindow || createdWindow.isDestroyed()) {
            return;
        }
        if (createdWindow.isMinimized()) {
            createdWindow.restore();
        }
        createdWindow.show();
        createdWindow.focus();
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}
function hideWindowToTray(window, platform) {
    if (!window || window.isDestroyed())
        return;
    if (platform === 'darwin' && window.isFullScreen()) {
        window.once('leave-full-screen', () => {
            if (!window.isDestroyed()) {
                window.hide();
            }
        });
        window.setFullScreen(false);
        return;
    }
    window.hide();
}
//# sourceMappingURL=windowRestore.js.map