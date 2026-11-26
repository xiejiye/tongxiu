"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getClientRequestInfo = getClientRequestInfo;
exports.withClientPage = withClientPage;
exports.clientRequestHeaders = clientRequestHeaders;
const node_async_hooks_1 = require("node:async_hooks");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const requestHeaders_1 = require("../../../shared/client/requestHeaders");
const desktopDeviceIdentity_1 = require("../remote/connectors/mobile/device/desktopDeviceIdentity");
// 页面属于单次 IPC 调用，不能放在全局变量中；异步等待和并发调用保留各自来源。
const requestPage = new node_async_hooks_1.AsyncLocalStorage();
// undefined 表示未读取，null 表示不可用；失败也缓存，避免业务请求反复读磁盘。
let clientInfo;
function getClientRequestInfo() {
    // 非 Electron 消费者没有原生元数据，不把它们误报成桌面请求。
    if (!electron_1.app?.getVersion)
        return undefined;
    if (clientInfo === undefined) {
        clientInfo = null;
        // clientName 是独立产品标识，不依赖包名或多语言显示名；产品配置和版本只读一次。
        try {
            const metadata = JSON.parse((0, node_fs_1.readFileSync)(node_path_1.default.join(electron_1.app.getAppPath(), 'package.json'), 'utf8'));
            if (typeof metadata?.clientName !== 'string' ||
                !/^[a-z0-9-]{1,64}$/.test(metadata.clientName))
                return undefined;
            clientInfo = {
                name: metadata.clientName,
                // 复用现有的 desktop-macos/windows/linux 映射。
                platform: (0, desktopDeviceIdentity_1.resolveDesktopClientPlatform)(process.platform),
                version: electron_1.app.getVersion(),
            };
        }
        catch {
            // 来源信息只用于诊断，配置缺失或读取失败不能影响 info IPC 和内容检测。
        }
    }
    return clientInfo ?? undefined;
}
/** 在已有 IPC 权限检查通过后建立来源上下文，不改变授权规则。 */
function withClientPage(page, operation) {
    return requestPage.run((0, requestHeaders_1.normalizeClientPage)(page), operation);
}
/** 原生请求按需接入；没有页面上下文的调用标记为 background。 */
function clientRequestHeaders() {
    const info = getClientRequestInfo();
    return info ? (0, requestHeaders_1.buildClientHeaders)(info, requestPage.getStore() || 'background') : {};
}
//# sourceMappingURL=requestHeaders.js.map