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
exports.getUserRenderRuntimeDir = getUserRenderRuntimeDir;
exports.invalidateRenderRuntimeDetectionCache = invalidateRenderRuntimeDetectionCache;
exports.resolveRenderComponent = resolveRenderComponent;
exports.resolveRenderRuntimeEnv = resolveRenderRuntimeEnv;
exports.ensureRenderRuntimeDir = ensureRenderRuntimeDir;
exports.getRenderRuntimeStatusSnapshot = getRenderRuntimeStatusSnapshot;
exports.getRenderRuntimeStatus = getRenderRuntimeStatus;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const util_1 = require("util");
const electron_1 = require("electron");
const managedNodeDependencies_1 = require("./managedNodeDependencies");
const nativeResourceContent_cjs_1 = require("./nativeResourceContent.cjs");
const renderRuntimeHealth_1 = require("./renderRuntimeHealth");
const renderRuntimeSoffice_1 = require("./renderRuntimeSoffice");
const runtimeBundleInstaller_1 = require("./runtimeBundleInstaller");
const runtimeResourceIndex_1 = require("./runtimeResourceIndex");
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
const LIBREOFFICE_DOWNLOAD_URL = 'https://www.libreoffice.org/download/download-libreoffice/';
const POPPLER_INFO_URL = 'https://poppler.freedesktop.org/';
const NODE_RENDER_PACKAGES = ['pdfjs-dist', '@napi-rs/canvas'];
function getUserRenderRuntimeDir() {
    return path.join(electron_1.app.getPath('userData'), 'render-runtime');
}
function getBundledRenderRuntimeDir() {
    if (electron_1.app.isPackaged) {
        return path.join(process.resourcesPath, 'render-runtime');
    }
    return path.join(electron_1.app.getAppPath(), 'build-resources', 'render-runtime');
}
function managedRoots() {
    return [getUserRenderRuntimeDir(), getBundledRenderRuntimeDir()].filter((candidate) => Boolean(candidate));
}
function pdftoppmRelativeCandidates() {
    const binary = process.platform === 'win32' ? 'pdftoppm.exe' : 'pdftoppm';
    return [
        path.join('bin', binary),
        path.join('poppler', 'bin', binary),
        path.join('poppler', 'Library', 'bin', binary),
    ];
}
function executableExists(candidate) {
    if (!fs.existsSync(candidate)) {
        return false;
    }
    if (process.platform === 'win32') {
        return true;
    }
    try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
async function hasNodePackage(nodePath, packageName) {
    try {
        await execFileAsync(nodePath, ['-e', `require.resolve(${JSON.stringify(packageName)})`], {
            timeout: 5000,
            windowsHide: true,
            env: {
                ...process.env,
                NODE_PATH: (0, managedNodeDependencies_1.buildManagedNodePath)(process.env.NODE_PATH),
            },
        });
        return true;
    }
    catch {
        return false;
    }
}
async function checkNodePdfRenderer() {
    const bundledRuntime = (0, managedNodeDependencies_1.getBundledNodeRuntimeInfo)();
    const nodePath = bundledRuntime?.path ?? null;
    const npmPath = bundledRuntime?.npm ?? null;
    const installedPackages = [];
    const missingPackages = [];
    if (nodePath) {
        for (const packageName of NODE_RENDER_PACKAGES) {
            if (await hasNodePackage(nodePath, packageName)) {
                installedPackages.push(packageName);
            }
            else {
                missingPackages.push(packageName);
            }
        }
    }
    else {
        missingPackages.push(...NODE_RENDER_PACKAGES);
    }
    return {
        available: Boolean(nodePath) && missingPackages.length === 0,
        canAutoInstall: Boolean(nodePath && npmPath),
        nodePath,
        npmPath,
        installedPackages,
        missingPackages,
    };
}
const VERSION_CACHE_TTL_MS = 5 * 60_000;
const versionCache = new Map();
const componentRequests = new Map();
const statusRequests = new Map();
let statusSnapshot = null;
let detectionGeneration = 0;
function invalidateRenderRuntimeDetectionCache() {
    detectionGeneration++;
    versionCache.clear();
    componentRequests.clear();
    statusRequests.clear();
    statusSnapshot = null;
}
function detectionContext() {
    return JSON.stringify([
        getUserRenderRuntimeDir(),
        getBundledRenderRuntimeDir(),
        process.platform,
        process.arch,
        process.env.PATH,
        process.env.BOX_AGENT_SOFFICE,
        process.env.BOX_AGENT_PDFTOPPM,
        (0, runtimeResourceIndex_1.getRuntimeResourceClient)()
            .cached()
            .artifacts.filter(item => ['libreoffice', 'poppler'].includes(item.kind)),
    ]);
}
function fileStamp(file, root) {
    const real = fs.realpathSync(file);
    if (root && !real.startsWith(`${fs.realpathSync(root)}${path.sep}`))
        throw new Error('RENDER_RUNTIME_UNSAFE_PATH');
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size === 0)
        throw new Error('RENDER_RUNTIME_MISSING_FILE');
    return `${real}:${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.mode}`;
}
function managedFileStamp(kind, directory, entryPath) {
    const files = ['.resource-receipt.json', entryPath];
    // 入口可能只是启动脚本：同时检查真正的原生程序，不能仅凭脚本还在就沿用版本缓存。
    if (kind === 'libreoffice' && entryPath === 'bin/soffice' && process.platform === 'darwin')
        files.push('LibreOffice.app/Contents/MacOS/soffice', 'LibreOffice.app/Contents/Frameworks/libmergedlo.dylib', 'LibreOffice.app/Contents/Resources/fundamentalrc', 'etc/fonts/fonts.conf');
    else if (kind === 'libreoffice' && entryPath === 'bin/soffice' && process.platform === 'linux')
        files.push('LibreOffice/program/soffice', 'LibreOffice/program/soffice.bin', 'etc/fonts/fonts.conf');
    else if (kind === 'libreoffice' &&
        entryPath === 'bin/soffice.exe' &&
        process.platform === 'win32')
        files.push('LibreOffice/program/soffice.com', 'LibreOffice/program/soffice.bin');
    else if (kind === 'poppler' && entryPath === 'bin/pdftoppm')
        files.push('bin/pdftoppm.real', 'etc/fonts/fonts.conf');
    else if (kind === 'poppler' && entryPath === 'bin/pdftoppm.exe' && process.platform === 'win32')
        files.push('runtime/pdftoppm.exe');
    const directories = [
        directory,
        path.dirname(path.join(directory, entryPath)),
        path.join(directory, 'lib'),
    ];
    return JSON.stringify([
        files.map(file => fileStamp(path.join(directory, file), directory)),
        directories.map(folder => {
            try {
                const stat = fs.statSync(folder);
                return [stat.ino, stat.mtimeMs, stat.ctimeMs];
            }
            catch {
                return null;
            }
        }),
    ]);
}
async function cachedVersion(kind, binary, stamp) {
    const key = `${detectionContext()}\n${kind}\n${binary}`;
    const cached = versionCache.get(key);
    if (cached?.stamp === stamp && cached.expiresAt > Date.now())
        return cached.result;
    const entry = { stamp, expiresAt: Infinity, result: (0, renderRuntimeHealth_1.probeRenderBinary)(kind, binary) };
    versionCache.set(key, entry);
    // 限制旧安装路径的缓存数量；正在探测的相同入口共享同一 Promise。
    if (versionCache.size > 128)
        versionCache.delete(versionCache.keys().next().value);
    try {
        const version = await entry.result;
        entry.expiresAt = Date.now() + VERSION_CACHE_TTL_MS;
        return version;
    }
    catch (error) {
        if (versionCache.get(key) === entry)
            versionCache.delete(key);
        throw error;
    }
}
function resolveRenderComponent(kind, signal, options = {}) {
    // 安装/修复不使用轻量结果；其取消信号也不能中断其他窗口共享的日常检测。
    if (signal || options.verifyContents)
        return scanRenderComponent(kind, signal, options.verifyContents);
    const key = `${detectionContext()}\n${kind}`;
    let request = componentRequests.get(key);
    if (!request) {
        const generation = detectionGeneration;
        request = scanRenderComponent(kind).then(result => generation === detectionGeneration ? result : resolveRenderComponent(kind));
        const current = request;
        componentRequests.set(key, current);
        void current
            .finally(() => {
            if (componentRequests.get(key) === current)
                componentRequests.delete(key);
        })
            .catch(() => { });
    }
    return request.then(result => ({ ...result }));
}
async function scanRenderComponent(kind, signal, verifyContents = false) {
    const relativeCandidates = kind === 'libreoffice'
        ? (0, renderRuntimeSoffice_1.getSofficeRelativeCandidates)(process.platform)
        : pdftoppmRelativeCandidates();
    const root = path.join(getUserRenderRuntimeDir(), kind);
    const client = (0, runtimeResourceIndex_1.getRuntimeResourceClient)();
    const resource = client
        .cached()
        .artifacts.find(item => item.kind === kind && item.platforms.includes(`${process.platform}-${process.arch}`));
    const candidates = [];
    const directories = fs.existsSync(root)
        ? fs
            .readdirSync(root, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
            .map(entry => path.join(root, entry.name))
            .sort()
            .reverse()
        : [];
    if (resource)
        directories.unshift((0, runtimeBundleInstaller_1.runtimeBundleDirectory)(root, resource));
    for (const directory of new Set(directories)) {
        signal?.throwIfAborted();
        try {
            const receipt = JSON.parse(fs.readFileSync(path.join(directory, '.resource-receipt.json'), 'utf8'));
            if (receipt.kind !== kind ||
                typeof receipt.entryPath !== 'string' ||
                !/^[a-f0-9]{64}$/.test(receipt.sha256))
                continue;
            if (resource &&
                directory === (0, runtimeBundleInstaller_1.runtimeBundleDirectory)(root, resource) &&
                (receipt.sha256 !== resource.sha256 ||
                    receipt.entryPath !== resource.native?.entryPath ||
                    receipt.contentSha256 !== resource.native?.contentSha256))
                continue;
            if (!/^[a-f0-9]{64}$/.test(receipt.contentSha256) ||
                (verifyContents &&
                    (await (0, nativeResourceContent_cjs_1.nativeTreeInfo)(directory, signal)).contentSha256 !== receipt.contentSha256))
                continue;
            const binary = path.resolve(directory, receipt.entryPath);
            if (!binary.startsWith(`${directory}${path.sep}`))
                continue;
            candidates.push({
                path: binary,
                source: 'managed',
                stamp: managedFileStamp(kind, directory, receipt.entryPath),
            });
        }
        catch {
            signal?.throwIfAborted();
            /* Unpublished/incomplete directories are never selected. */
        }
    }
    for (const directory of managedRoots())
        for (const relative of relativeCandidates)
            candidates.push({ path: path.join(directory, relative), source: 'managed' });
    const configured = process.env[kind === 'libreoffice' ? 'BOX_AGENT_SOFFICE' : 'BOX_AGENT_PDFTOPPM'];
    const system = kind === 'libreoffice'
        ? (0, renderRuntimeSoffice_1.getSystemSofficeCandidates)(process.platform)
        : [
            'pdftoppm',
            'pdftoppm.exe',
            '/usr/bin/pdftoppm',
            '/usr/local/bin/pdftoppm',
            '/opt/homebrew/bin/pdftoppm',
        ];
    for (const name of [configured, ...system].filter((item) => Boolean(item))) {
        for (const binary of path.isAbsolute(name)
            ? [name]
            : (process.env.PATH || '')
                .split(path.delimiter)
                .filter(Boolean)
                .map(dir => path.join(dir, name)))
            candidates.push({ path: binary, source: 'system' });
    }
    const seen = new Set();
    for (const candidate of candidates) {
        signal?.throwIfAborted();
        if (seen.has(candidate.path) || !executableExists(candidate.path))
            continue;
        seen.add(candidate.path);
        try {
            const version = verifyContents || signal
                ? await (0, renderRuntimeHealth_1.probeRenderBinary)(kind, candidate.path, signal)
                : await cachedVersion(kind, candidate.path, candidate.stamp ?? fileStamp(candidate.path));
            return { available: true, path: candidate.path, source: candidate.source, version };
        }
        catch {
            signal?.throwIfAborted();
            /* A broken earlier candidate must not hide a healthy later one. */
        }
    }
    return { available: false, path: null, source: null, version: null };
}
async function resolveRenderRuntimeEnv() {
    const [soffice, pdftoppm] = await Promise.all([
        resolveRenderComponent('libreoffice'),
        resolveRenderComponent('poppler'),
    ]);
    const managedBinary = [soffice, pdftoppm].find(item => item.source === 'managed' && item.path);
    return {
        runtimeRoot: managedBinary
            ? managedRoots().find(root => managedBinary.path.startsWith(`${root}${path.sep}`))
            : undefined,
        soffice: soffice.path ?? undefined,
        pdftoppm: pdftoppm.path ?? undefined,
        pathDirs: [
            ...new Set([soffice.path, pdftoppm.path]
                .filter((item) => Boolean(item))
                .map(item => path.dirname(item))),
        ],
    };
}
function ensureRenderRuntimeDir() {
    const dir = getUserRenderRuntimeDir();
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
/** Read an existing result without initiating executable or dependency probes. */
function getRenderRuntimeStatusSnapshot() {
    const key = detectionContext();
    if (statusSnapshot?.key === key)
        return Promise.resolve(structuredClone(statusSnapshot.status));
    // 安装结束或手动检测已在进行时可等待它的结果，但打开设置页不能创建新的检测任务。
    const pending = statusRequests.get(key);
    return pending ? pending.then(result => structuredClone(result)) : Promise.resolve(null);
}
function getRenderRuntimeStatus() {
    const key = detectionContext();
    let request = statusRequests.get(key);
    if (!request) {
        const generation = detectionGeneration;
        request = readRenderRuntimeStatus().then(result => {
            if (generation !== detectionGeneration)
                return getRenderRuntimeStatus();
            statusSnapshot = { key, status: result };
            return result;
        });
        const current = request;
        statusRequests.set(key, current);
        void current
            .finally(() => {
            if (statusRequests.get(key) === current)
                statusRequests.delete(key);
        })
            .catch(() => { });
    }
    return request.then(result => structuredClone(result));
}
async function readRenderRuntimeStatus() {
    const [soffice, pdftoppm, nodePdfRenderer] = await Promise.all([
        resolveRenderComponent('libreoffice'),
        resolveRenderComponent('poppler'),
        checkNodePdfRenderer(),
    ]);
    return {
        runtimeDir: getUserRenderRuntimeDir(),
        bundledRuntimeDir: getBundledRenderRuntimeDir(),
        soffice,
        pdftoppm,
        nodePdfRenderer,
        nativeRenderingReady: soffice.available && pdftoppm.available,
        installSupported: ['libreoffice', 'poppler'].every(kind => (0, runtimeResourceIndex_1.getRuntimeResourceClient)()
            .cached()
            .artifacts.some(item => item.kind === kind && item.platforms.includes(`${process.platform}-${process.arch}`))),
        fullRenderingReady: soffice.available && (pdftoppm.available || nodePdfRenderer.available),
        downloadUrls: {
            libreOffice: LIBREOFFICE_DOWNLOAD_URL,
            popplerInfo: POPPLER_INFO_URL,
        },
    };
}
//# sourceMappingURL=renderRuntimeManager.js.map