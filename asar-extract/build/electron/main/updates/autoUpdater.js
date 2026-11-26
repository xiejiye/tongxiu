"use strict";
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, powerMonitor } = require('electron');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');
const { AUTO_INSTALL_ON_APP_QUIT, CHECK_INTERVAL_MS, shouldStartUpdateCheck, } = require('./autoUpdaterScheduling');
const { beginUpdateCheck, completeUpdateCheck, failUpdate } = require('./autoUpdaterState');
const { getFeedUrlEnvKeys, isAutoUpdatePlatformSupported } = require('./autoUpdaterPlatform');
const { launchUpdateInstaller } = require('./autoUpdaterInstall');
const UPDATE_STATUS_CHANNEL = 'app-update:status';
const INITIAL_CHECK_DELAY_MS = 8 * 1000;
const REFERER_ENV_KEYS = [
    'OFFICEV3_MAC_UPDATE_REFERER',
    'OFFICEV3_UPDATE_REFERER',
    'ELECTRON_UPDATE_REFERER',
];
const PLATFORM_REFERER_ENV_KEYS = {
    linux: ['OFFICEV3_LINUX_UPDATE_REFERER'],
};
let configured = false;
let checkTimer = null;
let initialCheckTimer = null;
let checkInFlight = null;
let lastCheckStartedAt = 0;
let beforeInstall = null;
let onInstallLaunchFailed = null;
let status = {
    enabled: false,
    previewEnabled: false,
    platform: process.platform,
    state: 'idle',
    currentVersion: app.getVersion(),
    updateVersion: null,
    downloadedAt: null,
    progress: null,
    activeCheckSource: null,
    activeCheckStartedAt: null,
    lastCheck: null,
    error: null,
    errorPhase: null,
    feedUrl: null,
};
function normalizeFeedUrl(value) {
    const trimmed = String(value || '').trim();
    return trimmed ? trimmed.replace(/\/+$/, '') : '';
}
function resolveFeedUrlFromEnv() {
    const keys = getFeedUrlEnvKeys(process.platform);
    for (const key of keys) {
        const url = normalizeFeedUrl(process.env[key]);
        if (url)
            return url;
    }
    return '';
}
function resolveRefererFromEnv() {
    const keys = [...(PLATFORM_REFERER_ENV_KEYS[process.platform] || []), ...REFERER_ENV_KEYS];
    for (const key of keys) {
        const referer = String(process.env[key] || '').trim();
        if (referer)
            return referer;
    }
    return '';
}
function resolveRequestHeaders() {
    const referer = resolveRefererFromEnv();
    return referer ? { Referer: referer } : null;
}
function hasPackagedUpdateConfig() {
    if (!app.isPackaged)
        return false;
    return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}
function getStatus() {
    return {
        ...status,
        progress: status.progress ? { ...status.progress } : null,
        lastCheck: status.lastCheck ? { ...status.lastCheck } : null,
    };
}
function setStatus(patch) {
    status = {
        ...status,
        ...patch,
        currentVersion: app.getVersion(),
        platform: process.platform,
    };
    broadcastStatus();
    return getStatus();
}
function broadcastStatus() {
    const payload = getStatus();
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
            window.webContents.send(UPDATE_STATUS_CHANNEL, payload);
        }
    }
}
function shouldCheckForUpdates(now = Date.now(), { force = false } = {}) {
    return shouldStartUpdateCheck({
        enabled: status.enabled,
        state: status.state,
        inFlight: Boolean(checkInFlight),
        lastCheckStartedAt,
        now,
        force,
    });
}
function requestUpdateCheck(reason, options = {}) {
    if (!shouldCheckForUpdates(Date.now(), options)) {
        // 这是状态机保护，不是回退：已在检查/下载/已下载/安装中，或已有检查进行时，
        // 不能重复触发新的 checkForUpdates，否则会造成并发下载和状态抖动。
        log.info('[auto-update] suppressed check', {
            reason,
            state: status.state,
            lastCheckStartedAt,
            inFlight: Boolean(checkInFlight),
        });
        return checkInFlight
            ? checkInFlight.then(nextStatus => ({ started: false, status: nextStatus }))
            : Promise.resolve({ started: false, status: getStatus() });
    }
    log.info('[auto-update] request check', { reason });
    checkInFlight = checkForUpdates(reason).finally(() => {
        checkInFlight = null;
    });
    return checkInFlight.then(nextStatus => ({ started: true, status: nextStatus }));
}
function configureAutoUpdater(options = {}) {
    if (configured)
        return getStatus();
    configured = true;
    beforeInstall = typeof options.beforeInstall === 'function' ? options.beforeInstall : null;
    onInstallLaunchFailed =
        typeof options.onInstallLaunchFailed === 'function' ? options.onInstallLaunchFailed : null;
    autoUpdater.logger = log;
    if (autoUpdater.logger?.transports?.file) {
        autoUpdater.logger.transports.file.level = 'info';
    }
    const feedUrl = resolveFeedUrlFromEnv();
    const canUsePackagedConfig = hasPackagedUpdateConfig();
    const isPlatformSupported = isAutoUpdatePlatformSupported(process.platform);
    const previewEnabled = !app.isPackaged && process.env.OFFICEV3_SHOW_UPDATE_PREVIEW === 'true';
    const enabled = isPlatformSupported &&
        app.isPackaged &&
        process.env.OFFICEV3_DISABLE_AUTO_UPDATE !== 'true' &&
        (Boolean(feedUrl) || canUsePackagedConfig);
    setStatus({
        enabled,
        previewEnabled,
        state: enabled ? 'idle' : 'disabled',
        feedUrl: feedUrl || null,
        error: enabled
            ? null
            : app.isPackaged
                ? `未配置 ${process.platform} 更新 CDN`
                : `仅打包后的应用启用自动更新（当前平台: ${process.platform}）`,
    });
    if (!enabled) {
        log.info('[auto-update] disabled', {
            platform: process.platform,
            isPackaged: app.isPackaged,
            hasFeedUrl: Boolean(feedUrl),
            hasPackagedUpdateConfig: canUsePackagedConfig,
        });
        return getStatus();
    }
    if (feedUrl) {
        const requestHeaders = resolveRequestHeaders();
        autoUpdater.setFeedURL({
            provider: 'generic',
            url: feedUrl,
            ...(requestHeaders ? { requestHeaders } : {}),
        });
        autoUpdater.requestHeaders = requestHeaders;
    }
    else {
        autoUpdater.requestHeaders = resolveRequestHeaders();
    }
    autoUpdater.autoDownload = true;
    // 下载完成后退出应用只退出，不在用户不可见的情况下启动安装器。
    // 安装必须由用户主动触发 restartAndInstall，确保清理、安装标记和启动拦截走同一条链路。
    autoUpdater.autoInstallOnAppQuit = AUTO_INSTALL_ON_APP_QUIT;
    autoUpdater.disableDifferentialDownload = true;
    autoUpdater.on('checking-for-update', () => {
        setStatus({ state: 'checking', error: null, errorPhase: null });
    });
    autoUpdater.on('update-available', info => {
        log.info('[auto-update] update available', info);
        setStatus({
            ...completeUpdateCheck(status, 'update-available'),
            state: 'downloading',
            updateVersion: info?.version || null,
            downloadedAt: null,
            progress: null,
            error: null,
            errorPhase: null,
        });
    });
    autoUpdater.on('update-not-available', info => {
        log.info('[auto-update] update not available', info);
        setStatus({
            ...completeUpdateCheck(status, 'up-to-date'),
            state: 'idle',
            updateVersion: null,
            downloadedAt: null,
            progress: null,
            error: null,
            errorPhase: null,
        });
    });
    autoUpdater.on('download-progress', progress => {
        setStatus({
            state: 'downloading',
            progress: {
                percent: Number(progress?.percent) || 0,
                transferred: Number(progress?.transferred) || 0,
                total: Number(progress?.total) || 0,
                bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
            },
            error: null,
            errorPhase: null,
        });
    });
    autoUpdater.on('update-downloaded', info => {
        log.info('[auto-update] update downloaded', info);
        setStatus({
            state: 'downloaded',
            updateVersion: info?.version || status.updateVersion,
            downloadedAt: new Date().toISOString(),
            progress: null,
            error: null,
            errorPhase: null,
        });
    });
    autoUpdater.on('error', error => {
        log.error('[auto-update] error', error);
        const errorMessage = error == null ? 'unknown' : error.stack || error.message || String(error);
        setStatus(failUpdate(status, errorMessage));
    });
    initialCheckTimer = setTimeout(() => {
        initialCheckTimer = null;
        // 如果启动后的前 8 秒内已经由用户主动检查过，这次 initial 会自然被时间间隔抑制；
        // 普通启动时 lastCheckStartedAt 仍为 0，因此仍会按原计划执行首次检查。
        void requestUpdateCheck('initial');
    }, INITIAL_CHECK_DELAY_MS);
    checkTimer = setInterval(() => {
        void requestUpdateCheck('interval');
    }, CHECK_INTERVAL_MS);
    powerMonitor.on('resume', handlePowerResume);
    app.on('browser-window-focus', handleBrowserWindowFocus);
    return getStatus();
}
function handlePowerResume() {
    void requestUpdateCheck('power-resume');
}
function handleBrowserWindowFocus() {
    void requestUpdateCheck('window-focus');
}
async function checkForUpdates(reason = 'manual') {
    if (!status.enabled)
        return getStatus();
    lastCheckStartedAt = Date.now();
    setStatus(beginUpdateCheck(reason, new Date(lastCheckStartedAt)));
    try {
        log.info('[auto-update] checking for updates', { reason });
        await autoUpdater.checkForUpdates();
    }
    catch (error) {
        log.error('[auto-update] check failed', error);
        const errorMessage = error == null ? 'unknown' : error.stack || error.message || String(error);
        // electron-updater 通常会先发出 error 事件再 reject；保留事件按当时状态判定的
        // check/download 阶段，避免 catch 把下载错误覆盖成检查错误。
        if (status.state !== 'error') {
            setStatus(failUpdate(status, errorMessage));
        }
    }
    return getStatus();
}
async function restartAndInstall() {
    if (status.state !== 'downloaded') {
        return { ok: false, status: getStatus(), error: '更新尚未下载完成' };
    }
    setStatus({ state: 'installing', error: null, errorPhase: null });
    try {
        log.info('[auto-update:lifecycle]', {
            event: 'install-requested',
            pid: process.pid,
            sourceVersion: app.getVersion(),
            targetVersion: status.updateVersion,
            executablePath: app.getPath('exe'),
        });
        if (beforeInstall) {
            await beforeInstall();
        }
        log.info('[auto-update:lifecycle]', {
            event: 'installer-launching',
            pid: process.pid,
            sourceVersion: app.getVersion(),
            targetVersion: status.updateVersion,
        });
        const installError = launchUpdateInstaller(autoUpdater);
        if (installError) {
            throw installError;
        }
        return { ok: true, status: getStatus() };
    }
    catch (error) {
        log.error('[auto-update] install failed', error);
        if (onInstallLaunchFailed) {
            try {
                await onInstallLaunchFailed(error);
            }
            catch (cleanupError) {
                log.error('[auto-update] install failure cleanup failed', cleanupError);
            }
        }
        setStatus({
            state: 'downloaded',
            error: error == null ? 'unknown' : error.stack || error.message || String(error),
            errorPhase: 'install',
        });
        return { ok: false, status: getStatus(), error: status.error };
    }
}
function disposeAutoUpdater() {
    if (initialCheckTimer) {
        clearTimeout(initialCheckTimer);
        initialCheckTimer = null;
    }
    if (checkTimer) {
        clearInterval(checkTimer);
        checkTimer = null;
    }
    powerMonitor.removeListener('resume', handlePowerResume);
    app.removeListener('browser-window-focus', handleBrowserWindowFocus);
}
module.exports = {
    UPDATE_STATUS_CHANNEL,
    CHECK_INTERVAL_MS,
    configureAutoUpdater,
    checkForUpdates,
    disposeAutoUpdater,
    getStatus,
    requestUpdateCheck,
    shouldCheckForUpdates,
    shouldStartUpdateCheck,
    restartAndInstall,
};
//# sourceMappingURL=autoUpdater.js.map