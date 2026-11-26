"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientIpc = createClientIpc;
const authAccess_1 = require("../account/authAccess");
const requestHeaders_1 = require("../requestHeaders");
/** One authorization and pending-request boundary for every client feature. */
function createClientIpc(options) {
    const { ipcMain, assertSender, getAccount } = options;
    const channels = [];
    const pending = new Set();
    function handle(channel, handler) {
        ipcMain.handle(channel, (event, value) => {
            const request = (async () => {
                assertSender(event);
                const payload = value === undefined ? {} : value;
                if (!payload || typeof payload !== 'object' || Array.isArray(payload))
                    throw new Error('无效的客户端参数');
                const needsLogin = (0, authAccess_1.clientChannelNeedsLogin)(channel, payload);
                const account = needsLogin ? getAccount().snapshot() : undefined;
                const check = () => {
                    assertSender(event);
                    if (needsLogin) {
                        const current = getAccount().snapshot();
                        (0, authAccess_1.assertClientSignedIn)(current);
                        if (current.profile?.id !== account?.profile?.id ||
                            current.profile?.officeIdentity !== account?.profile?.officeIdentity)
                            throw new Error('请先登录客户端');
                    }
                };
                check();
                // _clientPage 仅用于诊断，先剥离再调用业务 handler；不参与认证或权限判断。
                // 无容器标记时使用发起 frame 的 URL，而不是当前聚焦窗口的地址。
                const { _clientPage, ...input } = payload;
                let page = _clientPage;
                try {
                    page ||= event.senderFrame?.url;
                }
                catch {
                    // frame 已销毁等诊断读取异常不替代原有 check() 的权限/生命周期校验。
                }
                const result = await (0, requestHeaders_1.withClientPage)(page, () => handler(input, check, event));
                check();
                return result;
            })();
            pending.add(request);
            void request.then(() => pending.delete(request), () => pending.delete(request));
            return request;
        });
        channels.push(channel);
    }
    return {
        handle,
        removeHandlers() {
            for (const channel of channels)
                ipcMain.removeHandler(channel);
        },
        settled: () => Promise.allSettled([...pending]),
    };
}
//# sourceMappingURL=clientIpc.js.map