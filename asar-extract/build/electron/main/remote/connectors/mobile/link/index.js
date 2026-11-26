"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.desktopMobileLink = void 0;
const scheduleAuth_1 = require("../../../../schedules/scheduleAuth");
const device_1 = require("../device");
const desktopMobileLinkApi_1 = require("./desktopMobileLinkApi");
const desktopMobileLinkService_1 = require("./desktopMobileLinkService");
const service = new desktopMobileLinkService_1.DesktopMobileLinkService({
    getIdentity: device_1.getDesktopDeviceIdentity,
    auth: {
        getAccessToken(options = {}) {
            return options.refreshIfNeeded ? (0, scheduleAuth_1.getFreshDesktopAccessToken)() : (0, scheduleAuth_1.getDesktopAccessToken)();
        },
    },
    api: new desktopMobileLinkApi_1.DesktopMobileLinkApi(),
});
exports.desktopMobileLink = {
    getStatus: () => service.getStatus(),
    unlink: () => service.unlink(),
};
//# sourceMappingURL=index.js.map