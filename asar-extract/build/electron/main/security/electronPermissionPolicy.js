"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = void 0;
exports.isMainWindowWebContents = isMainWindowWebContents;
exports.getRequestedMediaTypes = getRequestedMediaTypes;
exports.isVoiceAudioMediaRequest = isVoiceAudioMediaRequest;
exports.isClipboardWritePermission = isClipboardWritePermission;
exports.decideElectronPermission = decideElectronPermission;
exports.setupElectronPermissionHandlers = setupElectronPermissionHandlers;
function isMainWindowWebContents(mainWindow, contents) {
    return Boolean(mainWindow &&
        contents &&
        !mainWindow.isDestroyed() &&
        !contents.isDestroyed() &&
        contents.id === mainWindow.webContents.id);
}
function getRequestedMediaTypes(details) {
    const mediaTypes = details?.mediaTypes;
    if (Array.isArray(mediaTypes)) {
        return mediaTypes.map(item => String(item));
    }
    const mediaType = details?.mediaType;
    return typeof mediaType === 'string' ? [mediaType] : [];
}
function isVoiceAudioMediaRequest(mediaTypes) {
    return mediaTypes.length === 0 || mediaTypes.every(mediaType => mediaType === 'audio');
}
function isClipboardWritePermission(permission) {
    return permission === 'clipboard-sanitized-write' || permission === 'clipboard-write';
}
function decideElectronPermission({ contents, permission, details, isMainWindowContents, allowAudioMedia = true, isTrustedFullscreenUrl, }) {
    if (!contents || contents.isDestroyed()) {
        return { allow: false };
    }
    if (isClipboardWritePermission(permission)) {
        return { allow: isMainWindowContents };
    }
    if (permission === 'fullscreen') {
        return {
            allow: Boolean(isMainWindowContents &&
                details?.isMainFrame &&
                details.requestingUrl &&
                isTrustedFullscreenUrl?.(details.requestingUrl)),
        };
    }
    if (permission !== 'media') {
        return { allow: false };
    }
    const mediaTypes = getRequestedMediaTypes(details);
    return {
        allow: allowAudioMedia && isMainWindowContents && isVoiceAudioMediaRequest(mediaTypes),
        mediaTypes,
    };
}
function getSafeWebContentsUrl(contents) {
    if (!contents || contents.isDestroyed())
        return '';
    try {
        return contents.getURL();
    }
    catch {
        return '';
    }
}
function setupElectronPermissionHandlers({ session, getMainWindow, allowAudioMedia = true, isTrustedFullscreenUrl, getMicrophoneAccessStatus, logInfo, }) {
    const isMainContents = (contents) => isMainWindowWebContents(getMainWindow(), contents);
    session.setPermissionRequestHandler((contents, permission, callback, details) => {
        const decision = decideElectronPermission({
            contents,
            permission,
            details,
            isMainWindowContents: isMainContents(contents),
            allowAudioMedia,
            isTrustedFullscreenUrl,
        });
        if (permission === 'media') {
            logInfo?.('[electron-permissions] media permission request', {
                allow: decision.allow,
                mediaTypes: decision.mediaTypes ?? [],
                url: getSafeWebContentsUrl(contents),
                macMicrophoneStatus: getMicrophoneAccessStatus?.() ?? 'not-applicable',
            });
        }
        callback(decision.allow);
    });
    session.setPermissionCheckHandler((contents, permission, _origin, details) => {
        return decideElectronPermission({
            contents,
            permission,
            details,
            isMainWindowContents: isMainContents(contents),
            allowAudioMedia,
            isTrustedFullscreenUrl,
        }).allow;
    });
}
exports.__test__ = {
    decideElectronPermission,
    getRequestedMediaTypes,
    isClipboardWritePermission,
    isMainWindowWebContents,
    isVoiceAudioMediaRequest,
};
//# sourceMappingURL=electronPermissionPolicy.js.map