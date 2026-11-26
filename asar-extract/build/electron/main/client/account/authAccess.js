"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertClientSignedIn = assertClientSignedIn;
exports.clientChannelNeedsLogin = clientChannelNeedsLogin;
const productLinks_1 = require("../../../../shared/client/productLinks");
const publicChannels = new Set([
    'desktop-client:get-account-state',
    'desktop-client:get-web-auth',
    'desktop-client:get-web-login-status',
    'desktop-client:start-web-login',
    'desktop-client:refresh-account',
    'desktop-client:logout-account',
    'desktop-client:start-account-qr',
    'desktop-client:poll-account-qr',
    'desktop-client:cancel-account-qr',
    'desktop-client:login-account-password',
    'desktop-client:get-general-settings',
    'desktop-client:update-general-settings',
]);
function assertClientSignedIn(state) {
    if (state.status !== 'signed-in')
        throw new Error('请先登录客户端');
}
function clientChannelNeedsLogin(channel, payload) {
    if (publicChannels.has(channel))
        return false;
    if (channel === 'desktop-client:open-external-link' &&
        (payload.url === productLinks_1.productPageLinks.terms || payload.url === productLinks_1.productPageLinks.privacy))
        return false;
    return true;
}
//# sourceMappingURL=authAccess.js.map