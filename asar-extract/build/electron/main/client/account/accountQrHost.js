"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAccountQrHost = createAccountQrHost;
const accountRequests_1 = require("./accountRequests");
const accountQrSession_1 = require("./accountQrSession");
function createAccountQrHost(options) {
    // Separate request scope: cancelling a scan must not abort a newer password login.
    const requests = (0, accountRequests_1.createAccountRequests)({ baseUrl: options.baseUrl, fetch: options.fetch });
    const session = (0, accountQrSession_1.createAccountQrSession)({
        poll: requests.qrStatus,
        cancelPoll: requests.invalidate,
        accept: options.accept,
    });
    return {
        begin() {
            const view = session.begin();
            const url = new URL('/login/mp', options.baseUrl);
            url.searchParams.set('code', view.code);
            url.searchParams.set('appname', '小浣熊官网');
            return { ...view, url: url.toString() };
        },
        poll: session.poll,
        cancel: session.cancel,
        cancelAll: session.cancelAll,
        retire() {
            session.retire();
            requests.retire();
        },
    };
}
//# sourceMappingURL=accountQrHost.js.map