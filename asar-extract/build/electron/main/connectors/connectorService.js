"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectorService = void 0;
exports.areAllConnectorServersConnected = areAllConnectorServersConnected;
exports.buildConnectorRuntimeSource = buildConnectorRuntimeSource;
const connectorCredentialStore_1 = require("./connectorCredentialStore");
const connectorRegistry_1 = require("./connectorRegistry");
const connectorSkillManager_1 = require("./connectorSkillManager");
const laiyeAdpConnector_1 = require("./laiyeAdpConnector");
const laiyeAdpInstaller_1 = require("./laiyeAdpInstaller");
function isOAuthConnectorAdapter(value) {
    return Boolean(value &&
        typeof value === 'object' &&
        typeof value.getStatus === 'function');
}
const DEFAULT_CREDENTIAL_STORE = {
    read: connectorCredentialStore_1.readConnectorCredential,
    write: connectorCredentialStore_1.writeConnectorCredential,
    clear: connectorCredentialStore_1.clearConnectorCredential,
};
function areAllConnectorServersConnected(expectedServerNames, runtime) {
    if (!expectedServerNames.length)
        return false;
    const stateByName = new Map(runtime.map(item => [item.name, item.state]));
    return (stateByName.size === expectedServerNames.length &&
        expectedServerNames.every(name => stateByName.get(name) === 'connected'));
}
function normalizeBearerToken(value) {
    return value
        .trim()
        .replace(/^Bearer\s+/i, '')
        .trim();
}
function normalizeConnectorServerUrl(value) {
    if (typeof value !== 'string' || !value.trim())
        return null;
    try {
        const parsed = new URL(value.trim());
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
            return null;
        return parsed.toString();
    }
    catch {
        return null;
    }
}
/**
 * Build the host-managed Connector runtime source from bundled definitions.
 *
 * Persisted Connector state may only contribute user-owned runtime fields.
 * Official endpoints, transports, metadata and static headers always come from
 * the bundled Connector payload, and unknown servers are discarded.
 */
function buildConnectorRuntimeSource(config) {
    const existingServers = config.mcpServers ?? {};
    const rebuiltServers = {};
    for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
        if (definition.type !== 'mcp')
            continue;
        const templateServers = (0, connectorRegistry_1.buildMcpConnectorConfig)(definition).mcpServers;
        for (const name of definition.mcpServerNames) {
            const existing = existingServers[name];
            const template = templateServers[name];
            if (!existing || !template)
                continue;
            const rebuilt = {
                ...template,
                _connectorId: definition.id,
                _connectorName: definition.name,
                disabled: existing.disabled === true,
            };
            if (definition.credential?.kind === 'bearer-token') {
                rebuilt.credentialRef = (0, connectorCredentialStore_1.connectorCredentialRef)(definition.id);
            }
            else if (definition.credential?.kind === 'server-url') {
                const url = normalizeConnectorServerUrl(existing.url);
                if (!url)
                    continue;
                rebuilt.url = url;
            }
            rebuiltServers[name] = rebuilt;
        }
    }
    return { mcpServers: rebuiltServers };
}
function applyCredential(connectorId, config, credential) {
    const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
    const servers = { ...(buildConnectorRuntimeSource(config).mcpServers ?? {}) };
    const template = (0, connectorRegistry_1.buildMcpConnectorConfig)(definition).mcpServers;
    for (const name of definition.mcpServerNames) {
        const bundled = template[name] ?? {};
        if (definition.credential?.kind === 'bearer-token') {
            const token = normalizeBearerToken(credential);
            if (!token)
                throw new Error(`${definition.name} Token 不能为空`);
            const headers = {
                ...(bundled.headers ?? {}),
            };
            delete headers.Authorization;
            delete headers.authorization;
            servers[name] = {
                ...bundled,
                _connectorId: connectorId,
                _connectorName: definition.name,
                credentialRef: (0, connectorCredentialStore_1.connectorCredentialRef)(connectorId),
                ...(Object.keys(headers).length ? { headers } : {}),
                disabled: false,
            };
        }
        else if (definition.credential?.kind === 'environment-token') {
            if (!credential.trim())
                throw new Error('连接凭证不能为空');
            servers[name] = {
                ...bundled,
                _connectorId: connectorId,
                _connectorName: definition.name,
                disabled: false,
            };
        }
        else if (definition.credential?.kind === 'server-url') {
            const url = normalizeConnectorServerUrl(credential);
            if (!url) {
                throw new Error(`${definition.name} MCP 服务 URL 必须是安全的 HTTPS 地址`);
            }
            servers[name] = {
                ...bundled,
                _connectorId: connectorId,
                _connectorName: definition.name,
                type: 'streamable_http',
                url,
                disabled: false,
            };
        }
        else if (definition.auth_mode === 'mcp' &&
            !definition.credential &&
            !definition.auth_adapter) {
            servers[name] = {
                ...bundled,
                _connectorId: connectorId,
                _connectorName: definition.name,
                disabled: false,
            };
        }
    }
    return { ...config, mcpServers: servers };
}
class ConnectorService {
    manager;
    credentials;
    ensureSkillReady;
    operations = new Map();
    initializationComplete = false;
    restoringStartup = false;
    oauthAdapters;
    cliAdapters;
    constructor(manager, oauthAdapters, credentials = DEFAULT_CREDENTIAL_STORE, cliAdapters = {}, ensureSkillReady = async () => { }) {
        this.manager = manager;
        this.credentials = credentials;
        this.ensureSkillReady = ensureSkillReady;
        this.oauthAdapters = isOAuthConnectorAdapter(oauthAdapters)
            ? { 'qixin-oauth': oauthAdapters }
            : oauthAdapters;
        this.cliAdapters = cliAdapters;
    }
    getOAuthAdapter(authAdapter) {
        return authAdapter ? (this.oauthAdapters[authAdapter] ?? null) : null;
    }
    rebuildRuntimeSource() {
        return buildConnectorRuntimeSource(this.manager.readConnectorsMcpConfig());
    }
    getConfigs() {
        return connectorRegistry_1.CONNECTOR_REGISTRY.map(connectorRegistry_1.toConnectorConfigDto);
    }
    isInitializationComplete() {
        return this.initializationComplete;
    }
    /** Freshly read durable credentials for each new ACP process, never cache tokens. */
    getRuntimeSnapshot() {
        const config = this.rebuildRuntimeSource();
        const credentials = [];
        for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
            if (definition.type !== 'mcp')
                continue;
            if (!definition.mcpServerNames.some(name => config.mcpServers?.[name]?.disabled === false))
                continue;
            try {
                const credential = this.getRuntimeCredential(definition.id);
                if (credential)
                    credentials.push(credential);
            }
            catch {
                console.warn('[connectors] unable to restore saved credential', definition.id);
            }
        }
        return { credentials, ...(this.initializationComplete ? { config } : {}) };
    }
    getStates() {
        const connectorConfig = this.manager.readConnectorsMcpConfig();
        const servers = connectorConfig.mcpServers ?? {};
        return connectorRegistry_1.CONNECTOR_REGISTRY.map(definition => {
            if (definition.type === 'cli') {
                return (this.cliAdapters[definition.id]?.getState() ?? {
                    connectorId: definition.id,
                    status: 'disconnected',
                    configured: false,
                    enabled: false,
                });
            }
            const oauthAdapter = this.getOAuthAdapter(definition.auth_adapter);
            if (oauthAdapter) {
                const status = oauthAdapter.getStatus();
                const authorizing = status.state === 'authorizing' || status.state === 'exchanging';
                const runtime = this.manager.getConnectorStatuses(definition.id);
                // The previous MCP attempt is stale while a new OAuth authorization is pending.
                const failed = authorizing ? undefined : runtime.find(item => item.state === 'failed');
                const connected = status.enabled &&
                    status.state === 'ready' &&
                    areAllConnectorServersConnected(definition.mcpServerNames, runtime);
                return {
                    connectorId: definition.id,
                    status: connected
                        ? 'connected'
                        : authorizing
                            ? 'authorizing'
                            : status.state === 'needs_reauth'
                                ? 'unauthorized'
                                : status.state === 'error' || failed
                                    ? 'error'
                                    : status.state === 'ready' && status.enabled
                                        ? 'connecting'
                                        : 'disconnected',
                    configured: status.configured,
                    enabled: status.enabled,
                    toolCount: runtime.reduce((total, item) => total + item.toolCount, 0),
                    ...(status.error
                        ? { error: { code: 'OAUTH', message: status.error } }
                        : failed?.error
                            ? { error: { code: 'MCP_CONNECT', message: failed.error } }
                            : {}),
                };
            }
            const owned = definition.mcpServerNames.map(name => servers[name]).filter(Boolean);
            const configured = owned.length === definition.mcpServerNames.length;
            const enabled = configured && owned.every(server => server.disabled !== true);
            const runtime = this.manager.getConnectorStatuses(definition.id);
            const failed = runtime.find(item => item.state === 'failed');
            const waitingForCredential = enabled && runtime.some(item => item.error === 'Waiting for host credential');
            const connected = enabled && areAllConnectorServersConnected(definition.mcpServerNames, runtime);
            return {
                connectorId: definition.id,
                status: connected
                    ? 'connected'
                    : failed
                        ? 'error'
                        : waitingForCredential
                            ? this.initializationComplete
                                ? 'unauthorized'
                                : 'connecting'
                            : 'disconnected',
                configured,
                enabled,
                toolCount: runtime.reduce((total, item) => total + item.toolCount, 0),
                ...(failed?.error
                    ? { error: { code: 'MCP_CONNECT', message: failed.error } }
                    : waitingForCredential && this.initializationComplete
                        ? {
                            error: {
                                code: 'CREDENTIAL_UNAVAILABLE',
                                message: '已保存凭证未能恢复，请重新连接。',
                            },
                        }
                        : {}),
            };
        });
    }
    async refreshStates() {
        // CLI adapters publish startup, explicit-operation and periodic probe results.
        // Reading a page/prompt snapshot must not launch another auth-status process.
        await this.manager.refreshStatuses();
        return this.getStates();
    }
    runOpExclusive(connectorId, operation) {
        const previous = this.operations.get(connectorId) ?? Promise.resolve();
        const current = previous.catch(() => undefined).then(operation);
        this.operations.set(connectorId, current);
        const clear = () => {
            if (this.operations.get(connectorId) === current)
                this.operations.delete(connectorId);
        };
        void current.then(clear, clear);
        return current;
    }
    connect(connectorId, input = {}) {
        return this.runOpExclusive(connectorId, async () => {
            const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
            if (definition.requiredSkill)
                await this.ensureSkillReady(connectorId);
            if (definition.type === 'cli') {
                const adapter = this.cliAdapters[connectorId];
                if (!adapter)
                    throw new Error(`${definition.name} CLI 不可用`);
                const state = await adapter.connect();
                if (definition.skills.length) {
                    try {
                        await (0, connectorSkillManager_1.installSkills)(connectorId);
                    }
                    catch (error) {
                        await adapter.setEnabled(false);
                        throw error;
                    }
                }
                return state;
            }
            const oauthAdapter = this.getOAuthAdapter(definition.auth_adapter);
            if (oauthAdapter) {
                await oauthAdapter.startAuthorization();
                return this.getStates().find(item => item.connectorId === connectorId);
            }
            const publicConnector = definition.auth_mode === 'mcp' && !definition.credential && !definition.auth_adapter;
            if (!publicConnector && (!definition.credential || typeof input.credential !== 'string')) {
                throw new Error(`${definition.name} 缺少连接凭证`);
            }
            if (definition.credential?.kind === 'environment-token') {
                if (!input.credential?.trim())
                    throw new Error('连接凭证不能为空');
                await (0, laiyeAdpInstaller_1.ensureLaiyeAdpInstalled)();
            }
            const previous = this.rebuildRuntimeSource();
            const previouslyConfigured = definition.mcpServerNames.every(name => previous.mcpServers?.[name]);
            const previousCredential = definition.credential?.kind === 'environment-token'
                ? await (0, laiyeAdpConnector_1.readLaiyeAdpCredential)()
                : this.credentials.read(connectorId);
            try {
                if (definition.credential?.kind === 'environment-token') {
                    const token = input.credential.trim();
                    if (!token)
                        throw new Error('连接凭证不能为空');
                    await (0, laiyeAdpConnector_1.writeLaiyeAdpCredential)(token);
                    await (0, laiyeAdpConnector_1.verifyLaiyeAdpCredential)();
                }
                if (definition.credential?.kind === 'bearer-token') {
                    const token = normalizeBearerToken(input.credential);
                    if (!token)
                        throw new Error(`${definition.name} Token 不能为空`);
                    this.credentials.write(connectorId, token);
                    const injected = await this.manager.setCredential((0, connectorCredentialStore_1.connectorCredentialRef)(connectorId), {
                        Authorization: `Bearer ${token}`,
                    });
                    if (!injected.success)
                        throw new Error(injected.error || '连接器凭证注入失败');
                }
                // Other connectors may have changed while credential injection awaited ACP.
                const next = applyCredential(connectorId, this.rebuildRuntimeSource(), input.credential ?? '');
                this.manager.writeConnectorsMcpConfig(next);
                const refreshed = await this.manager.reconcile('connector', connectorId);
                if (!refreshed.success)
                    throw new Error(refreshed.error || 'Connector MCP 刷新失败');
                const state = this.getStates().find(item => item.connectorId === connectorId);
                if (state.status !== 'connected') {
                    throw new Error(state.error?.message || `${definition.name} MCP 握手未完成`);
                }
                if (definition.skills.length)
                    await (0, connectorSkillManager_1.installSkills)(connectorId);
                return state;
            }
            catch (error) {
                const current = this.rebuildRuntimeSource();
                const servers = { ...(current.mcpServers ?? {}) };
                // Roll back this connector only; never restore another connector's old state.
                for (const name of definition.mcpServerNames) {
                    const previousServer = previous.mcpServers?.[name];
                    if (previousServer)
                        servers[name] = previousServer;
                    else
                        delete servers[name];
                }
                this.manager.writeConnectorsMcpConfig({ ...current, mcpServers: servers });
                if (definition.credential?.kind === 'environment-token') {
                    if (previousCredential)
                        await (0, laiyeAdpConnector_1.writeLaiyeAdpCredential)(previousCredential);
                    else
                        this.credentials.clear(connectorId);
                }
                if (definition.credential?.kind === 'bearer-token') {
                    if (previousCredential) {
                        this.credentials.write(connectorId, previousCredential);
                        await this.manager.setCredential((0, connectorCredentialStore_1.connectorCredentialRef)(connectorId), {
                            Authorization: `Bearer ${previousCredential}`,
                        });
                    }
                    else {
                        this.credentials.clear(connectorId);
                        await this.manager.clearCredential((0, connectorCredentialStore_1.connectorCredentialRef)(connectorId));
                    }
                }
                await this.manager.reconcile('connector', connectorId);
                if (!previouslyConfigured && definition.skills.length)
                    await (0, connectorSkillManager_1.disableSkills)(connectorId);
                throw error;
            }
        });
    }
    disconnect(connectorId) {
        return this.runOpExclusive(connectorId, async () => {
            const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
            if (definition.type === 'cli') {
                const adapter = this.cliAdapters[connectorId];
                if (!adapter)
                    throw new Error(`${definition.name} CLI 不可用`);
                const state = await adapter.unbind();
                if (definition.skills.length)
                    await (0, connectorSkillManager_1.disableSkills)(connectorId);
                return state;
            }
            const oauthAdapter = this.getOAuthAdapter(definition.auth_adapter);
            if (oauthAdapter) {
                oauthAdapter.unbind();
                await this.manager.clearCredential((0, connectorCredentialStore_1.connectorCredentialRef)(connectorId));
            }
            else {
                const config = this.rebuildRuntimeSource();
                const servers = { ...(config.mcpServers ?? {}) };
                for (const name of definition.mcpServerNames)
                    delete servers[name];
                this.manager.writeConnectorsMcpConfig({ ...config, mcpServers: servers });
                if (definition.credential?.kind === 'environment-token')
                    this.credentials.clear(connectorId);
                if (definition.credential?.kind === 'bearer-token') {
                    this.credentials.clear(connectorId);
                    await this.manager.clearCredential((0, connectorCredentialStore_1.connectorCredentialRef)(connectorId));
                }
            }
            if (definition.skills.length)
                await (0, connectorSkillManager_1.disableSkills)(connectorId);
            await this.manager.reconcile('connector', connectorId);
            return this.getStates().find(item => item.connectorId === connectorId);
        });
    }
    setEnabled(connectorId, enabled) {
        return this.runOpExclusive(connectorId, async () => {
            const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
            if (enabled && definition.requiredSkill)
                await this.ensureSkillReady(connectorId);
            if (enabled && definition.credential?.kind === 'environment-token') {
                await (0, laiyeAdpInstaller_1.ensureLaiyeAdpInstalled)();
                await (0, laiyeAdpConnector_1.verifyLaiyeAdpCredential)();
            }
            if (definition.type === 'cli') {
                const adapter = this.cliAdapters[connectorId];
                if (!adapter)
                    throw new Error(`${definition.name} CLI 不可用`);
                const state = await adapter.setEnabled(enabled);
                if (definition.skills.length) {
                    if (enabled) {
                        try {
                            await (0, connectorSkillManager_1.installSkills)(connectorId);
                        }
                        catch (error) {
                            await adapter.setEnabled(false);
                            throw error;
                        }
                    }
                    else {
                        await (0, connectorSkillManager_1.disableSkills)(connectorId);
                    }
                }
                return state;
            }
            const oauthAdapter = this.getOAuthAdapter(definition.auth_adapter);
            if (oauthAdapter) {
                await oauthAdapter.setEnabled(enabled);
                this.rebuildRuntimeSource();
            }
            else {
                const config = this.rebuildRuntimeSource();
                const servers = { ...(config.mcpServers ?? {}) };
                for (const name of definition.mcpServerNames) {
                    if (!servers[name])
                        throw new Error(`${definition.name} 尚未连接`);
                    servers[name] = { ...servers[name], disabled: !enabled };
                }
                this.manager.writeConnectorsMcpConfig({ ...config, mcpServers: servers });
            }
            if (!enabled && !definition.requiredSkill)
                await (0, connectorSkillManager_1.disableSkills)(connectorId);
            if (enabled)
                await this.restoreRuntimeCredential(definition.id);
            await this.manager.reconcile('connector', connectorId);
            const state = this.getStates().find(item => item.connectorId === connectorId);
            if (enabled && state.status === 'connected' && definition.skills.length) {
                await (0, connectorSkillManager_1.installSkills)(connectorId);
            }
            return state;
        });
    }
    cancelConnect(connectorId) {
        const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
        if (definition.type === 'cli') {
            this.cliAdapters[connectorId]?.cancelAuthorization();
            return this.getStates().find(item => item.connectorId === connectorId);
        }
        this.getOAuthAdapter(definition.auth_adapter)?.cancelAuthorization();
        return this.getStates().find(item => item.connectorId === connectorId);
    }
    tryReconnect(connectorId) {
        // OAuth restore emits ready while other credentials are still being read.
        // Startup owns the single initial source publication.
        if (this.restoringStartup) {
            return Promise.resolve(this.getStates().find(item => item.connectorId === connectorId));
        }
        return this.runOpExclusive(connectorId, async () => {
            const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
            if (definition.type === 'cli') {
                await this.cliAdapters[connectorId]?.refresh(true);
                const state = this.getStates().find(item => item.connectorId === connectorId);
                if (state.status === 'connected' && definition.skills.length)
                    await (0, connectorSkillManager_1.installSkills)(connectorId);
                return state;
            }
            this.rebuildRuntimeSource();
            await this.restoreRuntimeCredential(connectorId);
            await this.manager.reconcile('connector', connectorId);
            const state = this.getStates().find(item => item.connectorId === connectorId);
            if (state.status === 'connected' && definition.skills.length)
                await (0, connectorSkillManager_1.installSkills)(connectorId);
            return state;
        });
    }
    async doInit(options = {}) {
        this.restoringStartup = true;
        try {
            const migration = this.manager.migrateLegacyConfig();
            this.migratePlaintextConnectorCredentials(migration.legacyConnectorConfig);
            this.manager.finalizeLegacyConnectorMigration();
            await Promise.allSettled(Array.from(new Set(Object.values(this.oauthAdapters)), adapter => adapter.restore()));
            await Promise.allSettled(Object.values(this.cliAdapters).map(adapter => adapter.refresh()));
            this.rebuildRuntimeSource();
            // 安装期间只恢复持久化配置；新 ACP 进程会通过 getRuntimeSnapshot 恢复凭证和 MCP。
            if (options.canRestoreRuntime && !options.canRestoreRuntime())
                return;
            await Promise.all(connectorRegistry_1.CONNECTOR_REGISTRY.map(async (definition) => {
                try {
                    await this.restoreRuntimeCredential(definition.id);
                }
                catch {
                    console.warn('[connectors] startup credential restore failed', definition.id);
                }
            }));
            await this.manager.reconcile('connector');
            await this.manager.reconcile('system');
            for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
                const state = this.getStates().find(item => item.connectorId === definition.id);
                if (state?.status === 'connected' && definition.skills.length)
                    await (0, connectorSkillManager_1.installSkills)(definition.id);
                else if (definition.skills.length)
                    await (0, connectorSkillManager_1.disableSkills)(definition.id);
            }
        }
        finally {
            // A completed attempt is the UI boundary: statuses are now final for this
            // startup even when one connector failed to restore.
            this.initializationComplete = true;
            this.restoringStartup = false;
        }
    }
    async restoreRuntimeCredential(connectorId) {
        const credential = this.getRuntimeCredential(connectorId);
        if (!credential)
            return;
        const result = await this.manager.setCredential(credential.credentialRef, credential.headers);
        if (!result.success)
            throw new Error(`${connectorId} 凭证恢复失败`);
    }
    getRuntimeCredential(connectorId) {
        const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
        const oauthAdapter = this.getOAuthAdapter(definition.auth_adapter);
        if (oauthAdapter) {
            return oauthAdapter.getStatus().state === 'ready'
                ? oauthAdapter.getRuntimeCredential()
                : null;
        }
        if (definition.credential?.kind !== 'bearer-token')
            return null;
        const token = this.credentials.read(connectorId);
        if (!token)
            return null;
        return {
            credentialRef: (0, connectorCredentialStore_1.connectorCredentialRef)(connectorId),
            headers: {
                Authorization: `Bearer ${normalizeBearerToken(token)}`,
            },
        };
    }
    migratePlaintextConnectorCredentials(config) {
        const servers = { ...(config.mcpServers ?? {}) };
        for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
            if (definition.credential?.kind !== 'bearer-token')
                continue;
            for (const name of definition.mcpServerNames) {
                const server = servers[name];
                if (!server)
                    continue;
                const headers = { ...(server.headers ?? {}) };
                const authorization = headers.Authorization ?? headers.authorization;
                const hasPlaintextCredential = typeof authorization === 'string' && Boolean(normalizeBearerToken(authorization));
                const hasAuthorizationHeader = Object.prototype.hasOwnProperty.call(headers, 'Authorization') ||
                    Object.prototype.hasOwnProperty.call(headers, 'authorization');
                if (!hasPlaintextCredential && !hasAuthorizationHeader)
                    continue;
                if (typeof authorization === 'string' && normalizeBearerToken(authorization)) {
                    this.credentials.write(definition.id, normalizeBearerToken(authorization));
                }
            }
        }
    }
}
exports.ConnectorService = ConnectorService;
//# sourceMappingURL=connectorService.js.map