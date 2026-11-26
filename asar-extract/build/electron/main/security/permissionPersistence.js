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
exports.isSameOrSubPath = isSameOrSubPath;
exports.deriveAllowedDirectoryFromPermissionPath = deriveAllowedDirectoryFromPermissionPath;
exports.normalizeAllowedDirectories = normalizeAllowedDirectories;
exports.mergeAllowedDirectories = mergeAllowedDirectories;
exports.resolveAllowedDirectoriesForSettings = resolveAllowedDirectoriesForSettings;
exports.buildWorkspacePermissionPatch = buildWorkspacePermissionPatch;
exports.normalizeFileAccessScopeChangePatch = normalizeFileAccessScopeChangePatch;
exports.areStringArraysEqual = areStringArraysEqual;
exports.buildPersistentPermissionGrantPatch = buildPersistentPermissionGrantPatch;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
function isSameResolvedPath(left, right) {
    const normalizedLeft = path.resolve(left);
    const normalizedRight = path.resolve(right);
    return process.platform === 'win32'
        ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
        : normalizedLeft === normalizedRight;
}
function normalizeAbsolutePath(value) {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    if (!trimmed || !path.isAbsolute(trimmed))
        return null;
    return path.resolve(trimmed);
}
function isFilesystemRoot(resolvedPath) {
    return path.parse(resolvedPath).root === resolvedPath;
}
function isSameOrSubPath(candidatePath, parentPath) {
    const candidate = path.resolve(candidatePath);
    const parent = path.resolve(parentPath);
    if (candidate === parent)
        return true;
    const relative = path.relative(parent, candidate);
    return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}
function deriveAllowedDirectoryFromPermissionPath(rawPath) {
    const resolvedPath = normalizeAbsolutePath(rawPath);
    if (!resolvedPath || isFilesystemRoot(resolvedPath))
        return null;
    try {
        const stats = fs.statSync(resolvedPath);
        const directory = stats.isDirectory() ? resolvedPath : path.dirname(resolvedPath);
        return isFilesystemRoot(directory) ? null : directory;
    }
    catch {
        const parentDirectory = path.dirname(resolvedPath);
        return isFilesystemRoot(parentDirectory) ? null : parentDirectory;
    }
}
function normalizeAllowedDirectories(directories) {
    const normalizedInput = Array.isArray(directories)
        ? directories
            .map(normalizeAbsolutePath)
            .filter((item) => !!item && !isFilesystemRoot(item))
        : [];
    return normalizedInput.reduce((acc, directory) => {
        if (acc.some(existing => isSameOrSubPath(directory, existing))) {
            return acc;
        }
        return [...acc.filter(existing => !isSameOrSubPath(existing, directory)), directory];
    }, []);
}
function mergeAllowedDirectories(existingDirectories, nextDirectory) {
    return normalizeAllowedDirectories([
        ...(Array.isArray(existingDirectories) ? existingDirectories : []),
        nextDirectory,
    ]);
}
function resolveAllowedDirectoriesForSettings(settings, userHomeDirectory, sessionWorkspaceRootDirectory) {
    const additionalDirectories = normalizeAllowedDirectories(settings.customAllowedDirectories);
    if (settings.fileAccessScope === 'user_home') {
        return normalizeAllowedDirectories([userHomeDirectory, ...additionalDirectories]);
    }
    if (settings.fileAccessScope === 'session_workspace' || settings.fileAccessScope === 'custom') {
        return normalizeAllowedDirectories([sessionWorkspaceRootDirectory, ...additionalDirectories]);
    }
    return additionalDirectories;
}
function buildWorkspacePermissionPatch(currentSettings, workspaceDir, options = {}) {
    const normalizedWorkspaceDir = normalizeAbsolutePath(workspaceDir);
    if (!normalizedWorkspaceDir || isFilesystemRoot(normalizedWorkspaceDir)) {
        return null;
    }
    const normalizedReplacedPath = normalizeAbsolutePath(options.replacesPath);
    const currentDirectories = Array.isArray(currentSettings.customAllowedDirectories)
        ? currentSettings.customAllowedDirectories
        : [];
    const retainedDirectories = normalizedReplacedPath
        ? currentDirectories.filter(directory => !isSameResolvedPath(directory, normalizedReplacedPath))
        : currentDirectories;
    return {
        fileAccessScope: currentSettings.fileAccessScope || 'session_workspace',
        customAllowedDirectories: mergeAllowedDirectories(retainedDirectories, normalizedWorkspaceDir),
        localAgentWorkspaceDir: normalizedWorkspaceDir,
    };
}
function normalizeFileAccessScopeChangePatch(currentSettings, incomingSettings) {
    const requestedScope = incomingSettings.fileAccessScope;
    if ((requestedScope !== 'session_workspace' &&
        requestedScope !== 'custom' &&
        requestedScope !== 'user_home') ||
        requestedScope === currentSettings.fileAccessScope) {
        return incomingSettings;
    }
    const customAllowedDirectories = requestedScope === 'custom'
        ? normalizeAllowedDirectories(incomingSettings.customAllowedDirectories)
        : [];
    const requestedWorkspaceDir = normalizeAbsolutePath(incomingSettings.localAgentWorkspaceDir);
    const localAgentWorkspaceDir = requestedScope === 'custom' &&
        requestedWorkspaceDir &&
        customAllowedDirectories.some(directory => isSameOrSubPath(requestedWorkspaceDir, directory))
        ? requestedWorkspaceDir
        : requestedScope === 'custom'
            ? customAllowedDirectories[0] || ''
            : '';
    return {
        ...incomingSettings,
        customAllowedDirectories,
        localAgentWorkspaceDir,
    };
}
function areStringArraysEqual(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right))
        return false;
    if (left.length !== right.length)
        return false;
    return left.every((value, index) => value === right[index]);
}
function buildPersistentPermissionGrantPatch(rawParams = {}, currentSettings) {
    if (rawParams.scope === 'memory' && rawParams.requested_scope === 'openclaw_import') {
        return {
            allowOpenClawMemoryImport: true,
        };
    }
    if (rawParams.scope !== 'filesystem' || rawParams.requested_scope !== 'user_home') {
        return null;
    }
    const directory = deriveAllowedDirectoryFromPermissionPath(rawParams.path);
    if (!directory) {
        return null;
    }
    return {
        customAllowedDirectories: mergeAllowedDirectories(currentSettings.customAllowedDirectories, directory),
    };
}
//# sourceMappingURL=permissionPersistence.js.map