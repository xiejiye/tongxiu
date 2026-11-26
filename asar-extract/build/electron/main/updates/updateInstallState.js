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
exports.UPDATE_INSTALL_MARKER_STALE_MS = exports.UPDATE_INSTALL_PROMPT_CLAIM_FILENAME = exports.UPDATE_INSTALL_ATTEMPT_FILENAME = exports.UPDATE_INSTALL_MARKER_FILENAME = void 0;
exports.resolveStartupUpdateInstallAction = resolveStartupUpdateInstallAction;
exports.getUpdateInstallMarkerPath = getUpdateInstallMarkerPath;
exports.getUpdateInstallAttemptPath = getUpdateInstallAttemptPath;
exports.getUpdateInstallPromptClaimPath = getUpdateInstallPromptClaimPath;
exports.claimUpdateInstallPrompt = claimUpdateInstallPrompt;
exports.beginUpdateInstall = beginUpdateInstall;
exports.clearUpdateInstallMarker = clearUpdateInstallMarker;
exports.markUpdateInstallFailed = markUpdateInstallFailed;
exports.inspectStartupUpdateInstall = inspectStartupUpdateInstall;
exports.completeMatchingUpdateInstallAttempt = completeMatchingUpdateInstallAttempt;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
exports.UPDATE_INSTALL_MARKER_FILENAME = 'update-install-in-progress.json';
exports.UPDATE_INSTALL_ATTEMPT_FILENAME = 'update-install-attempt.json';
exports.UPDATE_INSTALL_PROMPT_CLAIM_FILENAME = 'update-install-prompt-claim.json';
exports.UPDATE_INSTALL_MARKER_STALE_MS = 10 * 60 * 1000;
function resolveStartupUpdateInstallAction(platform, state) {
    if (state?.state === 'active') {
        if (platform === 'win32')
            return 'block';
        // A manual launch can race ShipIt. Let the installer finish without keeping
        // another target-app process alive or consuming its completion marker.
        if (platform === 'darwin')
            return 'exit';
    }
    if (platform === 'darwin' &&
        state?.state === 'stale' &&
        state.record?.phase === 'installing' &&
        Number.isFinite(Date.parse(state.record.startedAt)))
        return 'report-failed';
    return 'continue';
}
function getUpdateInstallMarkerPath(userDataPath) {
    return path.join(userDataPath, exports.UPDATE_INSTALL_MARKER_FILENAME);
}
function getUpdateInstallAttemptPath(userDataPath) {
    return path.join(userDataPath, exports.UPDATE_INSTALL_ATTEMPT_FILENAME);
}
function getUpdateInstallPromptClaimPath(userDataPath) {
    return path.join(userDataPath, exports.UPDATE_INSTALL_PROMPT_CLAIM_FILENAME);
}
function clearUpdateInstallPromptClaim(userDataPath) {
    try {
        fs.unlinkSync(getUpdateInstallPromptClaimPath(userDataPath));
    }
    catch (error) {
        if (error?.code !== 'ENOENT')
            throw error;
    }
}
/**
 * Claims the one allowed "update in progress" dialog without taking Electron's
 * application-wide single-instance lock. Holding that lock here could prevent the
 * freshly installed target version from being auto-launched by NSIS.
 */
function claimUpdateInstallPrompt(options) {
    const claimPath = getUpdateInstallPromptClaimPath(options.userDataPath);
    const ownerPid = options.ownerPid ?? process.pid;
    const now = options.now ?? new Date();
    const token = `${ownerPid}-${now.getTime()}-${Math.random().toString(16).slice(2)}`;
    const record = {
        ownerPid,
        claimedAt: now.toISOString(),
        token,
    };
    fs.mkdirSync(path.dirname(claimPath), { recursive: true });
    const tryCreate = () => {
        try {
            const descriptor = fs.openSync(claimPath, 'wx');
            try {
                fs.writeFileSync(descriptor, `${JSON.stringify(record)}\n`, 'utf8');
            }
            finally {
                fs.closeSync(descriptor);
            }
            return true;
        }
        catch (error) {
            if (error?.code === 'EEXIST')
                return false;
            throw error;
        }
    };
    const acquired = tryCreate();
    const release = () => {
        if (!acquired)
            return;
        try {
            const current = JSON.parse(fs.readFileSync(claimPath, 'utf8'));
            if (current.token === token)
                fs.unlinkSync(claimPath);
        }
        catch (error) {
            if (error?.code !== 'ENOENT')
                throw error;
        }
    };
    return { acquired, claimPath, release };
}
function readRecord(filePath) {
    try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed.phase !== 'installing' &&
            parsed.phase !== 'completed' &&
            parsed.phase !== 'failed') {
            return null;
        }
        if (!parsed.sourceVersion || !parsed.targetVersion || !parsed.startedAt)
            return null;
        return parsed;
    }
    catch {
        return null;
    }
}
function writeRecord(filePath, record) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    // renameSync 在 Node 10+ 的 Windows 上会调用 ReplaceFile / MoveFileEx(REPLACE_EXISTING)，
    // 直接原子覆盖既有目标；这样启动侧的 inspectStartupUpdateInstall 就不会踩到
    // 「文件短暂不存在」的空窗（rmSync + renameSync 曾经的问题）。
    try {
        fs.renameSync(temporaryPath, filePath);
    }
    catch (error) {
        // 极少数场景下（例如目标被杀软临时锁住），rename 仍可能失败。此时
        // 回退到删除后重命名的两步写法，宁可短暂窗口也不要丢掉本次记录。
        if (error?.code === 'EPERM' || error?.code === 'EACCES' || error?.code === 'EEXIST') {
            fs.rmSync(filePath, { force: true });
            fs.renameSync(temporaryPath, filePath);
            return;
        }
        // 未知错误：清掉 tmp 文件避免残留，再原样抛出。
        fs.rmSync(temporaryPath, { force: true });
        throw error;
    }
}
function beginUpdateInstall(options) {
    const now = options.now ?? new Date();
    const record = {
        phase: 'installing',
        sourceVersion: options.sourceVersion,
        targetVersion: options.targetVersion,
        ownerPid: options.ownerPid ?? process.pid,
        executablePath: options.executablePath,
        startedAt: now.toISOString(),
        updatedAt: now.toISOString(),
    };
    const markerPath = getUpdateInstallMarkerPath(options.userDataPath);
    const attemptPath = getUpdateInstallAttemptPath(options.userDataPath);
    // A crashed prompt process may leave a claim behind. Reset it only when the
    // owning application starts a new install attempt; never race-reclaim it while
    // the same installer is active.
    clearUpdateInstallPromptClaim(options.userDataPath);
    writeRecord(markerPath, record);
    writeRecord(attemptPath, record);
    return { markerPath, attemptPath, record };
}
function clearUpdateInstallMarker(userDataPath) {
    try {
        fs.unlinkSync(getUpdateInstallMarkerPath(userDataPath));
    }
    catch (error) {
        if (error?.code !== 'ENOENT')
            throw error;
    }
}
function markUpdateInstallFailed(userDataPath, failure, now = new Date()) {
    clearUpdateInstallMarker(userDataPath);
    clearUpdateInstallPromptClaim(userDataPath);
    const attemptPath = getUpdateInstallAttemptPath(userDataPath);
    const current = readRecord(attemptPath);
    if (!current)
        return null;
    const failed = {
        ...current,
        phase: 'failed',
        updatedAt: now.toISOString(),
        failure: failure instanceof Error ? failure.message : String(failure),
    };
    writeRecord(attemptPath, failed);
    return failed;
}
function inspectStartupUpdateInstall(options) {
    const markerPath = getUpdateInstallMarkerPath(options.userDataPath);
    if (!fs.existsSync(markerPath))
        return { state: 'none', markerPath, record: null };
    const record = readRecord(markerPath);
    if (!record) {
        clearUpdateInstallMarker(options.userDataPath);
        return { state: 'stale', markerPath, record: null };
    }
    if (record.targetVersion === options.currentVersion) {
        clearUpdateInstallMarker(options.userDataPath);
        return { state: 'completed', markerPath, record };
    }
    const now = options.now ?? new Date();
    const startedAt = Date.parse(record.startedAt);
    const staleAfterMs = options.staleAfterMs ?? exports.UPDATE_INSTALL_MARKER_STALE_MS;
    if (!Number.isFinite(startedAt) || now.getTime() - startedAt >= staleAfterMs) {
        clearUpdateInstallMarker(options.userDataPath);
        return { state: 'stale', markerPath, record };
    }
    return { state: 'active', markerPath, record };
}
function completeMatchingUpdateInstallAttempt(options) {
    const attemptPath = getUpdateInstallAttemptPath(options.userDataPath);
    const current = readRecord(attemptPath);
    if (!current ||
        current.targetVersion !== options.currentVersion ||
        current.phase === 'completed') {
        return null;
    }
    const now = options.now ?? new Date();
    const completed = {
        ...current,
        phase: 'completed',
        updatedAt: now.toISOString(),
        completedAt: now.toISOString(),
    };
    writeRecord(attemptPath, completed);
    clearUpdateInstallMarker(options.userDataPath);
    clearUpdateInstallPromptClaim(options.userDataPath);
    return completed;
}
//# sourceMappingURL=updateInstallState.js.map