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
exports.MACOS_SHIPIT_BUNDLE_ID = exports.BOX_AGENT_SESSION_EXPORT_LIMIT = exports.shouldExportMacShipItDiagnosticFile = exports.shouldExportDiagnosticLogFile = void 0;
exports.getMacShipItDiagnosticsDir = getMacShipItDiagnosticsDir;
exports.copyRecentBoxAgentSessions = copyRecentBoxAgentSessions;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const diagnosticsLogSelection_1 = require("./diagnosticsLogSelection");
var diagnosticsLogSelection_2 = require("./diagnosticsLogSelection");
Object.defineProperty(exports, "shouldExportDiagnosticLogFile", { enumerable: true, get: function () { return diagnosticsLogSelection_2.shouldExportDiagnosticLogFile; } });
Object.defineProperty(exports, "shouldExportMacShipItDiagnosticFile", { enumerable: true, get: function () { return diagnosticsLogSelection_2.shouldExportMacShipItDiagnosticFile; } });
exports.BOX_AGENT_SESSION_EXPORT_LIMIT = 2;
exports.MACOS_SHIPIT_BUNDLE_ID = 'com.sensetime.desktop.raccoon';
function getMacShipItDiagnosticsDir(homePath) {
    return path.join(homePath, 'Library', 'Caches', `${exports.MACOS_SHIPIT_BUNDLE_ID}.ShipIt`);
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
async function copyRecentBoxAgentSessions(sourceDir, targetDir, limit = exports.BOX_AGENT_SESSION_EXPORT_LIMIT) {
    const result = {
        sourceDir,
        copied: [],
        failed: [],
    };
    if (!sourceDir || !fs.existsSync(sourceDir)) {
        return result;
    }
    let entries;
    try {
        entries = await fs.promises.readdir(sourceDir, { withFileTypes: true });
    }
    catch (error) {
        result.failed.push({ path: sourceDir, error: errorMessage(error) });
        return result;
    }
    const candidates = [];
    for (const entry of entries) {
        if (!entry.isFile() || !(0, diagnosticsLogSelection_1.isBoxAgentSessionFileName)(entry.name)) {
            continue;
        }
        const sourcePath = path.join(sourceDir, entry.name);
        try {
            const stat = await fs.promises.stat(sourcePath);
            candidates.push({
                name: entry.name,
                sourcePath,
                sizeBytes: stat.size,
                modifiedAt: stat.mtime,
            });
        }
        catch (error) {
            result.failed.push({ path: sourcePath, error: errorMessage(error) });
        }
    }
    for (const candidate of (0, diagnosticsLogSelection_1.selectRecentBoxAgentSessions)(candidates, limit)) {
        const targetPath = path.join(targetDir, candidate.name);
        try {
            await fs.promises.mkdir(targetDir, { recursive: true });
            await fs.promises.copyFile(candidate.sourcePath, targetPath);
            result.copied.push({
                sourcePath: candidate.sourcePath,
                exportedAs: candidate.name,
                sizeBytes: candidate.sizeBytes,
                modifiedAt: candidate.modifiedAt.toISOString(),
            });
        }
        catch (error) {
            result.failed.push({ path: candidate.sourcePath, error: errorMessage(error) });
        }
    }
    return result;
}
//# sourceMappingURL=diagnosticsLogExport.js.map