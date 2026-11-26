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
exports.installedConnectorPackage = installedConnectorPackage;
exports.ensureConnectorPackage = ensureConnectorPackage;
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const runtimeBundleInstaller_1 = require("../runtimes/runtimeBundleInstaller");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
const pending = new Map();
/** Read-only: startup and MCP config generation must never install a package. */
function installedConnectorPackage(root, resource) {
    try {
        const receipt = JSON.parse(fs.readFileSync(path.join(root, 'current.json'), 'utf8'));
        if (receipt.sha256 !== resource.sha256 ||
            typeof receipt.directory !== 'string' ||
            !new RegExp(`^${resource.sha256}-[a-f0-9-]{36}$`).test(receipt.directory))
            return null;
        const directory = path.join(root, receipt.directory);
        const stat = fs.lstatSync(directory);
        return stat.isDirectory() && !stat.isSymbolicLink() ? directory : null;
    }
    catch {
        return null;
    }
}
/** CDN-only, pinned packages; credentials and skills are owned by their existing services. */
function ensureConnectorPackage(options) {
    const key = path.resolve(options.root);
    const existing = pending.get(key);
    if (existing)
        return existing;
    const request = install(options).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
}
async function install({ root, resource, client, healthCheck, }) {
    if (!resource.contentSha256 ||
        resource.format !== 'zip' ||
        resource.assembly ||
        resource.sourceUrl ||
        resource.candidateSourceUrls?.length)
        throw new Error('RUNTIME_RESOURCE_INVALID_INDEX');
    const verify = async (directory) => {
        if ((await (0, runtimeBundleInstaller_1.runtimeTreeHash)(directory)) !== resource.contentSha256)
            throw new Error('RUNTIME_RESOURCE_CONTENT_MISMATCH');
        await healthCheck(directory);
    };
    const installed = installedConnectorPackage(root, resource);
    if (installed) {
        try {
            await verify(installed);
            return installed;
        }
        catch {
            // A damaged installation is repaired from the verified archive cache or CDN.
        }
    }
    const archive = await client.download(resource);
    await fsp.mkdir(root, { recursive: true });
    const directoryName = `${resource.sha256}-${(0, node_crypto_1.randomUUID)()}`;
    const directory = path.join(root, directoryName);
    const receipt = path.join(root, `.current-${(0, node_crypto_1.randomUUID)()}.json`);
    let committed = false;
    try {
        // Extract directly to a unique final path. Never rename a probed executable tree on Windows.
        await fsp.mkdir(directory);
        await (0, runtimeResourceIndex_1.extractRuntimeResource)(archive, directory, resource);
        await verify(directory);
        await fsp.writeFile(receipt, JSON.stringify({ sha256: resource.sha256, directory: directoryName }), { flag: 'wx' });
        await fsp.rename(receipt, path.join(root, 'current.json'));
        committed = true;
        return directory;
    }
    finally {
        // Windows locks must not hide the real error or invalidate a committed installation.
        await fsp.rm(receipt, { force: true }).catch(() => undefined);
        if (!committed)
            await fsp.rm(directory, { recursive: true, force: true }).catch(() => undefined);
        // Retain previous versions: a running Agent may still be using them.
    }
}
//# sourceMappingURL=connectorPackageInstaller.js.map