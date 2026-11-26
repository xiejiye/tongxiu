"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getElectronBrowserJobsDir = getElectronBrowserJobsDir;
exports.getElectronBrowserRuntimeDir = getElectronBrowserRuntimeDir;
exports.getElectronBrowserRuntimeStatus = getElectronBrowserRuntimeStatus;
exports.getElectronBrowserRuntimeEnv = getElectronBrowserRuntimeEnv;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const enterprise_1 = require("../../../shared/client/enterprise");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
/** Box-Agent validates this state path against its explicit profile before ACP starts. */
function getElectronBrowserJobsDir() {
    return node_path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(), 'browser-tools', 'electron-jobs');
}
function getElectronBrowserRuntimeDir() {
    return node_path_1.default.join(electron_1.app.isPackaged ? process.resourcesPath : node_path_1.default.join(electron_1.app.getAppPath(), 'build-resources'), 'browser-tools', 'electron');
}
function getElectronBrowserRuntimeStatus() {
    const directory = getElectronBrowserRuntimeDir();
    const executable = electron_1.app.getPath('exe');
    try {
        if (!node_fs_1.default.statSync(executable).isFile())
            throw new Error('Missing Electron executable');
        const manifest = JSON.parse(node_fs_1.default.readFileSync(node_path_1.default.join(directory, 'manifest.json'), 'utf8'));
        if (manifest.version !== 1)
            throw new Error('Unsupported browser host version');
        for (const name of [
            'host.cjs',
            'client.cjs',
            'playwright.cjs',
            'puppeteer.mjs',
            'mcp.cjs',
            'mcp-config.json',
        ]) {
            const data = node_fs_1.default.readFileSync(node_path_1.default.join(directory, name));
            if ((0, node_crypto_1.createHash)('sha256').update(data).digest('hex') !== manifest.files?.[name])
                throw new Error('Browser host resource mismatch');
        }
        return { available: true, path: executable, directory, error: null };
    }
    catch {
        return {
            available: false,
            path: null,
            directory,
            error: 'ELECTRON_BROWSER_RUNTIME_UNAVAILABLE',
        };
    }
}
function getElectronBrowserRuntimeEnv() {
    const appPath = electron_1.app.getAppPath();
    // Non-mac development uses stock Electron, so preserve the enterprise launcher.
    // The launcher restores appPath to the shared resource root before loading its entry.
    const launchPath = !electron_1.app.isPackaged && process.platform !== 'darwin' && enterprise_1.enterprise.enterpriseId !== 'raccoon'
        ? node_path_1.default.join(appPath, 'output/enterprise', enterprise_1.enterprise.enterpriseId, 'launcher.cjs')
        : appPath;
    return {
        RACCOON_ELECTRON_EXECUTABLE: electron_1.app.getPath('exe'),
        RACCOON_ELECTRON_APP: launchPath,
        BOX_AGENT_PLAYWRIGHT_MODULE_PATH: node_path_1.default.join(getElectronBrowserRuntimeDir(), 'playwright.cjs'),
    };
}
//# sourceMappingURL=electronBrowserRuntime.js.map