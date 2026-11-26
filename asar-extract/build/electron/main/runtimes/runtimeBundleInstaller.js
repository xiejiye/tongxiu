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
exports.runtimeBundleDirectory = runtimeBundleDirectory;
exports.installedRuntimeBundle = installedRuntimeBundle;
exports.runtimeTreeHash = runtimeTreeHash;
exports.verifyRuntimeBundle = verifyRuntimeBundle;
exports.materializeRuntimeBundle = materializeRuntimeBundle;
exports.ensureRuntimeBundle = ensureRuntimeBundle;
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const runtimeResourceDownload_1 = require("./runtimeResourceDownload");
const runtimeResourceIndex_1 = require("./runtimeResourceIndex");
const cliUpstreamArchive_1 = require("../data-sources/cliUpstreamArchive");
const RECEIPT = '.resource-receipt.json';
const pending = new Map();
function runtimeBundleDirectory(root, resource) {
    return path.join(root, `${resource.version}-${resource.sha256.slice(0, 16)}`);
}
function installedRuntimeBundle(root, resource) {
    const directory = runtimeBundleDirectory(root, resource);
    try {
        const receipt = JSON.parse(fs.readFileSync(path.join(directory, RECEIPT), 'utf8'));
        return receipt.sha256 === resource.sha256 &&
            receipt.contentSha256 === resource.assembly?.contentSha256
            ? directory
            : null;
    }
    catch {
        return null;
    }
}
async function runtimeTreeHash(directory, signal) {
    const files = [];
    const walk = async (relative) => {
        for (const entry of await fsp.readdir(path.join(directory, relative), {
            withFileTypes: true,
        })) {
            signal?.throwIfAborted();
            const name = relative ? `${relative}/${entry.name}` : entry.name;
            if (!relative && [RECEIPT, '.provision-complete'].includes(entry.name))
                continue;
            if (entry.isSymbolicLink())
                throw new Error('RUNTIME_RESOURCE_UNSAFE_CONTENTS');
            if (entry.isDirectory())
                await walk(name);
            else if (entry.isFile())
                files.push(name);
            else
                throw new Error('RUNTIME_RESOURCE_UNSAFE_CONTENTS');
        }
    };
    await walk('');
    files.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    const hash = (0, node_crypto_1.createHash)('sha256');
    for (const relative of files) {
        signal?.throwIfAborted();
        const file = path.join(directory, relative);
        const stat = await fsp.stat(file);
        // Windows 不保存 POSIX 可执行位；清单的内容摘要只约束文件名、大小和内容。
        hash.update(`${relative}\0${stat.size}\0${await (0, runtimeResourceDownload_1.sha256File)(file)}\n`);
    }
    return hash.digest('hex');
}
async function verifyRuntimeBundle(directory, resource, signal) {
    if (resource.assembly &&
        (await runtimeTreeHash(directory, signal)) !== resource.assembly.contentSha256)
        throw new Error('RUNTIME_RESOURCE_CONTENT_MISMATCH');
}
/** directory must be an owned, unpublished staging directory. */
async function materializeRuntimeBundle(client, resource, directory, signal, onProgress) {
    signal?.throwIfAborted();
    try {
        const archive = await client.download(resource, signal, onProgress);
        await (0, runtimeResourceIndex_1.extractRuntimeResource)(archive, directory, resource);
        await verifyRuntimeBundle(directory, resource, signal);
        return 'cdn';
    }
    catch (error) {
        signal?.throwIfAborted();
        if (!resource.assembly ||
            error.message === 'RUNTIME_RESOURCE_BUNDLED_MISMATCH' ||
            ['EACCES', 'EPERM', 'ENOSPC', 'EROFS'].includes(error.code ?? ''))
            throw error;
    }
    const recipe = resource.assembly;
    await fsp.rm(directory, { recursive: true, force: true });
    await fsp.mkdir(directory, { recursive: true });
    const write = async (relative, data, mode = 0o644) => {
        signal?.throwIfAborted();
        const file = path.join(directory, relative);
        await fsp.mkdir(path.dirname(file), { recursive: true });
        try {
            await fsp.writeFile(file, data, { flag: 'wx', mode });
        }
        catch (error) {
            // 一些 npm 包同时包含 package/./file 与 package/file；仅允许相同内容的别名。
            if (error.code !== 'EEXIST' ||
                !(await fsp.readFile(file)).equals(Buffer.from(data)))
                throw error;
        }
        if (process.platform !== 'win32')
            await fsp.chmod(file, mode);
    };
    for (const [relative, text] of Object.entries(recipe.inlineFiles))
        await write(relative, text);
    for (const item of recipe.downloads) {
        const cached = await client.downloadSource(item, signal, onProgress);
        const destination = path.join(directory, item.path);
        await fsp.mkdir(path.dirname(destination), { recursive: true });
        await fsp.copyFile(cached, destination);
    }
    for (const item of recipe.archives) {
        const cached = await client.downloadSource(item.source, signal, onProgress);
        const selected = item.entries ? new Set(item.entries.map(entry => entry.from)) : null;
        await (0, cliUpstreamArchive_1.readCliUpstreamArchive)(cached, item.source, selected, async (name, bytes, mode) => {
            if (item.entries) {
                for (const entry of item.entries.filter(entry => entry.from === name))
                    await write(entry.to, bytes, entry.executable ? 0o755 : 0o644);
            }
            else if (name.startsWith(item.prefix)) {
                const suffix = name.slice(item.prefix.length);
                if (!suffix || suffix.split('/').includes('.bin'))
                    return;
                await write(`${item.destination}/${suffix}`, bytes, mode & 0o111 ? 0o755 : 0o644);
            }
        }, signal);
    }
    for (const copy of recipe.copies)
        await write(copy.to, await fsp.readFile(path.join(directory, copy.from)));
    await verifyRuntimeBundle(directory, resource, signal);
    return 'upstream';
}
function ensureRuntimeBundle(options) {
    const { resource, signal } = options;
    const destination = runtimeBundleDirectory(options.root, resource);
    let request = pending.get(destination);
    if (!request) {
        request = (async () => {
            signal?.throwIfAborted();
            if (installedRuntimeBundle(options.root, resource)) {
                try {
                    await verifyRuntimeBundle(destination, resource, signal);
                    await options.healthCheck(destination);
                    return destination;
                }
                catch {
                    signal?.throwIfAborted();
                }
            }
            await fsp.mkdir(options.root, { recursive: true });
            const staging = await fsp.mkdtemp(path.join(options.root, '.install-'));
            const backup = `${staging}.previous`;
            let backedUp = false;
            try {
                const source = await materializeRuntimeBundle(options.client, resource, staging, signal, options.onProgress);
                await options.healthCheck(staging);
                signal?.throwIfAborted();
                await fsp.writeFile(path.join(staging, RECEIPT), JSON.stringify({
                    sha256: resource.sha256,
                    contentSha256: resource.assembly?.contentSha256,
                    source,
                }));
                if (fs.existsSync(destination)) {
                    await fsp.rename(destination, backup);
                    backedUp = true;
                }
                try {
                    await fsp.rename(staging, destination);
                }
                catch (error) {
                    if (backedUp)
                        await fsp.rename(backup, destination);
                    throw error;
                }
                if (backedUp)
                    await fsp.rm(backup, { recursive: true, force: true });
                return destination;
            }
            finally {
                await fsp.rm(staging, { recursive: true, force: true });
            }
        })().finally(() => pending.delete(destination));
        pending.set(destination, request);
    }
    return request;
}
//# sourceMappingURL=runtimeBundleInstaller.js.map