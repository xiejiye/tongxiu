"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientChannelHost = createClientChannelHost;
const electron_1 = require("electron");
const cliManager_1 = require("../../data-sources/cliManager");
const remote_1 = require("../../remote");
const ipc_1 = require("../../remote/ipc");
const mobileRelayAppLifecycle_1 = require("../../remote/mobileRelayAppLifecycle");
/** Reuse the Office gateway, with Lab's owning-frame and account checks on every call. */
function createClientChannelHost(options) {
    let closed = false;
    let accountId;
    let contextKey = '';
    let generation = 0;
    const pending = new Set();
    const authenticated = () => !closed && options.account.snapshot().status === 'signed-in';
    function startOptions() {
        const owner = generation;
        const isCurrent = () => authenticated() && generation === owner;
        return {
            isCurrent,
            getOwnerWebContentsId: () => (isCurrent() ? options.ownerId : null),
            getAccountId: () => (isCurrent() ? accountId || null : null),
        };
    }
    const starters = {
        startWeixinConnectorIfAuthenticated: () => {
            if (authenticated())
                remote_1.remoteGatewayManager.startWeixinConnector(startOptions());
        },
        startLarkConnectorIfAuthenticated: () => {
            if (authenticated())
                remote_1.remoteGatewayManager.startLarkConnector(startOptions());
        },
        startWecomConnectorIfAuthenticated: () => {
            if (authenticated())
                remote_1.remoteGatewayManager.startWecomConnector(startOptions());
        },
        startDingtalkConnectorIfAuthenticated: () => {
            if (authenticated())
                remote_1.remoteGatewayManager.startDingtalkConnector(startOptions());
        },
    };
    function syncAccount(state) {
        if (closed)
            return;
        const nextId = state.status === 'signed-in' ? state.profile?.id : undefined;
        if (accountId !== nextId || !nextId) {
            generation++;
            (0, cliManager_1.cancelLarkChannelAppCreation)();
            remote_1.remoteGatewayManager.resetForAccountChange();
            contextKey = '';
        }
        accountId = nextId;
        if (!nextId)
            return;
        Object.values(starters).forEach(start => start());
        const context = state.profile?.trustedDevice;
        const nextKey = JSON.stringify(context) || '';
        if (contextKey !== nextKey) {
            contextKey = nextKey;
            if (context)
                remote_1.remoteGatewayManager.syncMobileTrustedDeviceContext(context);
            else
                remote_1.remoteGatewayManager.clearMobileTrustedDeviceContext();
        }
    }
    async function accountOperation(operation) {
        const owner = generation;
        const result = await operation();
        if (!authenticated() || owner !== generation)
            throw new Error('Account changed');
        return result;
    }
    const registered = new Set();
    const guardedIpc = {
        handle(channel, listener) {
            // Settings need only channel and pairing operations, not the legacy history/context API.
            if (!/^remote-(weixin|wecom|lark|dingtalk|mobile-pairing|mobile-link):/.test(channel))
                return;
            registered.add(channel);
            electron_1.ipcMain.handle(channel, (event, ...args) => {
                const check = () => {
                    options.assertSender(event);
                    if (!authenticated())
                        throw new Error('Account login required');
                };
                const request = (async () => {
                    check();
                    const owner = generation;
                    const result = await listener(event, ...args);
                    check();
                    if (owner !== generation)
                        throw new Error('Account changed');
                    // The internal WeChat result includes the account token for native storage only.
                    if (channel === 'remote-weixin:poll-login') {
                        return { status: result.status, connected: result.connected, message: result.message };
                    }
                    if (channel === 'remote-weixin:start-login') {
                        return {
                            sessionKey: result.sessionKey,
                            qrcodeUrl: result.qrcodeUrl,
                            message: result.message,
                        };
                    }
                    return result;
                })();
                pending.add(request);
                void request.finally(() => pending.delete(request)).catch(() => { });
                return request;
            });
        },
        removeHandler: (channel) => {
            if (registered.delete(channel))
                electron_1.ipcMain.removeHandler(channel);
        },
    };
    const disposeIpc = (0, ipc_1.registerRemoteGatewayIpc)(guardedIpc, {
        ...starters,
        isAuthenticated: authenticated,
        createLarkChannelApp: () => accountOperation(cliManager_1.createLarkChannelApp),
        cancelLarkChannelAppCreation: cliManager_1.cancelLarkChannelAppCreation,
        generateWecomChannelQr: () => accountOperation(cliManager_1.generateWecomQr),
        pollWecomChannelQr: scode => accountOperation(() => (0, cliManager_1.pollWecomQrCredentials)(scode)),
        isTrustedMobileRenderer: event => {
            options.assertSender(event);
            return authenticated();
        },
        broadcastMobilePairingState: state => {
            const window = electron_1.BrowserWindow.getAllWindows().find(item => item.webContents.id === options.ownerId);
            if (!closed && window && !window.isDestroyed())
                window.webContents.send('remote-mobile-pairing:changed', state);
        },
    });
    const disposeLifecycle = (0, mobileRelayAppLifecycle_1.registerMobileRelayAppLifecycle)({
        app: electron_1.app,
        powerMonitor: electron_1.powerMonitor,
        manager: remote_1.remoteGatewayManager,
        hasFocusedWindow: () => Boolean(electron_1.BrowserWindow.getFocusedWindow()),
    });
    const unsubscribe = options.account.subscribe(syncAccount);
    syncAccount(options.account.snapshot());
    return {
        retire() {
            if (closed)
                return;
            closed = true;
            generation++;
            unsubscribe();
            disposeLifecycle();
            disposeIpc();
            (0, cliManager_1.cancelLarkChannelAppCreation)();
            remote_1.remoteGatewayManager.clearMobileTrustedDeviceContext();
            remote_1.remoteGatewayManager.stopAll();
        },
        settled: () => Promise.allSettled([...pending]),
    };
}
//# sourceMappingURL=channelHost.js.map