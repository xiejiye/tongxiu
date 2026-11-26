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
exports.getBundledRuntimeDir = getBundledRuntimeDir;
exports.getAcpRuntimeDir = getAcpRuntimeDir;
exports.getSevenZipPath = getSevenZipPath;
exports.getRipgrepPath = getRipgrepPath;
exports.getProvisionedRuntimeDir = getProvisionedRuntimeDir;
exports.getProvisionTargetDir = getProvisionTargetDir;
exports.getActiveStableRuntimeDir = getActiveStableRuntimeDir;
exports.getThreePieceRuntimeDir = getThreePieceRuntimeDir;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
/**
 * box-agent 运行时的路径解析。
 *
 * 瘦身后运行时被拆成两块、落在不同位置：
 *
 *   1) acp（box-agent-acp.exe + manifest.json + VERSION + bin/_internal，含内置 skills）
 *      —— 这是我们自己的私有件，**随包发布**（electron-builder extraResources）。
 *      dev:  build-resources/box-agent-runtime
 *      打包: process.resourcesPath/box-agent-runtime
 *
 *   2) 三件套（python / node / git）—— 公共件，体积大、极少变，**不随包**，
 *      Windows 开发态与打包态均由启动准备流程下载到
 *      ~/.box-agent/box-agent-runtime，避免开发态误读 build-resources 里的历史
 *      fat runtime。macOS/Linux 继续保留原有路径选择和兼容回退。
 *
 * 本模块只统一 Windows 开发态路径，不改变其他平台和打包态的既有行为。
 */
const RUNTIME_DIR_NAME = 'box-agent-runtime';
/** 随包 runtime 根目录：dev=build-resources，打包=resourcesPath。 */
function getBundledRuntimeDir() {
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, RUNTIME_DIR_NAME)
        : path.join(electron_1.app.getAppPath(), 'build-resources', RUNTIME_DIR_NAME);
}
/** acp（随包）根目录：dev=build-resources，打包=resourcesPath。 */
function getAcpRuntimeDir() {
    return getBundledRuntimeDir();
}
/**
 * 随包的 7za.exe 路径（静默解压 PortableGit 的 7z 自解压器，避免 GUI 弹窗）。
 * dev=build-resources/7za，打包=resourcesPath/7za。不存在时调用方回退直跑 SFX。
 */
function getSevenZipPath() {
    const base = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, '7za')
        : path.join(electron_1.app.getAppPath(), 'build-resources', '7za');
    return path.join(base, '7za.exe');
}
/**
 * 随包的 ripgrep 路径。Unix 开发资源按平台/架构隔离，打包后统一放 resources/rg。
 */
function getRipgrepPath() {
    const windows = process.platform === 'win32';
    const base = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'rg')
        : windows
            ? path.join(electron_1.app.getAppPath(), 'build-resources', 'rg')
            : path.join(electron_1.app.getAppPath(), 'build-resources', 'rg-unix', `${process.platform}-${process.arch}`);
    return path.join(base, windows ? 'rg.exe' : 'rg');
}
/** 三件套 provision 落点（用户目录，更新不丢）：~/.box-agent/box-agent-runtime。 */
function getProvisionedRuntimeDir() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), RUNTIME_DIR_NAME);
}
/**
 * provision 写入目标 —— 必须与 getActiveStableRuntimeDir() 的检测目标同源，否则
 * 装到一处、检测看另一处会死循环。
 *   - Windows dev：~/.box-agent（与打包态一致，不修改仓库里的 ACP runtime）
 *   - 其他 dev：保留原有 manifest 路由
 *   - 打包：~/.box-agent（绝不写 resources：不可写 + 自动更新会冲掉）
 */
function getProvisionTargetDir() {
    if (!electron_1.app.isPackaged && process.platform === 'win32') {
        return getProvisionedRuntimeDir();
    }
    if (!electron_1.app.isPackaged) {
        if (bundledRuntimeUsesExternalStableRuntime()) {
            return getProvisionedRuntimeDir();
        }
        return path.join(electron_1.app.getAppPath(), 'build-resources', RUNTIME_DIR_NAME);
    }
    return getProvisionedRuntimeDir();
}
function hasProvisionedRuntimeSignal(runtimeDir) {
    return (fs.existsSync(path.join(runtimeDir, '.provision-incomplete')) ||
        fs.existsSync(path.join(runtimeDir, '.provision-complete')) ||
        fs.existsSync(path.join(runtimeDir, 'runtime', 'python')) ||
        fs.existsSync(path.join(runtimeDir, 'runtimes', 'node')));
}
function readRuntimeManifest(runtimeDir) {
    try {
        return JSON.parse(fs.readFileSync(path.join(runtimeDir, 'manifest.json'), 'utf8'));
    }
    catch {
        return null;
    }
}
function isExternalStableRuntimeManifest(manifest) {
    if (!manifest)
        return false;
    const bundled = Array.isArray(manifest.bundled_stable_runtimes)
        ? manifest.bundled_stable_runtimes
        : null;
    return manifest.external_python_sandbox === true || (bundled != null && bundled.length === 0);
}
function bundledRuntimeUsesExternalStableRuntime() {
    return isExternalStableRuntimeManifest(readRuntimeManifest(getBundledRuntimeDir()));
}
/**
 * 稳定运行时（python/node，Windows 另含 git）根目录。
 *   - Windows dev：固定使用 provision 用户目录
 *   - 其他 dev：保留 build-resources / external manifest 路由
 *   - 打包：保留 provision 优先、旧 fat runtime 回退逻辑
 */
function getActiveStableRuntimeDir() {
    if (!electron_1.app.isPackaged) {
        if (process.platform === 'win32' || bundledRuntimeUsesExternalStableRuntime()) {
            return getProvisionedRuntimeDir();
        }
        return getBundledRuntimeDir();
    }
    if (!['win32', 'darwin', 'linux'].includes(process.platform)) {
        return getBundledRuntimeDir();
    }
    const provisioned = getProvisionedRuntimeDir();
    // provision 标记或关键件存在 → 用已下载的；否则回退包内（fat 过渡期）。
    if (hasProvisionedRuntimeSignal(provisioned)) {
        return provisioned;
    }
    return getBundledRuntimeDir();
}
/**
 * @deprecated Use getActiveStableRuntimeDir() when resolving python/node/git.
 * Kept as a compatibility alias for older call sites and scripts.
 */
function getThreePieceRuntimeDir() {
    return getActiveStableRuntimeDir();
}
//# sourceMappingURL=runtimeLocation.js.map