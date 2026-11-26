"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeClientPage = normalizeClientPage;
exports.currentClientPage = currentClientPage;
exports.buildClientHeaders = buildClientHeaders;
/** 接受容器标识或 URL；URL 只保留一级路由，忽略查询参数和后续动态 ID。 */
function normalizeClientPage(value) {
    if (typeof value !== 'string')
        return 'background';
    if (/^[a-z][a-z0-9.-]{0,99}$/.test(value))
        return value;
    try {
        const url = new URL(value, 'http://desktop.invalid');
        const page = url.pathname.split('/').find(Boolean) || 'home';
        return /^[a-z][a-z-]{0,63}$/.test(page) ? page : 'other';
    }
    catch {
        return 'other';
    }
}
/** 弹窗标记 → 页面标记 → 一级路由；仅路由无法区分的弹窗/分区需要 data-client-page。 */
function currentClientPage() {
    if (typeof window === 'undefined')
        return 'background';
    try {
        // 弹窗通常通过 portal 挂在页面后面，优先取弹窗标记，避免被底层页面覆盖。
        const container = document.querySelector('[role="dialog"][data-client-page]') ||
            document.querySelector('[data-client-page]');
        const section = container?.getAttribute('data-client-page');
        return normalizeClientPage(section || window.location.href);
    }
    catch {
        // DOM 尚不可用时降低定位精度，不阻断 preload IPC 或网络请求。
        return 'other';
    }
}
/** 只构造来源信息；认证、语言及其他业务头继续由原有请求逻辑负责。 */
function buildClientHeaders(info, page) {
    const values = {
        'X-Client-Name': info?.name,
        'X-Client-Platform': info?.platform,
        'X-Client-Version': info?.version,
        // 来源由 currentClientPage 按弹窗标记 → 页面标记 → 一级路由获取，无需每页添加标记。
        'X-Client-Page': normalizeClientPage(page),
    };
    const headers = {};
    // 丢弃缺失或非法字段，避免 fetch 因诊断头中的换行/非 ASCII 字符直接抛错。
    for (const [name, value] of Object.entries(values)) {
        if (typeof value === 'string' && /^[\x21-\x7e]{1,100}$/.test(value))
            headers[name] = value;
    }
    return headers;
}
//# sourceMappingURL=requestHeaders.js.map