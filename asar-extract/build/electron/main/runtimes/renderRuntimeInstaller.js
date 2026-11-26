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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.onRenderRuntimeInstallProgress = exports.getRenderRuntimeInstallState = exports.cancelRenderRuntimeInstall = exports.installRenderRuntime = exports.RenderRuntimeInstaller = void 0;
const fs = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const electron_log_1 = __importDefault(require("electron-log"));
const nativeResourceArchive_1 = require("./nativeResourceArchive");
const nativeResourceContent_cjs_1 = require("./nativeResourceContent.cjs");
const renderRuntimeHealth_1 = require("./renderRuntimeHealth");
const renderRuntimeManager_1 = require("./renderRuntimeManager");
const runtimeBundleInstaller_1 = require("./runtimeBundleInstaller");
const runtimeResourceIndex_1 = require("./runtimeResourceIndex");
const components = ['libreoffice', 'poppler'];
const initialState = () => ({
    revision: 0,
    running: false,
    outcome: 'idle',
    error: null,
    components: {
        libreoffice: { stage: 'pending', downloaded: 0, total: 0 },
        poppler: { stage: 'pending', downloaded: 0, total: 0 },
    },
});
class RenderRuntimeInstaller {
    options;
    state = initialState();
    pending;
    abort;
    listeners = new Set();
    constructor(options) {
        this.options = options;
    }
    snapshot() {
        return structuredClone(this.state);
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
    cancel() {
        this.abort?.abort();
    }
    emit() {
        this.state.revision++;
        for (const listener of this.listeners) {
            try {
                listener(this.snapshot());
            }
            catch {
                /* An observer cannot interrupt installation. */
            }
        }
    }
    install() {
        if (this.pending)
            return this.pending;
        (0, renderRuntimeManager_1.invalidateRenderRuntimeDetectionCache)();
        const revision = this.state.revision;
        this.state = { ...initialState(), revision, running: true, outcome: 'installing' };
        this.abort = new AbortController();
        const signal = this.abort.signal;
        // Reserve the task before notifying observers; release it only after run() finishes rollback.
        const pending = Promise.resolve()
            .then(() => this.run(signal))
            .finally(() => {
            this.pending = undefined;
            this.abort = undefined;
            this.state.running = false;
            this.emit();
        });
        this.pending = pending;
        this.emit();
        return pending;
    }
    async run(signal) {
        const startedAt = Date.now();
        let current = 'libreoffice';
        let phase = 'checking';
        let operation = 'resolve';
        let resourceVersion = null;
        let resourceSha256;
        let installRoot;
        let stagingDirectory;
        let destinationDirectory;
        let cancelledAtFailure;
        const diagnostics = () => ({
            component: current,
            phase,
            operation,
            resourceVersion,
            resourceSha256,
            installRoot,
            stagingDirectory,
            destinationDirectory,
            elapsedMs: Date.now() - startedAt,
        });
        const removeDirectory = (directory) => fs.rm(directory, {
            recursive: true,
            force: true,
            maxRetries: process.platform === 'win32' ? 5 : 0,
            retryDelay: 200,
        });
        const cleanup = async (directory) => {
            try {
                await removeDirectory(directory);
            }
            catch (error) {
                // A busy unpublished tree or old backup must not invalidate the new, verified installation.
                electron_log_1.default.warn('[render-runtime] directory cleanup deferred', {
                    ...diagnostics(),
                    cleanupDirectory: directory,
                    ...renderInstallErrorDetails(error),
                });
            }
        };
        const update = (stage, extra = {}) => {
            phase = stage;
            Object.assign(this.state.components[current], { stage }, extra);
            this.emit();
        };
        try {
            for (const kind of components) {
                current = kind;
                resourceVersion = null;
                resourceSha256 = installRoot = stagingDirectory = destinationDirectory = undefined;
                operation = 'resolve';
                signal.throwIfAborted();
                update('checking');
                const existing = await this.options.resolve(kind, signal, { verifyContents: true });
                signal.throwIfAborted();
                if (existing.available) {
                    update('ready', { reused: true });
                    continue;
                }
                operation = 'select-resource';
                const resource = await this.options.client().resource(kind);
                resourceVersion = resource.version;
                resourceSha256 = resource.sha256;
                if (!resource.native)
                    throw new Error('RUNTIME_RESOURCE_MISSING_OR_AMBIGUOUS');
                const root = path.join(this.options.root(), kind);
                installRoot = root;
                operation = 'create-root';
                await fs.mkdir(root, { recursive: true });
                operation = 'check-space';
                const free = await fs.statfs(root);
                // Include the verified archive and a new staging tree; never remove a working installation to make room.
                if (free.bavail * free.bsize < resource.sizeBytes + resource.unpackedBytes + 64 * 1024 ** 2)
                    throw Object.assign(new Error('RENDER_RUNTIME_NO_SPACE'), { code: 'ENOSPC' });
                operation = 'download';
                update('download', { total: resource.sizeBytes });
                electron_log_1.default.info('[render-runtime] installation started', diagnostics());
                const archive = await this.options
                    .client()
                    .download(resource, signal, (downloaded, total) => update('download', { downloaded, total }));
                update('verify');
                signal.throwIfAborted(); // download() has verified both size and SHA256, including cache hits.
                operation = 'create-staging';
                const staging = await fs.mkdtemp(path.join(root, '.install-'));
                const destination = (0, runtimeBundleInstaller_1.runtimeBundleDirectory)(root, resource);
                stagingDirectory = staging;
                destinationDirectory = destination;
                const backup = `${staging}.previous`;
                let backedUp = false;
                let placed = false;
                try {
                    operation = 'extract';
                    update('extract');
                    await (0, nativeResourceArchive_1.extractNativeResource)(archive, staging, resource, signal);
                    operation = 'verify-content';
                    if ((await (0, nativeResourceContent_cjs_1.nativeTreeInfo)(staging, signal)).contentSha256 !== resource.native.contentSha256)
                        throw new Error('RENDER_RUNTIME_CONTENT_MISMATCH');
                    electron_log_1.default.info('[render-runtime] archive verified', diagnostics());
                    signal.throwIfAborted();
                    try {
                        operation = 'backup-installation';
                        await fs.rename(destination, backup);
                        backedUp = true;
                    }
                    catch (error) {
                        if (error.code !== 'ENOENT')
                            throw error;
                    }
                    signal.throwIfAborted();
                    operation = 'place-installation';
                    // Finalize the directory before starting native processes: Windows can retain handles
                    // after a probe exits. The resolver ignores this directory until its receipt is committed.
                    await fs.rename(staging, destination);
                    placed = true;
                    electron_log_1.default.info('[render-runtime] installation placed before health check', diagnostics());
                    signal.throwIfAborted();
                    operation = 'health-check';
                    update('health-check');
                    await (this.options.healthCheck ?? renderRuntimeHealth_1.smokeCheckRenderBinary)(kind, path.join(destination, resource.native.entryPath), signal);
                    signal.throwIfAborted();
                    electron_log_1.default.info('[render-runtime] health check passed', diagnostics());
                    // 功能探测也不能改写签名应用/锁定文件，写入成功凭证前再次核对内容。
                    operation = 'verify-content-after-health-check';
                    if ((await (0, nativeResourceContent_cjs_1.nativeTreeInfo)(destination, signal)).contentSha256 !==
                        resource.native.contentSha256)
                        throw new Error('RENDER_RUNTIME_CONTENT_MISMATCH');
                    operation = 'write-receipt';
                    const receipt = path.join(destination, '.resource-receipt.json');
                    await fs.writeFile(`${receipt}.tmp`, JSON.stringify({
                        kind,
                        version: resource.version,
                        sha256: resource.sha256,
                        entryPath: resource.native.entryPath,
                        contentSha256: resource.native.contentSha256,
                    }), { flag: 'wx' });
                    signal.throwIfAborted();
                    // This small file rename commits readiness; the native directory never moves again.
                    operation = 'commit-receipt';
                    await fs.rename(`${receipt}.tmp`, receipt);
                }
                catch (error) {
                    // A later cancel during cleanup must not hide the failure that started rollback.
                    cancelledAtFailure = signal.aborted;
                    try {
                        // Roll back even on cancellation. If removal is blocked, keep the unreceipted tree
                        // unavailable and preserve the backup instead of merging it into a failed install.
                        if (placed)
                            await removeDirectory(destination);
                        if (backedUp)
                            await fs.rename(backup, destination);
                    }
                    catch (rollbackError) {
                        electron_log_1.default.warn('[render-runtime] rollback failed', {
                            ...diagnostics(),
                            backupDirectory: backedUp ? backup : undefined,
                            ...renderInstallErrorDetails(rollbackError),
                        });
                    }
                    throw error;
                }
                finally {
                    if (!placed)
                        await cleanup(staging);
                }
                operation = 'remove-backup';
                if (backedUp)
                    await cleanup(backup);
                (0, renderRuntimeManager_1.invalidateRenderRuntimeDetectionCache)();
                update('ready');
                electron_log_1.default.info('[render-runtime] installation ready', diagnostics());
            }
            // All components have committed or were already healthy. A late cancel cannot undo success.
            this.state.outcome = 'done';
            return { success: true };
        }
        catch (error) {
            if (cancelledAtFailure ?? signal.aborted)
                this.state.outcome = 'cancelled';
            else {
                const code = error.code;
                this.state.error =
                    code === 'ENOSPC'
                        ? 'space'
                        : ['EACCES', 'EPERM', 'EROFS'].includes(code ?? '')
                            ? 'permission'
                            : error.message === 'RUNTIME_RESOURCE_MISSING_OR_AMBIGUOUS'
                                ? 'unavailable'
                                : this.state.components[current].stage === 'download'
                                    ? 'download'
                                    : 'invalid';
                this.state.outcome = 'error';
                const failedPhase = phase;
                update('error');
                electron_log_1.default.warn('[render-runtime] installation failed', {
                    ...diagnostics(),
                    phase: failedPhase,
                    code: this.state.error,
                    ...renderInstallErrorDetails(error),
                });
            }
            return { success: false };
        }
        finally {
            (0, renderRuntimeManager_1.invalidateRenderRuntimeDetectionCache)();
        }
    }
}
exports.RenderRuntimeInstaller = RenderRuntimeInstaller;
function renderInstallErrorDetails(error) {
    const details = error;
    const limited = (value) => typeof value === 'string' ? value.slice(0, 4096) : undefined;
    return {
        errorCode: details?.code,
        errno: details?.errno,
        syscall: details?.syscall,
        path: limited(details?.path),
        destination: limited(details?.dest),
        message: limited(details?.message),
        stdout: limited(details?.stdout),
        stderr: limited(details?.stderr),
    };
}
const installer = new RenderRuntimeInstaller({
    root: renderRuntimeManager_1.getUserRenderRuntimeDir,
    client: runtimeResourceIndex_1.getRuntimeResourceClient,
    resolve: renderRuntimeManager_1.resolveRenderComponent,
});
const installRenderRuntime = () => installer.install();
exports.installRenderRuntime = installRenderRuntime;
const cancelRenderRuntimeInstall = () => installer.cancel();
exports.cancelRenderRuntimeInstall = cancelRenderRuntimeInstall;
const getRenderRuntimeInstallState = () => installer.snapshot();
exports.getRenderRuntimeInstallState = getRenderRuntimeInstallState;
const onRenderRuntimeInstallProgress = (listener) => installer.subscribe(listener);
exports.onRenderRuntimeInstallProgress = onRenderRuntimeInstallProgress;
//# sourceMappingURL=renderRuntimeInstaller.js.map