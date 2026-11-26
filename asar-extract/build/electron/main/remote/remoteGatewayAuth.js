"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireRemoteGatewayAuth = requireRemoteGatewayAuth;
function requireRemoteGatewayAuth(authenticated) {
    if (!authenticated) {
        throw new Error('请先登录商汤小浣熊，再配置消息机器人');
    }
}
//# sourceMappingURL=remoteGatewayAuth.js.map