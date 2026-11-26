"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLarkChannelRegisterOptions = getLarkChannelRegisterOptions;
exports.registerLarkChannelApp = registerLarkChannelApp;
const node_https_1 = require("node:https");
const tls = __importStar(require("node:tls"));
const node_sdk_1 = require("@larksuiteoapi/node-sdk");
const enterprise_1 = require("../../../shared/client/enterprise");
const LARK_CHANNEL_TENANT_SCOPES = [
    'im:message:send_as_bot',
    'im:message.p2p_msg:readonly',
    'im:message.group_at_msg:readonly',
    'im:message:readonly',
];
function trustWindowsSystemCaForLarkRegistration() {
    if (process.platform !== 'win32' || node_sdk_1.defaultHttpInstance.defaults.httpsAgent)
        return;
    // Electron's Node runtime supports this API; the project's Node types may be older.
    const getCACertificates = tls.getCACertificates;
    if (!getCACertificates)
        return;
    const systemCa = getCACertificates('system');
    if (systemCa.length === 0)
        return;
    node_sdk_1.defaultHttpInstance.defaults.httpsAgent = new node_https_1.Agent({
        ca: [...getCACertificates('default'), ...systemCa],
    });
}
function isTrustedLarkLauncherUrl(rawUrl) {
    try {
        const url = new URL(rawUrl);
        return (url.protocol === 'https:' &&
            url.hostname === 'open.feishu.cn' &&
            url.pathname === '/page/launcher');
    }
    catch {
        return false;
    }
}
function getLarkChannelRegisterOptions(onQRCodeReady, language = 'zh') {
    const locale = language === 'en' || language === 'ja' ? language : 'zh';
    const brand = (0, enterprise_1.enterpriseName)(locale);
    const appPresets = {
        zh: { name: `${brand}助手`, desc: `连接${brand}，在飞书中接收和回复消息、图片及文件。` },
        en: {
            name: `${brand} Assistant`,
            desc: `Connect to ${brand} to receive and reply to messages, images, and files in Feishu.`,
        },
        ja: {
            name: `${brand} アシスタント`,
            desc: `${brand} に接続し、飛書でメッセージ、画像、ファイルを送受信します。`,
        },
    };
    return {
        source: 'office-raccoon-message',
        createOnly: true,
        appPreset: appPresets[locale],
        addons: {
            scopes: {
                tenant: LARK_CHANNEL_TENANT_SCOPES,
            },
            events: {
                items: {
                    tenant: ['im.message.receive_v1'],
                },
            },
        },
        onQRCodeReady,
    };
}
function toRegistrationError(error) {
    if (error instanceof Error)
        return error;
    const value = error;
    const code = typeof value?.code === 'string' ? value.code : '';
    const description = typeof value?.description === 'string' ? value.description : '飞书智能体应用创建失败';
    if (code === 'access_denied')
        return new Error('已取消飞书智能体应用创建');
    if (code === 'expired_token')
        return new Error('飞书智能体应用创建链接已过期，请重试');
    if (code === 'abort')
        return new Error('飞书智能体应用创建已取消');
    return new Error(description);
}
async function registerLarkChannelApp(deps) {
    const controller = new AbortController();
    let launcherError = null;
    const cancelRegistration = () => controller.abort();
    if (deps.signal?.aborted) {
        controller.abort();
    }
    else {
        deps.signal?.addEventListener('abort', cancelRegistration, { once: true });
    }
    try {
        trustWindowsSystemCaForLarkRegistration();
        const result = await deps.registerApp({
            ...getLarkChannelRegisterOptions(info => {
                if (!isTrustedLarkLauncherUrl(info.url)) {
                    throw new Error('飞书智能体应用创建链接异常，已阻止打开');
                }
                void Promise.resolve()
                    .then(() => deps.openExternal(info.url))
                    .catch(error => {
                    launcherError = new Error(`无法打开飞书智能体应用创建页面：${error instanceof Error ? error.message : String(error)}`);
                    controller.abort();
                });
            }, deps.language),
            signal: controller.signal,
        });
        const appId = String(result.client_id || '').trim();
        const appSecret = String(result.client_secret || '').trim();
        if (!/^cli_[A-Za-z0-9]+$/.test(appId) || !appSecret) {
            throw new Error('飞书智能体应用创建成功，但返回的应用凭据不完整');
        }
        return { appId, appSecret };
    }
    catch (error) {
        if (launcherError)
            throw launcherError;
        throw toRegistrationError(error);
    }
    finally {
        deps.signal?.removeEventListener('abort', cancelRegistration);
    }
}
//# sourceMappingURL=larkChannelProvisioning.js.map