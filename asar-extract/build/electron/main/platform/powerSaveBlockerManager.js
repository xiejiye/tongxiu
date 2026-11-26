"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = void 0;
exports.acquirePowerSaveBlocker = acquirePowerSaveBlocker;
exports.releasePowerSaveBlocker = releasePowerSaveBlocker;
exports.releasePowerSaveBlockersByPrefix = releasePowerSaveBlockersByPrefix;
exports.getPowerSaveBlockerStatus = getPowerSaveBlockerStatus;
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
let blockerId = null;
const activeReasons = new Set();
let blockerAdapter = electron_1.powerSaveBlocker;
function isBlockerRunning() {
    if (blockerId === null) {
        return false;
    }
    try {
        return blockerAdapter.isStarted(blockerId);
    }
    catch (error) {
        electron_log_1.default.warn('[power-save] failed to check prevent app suspension blocker', {
            blockerId,
            error: error instanceof Error ? error.message : String(error),
        });
        return false;
    }
}
function ensureStarted() {
    if (isBlockerRunning()) {
        return;
    }
    try {
        blockerId = blockerAdapter.start('prevent-app-suspension');
        electron_log_1.default.info('[power-save] prevent app suspension started', {
            blockerId,
            activeCount: activeReasons.size,
        });
    }
    catch (error) {
        blockerId = null;
        electron_log_1.default.warn('[power-save] failed to start prevent app suspension blocker', {
            activeCount: activeReasons.size,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
function stopIfIdle() {
    if (activeReasons.size > 0 || blockerId === null) {
        return;
    }
    const id = blockerId;
    blockerId = null;
    try {
        if (blockerAdapter.isStarted(id)) {
            blockerAdapter.stop(id);
        }
        electron_log_1.default.info('[power-save] prevent app suspension stopped', { blockerId: id });
    }
    catch (error) {
        electron_log_1.default.warn('[power-save] failed to stop prevent app suspension blocker', {
            blockerId: id,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
function acquirePowerSaveBlocker(reason) {
    const normalizedReason = reason.trim() || 'unknown';
    activeReasons.add(normalizedReason);
    ensureStarted();
    let released = false;
    return () => {
        if (released) {
            return;
        }
        released = true;
        activeReasons.delete(normalizedReason);
        stopIfIdle();
    };
}
function releasePowerSaveBlocker(reason) {
    const normalizedReason = reason.trim() || 'unknown';
    activeReasons.delete(normalizedReason);
    stopIfIdle();
}
function releasePowerSaveBlockersByPrefix(prefix) {
    for (const reason of activeReasons) {
        if (reason.startsWith(prefix)) {
            activeReasons.delete(reason);
        }
    }
    stopIfIdle();
}
function getPowerSaveBlockerStatus() {
    return {
        active: isBlockerRunning(),
        blockerId,
        activeCount: activeReasons.size,
        reasons: Array.from(activeReasons),
    };
}
exports.__test__ = {
    setAdapterForTest(adapter) {
        blockerAdapter = adapter;
    },
    resetForTest() {
        activeReasons.clear();
        blockerId = null;
        blockerAdapter = electron_1.powerSaveBlocker;
    },
};
//# sourceMappingURL=powerSaveBlockerManager.js.map