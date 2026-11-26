"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientConnectorHost = createClientConnectorHost;
const node_fs_1 = __importDefault(require("node:fs"));
const connectorSelection_1 = require("./connectorSelection");
const mcpHost_1 = require("./mcpHost");
const connector_status_1 = require("../../../../shared/client/connector-status");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const connectorMcpManager_1 = require("../../connectors/connectorMcpManager");
const connectorRegistry_1 = require("../../connectors/connectorRegistry");
const connectorService_1 = require("../../connectors/connectorService");
const connectorSkillDependencies_1 = require("../../connectors/connectorSkillDependencies");
const kdocsConnector_1 = require("../../connectors/kdocsConnector");
const oauthProviderRegistry_1 = require("../../connectors/oauthProviderRegistry");
const oauthProviders_1 = require("../../connectors/oauthProviders");
const tmeetConnector_1 = require("../../connectors/tmeetConnector");
const dbConnectionManager_1 = require("../../data-sources/dbConnectionManager");
/** Office connector composition, scoped to this client's private profile and window. */
function createClientConnectorHost(options) {
    let closed = false;
    const manager = new connectorMcpManager_1.ConnectorMcpManager({
        reconcile: source => boxAgentManager_1.boxAgentManager.reconcileMcpSource(source),
        replaceConnectorSource: (config, ids) => boxAgentManager_1.boxAgentManager.replaceConnectorMcpSource(config, ids),
        getStatus: () => boxAgentManager_1.boxAgentManager.getMcpStatus(),
        setCredential: (reference, headers) => boxAgentManager_1.boxAgentManager.setMcpRuntimeCredential(reference, headers),
        clearCredential: reference => boxAgentManager_1.boxAgentManager.clearMcpRuntimeCredential(reference),
    });
    function migrateDatabases() {
        try {
            const migratedMysqlMcpEntries = (0, dbConnectionManager_1.migrateSavedMysqlMcpEntries)();
            if (migratedMysqlMcpEntries > 0) {
                console.info('[connectors] migrated database MCP launchers', {
                    count: migratedMysqlMcpEntries,
                });
            }
        }
        catch (error) {
            console.warn('[connectors] failed to migrate database MCP launchers', error);
        }
    }
    if (!options.runtimeReady)
        migrateDatabases();
    const oauthDependencies = {
        fetchFn: options.fetch,
        openExternal: async (url) => {
            if (closed)
                throw new Error('连接器服务已关闭');
            return options.openExternal(url);
        },
        readMcpConfig: () => ({
            configPath: manager.paths.connectorStatePath,
            content: JSON.stringify(manager.readConnectorsMcpConfig()),
            exists: node_fs_1.default.existsSync(manager.paths.connectorStatePath),
        }),
        writeMcpConfig: (content) => ({
            configPath: manager.paths.connectorStatePath,
            content: manager.writeConnectorsMcpConfig(JSON.parse(content)),
        }),
    };
    const mcp = (0, mcpHost_1.createClientMcpHost)(manager, options.runtimeReady);
    const oauthRegistry = new oauthProviderRegistry_1.OAuthProviderRegistry(oauthProviders_1.OAUTH_PROVIDERS, oauthDependencies);
    const tmeet = new tmeetConnector_1.TmeetConnector();
    const kdocs = new kdocsConnector_1.KdocsConnector();
    const service = new connectorService_1.ConnectorService(manager, oauthRegistry.adapters, undefined, { tmeet, kdocs }, connectorSkillDependencies_1.ensureConnectorSkillReady);
    boxAgentManager_1.boxAgentManager.setConnectorRuntimeProvider(() => service.getRuntimeSnapshot());
    let initialization, initializationError;
    let snapshotRevision = 0;
    const pending = new Set();
    function track(request) {
        const tracked = Promise.resolve(request);
        pending.add(tracked);
        void tracked.then(() => pending.delete(tracked), () => pending.delete(tracked));
        return tracked;
    }
    function snapshot() {
        return {
            revision: ++snapshotRevision,
            configs: service.getConfigs(),
            states: service.getStates(),
            initialized: service.isInitializationComplete(),
            oauthAvailable: options.oauthAvailable(),
            oauthRegistrationSupported: options.oauthRegistrationSupported(),
            ...(initializationError ? { error: initializationError } : {}),
        };
    }
    function emit() {
        if (closed)
            return;
        try {
            options.emit(snapshot());
        }
        catch {
            /* A detached view cannot change an operation's result. */
        }
    }
    tmeet.setOnChanged(emit);
    kdocs.setOnChanged(emit);
    function initialize(retry = false) {
        if (closed)
            return Promise.reject(new Error('连接器服务已关闭'));
        if (retry && initializationError)
            initialization = undefined;
        const prepare = () => {
            if (closed)
                return Promise.resolve();
            if (options.runtimeReady)
                migrateDatabases();
            return service.doInit();
        };
        initialization ??= track((options.runtimeReady ? options.runtimeReady.then(prepare) : prepare())
            .then(() => {
            initializationError = undefined;
            if (!closed) {
                tmeet.startPolling();
                kdocs.startPolling();
            }
        })
            .catch(error => {
            initializationError = error instanceof Error ? error.message : '连接器初始化失败';
        })
            .finally(emit));
        return initialization;
    }
    oauthRegistry.onStatusChanged((id, status) => {
        emit();
        if (!closed && status.state === 'ready')
            void track(service
                .tryReconnect(id)
                .then(emit)
                .catch(() => emit()));
    });
    function id(payload) {
        if (typeof payload.id !== 'string')
            throw new Error('缺少连接器 ID');
        const id = (0, connectorRegistry_1.normalizeConnectorId)(payload.id);
        (0, connectorRegistry_1.getConnectorDefinition)(id);
        return id;
    }
    function assertOpen(check) {
        if (closed)
            throw new Error('连接器服务已关闭');
        check();
    }
    return {
        initialize,
        async promptMeta(selection) {
            const validated = (0, connectorSelection_1.connectorSelectionMeta)(selection, {
                configs: service.getConfigs(),
                states: service.getStates(),
            });
            try {
                if (closed || !service.isInitializationComplete())
                    throw new Error('连接器尚未就绪');
                const states = await track(service.refreshStates());
                if (closed)
                    throw new Error('连接器服务已关闭');
                return (0, connectorSelection_1.connectorSelectionMeta)(selection, { configs: service.getConfigs(), states });
            }
            catch {
                return {
                    selected_connector_ids: validated.selected_connector_ids,
                    connector_status_unavailable: true,
                };
            }
        },
        async scheduleStatuses(connectorIds) {
            if (closed || !service.isInitializationComplete())
                return undefined;
            const states = await track(service.refreshStates());
            if (closed)
                return undefined;
            return (0, connector_status_1.buildLocalAgentConnectorStatuses)(service.getConfigs(), states, connectorIds);
        },
        initializeSaved() {
            return service.getStates().some(state => state.configured && state.enabled)
                ? initialize()
                : Promise.resolve();
        },
        register(handle) {
            mcp.register(handle);
            handle('desktop-client:register-connector-oauth', async (_payload, check) => {
                assertOpen(check);
                if (!options.oauthRegistrationSupported())
                    throw new Error('开发入口不修改系统协议关联，请使用安装版客户端');
                const registered = await track(options.registerOAuth());
                assertOpen(check);
                emit();
                return registered;
            });
            handle('desktop-client:get-connectors', async (_payload, check) => {
                await initialize(true);
                assertOpen(check);
                try {
                    await track(service.refreshStates());
                }
                catch (error) {
                    initializationError = error instanceof Error ? error.message : '连接器状态读取失败';
                }
                assertOpen(check);
                return snapshot();
            });
            handle('desktop-client:connect-connector', async (payload, check) => {
                const connectorId = id(payload), definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
                assertOpen(check);
                if (definition.auth_mode === 'oauth' && !options.oauthAvailable()) {
                    if (!options.oauthRegistrationSupported())
                        throw new Error('当前启动方式不支持 OAuth 回调，请使用支持协议注册的客户端');
                    if (!(await track(options.registerOAuth())))
                        return;
                    assertOpen(check);
                    if (!options.oauthAvailable())
                        throw new Error('OAuth 回调注册未生效，请重试');
                    emit();
                }
                if (payload.credential !== undefined &&
                    (typeof payload.credential !== 'string' || payload.credential.length > 65536))
                    throw new Error('连接凭据无效或过长');
                await initialize();
                assertOpen(check);
                try {
                    return await track(service.connect(connectorId, {
                        credential: payload.credential,
                    }));
                }
                finally {
                    emit();
                }
            });
            handle('desktop-client:disconnect-connector', async (payload, check) => {
                const connectorId = id(payload);
                await initialize();
                assertOpen(check);
                try {
                    return await track(service.disconnect(connectorId));
                }
                finally {
                    emit();
                }
            });
            handle('desktop-client:set-connector-enabled', async (payload, check) => {
                const connectorId = id(payload);
                if (typeof payload.enabled !== 'boolean')
                    throw new Error('连接器开关无效');
                await initialize();
                assertOpen(check);
                try {
                    return await track(service.setEnabled(connectorId, payload.enabled));
                }
                finally {
                    emit();
                }
            });
            handle('desktop-client:cancel-connector-authorization', (payload, check) => {
                assertOpen(check);
                const state = service.cancelConnect(id(payload));
                emit();
                return state;
            });
            handle('desktop-client:open-connector-console', async (payload, check) => {
                const url = (0, connectorRegistry_1.getConnectorDefinition)(id(payload)).consoleUrl;
                if (!url || new URL(url).protocol !== 'https:')
                    throw new Error('此连接器没有可用的控制台地址');
                assertOpen(check);
                await track(options.openExternal(url));
            });
        },
        async handleCallback(url) {
            if (closed)
                return false;
            const oauth = oauthRegistry.findCallbackManager(url);
            if (!oauth)
                return false;
            await track(oauth.handleCallback(url));
            emit();
            return true;
        },
        retire() {
            closed = true;
            tmeet.dispose();
            kdocs.dispose();
            mcp.retire();
            oauthRegistry.onStatusChanged(() => { });
            oauthRegistry.dispose();
        },
        async settled() {
            await Promise.allSettled([...pending, tmeet.settled(), kdocs.settled()]);
            oauthRegistry.dispose();
        },
    };
}
//# sourceMappingURL=connectorHost.js.map