"use strict";
/**
 * runtimeProvisionController.ts —— 三件套 provision 的主进程侧控制器。
 *
 * 把纯逻辑的 runtimeProvisioner 接到 electron：解析落点、单例锁防并发、
 * 把进度事件广播给所有渲染窗口。IPC handler（main.ts）和 box-agent 启动闸调用它。
 *
 * Windows/macOS/Linux 都使用宿主 provision；其他平台保持系统基线。
 */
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
exports.getRuntimeProvisionState = getRuntimeProvisionState;
exports.isRuntimePreparationBlocked = isRuntimePreparationBlocked;
exports.detectRuntime = detectRuntime;
exports.areBinariesReady = areBinariesReady;
exports.isProvisioning = isProvisioning;
exports.provisionRuntime = provisionRuntime;
exports.requestRuntimeCapability = requestRuntimeCapability;
exports.cancelProvision = cancelProvision;
exports.openProvisionLog = openProvisionLog;
exports.openRuntimeDir = openRuntimeDir;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const managedNodeDependencies_1 = require("./managedNodeDependencies");
const managedNodeDependencyConfig_1 = require("./managedNodeDependencyConfig");
const managedPythonRuntime_1 = require("./managedPythonRuntime");
const runtimeDiagnostics_1 = require("./runtimeDiagnostics");
const runtimeLocation_1 = require("./runtimeLocation");
const runtimeProvisioner_1 = require("./runtimeProvisioner");
const PROGRESS_CHANNEL = 'runtime:progress';
let activeAbort = null;
let provisioning = false;
let activeProvision = null;
let preparationFailure = null;
let preparationGeneration = 0;
let readySnapshot = null;
let readySnapshotDir = null;
let componentSnapshot = [];
const progressSnapshot = new Map();
/** Display facts survive closing a renderer; readiness is still guarded separately. */
function getRuntimeProvisionState() {
    return {
        provisioning,
        blocked: isRuntimePreparationBlocked(),
        failed: preparationFailure !== null,
        error: preparationFailure ? (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(preparationFailure) : null,
        components: (componentSnapshot.length ? componentSnapshot : blockedStatuses()).map(component => ({ ...component, missing: component.missing?.slice() })),
        progress: [...progressSnapshot.values()].map(event => ({ ...event })),
    };
}
function recordProgress(event) {
    const component = event.phase === 'pip'
        ? 'python-packages'
        : event.phase === 'npm'
            ? 'node-packages'
            : 'component' in event
                ? event.component
                : undefined;
    if (!component)
        return;
    if (event.phase === 'error')
        return;
    const previous = componentSnapshot.find(status => status.id === component);
    const next = {
        ...previous,
        id: component,
        ready: event.phase === 'detect' ? event.ready : event.phase === 'component-done',
        missing: event.phase === 'detect'
            ? event.missing
            : event.phase === 'component-done'
                ? []
                : previous?.missing,
    };
    componentSnapshot = previous
        ? componentSnapshot.map(status => (status.id === component ? next : status))
        : [...componentSnapshot, next];
    if (event.phase === 'detect' || event.phase === 'component-done') {
        progressSnapshot.delete(component);
    }
    else {
        // The UI only needs the phase, not a retained pip/npm output line.
        progressSnapshot.set(component, event.phase === 'pip' || event.phase === 'npm' ? { ...event, line: '' } : event);
    }
}
/** Installation state takes precedence over files left by a partial installation. */
function isRuntimePreparationBlocked() {
    return (provisioning ||
        preparationFailure !== null ||
        fs.existsSync(path.join((0, runtimeLocation_1.getActiveStableRuntimeDir)(), runtimeProvisioner_1.PROVISION_INCOMPLETE_MARKER)));
}
function blockedStatuses() {
    const ids = [
        'python',
        'node',
        ...(process.platform === 'win32' ? ['git'] : []),
        'python-packages',
        'node-packages',
    ];
    return ids.map(id => ({ id, ready: false }));
}
function needsProvision() {
    return ['win32', 'darwin', 'linux'].includes(process.platform);
}
/** 专用排查日志：app.getPath('logs')/runtime-provision.log（与 box-agent.log 同目录）。 */
function provisionLogFile() {
    return path.join(electron_1.app.getPath('logs'), 'runtime-provision.log');
}
function provisionLog(line) {
    const stamped = `[${new Date().toISOString()}] ${line}`;
    try {
        const file = provisionLogFile();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, stamped + '\n', 'utf8');
    }
    catch {
        /* 日志写失败不应影响主流程 */
    }
    console.info('[runtime-provision]', line);
}
function broadcast(event) {
    recordProgress(event);
    for (const win of electron_1.BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
            win.webContents.send(PROGRESS_CHANNEL, event);
        }
    }
}
function cloneStatuses(statuses) {
    return statuses.map(status => ({ ...status, missing: status.missing?.slice() }));
}
function scanRuntime(refresh = false) {
    const dir = (0, runtimeLocation_1.getActiveStableRuntimeDir)();
    if (!refresh && readySnapshot && readySnapshotDir === dir)
        return cloneStatuses(readySnapshot);
    (0, managedPythonRuntime_1.refreshManagedPythonRuntimeSnapshot)(dir);
    (0, managedNodeDependencies_1.refreshManagedNodeRuntimeSnapshot)(dir);
    const statuses = needsProvision()
        ? (0, runtimeProvisioner_1.detectInstalledRuntime)(dir)
        : [
            { id: 'python', ready: true },
            { id: 'node', ready: true },
            { id: 'git', ready: true },
            { id: 'python-packages', ready: true, missing: [] },
            {
                id: 'node-packages',
                ready: Boolean((0, managedNodeDependencies_1.getBundledNodeRuntimeInfo)()),
                missing: [...managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES],
            },
        ];
    readySnapshot =
        statuses.length > 0 && statuses.every(status => status.ready) ? cloneStatuses(statuses) : null;
    readySnapshotDir = readySnapshot ? dir : null;
    componentSnapshot = cloneStatuses(statuses);
    provisionLog(`检测@${dir}：${statuses.map(status => `${status.id}=${status.ready ? 'ok' : '缺'}`).join(' ')}`);
    return statuses;
}
async function detectRuntime(options = {}) {
    if (isRuntimePreparationBlocked())
        return blockedStatuses();
    const generation = preparationGeneration;
    const statuses = await scanRuntime(options.refresh);
    if (generation !== preparationGeneration || isRuntimePreparationBlocked())
        return blockedStatuses();
    return cloneStatuses(statuses);
}
/** Installation receipts replace repeated executable probes on Agent startup. */
function areBinariesReady() {
    if (isRuntimePreparationBlocked())
        return false;
    if (!needsProvision())
        return true;
    return scanRuntime().every(component => component.ready);
}
function isProvisioning() {
    return provisioning;
}
/** 执行 provision（打包态始终写 ~/.box-agent，更新不丢）。单例锁防并发。 */
async function provisionRuntime(opts = {}) {
    // Automatic callers join the existing installer. Explicit repairs retain
    // their old conflict error rather than silently changing another request.
    if (activeProvision) {
        if (opts.force || (opts.components && !opts.missingOnly))
            throw new Error('运行时环境正在安装中，请勿重复触发');
        return activeProvision;
    }
    const pending = runProvisionRuntime(opts);
    activeProvision = pending;
    try {
        await pending;
    }
    finally {
        if (activeProvision === pending)
            activeProvision = null;
    }
}
async function runProvisionRuntime(opts) {
    if (!needsProvision())
        return;
    if (provisioning) {
        throw new Error('运行时环境正在安装中，请勿重复触发');
    }
    readySnapshot = null;
    readySnapshotDir = null;
    provisioning = true;
    preparationFailure = null;
    preparationGeneration++;
    progressSnapshot.clear();
    componentSnapshot = [];
    activeAbort = new AbortController();
    try {
        const target = (0, runtimeLocation_1.getProvisionTargetDir)();
        provisionLog(`provision 触发：target=${target} force=${!!opts.force} components=[${(opts.components ?? ['全部']).join(', ')}]（日志文件：${provisionLogFile()}）`);
        await (0, runtimeProvisioner_1.provisionAll)({
            runtimeDir: target,
            nodePackageRoot: electron_1.app.getPath('userData'),
            env: process.env,
            signal: activeAbort.signal,
            force: opts.force,
            components: opts.components,
            missingOnly: opts.missingOnly,
            sevenZipPath: (0, runtimeLocation_1.getSevenZipPath)(),
            onProgress: event => {
                if (event.phase !== 'all-done')
                    broadcast(event);
            },
            onLog: provisionLog,
        });
        if (activeAbort.signal.aborted)
            throw new Error('运行环境安装已取消，请重试');
        if (!opts.missingOnly && fs.existsSync(path.join(target, runtimeProvisioner_1.PROVISION_INCOMPLETE_MARKER))) {
            throw new Error('运行环境校验未通过，请重试安装');
        }
        const installed = scanRuntime(true);
        if (!opts.missingOnly && !installed.every(component => component.ready)) {
            throw new Error('运行环境安装凭证或文件不完整，请重试安装');
        }
        // node 渲染依赖（pptxgenjs/playwright 等）已由 provisionAll 的 node 分支随置备一起装
        // （传入 nodePackageRoot 即触发），无需再单独收尾补装。
    }
    catch (e) {
        preparationFailure = e?.message || '运行环境安装失败，请重试';
        provisionLog(`provision 异常退出：${e?.message ?? String(e)}`);
        throw e;
    }
    finally {
        provisioning = false;
        progressSnapshot.clear();
        activeAbort = null;
    }
    broadcast({ phase: 'all-done' });
}
/** Read only a bounded tail; installer state, not historical text, owns the lock. */
function runtimeLogTail() {
    let fd;
    try {
        fd = fs.openSync(provisionLogFile(), 'r');
        const size = fs.fstatSync(fd).size;
        const buffer = Buffer.alloc(Math.min(size, 8192));
        fs.readSync(fd, buffer, 0, buffer.length, Math.max(0, size - buffer.length));
        const lines = buffer.toString('utf8').split(/\r?\n/);
        if (size > buffer.length)
            lines.shift();
        return (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(lines.slice(-20).join('\n'));
    }
    catch {
        return '';
    }
    finally {
        if (fd !== undefined)
            fs.closeSync(fd);
    }
}
/** Fixed capabilities only; never accepts URLs, commands or arbitrary package names. */
async function requestRuntimeCapability(capability, action) {
    if (capability === 'git' && process.platform !== 'win32') {
        return {
            status: 'unavailable',
            capability,
            error: 'This host manages PortableGit only on Windows.',
            components: [],
            progress: [],
            logPath: provisionLogFile(),
            logTail: runtimeLogTail(),
        };
    }
    const required = capability === 'python'
        ? ['python', 'python-packages']
        : capability === 'node'
            ? ['node', 'node-packages']
            : process.platform === 'win32'
                ? ['git']
                : [];
    const ready = (statuses) => required.every(id => statuses.some(status => status.id === id && status.ready));
    const inspect = async () => {
        if (provisioning)
            return cloneStatuses(componentSnapshot);
        const generation = preparationGeneration;
        let statuses = scanRuntime(true);
        // A failed unrelated component withholds the global receipt. Probe only
        // the requested packages so usable Python is not gated on Node/Git.
        const packages = capability === 'python' ? 'python-packages' : 'node-packages';
        if (capability !== 'git' &&
            statuses.some(s => s.id === capability && s.ready) &&
            !statuses.some(s => s.id === packages && s.ready)) {
            const result = capability === 'python'
                ? await (0, runtimeProvisioner_1.detectPythonPackages)((0, runtimeLocation_1.getActiveStableRuntimeDir)())
                : await (0, runtimeProvisioner_1.detectNodePackages)((0, runtimeLocation_1.getActiveStableRuntimeDir)(), electron_1.app.getPath('userData'));
            statuses = statuses.map(s => (s.id === packages ? result : s));
        }
        return generation !== preparationGeneration || provisioning
            ? cloneStatuses(componentSnapshot)
            : statuses;
    };
    let statuses = await inspect();
    if (action === 'ensure' && !ready(statuses)) {
        try {
            // Share the renderer's installer; never race it with another download.
            let joinedFailure = false;
            if (activeProvision) {
                await activeProvision.catch(() => {
                    joinedFailure = true;
                });
                statuses = await inspect();
            }
            if (!joinedFailure && !ready(statuses))
                await provisionRuntime({ components: required, missingOnly: true });
        }
        catch {
            // Failure details are returned below, not lost as an unstructured RPC error.
        }
        statuses = await inspect();
    }
    if (ready(statuses)) {
        (0, managedPythonRuntime_1.refreshManagedPythonRuntimeSnapshot)();
        (0, managedNodeDependencies_1.refreshManagedNodeRuntimeSnapshot)();
    }
    return {
        status: ready(statuses)
            ? 'ready'
            : provisioning
                ? 'installing'
                : preparationFailure
                    ? 'failed'
                    : 'missing',
        capability,
        installerRunning: provisioning,
        components: cloneStatuses(statuses).map(component => ({
            ...component,
            ...(component.detail ? { detail: (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(component.detail) } : {}),
        })),
        progress: getRuntimeProvisionState().progress,
        error: preparationFailure ? (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(preparationFailure) : null,
        logPath: provisionLogFile(),
        logTail: runtimeLogTail(),
    };
}
/** 取消进行中的 provision（删临时、不污染正式目录由 provisioner 内部保证）。 */
function cancelProvision() {
    activeAbort?.abort();
}
/** 在资源管理器里定位 provision 日志（不存在则打开日志目录）。 */
async function openProvisionLog() {
    const file = provisionLogFile();
    if (fs.existsSync(file)) {
        electron_1.shell.showItemInFolder(file);
        return;
    }
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    await electron_1.shell.openPath(dir);
}
/** 打开三件套安装目录（手动安装入口：装不上时把对应文件夹拷进来即可）。 */
async function openRuntimeDir() {
    const dir = (0, runtimeLocation_1.getProvisionTargetDir)();
    fs.mkdirSync(dir, { recursive: true });
    await electron_1.shell.openPath(dir);
}
//# sourceMappingURL=runtimeProvisionController.js.map