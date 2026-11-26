"use strict";
const FEED_URL_ENV_KEYS = {
    darwin: ['OFFICEV3_MAC_UPDATE_CDN_URL', 'OFFICEV3_UPDATE_CDN_URL', 'ELECTRON_UPDATE_URL'],
    win32: ['OFFICEV3_WIN_UPDATE_CDN_URL', 'OFFICEV3_UPDATE_CDN_URL', 'ELECTRON_UPDATE_URL'],
    linux: ['OFFICEV3_LINUX_UPDATE_CDN_URL', 'OFFICEV3_UPDATE_CDN_URL', 'ELECTRON_UPDATE_URL'],
};
function getFeedUrlEnvKeys(platform) {
    return FEED_URL_ENV_KEYS[platform] || [];
}
function isAutoUpdatePlatformSupported(platform) {
    return Object.prototype.hasOwnProperty.call(FEED_URL_ENV_KEYS, platform);
}
module.exports = {
    getFeedUrlEnvKeys,
    isAutoUpdatePlatformSupported,
};
//# sourceMappingURL=autoUpdaterPlatform.js.map