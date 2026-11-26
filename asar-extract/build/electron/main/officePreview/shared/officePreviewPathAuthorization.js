"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveAuthorizedOfficePreviewPath = resolveAuthorizedOfficePreviewPath;
const promises_1 = __importDefault(require("fs/promises"));
const libreOfficeRunner_1 = require("./libreOfficeRunner");
async function resolveAuthorizedOfficePreviewPath(params) {
    for (const authorizedDirectory of params.authorizedDirectories) {
        try {
            const [realAuthorizedDirectory, realWorkspaceDir, realRootDir, realTargetPath] = await Promise.all([
                promises_1.default.realpath(authorizedDirectory),
                promises_1.default.realpath(params.workspaceDir),
                promises_1.default.realpath(params.rootDir),
                promises_1.default.realpath(params.targetPath),
            ]);
            if (!(0, libreOfficeRunner_1.isPathInsideOrEqual)(realAuthorizedDirectory, realWorkspaceDir) ||
                !(0, libreOfficeRunner_1.isPathInsideOrEqual)(realWorkspaceDir, realRootDir) ||
                !(0, libreOfficeRunner_1.isPathInsideOrEqual)(realRootDir, realTargetPath)) {
                continue;
            }
            return {
                workspaceDir: realWorkspaceDir,
                rootDir: realRootDir,
                targetPath: realTargetPath,
            };
        }
        catch { }
    }
    throw new Error('workspace is outside authorized directories');
}
//# sourceMappingURL=officePreviewPathAuthorization.js.map