"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerClientInfo = registerClientInfo;
const requestHeaders_1 = require("../requestHeaders");
function registerClientInfo(dependencies) {
    const { handle, profile } = dependencies;
    handle('desktop-client:info', async () => ({
        profile: profile.root,
        workspaceDir: profile.workspace,
        // The client always offers a hosted default, including on a fresh profile.
        // Resolve/validate it only for sessions that actually need it, so a catalog
        // outage cannot disable an independently configured custom-model session.
        modelConfigured: true,
        // 复用现有 info IPC，不新增元数据接口，也不由渲染层猜测系统和版本。
        clientInfo: (0, requestHeaders_1.getClientRequestInfo)(),
    }));
}
//# sourceMappingURL=registerClientInfo.js.map