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
exports.LAIYE_ADP_VERSION = void 0;
exports.laiyeAdpResource = laiyeAdpResource;
exports.laiyeAdpRuntimeRoot = laiyeAdpRuntimeRoot;
exports.laiyeAdpInstallRoot = laiyeAdpInstallRoot;
exports.laiyeAdpLaunch = laiyeAdpLaunch;
exports.checkLaiyeAdpInstallation = checkLaiyeAdpInstallation;
exports.readLaiyeAdpCredential = readLaiyeAdpCredential;
exports.writeLaiyeAdpCredential = writeLaiyeAdpCredential;
exports.verifyLaiyeAdpCredential = verifyLaiyeAdpCredential;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const connectorCredentialStore_1 = require("./connectorCredentialStore");
const connectorPackageInstaller_1 = require("./connectorPackageInstaller");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
exports.LAIYE_ADP_VERSION = '0.1.6';
function laiyeAdpResource() {
    const resources = runtimeResourceIndex_1.localRuntimeManifest.artifacts.filter(item => item.kind === 'connector-mcp-laiye-adp' &&
        item.platforms.includes(`${process.platform}-${process.arch}`));
    if (resources.length !== 1)
        throw new Error('RUNTIME_RESOURCE_MISSING_OR_AMBIGUOUS');
    return resources[0];
}
function laiyeAdpRuntimeRoot() {
    return path.join(path.dirname((0, connectorCredentialStore_1.connectorCredentialPath)('laiye-adp')), 'runtime');
}
function laiyeAdpInstallRoot() {
    return (0, connectorPackageInstaller_1.installedConnectorPackage)(laiyeAdpRuntimeRoot(), laiyeAdpResource()) ?? '';
}
/** Only the credential bridge ships with the app. The vendor MCP is installed on demand. */
function laiyeAdpLaunch() {
    return {
        command: process.execPath,
        args: [path.join(electron_1.app.getAppPath(), 'build/electron/main/connectors/laiyeAdpRunner.js')],
        env: {
            ELECTRON_RUN_AS_NODE: '1',
            RACCOON_ADP_CREDENTIAL_PATH: (0, connectorCredentialStore_1.connectorCredentialPath)('laiye-adp'),
            RACCOON_ADP_PACKAGE_ROOT: laiyeAdpInstallRoot(),
            RACCOON_ADP_VERSION: exports.LAIYE_ADP_VERSION,
            API_SOURCE: 'shangtang-connector',
        },
    };
}
/** Credential ACL setup and cloud validation run outside Electron's main thread. */
async function runCredentialCommand(mode, input, packageRoot) {
    const launch = laiyeAdpLaunch();
    if (!fs.existsSync(launch.args[0]))
        throw new Error('CONNECTOR_RUNTIME_MISSING');
    return new Promise((resolve, reject) => {
        const child = (0, windowsProcessJob_1.execAppFile)(launch.command, [...launch.args, mode], {
            env: {
                ...process.env,
                ...launch.env,
                ADP_API_KEY: '',
                ...(packageRoot ? { RACCOON_ADP_PACKAGE_ROOT: packageRoot } : {}),
            },
            windowsHide: true,
            timeout: 30_000,
            maxBuffer: 128 * 1024,
            encoding: 'utf8',
        }, (error, stdout) => error ? reject(new Error('CONNECTOR_CREDENTIAL_OPERATION_FAILED')) : resolve(stdout));
        child.stdin?.on('error', () => undefined);
        child.stdin?.end(input);
    });
}
async function checkLaiyeAdpInstallation(packageRoot = laiyeAdpInstallRoot()) {
    await runCredentialCommand('--check-install', undefined, packageRoot);
}
async function readLaiyeAdpCredential() {
    return (await runCredentialCommand('--read-credential')) || null;
}
async function writeLaiyeAdpCredential(value) {
    await runCredentialCommand('--write-credential', value);
}
/** A local tools/list succeeds even with an invalid Key. Check a read-only cloud API. */
async function verifyLaiyeAdpCredential() {
    await runCredentialCommand('--check-auth');
}
//# sourceMappingURL=laiyeAdpConnector.js.map