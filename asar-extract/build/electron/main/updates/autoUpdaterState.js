"use strict";
const UPDATE_CHECK_SOURCES = new Set([
    'initial',
    'interval',
    'power-resume',
    'window-focus',
    'sidebar',
    'settings',
    'notification',
    'manual',
]);
function normalizeUpdateCheckSource(value) {
    const source = String(value || '').trim();
    return UPDATE_CHECK_SOURCES.has(source) ? source : 'manual';
}
function beginUpdateCheck(source, startedAt = new Date()) {
    return {
        state: 'checking',
        activeCheckSource: normalizeUpdateCheckSource(source),
        activeCheckStartedAt: startedAt.toISOString(),
        error: null,
        errorPhase: null,
    };
}
function completeUpdateCheck(status, result, completedAt = new Date()) {
    const source = status.activeCheckSource;
    const startedAt = status.activeCheckStartedAt;
    return {
        activeCheckSource: null,
        activeCheckStartedAt: null,
        lastCheck: source && startedAt
            ? {
                source,
                startedAt,
                completedAt: completedAt.toISOString(),
                result,
            }
            : status.lastCheck || null,
    };
}
function inferUpdateErrorPhase(state) {
    if (state === 'downloading')
        return 'download';
    if (state === 'installing')
        return 'install';
    return 'check';
}
function failUpdate(status, error, completedAt = new Date()) {
    const errorPhase = inferUpdateErrorPhase(status.state);
    const checkPatch = errorPhase === 'check' ? completeUpdateCheck(status, 'error', completedAt) : {};
    return {
        ...checkPatch,
        state: 'error',
        error,
        errorPhase,
    };
}
module.exports = {
    beginUpdateCheck,
    completeUpdateCheck,
    failUpdate,
    inferUpdateErrorPhase,
    normalizeUpdateCheckSource,
};
//# sourceMappingURL=autoUpdaterState.js.map