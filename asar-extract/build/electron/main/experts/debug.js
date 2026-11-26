"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withExpertResponseDebug = withExpertResponseDebug;
exports.traceResponse = traceResponse;
const node_async_hooks_1 = require("node:async_hooks");
// 请求上下文只绑定当前窗口；正式包不创建调试上下文。
const responses = new node_async_hooks_1.AsyncLocalStorage();
function withExpertResponseDebug(operation, emit, enabled = false) {
    return enabled ? responses.run(emit, operation) : operation();
}
async function traceResponse(response, url, started) {
    const emit = responses.getStore();
    if (!emit)
        return;
    try {
        // 只提取状态与数量，正文不会跨 IPC 传输，也不输出到终端。
        const body = await response
            .clone()
            .json()
            .catch(() => null);
        const data = body?.data;
        const list = url.searchParams.has('page');
        const count = Array.isArray(data?.items) ? data.items.length : undefined;
        const total = Number.isSafeInteger(data?.total) && data.total >= 0 ? data.total : undefined;
        emit({
            url: url.toString(),
            status: response.status,
            durationMs: Date.now() - started,
            ok: response.ok &&
                body?.code === 0 &&
                (list ? count !== undefined && total !== undefined : !!data && typeof data === 'object'),
            ...(typeof body?.code === 'number' && { code: body.code }),
            ...(list && count !== undefined && { count }),
            ...(list && total !== undefined && { total }),
        });
    }
    catch {
        // 窗口关闭、账号过期或调试输出失败，不改变业务请求的处理结果。
    }
}
//# sourceMappingURL=debug.js.map