"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerBrandIpc = registerBrandIpc;
const electron_1 = require("electron");
const desktopAuthState_1 = require("../account/desktopAuthState");
const brandingConfig_1 = require("./brandingConfig");
function isTrustedBrandingSender(event, options) {
    const senderUrl = event.senderFrame?.url || event.sender.getURL();
    return (0, desktopAuthState_1.isTrustedDesktopAuthUrl)(senderUrl, options);
}
function broadcastConfig(config, options) {
    electron_1.BrowserWindow.getAllWindows().forEach(window => {
        if (!window.isDestroyed() &&
            !window.webContents.isDestroyed() &&
            (0, desktopAuthState_1.isTrustedDesktopAuthUrl)(window.webContents.getURL(), options)) {
            window.webContents.send('branding:updated', config);
        }
    });
}
function registerBrandIpc(options) {
    const requireTrustedSender = (event) => {
        if (!isTrustedBrandingSender(event, options)) {
            throw new Error('不可信的品牌配置请求来源');
        }
    };
    electron_1.ipcMain.handle('branding:get-config', event => {
        requireTrustedSender(event);
        return (0, brandingConfig_1.readBrandConfig)();
    });
    electron_1.ipcMain.handle('branding:save-config', async (event, config) => {
        requireTrustedSender(event);
        const savedConfig = await (0, brandingConfig_1.writeBrandConfig)(config);
        broadcastConfig(savedConfig, options);
        return savedConfig;
    });
    electron_1.ipcMain.handle('branding:reset-config', async (event) => {
        requireTrustedSender(event);
        const config = await (0, brandingConfig_1.resetBrandConfig)();
        broadcastConfig(config, options);
        return config;
    });
}
//# sourceMappingURL=brandingIpc.js.map