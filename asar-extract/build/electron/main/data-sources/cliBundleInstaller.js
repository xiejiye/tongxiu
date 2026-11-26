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
exports.CliBundleInstaller = void 0;
exports.cliBundleId = cliBundleId;
exports.getCliBundleInstaller = getCliBundleInstaller;
exports.getInstalledCliBundleDir = getInstalledCliBundleDir;
exports.ensureCliBundle = ensureCliBundle;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const electron_1 = require("electron");
const cliUpstreamInstaller_1 = require("./cliUpstreamInstaller");
const runtimeResourceDownload_1 = require("../runtimes/runtimeResourceDownload");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
const runtimeResourceSchema_1 = require("../runtimes/runtimeResourceSchema");
const skillZip_1 = require("../skills/skillZip");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const MARKER = '.installed.json';
async function renameAfterNativeProbe(source, target) {
    for (let attempt = 0;; attempt += 1) {
        try {
            await fsp.rename(source, target);
            return;
        }
        catch (error) {
            if (process.platform !== 'win32' ||
                attempt >= 9 ||
                !['EPERM', 'EACCES', 'EBUSY'].includes(error.code ?? ''))
                throw error;
            await new Promise(resolve => setTimeout(resolve, Math.min(100 * (attempt + 1), 500)));
        }
    }
}
function failure(code) {
    // IPC 页面沿用已有三语安装失败提示，底层错误码仅用于诊断，不透出下载地址。
    return new Error(`CLI_RESOURCE_${code}`);
}
class CliBundleInstaller {
    options;
    pending = new Map();
    constructor(options) {
        this.options = options;
    }
    resource(id) {
        const catalog = typeof this.options.catalog === 'function' ? this.options.catalog() : this.options.catalog;
        return catalog.find(item => item.id === id && item.target === this.options.target);
    }
    directory(resource) {
        return path.join(this.options.root, resource.id, `${resource.resourceVersion}-${resource.sha256.slice(0, 16)}`);
    }
    validFiles(directory, resource) {
        try {
            if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink())
                return false;
            const root = fs.realpathSync(directory);
            for (const relative of resource.requiredFiles) {
                const file = path.join(directory, relative);
                if (!fs.lstatSync(file).isFile() || !fs.realpathSync(file).startsWith(`${root}${path.sep}`))
                    return false;
            }
            const pkg = JSON.parse(fs.readFileSync(path.join(directory, 'node_modules', resource.npmPackage, 'package.json'), 'utf8'));
            return String(pkg.version).replace(/^v/, '') === resource.version;
        }
        catch {
            return false;
        }
    }
    installedDirectory(id) {
        const resource = this.resource(id);
        if (!resource)
            return null;
        const directory = this.directory(resource);
        try {
            const marker = JSON.parse(fs.readFileSync(path.join(directory, MARKER), 'utf8'));
            return marker.sha256 === resource.sha256 &&
                marker.target === resource.target &&
                marker.id === resource.id &&
                this.validFiles(directory, resource)
                ? directory
                : null;
        }
        catch {
            return null;
        }
    }
    install(id, signal, repair = false) {
        if (signal?.aborted)
            return Promise.reject(failure('CANCELLED'));
        const resource = this.resource(id);
        if (!resource)
            return Promise.reject(failure('UNSUPPORTED_TARGET'));
        let job = this.pending.get(id);
        if (!job) {
            const controller = new AbortController();
            const created = { controller, users: 0, settled: false, promise: Promise.resolve('') };
            created.promise = Promise.resolve()
                .then(async () => {
                const installed = this.installedDirectory(id);
                if (installed && !repair) {
                    try {
                        await this.verifyContents(installed, resource, controller.signal);
                        return installed;
                    }
                    catch {
                        controller.signal.throwIfAborted(); /* 本地损坏时继续从缓存或锁定源修复。 */
                    }
                }
                return this.provision(resource, controller.signal);
            })
                .finally(() => {
                created.settled = true;
                if (this.pending.get(id) === created)
                    this.pending.delete(id);
            });
            this.pending.set(id, created);
            job = created;
        }
        const shared = job;
        shared.users++;
        return new Promise((resolve, reject) => {
            let finished = false;
            const release = () => {
                if (finished)
                    return false;
                finished = true;
                signal?.removeEventListener('abort', abort);
                shared.users--;
                // 只有最后一个调用方取消才停止共享任务；取消后不再切换到上游下载。
                if (!shared.users && !shared.settled) {
                    shared.controller.abort();
                    if (this.pending.get(id) === shared)
                        this.pending.delete(id);
                }
                return true;
            };
            const abort = () => {
                if (release())
                    reject(failure('CANCELLED'));
            };
            signal?.addEventListener('abort', abort, { once: true });
            void shared.promise.then(value => {
                if (release())
                    resolve(value);
            }, error => {
                if (release())
                    reject(error);
            });
            if (signal?.aborted)
                abort();
        });
    }
    async verifyContents(directory, resource, signal) {
        if (!resource.contentFiles)
            return;
        const root = await fsp.realpath(directory);
        for (const item of resource.contentFiles) {
            signal.throwIfAborted();
            const file = path.join(directory, item.path);
            const stat = await fsp.lstat(file);
            if (!stat.isFile() ||
                stat.size !== item.sizeBytes ||
                !(await fsp.realpath(file)).startsWith(`${root}${path.sep}`) ||
                (process.platform !== 'win32' && (stat.mode & item.mode & 0o111) !== (item.mode & 0o111)) ||
                (await (0, runtimeResourceDownload_1.sha256File)(file)) !== item.sha256)
                throw failure('CONTENT_MISMATCH');
        }
    }
    async archive(resource, signal) {
        const base = this.options.baseUrl()?.trim();
        const urls = [];
        if (base) {
            const root = new URL(base.endsWith('/') ? base : `${base}/`);
            if (!(0, runtimeResourceDownload_1.isRuntimeResourceProtocolAllowed)(root) ||
                root.username ||
                root.password ||
                root.search ||
                root.hash)
                throw failure('CDN_INVALID');
            urls.push(new URL(resource.path, root).href);
        }
        return (0, runtimeResourceDownload_1.downloadVerifiedResource)({ ...resource, urls }, {
            destination: path.join(this.options.root, '.downloads', `${resource.sha256}.zip`),
            fetch: this.options.fetch,
            bundledDirectory: this.options.bundledDirectory,
            signal,
        });
    }
    async provision(resource, signal) {
        const directory = this.directory(resource);
        const parent = path.dirname(directory);
        await fsp.mkdir(parent, { recursive: true });
        const staging = await fsp.mkdtemp(path.join(parent, '.install-'));
        const backup = `${staging}.previous`;
        let backedUp = false;
        try {
            let source = 'cdn';
            const installUpstream = async () => {
                if (!this.options.upstream || !resource.contentFiles)
                    throw failure('UPSTREAM_UNAVAILABLE');
                await (0, cliUpstreamInstaller_1.installCliFromUpstream)({
                    directory: staging,
                    cache: path.join(this.options.root, '.upstream'),
                    files: resource.contentFiles,
                    catalog: this.options.upstream,
                    fetch: this.options.fetch,
                    signal,
                });
                await this.verifyContents(staging, resource, signal);
                source = 'upstream';
            };
            try {
                const archive = await this.archive(resource, signal);
                signal.throwIfAborted();
                await (0, skillZip_1.extractSkillZipFile)(archive, staging, {
                    requireRootSkillMd: false,
                    packageLabel: 'CLI',
                    maxCompressedBytes: resource.sizeBytes,
                    maxUncompressedBytes: resource.unpackedBytes,
                    maxFileBytes: resource.maxFileBytes,
                    maxEntryCount: resource.entryCount,
                });
                await this.verifyContents(staging, resource, signal);
            }
            catch (error) {
                signal.throwIfAborted();
                // 随包资源失败应报告安装包损坏，不能落入需要联网的上游组装流程。
                if (this.options.bundledDirectory)
                    throw error;
                if (['EACCES', 'EPERM', 'ENOSPC', 'EROFS'].includes(error.code ?? ''))
                    throw error;
                if (!this.options.upstream || !resource.contentFiles)
                    throw error;
                await fsp.rm(staging, { recursive: true, force: true });
                await fsp.mkdir(staging);
                await installUpstream();
            }
            signal.throwIfAborted();
            if (!this.validFiles(staging, resource))
                throw failure('INVALID_CONTENTS');
            if (this.options.healthCheck)
                await this.options.healthCheck(staging, resource);
            else {
                const { stdout, stderr } = await execFileAsync(path.join(staging, resource.nativePath), ['--version'], {
                    timeout: 15_000,
                    windowsHide: true,
                    maxBuffer: 1024 * 1024,
                });
                const versions = `${stdout}\n${stderr}`.match(/\d+\.\d+\.\d+/g) ?? [];
                if (!versions.includes(resource.version))
                    throw failure('VERSION_MISMATCH');
            }
            await fsp.writeFile(path.join(staging, MARKER), JSON.stringify({
                id: resource.id,
                target: resource.target,
                sha256: resource.sha256,
                contentSha256: resource.contentSha256,
                source,
            }));
            signal.throwIfAborted();
            // 完整解压和健康检查通过后才发布目录；失败不会提前移除原有可用组件。
            if (fs.existsSync(directory)) {
                await renameAfterNativeProbe(directory, backup);
                backedUp = true;
            }
            try {
                await renameAfterNativeProbe(staging, directory);
            }
            catch (error) {
                if (backedUp)
                    await renameAfterNativeProbe(backup, directory);
                throw error;
            }
            if (backedUp)
                await fsp.rm(backup, { recursive: true, force: true });
            this.options.onInstalled?.(resource.id);
            return directory;
        }
        finally {
            await fsp.rm(staging, { recursive: true, force: true });
        }
    }
}
exports.CliBundleInstaller = CliBundleInstaller;
function cliBundleId(value) {
    const entry = Object.entries(runtimeResourceSchema_1.CLI_IDENTITIES).find(([id, item]) => id === value || item.npmPackage === value || item.binaryName === value);
    return entry?.[0] ?? null;
}
let current;
function getCliBundleInstaller() {
    const root = path.join(electron_1.app.getPath('userData'), 'cli-bundles');
    if (!current || current.root !== root) {
        current = {
            root,
            installer: new CliBundleInstaller({
                root,
                target: `${process.platform}-${process.arch}`,
                catalog: runtimeResourceIndex_1.localRuntimeManifest.artifacts.filter(item => item.kind === 'office-cli-runtime'),
                upstream: runtimeResourceIndex_1.localRuntimeManifest.cliUpstream,
                baseUrl: () => process.env.RACCOON_RUNTIME_CDN_BASE_URL,
                bundledDirectory: (0, runtimeResourceIndex_1.getBundledRuntimeResourcesDir)(),
                onInstalled: () => {
                    // 安装完成后刷新 Agent 环境；现有生命周期会等正在执行的任务结束再应用新路径。
                    void Promise.resolve().then(() => __importStar(require('../agent/boxAgentManager'))).then(({ boxAgentManager }) => {
                        boxAgentManager.refreshRuntimeEnvironment('CLI component installed');
                    })
                        .catch(() => console.warn('[cli-resources] runtime environment refresh failed'));
                },
            }),
        };
    }
    return current.installer;
}
function getInstalledCliBundleDir(id) {
    return getCliBundleInstaller().installedDirectory(id);
}
function ensureCliBundle(id, signal, repair = false) {
    return getCliBundleInstaller().install(id, signal, repair);
}
//# sourceMappingURL=cliBundleInstaller.js.map