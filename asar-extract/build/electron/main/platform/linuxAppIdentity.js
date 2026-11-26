"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LINUX_DESKTOP_FILE = exports.LINUX_WM_CLASS = exports.LINUX_RUNTIME_APP_NAME = void 0;
exports.configureLinuxDesktopIdentity = configureLinuxDesktopIdentity;
exports.resolveElectronRuntimeAppName = resolveElectronRuntimeAppName;
const enterprise_1 = require("../../../shared/client/enterprise");
exports.LINUX_RUNTIME_APP_NAME = enterprise_1.enterprise.enterpriseId === 'raccoon'
    ? 'raccoon-ai'
    : `raccoon-enterprise-${enterprise_1.enterprise.enterpriseId}`;
exports.LINUX_WM_CLASS = exports.LINUX_RUNTIME_APP_NAME;
exports.LINUX_DESKTOP_FILE = `${exports.LINUX_RUNTIME_APP_NAME}.desktop`;
function configureLinuxDesktopIdentity(platform, packaged, env) {
    if (platform === 'linux' && packaged && !env.CHROME_DESKTOP?.trim())
        env.CHROME_DESKTOP = exports.LINUX_DESKTOP_FILE;
}
function resolveElectronRuntimeAppName(platform, displayName) {
    return platform === 'linux' ? exports.LINUX_RUNTIME_APP_NAME : displayName;
}
//# sourceMappingURL=linuxAppIdentity.js.map