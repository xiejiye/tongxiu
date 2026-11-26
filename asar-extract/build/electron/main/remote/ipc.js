"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.broadcastMobilePairingStateToWindows = broadcastMobilePairingStateToWindows;
exports.registerRemoteGatewayIpc = registerRemoteGatewayIpc;
const historyStore_1 = require("./agent/historyStore");
const index_1 = require("./index");
const remoteGatewayAuth_1 = require("./remoteGatewayAuth");
const sessionIds_1 = require("./sessionIds");
function broadcastMobilePairingStateToWindows(windows, state) {
    for (const window of windows) {
        if (window.isDestroyed())
            continue;
        try {
            window.webContents.send('remote-mobile-pairing:changed', state);
        }
        catch {
            // One stale or unavailable renderer must not block updates to later windows.
            continue;
        }
    }
}
function registerRemoteGatewayIpc(ipcMain, deps) {
    const registeredChannels = [];
    const registerHandler = (channel, listener) => {
        ipcMain.handle(channel, listener);
        registeredChannels.push(channel);
    };
    const registerMobileHandler = (channel, listener) => {
        registerHandler(channel, (event, ...args) => {
            if (!deps.isTrustedMobileRenderer(event)) {
                throw new Error('不受信任的移动端远程 IPC 调用');
            }
            return listener(event, ...args);
        });
    };
    const registerMobileNoArgsHandler = (channel, listener) => {
        registerMobileHandler(channel, (event, ...args) => {
            if (args.length !== 0)
                throw new Error('无效的移动端远程 IPC 参数');
            return listener(event);
        });
    };
    const toPublicPairingState = (state) => {
        const publicState = { status: state.status };
        if (state.target === 'mobile_app' ||
            state.target === 'mini_program' ||
            state.target === 'ai_glasses') {
            publicState.target = state.target;
        }
        if (state.scanClientKind === 'mobile_app' || state.scanClientKind === 'mini_program') {
            publicState.scanClientKind = state.scanClientKind;
        }
        if (typeof state.qrText === 'string')
            publicState.qrText = state.qrText.slice(0, 8_192);
        if (typeof state.expiresAt === 'string')
            publicState.expiresAt = state.expiresAt.slice(0, 64);
        if (typeof state.failureCode === 'string') {
            publicState.failureCode = state.failureCode.slice(0, 100);
        }
        if (typeof state.retryable === 'boolean')
            publicState.retryable = state.retryable;
        if (typeof state.errorMessage === 'string') {
            publicState.errorMessage = state.errorMessage.slice(0, 200);
        }
        return publicState;
    };
    registerMobileHandler('remote-mobile-device:sync-context', async (_event, ...args) => {
        const context = readTrustedDeviceContext(args);
        return toPublicTrustedDeviceState(index_1.remoteGatewayManager.syncMobileTrustedDeviceContext({
            sessionId: context.sessionId,
            needsBind: context.needsBind,
            trusted: context.trusted,
        }));
    });
    registerMobileNoArgsHandler('remote-mobile-device:clear-context', async () => toPublicTrustedDeviceState(index_1.remoteGatewayManager.clearMobileTrustedDeviceContext()));
    registerMobileNoArgsHandler('remote-mobile-device:get-state', async () => toPublicTrustedDeviceState(index_1.remoteGatewayManager.getMobileTrustedDeviceState()));
    registerMobileNoArgsHandler('remote-mobile-diagnostics:get', async () => toPublicMobileRelayDiagnostics(await index_1.remoteGatewayManager.getMobileRelayDiagnostics()));
    registerMobileHandler('remote-mobile-pairing:create', async (_event, ...args) => {
        const target = readPairingTarget(args);
        return toPublicPairingState(await index_1.remoteGatewayManager.createMobilePairing(target));
    });
    registerMobileNoArgsHandler('remote-mobile-pairing:status', async () => {
        return toPublicPairingState(await index_1.remoteGatewayManager.getMobilePairingState());
    });
    registerMobileNoArgsHandler('remote-mobile-pairing:cancel', async () => {
        return toPublicPairingState(await index_1.remoteGatewayManager.cancelMobilePairing());
    });
    registerMobileNoArgsHandler('remote-mobile-link:status', async () => {
        try {
            return toPublicMobileLinkState(await index_1.remoteGatewayManager.getMobileLinkState());
        }
        catch {
            return undefined;
        }
    });
    registerMobileNoArgsHandler('remote-mobile-link:unlink', async () => {
        return toPublicMobileLinkState(await index_1.remoteGatewayManager.unlinkMobileDevice());
    });
    const unsubscribeMobilePairingState = index_1.remoteGatewayManager.subscribeMobilePairingState?.(state => {
        deps.broadcastMobilePairingState?.(toPublicPairingState(state));
    }) ?? (() => undefined);
    registerHandler('remote-weixin:status', async () => {
        deps.startWeixinConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.getWeixinStatus();
    });
    registerHandler('remote-weixin:start-login', async () => {
        deps.startWeixinConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.startWeixinLogin();
    });
    registerHandler('remote-weixin:poll-login', async (_event, params = {}) => {
        const sessionKey = String(params.sessionKey || '').trim();
        if (!sessionKey) {
            return { status: 'error', connected: false, message: '缺少登录会话。' };
        }
        return index_1.remoteGatewayManager.pollWeixinLogin(sessionKey);
    });
    registerHandler('remote-weixin:disconnect', async (_event, params = {}) => {
        return index_1.remoteGatewayManager.disconnectWeixin(params.accountId);
    });
    registerHandler('remote-lark:status', async () => {
        deps.startLarkConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.getLarkStatus();
    });
    registerHandler('remote-lark:save-config', async (_event, params = {}) => {
        (0, remoteGatewayAuth_1.requireRemoteGatewayAuth)(deps.isAuthenticated());
        deps.startLarkConnectorIfAuthenticated();
        const appId = String(params.appId || '').trim();
        const appSecret = String(params.appSecret || '').trim();
        return index_1.remoteGatewayManager.saveLarkConfig({ appId, appSecret });
    });
    registerHandler('remote-lark:auto-create', async () => {
        (0, remoteGatewayAuth_1.requireRemoteGatewayAuth)(deps.isAuthenticated());
        deps.startLarkConnectorIfAuthenticated();
        const credentials = await deps.createLarkChannelApp();
        return index_1.remoteGatewayManager.saveLarkConfig(credentials);
    });
    registerHandler('remote-lark:cancel-auto-create', async () => {
        return deps.cancelLarkChannelAppCreation();
    });
    registerHandler('remote-lark:disconnect', async () => {
        return index_1.remoteGatewayManager.disconnectLark();
    });
    registerHandler('remote-wecom:status', async () => {
        deps.startWecomConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.getWecomStatus();
    });
    registerHandler('remote-wecom:start-login', async () => {
        (0, remoteGatewayAuth_1.requireRemoteGatewayAuth)(deps.isAuthenticated());
        deps.startWecomConnectorIfAuthenticated();
        const result = await deps.generateWecomChannelQr();
        return {
            sessionKey: result.scode,
            qrcodeUrl: result.authUrl,
            message: '请使用企业微信扫描二维码并确认授权',
        };
    });
    registerHandler('remote-wecom:poll-login', async (_event, params = {}) => {
        (0, remoteGatewayAuth_1.requireRemoteGatewayAuth)(deps.isAuthenticated());
        const sessionKey = String(params.sessionKey || '').trim();
        if (!sessionKey) {
            return { status: 'error', connected: false, message: '缺少企业微信授权会话。' };
        }
        const result = await deps.pollWecomChannelQr(sessionKey);
        if (result.status === 'init') {
            return { status: 'waiting', connected: false, message: '等待企业微信确认授权...' };
        }
        if (result.status === 'expired') {
            return { status: 'expired', connected: false, message: '二维码已失效，请重新生成。' };
        }
        deps.startWecomConnectorIfAuthenticated();
        const status = await index_1.remoteGatewayManager.saveWecomConfig(result.credentials);
        return {
            status: 'authed',
            connected: true,
            message: '企业微信机器人已绑定，正在建立消息连接。',
            channelStatus: status,
        };
    });
    registerHandler('remote-wecom:disconnect', async () => {
        return index_1.remoteGatewayManager.disconnectWecom();
    });
    registerHandler('remote-dingtalk:status', async () => {
        deps.startDingtalkConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.getDingtalkStatus();
    });
    registerHandler('remote-dingtalk:save-config', async (_event, params = {}) => {
        (0, remoteGatewayAuth_1.requireRemoteGatewayAuth)(deps.isAuthenticated());
        deps.startDingtalkConnectorIfAuthenticated();
        return index_1.remoteGatewayManager.saveDingtalkConfig({
            clientId: String(params.clientId || '').trim(),
            clientSecret: String(params.clientSecret || '').trim(),
        });
    });
    registerHandler('remote-dingtalk:disconnect', async () => {
        return index_1.remoteGatewayManager.disconnectDingtalk();
    });
    registerHandler('remote-history:list-sessions', async (_event, params = {}) => {
        return (0, historyStore_1.listExternalSessions)({
            limit: params.limit,
            offset: params.offset,
            query: String(params.query || '').trim() || undefined,
        });
    });
    registerHandler('remote-history:list-session-ids', async () => {
        return (0, historyStore_1.listExternalSessionIds)();
    });
    registerHandler('remote-history:batch-delete', async (_event, params = {}) => {
        const sessionIds = Array.isArray(params.sessionIds)
            ? params.sessionIds.map(id => String(id)).filter(sessionIds_1.isExternalDesktopSessionId)
            : [];
        await (0, historyStore_1.deleteExternalSessions)(sessionIds);
        return { success: true };
    });
    let disposed = false;
    return () => {
        if (disposed)
            return;
        disposed = true;
        unsubscribeMobilePairingState();
        for (const channel of registeredChannels) {
            ipcMain.removeHandler(channel);
        }
    };
}
function readTrustedDeviceContext(args) {
    if (args.length !== 1 || !isRecord(args[0]))
        throw new Error('无效的可信设备上下文');
    const params = args[0];
    const keys = Object.keys(params).sort();
    if (keys.join(',') !== 'needsBind,sessionId,trusted') {
        throw new Error('无效的可信设备上下文');
    }
    const sessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
    if (!sessionId ||
        sessionId.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(sessionId) ||
        typeof params.needsBind !== 'boolean' ||
        typeof params.trusted !== 'boolean') {
        throw new Error('无效的可信设备上下文');
    }
    return {
        sessionId,
        needsBind: params.needsBind,
        trusted: params.trusted,
    };
}
function toPublicTrustedDeviceState(state) {
    const allowedStatuses = new Set([
        'stopped',
        'waiting_for_context',
        'waiting_for_trusted_device',
        'binding',
        'trusted',
        'degraded',
        'authentication_required',
        'device_mismatch',
        'error',
    ]);
    const status = allowedStatuses.has(state.status) ? state.status : 'error';
    return {
        status,
        ...(isDesktopPlatform(state.clientPlatform) ? { clientPlatform: state.clientPlatform } : {}),
        ...(typeof state.lastHeartbeatAt === 'string'
            ? { lastHeartbeatAt: state.lastHeartbeatAt.slice(0, 64) }
            : {}),
        ...(typeof state.message === 'string' ? { message: state.message.slice(0, 200) } : {}),
    };
}
function toPublicMobileLinkState(state) {
    if (!state.bound)
        return { bound: false };
    const mobile = state.mobile;
    const activeSessionCount = Number.isFinite(mobile.activeSessionCount)
        ? Math.max(0, Math.floor(mobile.activeSessionCount))
        : 0;
    return {
        bound: true,
        mobile: {
            activeSessionCount,
            application: String(mobile.application).slice(0, 100),
            clientKind: mobile.clientKind === 'mobile_app' || mobile.clientKind === 'mini_program'
                ? mobile.clientKind
                : 'unknown',
            clientPlatform: String(mobile.clientPlatform).slice(0, 100),
            clientVersion: String(mobile.clientVersion).slice(0, 100),
            deviceName: String(mobile.deviceName).slice(0, 200),
            ...(typeof mobile.lastSeenAt === 'string'
                ? { lastSeenAt: mobile.lastSeenAt.slice(0, 64) }
                : {}),
            ...(typeof mobile.linkedAt === 'string' ? { linkedAt: mobile.linkedAt.slice(0, 64) } : {}),
            os: String(mobile.os).slice(0, 100),
            osVersion: String(mobile.osVersion).slice(0, 100),
        },
    };
}
function toPublicMobileRelayDiagnostics(snapshot) {
    return {
        schemaVersion: 1,
        generatedAt: String(snapshot.generatedAt).slice(0, 64),
        appVersion: String(snapshot.appVersion).slice(0, 100),
        platform: snapshot.platform,
        accountActive: snapshot.accountActive === true,
        modules: {
            trustedDevice: snapshot.modules.trustedDevice,
            relay: snapshot.modules.relay,
            historySync: snapshot.modules.historySync === 'running' ? 'running' : 'stopped',
        },
        queues: {
            pendingCommands: safeCount(snapshot.queues.pendingCommands),
            pendingAcks: safeCount(snapshot.queues.pendingAcks),
            pendingEvents: safeCount(snapshot.queues.pendingEvents),
            pendingArtifacts: safeCount(snapshot.queues.pendingArtifacts),
            failedArtifacts: safeCount(snapshot.queues.failedArtifacts),
        },
        transfers: {
            attachments: safeCount(snapshot.transfers.attachments),
            artifacts: safeCount(snapshot.transfers.artifacts),
        },
    };
}
function safeCount(value) {
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
function isDesktopPlatform(value) {
    return value === 'desktop-macos' || value === 'desktop-windows' || value === 'desktop-linux';
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function readPairingTarget(args) {
    if (args.length === 0)
        return 'mobile_app';
    if (args.length !== 1 || !isRecord(args[0])) {
        throw new Error('无效的移动端配对参数');
    }
    const target = args[0].target ?? args[0].scanClientKind;
    if (target !== 'mobile_app' && target !== 'mini_program' && target !== 'ai_glasses') {
        throw new Error('无效的扫码端类型');
    }
    return target;
}
//# sourceMappingURL=ipc.js.map