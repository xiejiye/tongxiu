"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldCreateLinuxProcessGroup = shouldCreateLinuxProcessGroup;
exports.signalLinuxProcessGroup = signalLinuxProcessGroup;
exports.isLinuxProcessGroupAlive = isLinuxProcessGroupAlive;
exports.terminateLinuxProcessGroup = terminateLinuxProcessGroup;
const defaultKill = (pid, signal) => process.kill(pid, signal);
function shouldCreateLinuxProcessGroup(platform = process.platform) {
    return platform === 'linux';
}
function signalLinuxProcessGroup(rootPid, signal, kill = defaultKill) {
    if (!Number.isInteger(rootPid) || rootPid <= 0)
        return false;
    try {
        kill(-rootPid, signal);
        return true;
    }
    catch (error) {
        if (error?.code === 'ESRCH')
            return false;
        throw error;
    }
}
function isLinuxProcessGroupAlive(rootPid, kill = defaultKill) {
    if (!Number.isInteger(rootPid) || rootPid <= 0)
        return false;
    // /proc may omit live members even when a zombie parent is visible. Only the
    // native probe reporting ESRCH confirms the complete group's absence.
    try {
        kill(-rootPid, 0);
        return true;
    }
    catch (error) {
        if (error?.code === 'ESRCH')
            return false;
        // EPERM means the process group still exists but cannot be signalled.
        if (error?.code === 'EPERM')
            return true;
        throw error;
    }
}
async function waitForLinuxProcessGroupExit(rootPid, timeoutMs, pollIntervalMs, kill) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    while (isLinuxProcessGroupAlive(rootPid, kill)) {
        if (Date.now() >= deadline)
            return false;
        await new Promise(resolve => setTimeout(resolve, Math.max(1, pollIntervalMs)));
    }
    return true;
}
/**
 * Terminate a Linux process group created with spawn({ detached: true }).
 * SIGTERM gives children a short cleanup window; SIGKILL is the bounded fallback.
 */
async function terminateLinuxProcessGroup(rootPid, options = {}) {
    const kill = options.kill ?? defaultKill;
    if (!isLinuxProcessGroupAlive(rootPid, kill))
        return true;
    signalLinuxProcessGroup(rootPid, 'SIGTERM', kill);
    if (await waitForLinuxProcessGroupExit(rootPid, options.graceMs ?? 1_500, options.pollIntervalMs ?? 50, kill)) {
        return true;
    }
    signalLinuxProcessGroup(rootPid, 'SIGKILL', kill);
    return waitForLinuxProcessGroupExit(rootPid, options.forceWaitMs ?? 500, options.pollIntervalMs ?? 50, kill);
}
//# sourceMappingURL=linuxProcessGroup.js.map