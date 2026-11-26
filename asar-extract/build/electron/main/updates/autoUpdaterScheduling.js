"use strict";
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const ERROR_RETRY_INTERVAL_MS = 10 * 60 * 1000;
const AUTO_INSTALL_ON_APP_QUIT = false;
function isTerminalOrActiveUpdateState(state) {
    return (state === 'checking' ||
        state === 'downloading' ||
        state === 'downloaded' ||
        state === 'installing');
}
function shouldStartUpdateCheck({ enabled, state, inFlight, lastCheckStartedAt, now, checkIntervalMs = CHECK_INTERVAL_MS, force = false, }) {
    if (!enabled)
        return false;
    // 这些状态代表更新流程已经在进行或已经就绪，必须抑制重复 check：
    // - checking/downloading：避免并发请求
    // - downloaded：避免覆盖已下载更新
    // - installing：避免在安装期间重复拉起更新流程
    if (isTerminalOrActiveUpdateState(state))
        return false;
    if (inFlight)
        return false;
    if (force)
        return true;
    const intervalMs = state === 'error' ? ERROR_RETRY_INTERVAL_MS : checkIntervalMs;
    return lastCheckStartedAt === 0 || now - lastCheckStartedAt >= intervalMs;
}
module.exports = {
    AUTO_INSTALL_ON_APP_QUIT,
    CHECK_INTERVAL_MS,
    ERROR_RETRY_INTERVAL_MS,
    isTerminalOrActiveUpdateState,
    shouldStartUpdateCheck,
};
//# sourceMappingURL=autoUpdaterScheduling.js.map