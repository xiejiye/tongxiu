"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cuaExecutable = cuaExecutable;
exports.installCuaDriver = installCuaDriver;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const electron_log_1 = __importDefault(require("electron-log"));
const cuaArchive_1 = require("./cuaArchive");
const cuaRelease_1 = require("./cuaRelease");
const runtimeResourceDownload_1 = require("../runtimes/runtimeResourceDownload");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
function cuaExecutable(directory) {
    return process.platform === 'darwin'
        ? node_path_1.default.join(directory, 'CuaDriver.app', 'Contents', 'MacOS', 'cua-driver')
        : node_path_1.default.join(directory, process.platform === 'win32' ? 'cua-driver.exe' : 'cua-driver');
}
async function cleanup(directory) {
    try {
        await (0, promises_1.rm)(directory, {
            recursive: true,
            force: true,
            maxRetries: process.platform === 'win32' ? 5 : 0,
            retryDelay: 200,
        });
    }
    catch (error) {
        // A locked temporary or unpublished directory must not replace the installation result.
        electron_log_1.default.warn('[computer-use] directory cleanup deferred', { directory }, error);
    }
}
async function installCuaDriver(root, signal, progress, verify) {
    const release = (0, cuaRelease_1.cuaRelease)(process.platform, process.arch);
    await (0, promises_1.mkdir)(root, { recursive: true, mode: 0o700 });
    const task = await (0, promises_1.mkdtemp)(node_path_1.default.join(root, '.install-'));
    const archive = node_path_1.default.join(task, node_path_1.default.posix.basename(release.path));
    const stage = node_path_1.default.join(task, 'unpacked');
    const destination = node_path_1.default.join(root, `${release.version}-${process.platform}-${process.arch}-${(0, node_crypto_1.randomUUID)()}`);
    let placed = false;
    let verified = false;
    let operation = 'download';
    try {
        progress({ stage: 'downloading', downloaded: 0, total: release.sizeBytes });
        const cached = await (0, runtimeResourceIndex_1.getRuntimeResourceClient)().download(release, signal, (downloaded, total) => progress({ stage: 'downloading', downloaded, total }));
        signal.throwIfAborted();
        // Extract a private copy, not a cache path another installation can replace.
        operation = 'verify-archive';
        await (0, promises_1.copyFile)(cached, archive, node_fs_1.constants.COPYFILE_EXCL);
        progress({ stage: 'verifying' });
        if ((await (0, promises_1.stat)(archive)).size !== release.sizeBytes)
            throw new Error('CUA archive size mismatch');
        if ((await (0, runtimeResourceDownload_1.sha256File)(archive)) !== release.sha256)
            throw new Error('CUA archive SHA-256 mismatch');
        signal.throwIfAborted();
        await (0, promises_1.mkdir)(stage);
        operation = 'extract';
        progress({ stage: 'extracting' });
        await (0, cuaArchive_1.extractCuaArchive)(archive, stage, signal);
        // Official directory archives may wrap the payload in one named folder.
        let payload = stage;
        if (!(await (0, promises_1.stat)(cuaExecutable(payload)).catch(() => null))) {
            const entries = await (0, promises_1.readdir)(stage, { withFileTypes: true });
            for (const entry of entries.filter(entry => entry.isDirectory())) {
                const candidate = node_path_1.default.join(stage, entry.name);
                if (await (0, promises_1.stat)(cuaExecutable(candidate)).catch(() => null)) {
                    payload = candidate;
                    break;
                }
            }
        }
        const driver = cuaExecutable(payload);
        if (process.platform !== 'win32')
            await (0, promises_1.chmod)(driver, 0o755);
        signal.throwIfAborted();
        operation = 'place-installation';
        // Finalize the path before executing native code: Windows may retain file handles after exit.
        // The shared resolver ignores this directory until the host publishes current.json.
        await (0, promises_1.rename)(payload, destination);
        placed = true;
        signal.throwIfAborted();
        operation = 'verify-driver';
        electron_log_1.default.info('[computer-use] installation placed before verification', { directory: destination });
        await verify(cuaExecutable(destination));
        signal.throwIfAborted();
        verified = true;
    }
    catch (error) {
        electron_log_1.default.warn('[computer-use] installation failed', {
            operation,
            version: release.version,
            directory: placed ? destination : task,
        }, error);
        throw error;
    }
    finally {
        await cleanup(task);
        if (placed && (!verified || signal.aborted))
            await cleanup(destination);
    }
    // Cancellation during cleanup still precedes publication of the shared active pointer.
    signal.throwIfAborted();
    electron_log_1.default.info('[computer-use] installation verified', { directory: destination });
    return destination;
}
//# sourceMappingURL=cuaInstaller.js.map