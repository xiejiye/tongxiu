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
exports.getBundledPythonRuntimeInfo = getBundledPythonRuntimeInfo;
exports.augmentEnvWithManagedPythonRuntime = augmentEnvWithManagedPythonRuntime;
exports.refreshManagedPythonRuntimeSnapshot = refreshManagedPythonRuntimeSnapshot;
exports.getManagedPythonCandidates = getManagedPythonCandidates;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const runtimeLocation_1 = require("./runtimeLocation");
const runtimeProvisioner_1 = require("./runtimeProvisioner");
let bundledPythonSnapshot;
const executablePresenceSnapshot = new Map();
/**
 * 上报给 box-agent 的"宿主 python 运行时"。
 * 只返回 officev3 管理的 runtime/python，不把系统 Python 当成 sandbox runtime。
 */
function getBundledPythonRuntimeInfo(env = process.env) {
    const shellPath = resolveEffectiveShellPython(env);
    const sandboxPath = resolveEffectiveSandboxPython(env);
    if ((env.BOX_AGENT_SANDBOX_PYTHON || env.BOX_AGENT_BUNDLED_PYTHON) && !sandboxPath) {
        return null;
    }
    const pythonPath = sandboxPath || shellPath;
    if (!pythonPath || (!shellPath && !sandboxPath)) {
        return null;
    }
    return {
        path: pythonPath,
        ...(shellPath ? { shell_path: shellPath } : {}),
        ...(sandboxPath ? { sandbox_path: sandboxPath } : {}),
        ready: true,
        provider: 'host',
    };
}
function augmentEnvWithManagedPythonRuntime(env) {
    const pythonPath = resolveBundledPython();
    if (!pythonPath) {
        return env;
    }
    const pythonDir = path.dirname(pythonPath);
    const existingPath = env.PATH || '';
    const nextPath = Array.from(new Set([pythonDir, ...existingPath.split(path.delimiter).filter(Boolean)])).join(path.delimiter);
    return {
        ...env,
        ...(!env.BOX_AGENT_PYTHON ? { BOX_AGENT_PYTHON: pythonPath } : {}),
        ...(!env.BOX_AGENT_PYTHON3 ? { BOX_AGENT_PYTHON3: pythonPath } : {}),
        ...(!env.BOX_AGENT_SANDBOX_PYTHON ? { BOX_AGENT_SANDBOX_PYTHON: pythonPath } : {}),
        PIP_INDEX_URL: (0, runtimeProvisioner_1.resolvePipIndexUrl)(env),
        // Legacy alias for older Windows ACP runtimes. New Box-Agent prefers
        // BOX_AGENT_SANDBOX_PYTHON for execute_code.
        ...(!env.BOX_AGENT_BUNDLED_PYTHON ? { BOX_AGENT_BUNDLED_PYTHON: pythonPath } : {}),
        ...(nextPath ? { PATH: nextPath } : {}),
    };
}
function resolveBundledPython() {
    if (bundledPythonSnapshot !== undefined)
        return bundledPythonSnapshot;
    const runtimeDir = (0, runtimeLocation_1.getActiveStableRuntimeDir)();
    bundledPythonSnapshot = getManagedPythonCandidates(runtimeDir).find(executableExists) ?? null;
    return bundledPythonSnapshot;
}
function refreshManagedPythonRuntimeSnapshot(runtimeDir) {
    executablePresenceSnapshot.clear();
    const root = runtimeDir ?? (0, runtimeLocation_1.getActiveStableRuntimeDir)();
    bundledPythonSnapshot = getManagedPythonCandidates(root).find(executableExists) ?? null;
}
function resolveEffectiveShellPython(env) {
    const explicitShellPython = env.BOX_AGENT_PYTHON || env.BOX_AGENT_PYTHON3;
    if (explicitShellPython) {
        return executableExists(explicitShellPython) ? explicitShellPython : null;
    }
    return resolveBundledPython();
}
function resolveEffectiveSandboxPython(env) {
    const explicitSandboxPython = env.BOX_AGENT_SANDBOX_PYTHON || env.BOX_AGENT_BUNDLED_PYTHON;
    if (explicitSandboxPython) {
        return executableExists(explicitSandboxPython) ? explicitSandboxPython : null;
    }
    return resolveBundledPython();
}
function executableExists(candidate) {
    const cached = executablePresenceSnapshot.get(candidate);
    if (cached !== undefined)
        return cached;
    let exists = false;
    try {
        exists = fs.statSync(candidate).isFile();
        if (exists && process.platform !== 'win32')
            fs.accessSync(candidate, fs.constants.X_OK);
    }
    catch {
        exists = false;
    }
    executablePresenceSnapshot.set(candidate, exists);
    return exists;
}
function getManagedPythonCandidates(runtimeDir, runtimePlatform = process.platform) {
    const pythonRoot = path.join(runtimeDir, 'runtime', 'python');
    if (runtimePlatform === 'win32') {
        return [path.join(pythonRoot, 'python.exe')];
    }
    return [
        path.join(pythonRoot, 'bin', 'python3'),
        path.join(pythonRoot, 'bin', 'python'),
        path.join(pythonRoot, 'install', 'bin', 'python3'),
        path.join(pythonRoot, 'install', 'bin', 'python'),
    ];
}
//# sourceMappingURL=managedPythonRuntime.js.map