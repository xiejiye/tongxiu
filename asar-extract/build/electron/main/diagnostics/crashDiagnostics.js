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
exports.CRASH_DUMP_EXPORT_TOTAL_BYTES = exports.CRASH_DUMP_EXPORT_FILE_BYTES = exports.CRASH_DUMP_EXPORT_FILE_LIMIT = exports.ELECTRON_PROCESS_DIAGNOSTIC_FILE_LIMIT = exports.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX = exports.describeProcessExitCode = void 0;
exports.initializeLocalCrashReporter = initializeLocalCrashReporter;
exports.writeElectronProcessDiagnostic = writeElectronProcessDiagnostic;
exports.pruneElectronProcessDiagnostics = pruneElectronProcessDiagnostics;
exports.copyRecentCrashDumps = copyRecentCrashDumps;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const crashDiagnosticFormat_1 = require("./crashDiagnosticFormat");
var crashDiagnosticFormat_2 = require("./crashDiagnosticFormat");
Object.defineProperty(exports, "describeProcessExitCode", { enumerable: true, get: function () { return crashDiagnosticFormat_2.describeProcessExitCode; } });
Object.defineProperty(exports, "ELECTRON_PROCESS_DIAGNOSTIC_PREFIX", { enumerable: true, get: function () { return crashDiagnosticFormat_2.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX; } });
exports.ELECTRON_PROCESS_DIAGNOSTIC_FILE_LIMIT = 30;
exports.CRASH_DUMP_EXPORT_FILE_LIMIT = 5;
exports.CRASH_DUMP_EXPORT_FILE_BYTES = 128 * 1024 * 1024;
exports.CRASH_DUMP_EXPORT_TOTAL_BYTES = 256 * 1024 * 1024;
let diagnosticSequence = 0;
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function initializeLocalCrashReporter(params) {
    try {
        params.crashReporter.start({
            productName: params.app.getName(),
            uploadToServer: false,
            globalExtra: {
                app_version: params.app.getVersion(),
                electron_version: params.electronVersion,
                node_version: params.nodeVersion,
                platform: params.platform,
                arch: params.arch,
            },
        });
        const crashDumpsDir = params.app.getPath('crashDumps');
        const state = {
            started: true,
            crashDumpsDir,
            error: null,
        };
        params.logger.info('[crash-reporter] initialized', {
            uploadToServer: false,
            crashDumpsDir,
        });
        return state;
    }
    catch (error) {
        const state = {
            started: false,
            crashDumpsDir: null,
            error: errorMessage(error),
        };
        params.logger.warn('[crash-reporter] initialization failed', state);
        return state;
    }
}
function writeElectronProcessDiagnostic(logsDir, eventName, payload) {
    try {
        fs.mkdirSync(logsDir, { recursive: true });
        diagnosticSequence += 1;
        const timestamp = new Date().toISOString();
        const fileName = (0, crashDiagnosticFormat_1.buildElectronProcessDiagnosticFileName)(eventName, timestamp, diagnosticSequence);
        const filePath = path.join(logsDir, fileName);
        fs.writeFileSync(filePath, (0, crashDiagnosticFormat_1.serializeElectronProcessDiagnostic)(eventName, timestamp, payload), 'utf8');
        pruneElectronProcessDiagnostics(logsDir);
        return filePath;
    }
    catch {
        return null;
    }
}
function pruneElectronProcessDiagnostics(logsDir, keepCount = exports.ELECTRON_PROCESS_DIAGNOSTIC_FILE_LIMIT) {
    try {
        const candidates = fs
            .readdirSync(logsDir, { withFileTypes: true })
            .filter(entry => entry.isFile() && entry.name.startsWith(crashDiagnosticFormat_1.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX))
            .map(entry => {
            const filePath = path.join(logsDir, entry.name);
            return {
                filePath,
                modifiedMs: fs.statSync(filePath).mtimeMs,
            };
        })
            .sort((left, right) => right.modifiedMs - left.modifiedMs);
        for (const candidate of candidates.slice(Math.max(0, keepCount))) {
            try {
                fs.unlinkSync(candidate.filePath);
            }
            catch {
                // A locked diagnostic can be retried during the next prune.
            }
        }
    }
    catch {
        // Diagnostics must never block the Electron lifecycle.
    }
}
async function findCrashDumpCandidates(sourceDir) {
    const candidates = [];
    const failed = [];
    const pendingDirectories = [sourceDir];
    while (pendingDirectories.length > 0) {
        const currentDir = pendingDirectories.pop();
        let entries;
        try {
            entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
        }
        catch (error) {
            failed.push({ path: currentDir, error: errorMessage(error) });
            continue;
        }
        for (const entry of entries) {
            const entryPath = path.join(currentDir, entry.name);
            if (entry.isDirectory()) {
                pendingDirectories.push(entryPath);
                continue;
            }
            if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.dmp') {
                continue;
            }
            try {
                const stat = await fs.promises.stat(entryPath);
                const relativePath = path.relative(sourceDir, entryPath);
                if (!relativePath ||
                    relativePath === '..' ||
                    relativePath.startsWith(`..${path.sep}`) ||
                    path.isAbsolute(relativePath)) {
                    failed.push({ path: entryPath, error: 'Crash dump resolved outside source directory' });
                    continue;
                }
                candidates.push({
                    sourcePath: entryPath,
                    relativePath,
                    sizeBytes: stat.size,
                    modifiedAt: stat.mtime,
                });
            }
            catch (error) {
                failed.push({ path: entryPath, error: errorMessage(error) });
            }
        }
    }
    candidates.sort((left, right) => right.modifiedAt.getTime() - left.modifiedAt.getTime());
    return { candidates, failed };
}
async function copyRecentCrashDumps(sourceDir, targetDir, options = {}) {
    const result = {
        sourceDir,
        copied: [],
        failed: [],
        totalBytes: 0,
    };
    if (!sourceDir || !fs.existsSync(sourceDir)) {
        return result;
    }
    const maxFiles = Math.max(0, options.maxFiles ?? exports.CRASH_DUMP_EXPORT_FILE_LIMIT);
    const maxFileBytes = Math.max(0, options.maxFileBytes ?? exports.CRASH_DUMP_EXPORT_FILE_BYTES);
    const maxTotalBytes = Math.max(0, options.maxTotalBytes ?? exports.CRASH_DUMP_EXPORT_TOTAL_BYTES);
    const discovered = await findCrashDumpCandidates(sourceDir);
    result.failed.push(...discovered.failed);
    for (const candidate of discovered.candidates) {
        if (result.copied.length >= maxFiles) {
            break;
        }
        if (candidate.sizeBytes > maxFileBytes) {
            result.failed.push({
                path: candidate.sourcePath,
                error: `Crash dump exceeds per-file export limit (${maxFileBytes} bytes)`,
            });
            continue;
        }
        if (result.totalBytes + candidate.sizeBytes > maxTotalBytes) {
            result.failed.push({
                path: candidate.sourcePath,
                error: `Crash dump exceeds total export limit (${maxTotalBytes} bytes)`,
            });
            continue;
        }
        const targetPath = path.join(targetDir, candidate.relativePath);
        try {
            await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
            await fs.promises.copyFile(candidate.sourcePath, targetPath);
            result.copied.push({
                sourcePath: candidate.sourcePath,
                exportedAs: candidate.relativePath.split(path.sep).join('/'),
                sizeBytes: candidate.sizeBytes,
                modifiedAt: candidate.modifiedAt.toISOString(),
            });
            result.totalBytes += candidate.sizeBytes;
        }
        catch (error) {
            result.failed.push({
                path: candidate.sourcePath,
                error: errorMessage(error),
            });
        }
    }
    return result;
}
//# sourceMappingURL=crashDiagnostics.js.map