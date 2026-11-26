"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopMobileLinkService = void 0;
const desktopMobileLinkApi_1 = require("./desktopMobileLinkApi");
class DesktopMobileLinkService {
    deps;
    constructor(deps) {
        this.deps = deps;
    }
    getStatus() {
        return this.request('getStatus');
    }
    unlink() {
        return this.request('unlink');
    }
    async request(method) {
        const identity = await this.deps.getIdentity();
        let accessToken = await this.deps.auth.getAccessToken();
        try {
            return await this.deps.api[method]({
                accessToken,
                clientPlatform: identity.clientPlatform,
            });
        }
        catch (error) {
            if (!(error instanceof desktopMobileLinkApi_1.DesktopMobileLinkApiError) || error.status !== 401)
                throw error;
            accessToken = await this.deps.auth.getAccessToken({ refreshIfNeeded: true });
            return this.deps.api[method]({
                accessToken,
                clientPlatform: identity.clientPlatform,
            });
        }
    }
}
exports.DesktopMobileLinkService = DesktopMobileLinkService;
//# sourceMappingURL=desktopMobileLinkService.js.map