"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveTrayIconPath = resolveTrayIconPath;
const node_path_1 = __importDefault(require("node:path"));
const enterprise_1 = require("../../../shared/client/enterprise");
function resolveTrayIconPath({ platform, isPackaged, resourcesPath, appPath, }) {
    const assets = enterprise_1.enterprise.enterpriseId === 'raccoon'
        ? node_path_1.default.join(appPath, 'packaging/assets')
        : node_path_1.default.join(appPath, 'build-resources/enterprise', enterprise_1.enterprise.enterpriseId);
    if (platform === 'win32') {
        return isPackaged
            ? node_path_1.default.join(resourcesPath, 'assets', 'icon.ico')
            : node_path_1.default.join(assets, 'icon.ico');
    }
    if (platform === 'darwin') {
        return isPackaged
            ? node_path_1.default.join(resourcesPath, 'assets', 'menu-bar-raccoon.png')
            : node_path_1.default.join(assets, 'menu-bar-raccoon.png');
    }
    return null;
}
//# sourceMappingURL=trayIcon.js.map