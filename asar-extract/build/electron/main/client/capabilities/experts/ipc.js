"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerExperts = registerExperts;
const electron_1 = require("electron");
const debug_1 = require("../../../experts/debug");
const locales_1 = require("../../../experts/locales");
// handle 必须来自统一 createClientIpc，保留 sender、登录和 pending 请求管理。
function registerExperts(handle, experts, accountKey, language = () => 'zh') {
    const methods = [
        'list',
        'save',
        'duplicate',
        'remove',
        'begin',
        'prepare',
        'dependencies',
        'installDependencies',
        'draft',
        'exportShare',
        'importShare',
    ];
    for (const name of methods) {
        handle(`desktop-client:experts-${name}`, async (payload, check, event) => {
            const account = accountKey();
            // 登录有效不代表仍是发起请求的账号；异步步骤及回执前还需检查账号归属。
            const guard = () => {
                check();
                if (account !== accountKey())
                    throw new Error('EXPERT_REQUEST_RETIRED');
            };
            guard();
            if (name === 'installDependencies' &&
                payload.requestId !== undefined &&
                (typeof payload.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.requestId)))
                throw new Error('EXPERT_INVALID_REQUEST');
            // 安装中的回调可以发生多次。仅向发起请求的窗口发送，并把 requestId 原样带回；
            // Renderer 再据此过滤旧弹框或其他安装请求，进度事件不参与安装成败判断。
            const progress = (update) => {
                if (!payload.requestId)
                    return;
                try {
                    guard();
                    event.sender.send('desktop-client:experts-install-progress', {
                        requestId: payload.requestId,
                        ...update,
                    });
                }
                catch {
                    // 已关闭窗口或失效会话不应中断安装清理。
                }
            };
            const result = await (0, locales_1.withExpertLanguage)(language(), () => (0, debug_1.withExpertResponseDebug)(() => name === 'list'
                ? experts.list()
                : name === 'installDependencies'
                    ? experts.installDependencies(payload, guard, progress)
                    : experts[name](payload, guard), response => {
                guard(); // 摘要同样遵守发起窗口和账号归属，不向其他窗口广播。
                event.sender.send('desktop-client:experts-response-debug', response);
            }, electron_1.app?.isPackaged === false));
            guard();
            // 私有包快照含原生绝对路径；公开 API 只返回定义和可持久化的包引用。
            return JSON.parse(JSON.stringify(result, (key, value) => (key === 'packageSnapshot' ? undefined : value)));
        });
    }
}
//# sourceMappingURL=ipc.js.map