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
exports.getBundledNodeRuntimeInfo = getBundledNodeRuntimeInfo;
exports.getManagedNodeModulesDir = getManagedNodeModulesDir;
exports.installedNodeModulesPaths = installedNodeModulesPaths;
exports.activateNodeBundle = activateNodeBundle;
exports.getManagedNodeBinDir = getManagedNodeBinDir;
exports.getBundledRenderNodeModulesDir = getBundledRenderNodeModulesDir;
exports.getBundledPlaywrightModulePath = getBundledPlaywrightModulePath;
exports.buildManagedNodePath = buildManagedNodePath;
exports.augmentEnvWithManagedNodeDependencies = augmentEnvWithManagedNodeDependencies;
exports.refreshManagedNodeRuntimeSnapshot = refreshManagedNodeRuntimeSnapshot;
exports.findManagedNodeTools = findManagedNodeTools;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const runtimeLocation_1 = require("./runtimeLocation");
const electronBrowserRuntime_1 = require("../browser/electronBrowserRuntime");
let bundledNodeToolsSnapshot;
/**
 * 上报给 box-agent 的"宿主 node 运行时"。box-agent 据此判定 node 可用、放行
 * `$BOX_AGENT_NODE`/`$BOX_AGENT_NPM`/`$BOX_AGENT_NPX`；不报则它认为无 node、
 * 在系统提示里禁用裸 `node`/`npm`/`npx`（skill/模型会拒绝执行）。任一工具不可用时返回 null。
 * Node/npm/npx 只来自 officev3 托管的基础组件，外部环境变量不作为可信来源。
 */
function getBundledNodeRuntimeInfo(_env = process.env) {
    const runtime = resolveBundledNodeTools();
    if (!runtime) {
        return null;
    }
    return {
        path: runtime.node,
        npm: runtime.npm,
        npx: runtime.npx,
        node_modules: getManagedNodeModulesDir(),
        ready: true,
        provider: 'host',
    };
}
function getManagedNodeModulesDir() {
    return (installedNodeModulesPaths(electron_1.app.getPath('userData'))[0] ||
        path.join(electron_1.app.getPath('userData'), 'node_modules'));
}
/** Existing packages remain first; downloaded bundles supplement missing modules. */
function installedNodeModulesPaths(installRoot) {
    const candidates = [path.join(installRoot, 'node_modules')];
    const bundles = path.join(installRoot, 'node-packages');
    try {
        for (const entry of fs
            .readdirSync(bundles, { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name))) {
            // Staging/backup directories must never become active after an interrupted install.
            if (entry.isDirectory() && !entry.name.startsWith('.')) {
                candidates.push(path.join(bundles, entry.name, 'node_modules'));
            }
        }
        const active = fs.readFileSync(path.join(bundles, '.active-bundle'), 'utf8').trim();
        if (active && !active.startsWith('.') && path.basename(active) === active) {
            candidates.unshift(path.join(bundles, active, 'node_modules'));
        }
    }
    catch {
        // Missing/inaccessible bundles must not hide the existing legacy installation.
    }
    return [...new Set(candidates)].filter(candidate => {
        try {
            return fs.statSync(candidate).isDirectory();
        }
        catch {
            return false;
        }
    });
}
function activateNodeBundle(installRoot, directory) {
    const marker = path.join(installRoot, 'node-packages', '.active-bundle');
    fs.writeFileSync(`${marker}.tmp`, path.basename(directory));
    fs.renameSync(`${marker}.tmp`, marker);
}
function getManagedNodeBinDir() {
    return path.join(getManagedNodeModulesDir(), '.bin');
}
/**
 * 内置渲染依赖目录（随包发布，只读）。pdfjs-dist / @napi-rs/canvas / pptxgenjs 等由
 * scripts/install-render-node-deps-bundle.js 预装，经 extraResources 落到
 * resources/render-node-deps/node_modules，免去运行时 npm 下载即可渲染 PPT。
 * Playwright SDK 复用 browser-tools bundle，不重复运行时安装。目录不存在时返回 null。
 */
function getBundledRenderNodeModulesDir() {
    const sub = path.join('render-node-deps', 'node_modules');
    const candidate = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, sub)
        : path.join(electron_1.app.getAppPath(), 'build-resources', sub);
    return fs.existsSync(candidate) ? candidate : null;
}
/** External main-process dependencies, including ExcelJS, are also usable by managed Node. */
function getBundledMainNodeModulesDir() {
    const candidate = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'node_modules')
        : path.join(electron_1.app.getAppPath(), 'build-resources', 'electron-main-node-deps', 'node_modules');
    return fs.existsSync(candidate) ? candidate : null;
}
/** Host-owned Playwright SDK; its browser revision matches the browser-tools bundle. */
function getBundledPlaywrightModulePath() {
    const root = electron_1.app.isPackaged
        ? process.resourcesPath
        : path.join(electron_1.app.getAppPath(), 'build-resources');
    return path.join(root, 'browser-tools', 'node_modules', 'playwright', 'index.js');
}
/** Browser SDK precedes legacy writable copies. */
function nodeModulesResolvePaths() {
    return [
        ...new Set([
            path.dirname(path.dirname(getBundledPlaywrightModulePath())),
            getManagedNodeModulesDir(),
            ...installedNodeModulesPaths(electron_1.app.getPath('userData')),
            getBundledRenderNodeModulesDir(),
            getBundledMainNodeModulesDir(),
        ].filter((entry) => Boolean(entry))),
    ];
}
function buildManagedNodePath(existing) {
    return [...nodeModulesResolvePaths(), existing].filter(Boolean).join(path.delimiter);
}
function augmentEnvWithManagedNodeDependencies(env) {
    const runtime = resolveBundledNodeTools();
    if (!runtime) {
        return env;
    }
    const { BOX_AGENT_NODE: _existingNode, BOX_AGENT_NPM: _existingNpm, BOX_AGENT_NPX: _existingNpx, ...envWithoutNodeTools } = env;
    const nodeBinDir = getManagedNodeBinDir();
    const pathEntries = (env.PATH || '').split(path.delimiter).filter(Boolean);
    const prependedPathEntries = [
        fs.existsSync(nodeBinDir) ? nodeBinDir : null,
        path.dirname(runtime.node),
    ].filter((entry) => Boolean(entry));
    const nextPath = Array.from(new Set([...prependedPathEntries, ...pathEntries])).join(path.delimiter);
    return {
        ...envWithoutNodeTools,
        BOX_AGENT_NODE: runtime.node,
        BOX_AGENT_PLAYWRIGHT_MODULE_PATH: getBundledPlaywrightModulePath(),
        ...(0, electronBrowserRuntime_1.getElectronBrowserRuntimeEnv)(),
        ...(runtime.npm ? { BOX_AGENT_NPM: runtime.npm } : {}),
        ...(runtime.npx ? { BOX_AGENT_NPX: runtime.npx } : {}),
        NODE_PATH: buildManagedNodePath(env.NODE_PATH),
        ...(nextPath ? { PATH: nextPath } : {}),
    };
}
function resolveBundledNodeTools() {
    if (bundledNodeToolsSnapshot === undefined)
        refreshManagedNodeRuntimeSnapshot();
    return bundledNodeToolsSnapshot ?? null;
}
function refreshManagedNodeRuntimeSnapshot(runtimeDir = getBoxAgentRuntimeRoot()) {
    bundledNodeToolsSnapshot = findManagedNodeTools(runtimeDir);
}
function findManagedNodeTools(runtimeDir, platform = process.platform, arch) {
    const versionsRoot = path.join(runtimeDir, 'runtimes', 'node', 'versions');
    if (!fs.existsSync(versionsRoot)) {
        return null;
    }
    for (const versionDir of fs.readdirSync(versionsRoot).sort().reverse()) {
        if (arch && !versionDir.endsWith(`-${platform === 'win32' ? 'win' : platform}-${arch}`)) {
            continue;
        }
        const versionRoot = path.join(versionsRoot, versionDir);
        const exists = (candidate) => executableExists(candidate, platform);
        const node = bundledNodeToolCandidates(versionRoot, 'node', platform).find(exists);
        if (!node) {
            continue;
        }
        const npm = bundledNodeToolCandidates(versionRoot, 'npm', platform).find(exists);
        const npx = bundledNodeToolCandidates(versionRoot, 'npx', platform).find(exists);
        if (!npm || !npx) {
            continue;
        }
        return { node, npm, npx };
    }
    return null;
}
function getBoxAgentRuntimeRoot() {
    // node 属于"三件套"，瘦身后落 ~/.box-agent（provision），过渡期回退包内。
    return (0, runtimeLocation_1.getActiveStableRuntimeDir)();
}
function nodeToolExecutableName(toolName, platform = process.platform) {
    if (platform !== 'win32') {
        return toolName;
    }
    if (toolName === 'node') {
        return 'node.exe';
    }
    return `${toolName}.cmd`;
}
function bundledNodeToolCandidates(versionRoot, toolName, platform = process.platform) {
    const executable = nodeToolExecutableName(toolName, platform);
    if (platform === 'win32') {
        return [path.join(versionRoot, executable), path.join(versionRoot, 'bin', executable)];
    }
    return [path.join(versionRoot, 'bin', executable)];
}
function executableExists(candidate, platform = process.platform) {
    try {
        if (!fs.statSync(candidate).isFile())
            return false;
        if (platform !== 'win32')
            fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=managedNodeDependencies.js.map