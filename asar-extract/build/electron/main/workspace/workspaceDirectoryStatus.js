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
exports.checkWorkspaceDirectoryStatus = checkWorkspaceDirectoryStatus;
exports.checkWorkspaceDirectories = checkWorkspaceDirectories;
exports.findNearestExistingDirectory = findNearestExistingDirectory;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
function statusFromError(error) {
    const code = error.code;
    if (code === 'ENOENT')
        return 'missing';
    if (code === 'ENOTDIR')
        return 'not_directory';
    return 'inaccessible';
}
function checkWorkspaceDirectoryStatus(directoryPath) {
    try {
        if (!fs.statSync(directoryPath).isDirectory())
            return 'not_directory';
        fs.accessSync(directoryPath, fs.constants.R_OK | fs.constants.W_OK);
        return 'available';
    }
    catch (error) {
        return statusFromError(error);
    }
}
async function checkWorkspaceDirectoryStatusAsync(directoryPath) {
    try {
        if (!(await fs.promises.stat(directoryPath)).isDirectory())
            return 'not_directory';
        await fs.promises.access(directoryPath, fs.constants.R_OK | fs.constants.W_OK);
        return 'available';
    }
    catch (error) {
        return statusFromError(error);
    }
}
async function checkWorkspaceDirectories(rawPaths) {
    if (!Array.isArray(rawPaths))
        return [];
    const paths = Array.from(new Set(rawPaths
        .filter((item) => typeof item === 'string')
        .map(item => item.trim())
        .filter(item => Boolean(item) && path.isAbsolute(item)))).slice(0, 20);
    return Promise.all(paths.map(async (directoryPath) => ({
        path: directoryPath,
        status: await checkWorkspaceDirectoryStatusAsync(directoryPath),
    })));
}
function findNearestExistingDirectory(candidatePath) {
    if (!candidatePath || !path.isAbsolute(candidatePath))
        return null;
    let currentPath = path.resolve(candidatePath);
    while (true) {
        try {
            const stats = fs.statSync(currentPath);
            if (stats.isDirectory())
                return currentPath;
        }
        catch {
            // Continue with the parent directory.
        }
        const parentPath = path.dirname(currentPath);
        if (parentPath === currentPath)
            return null;
        currentPath = parentPath;
    }
}
//# sourceMappingURL=workspaceDirectoryStatus.js.map