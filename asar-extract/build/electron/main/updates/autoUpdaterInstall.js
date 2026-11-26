"use strict";
function normalizeInstallError(error) {
    return error instanceof Error
        ? error
        : new Error(error == null ? 'unknown installer error' : String(error));
}
/**
 * electron-updater's Linux package updaters catch installer launch failures,
 * emit an `error` event, and return from quitAndInstall without throwing.
 * Capture that synchronous event so the application can run its recovery path.
 */
function launchUpdateInstaller(updater) {
    let capturedError = null;
    const captureError = error => {
        capturedError ||= normalizeInstallError(error);
    };
    updater.once('error', captureError);
    try {
        updater.quitAndInstall();
    }
    catch (error) {
        capturedError ||= normalizeInstallError(error);
    }
    finally {
        updater.removeListener('error', captureError);
    }
    return capturedError;
}
module.exports = {
    launchUpdateInstaller,
};
//# sourceMappingURL=autoUpdaterInstall.js.map