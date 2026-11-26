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
exports.ConnectorMcpManager = void 0;
exports.getConnectorMcpPaths = getConnectorMcpPaths;
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const connectorOwnership_1 = require("./connectorOwnership");
const connectorRegistry_1 = require("./connectorRegistry");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
function getConnectorMcpPaths() {
    const configRoot = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config');
    const connectorsRoot = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'connectors');
    return {
        userConfigPath: path.join(configRoot, 'mcp.json'),
        systemConfigPath: path.join(configRoot, 'mcp.system.json'),
        connectorStatePath: path.join(connectorsRoot, 'state.json'),
        legacyConnectorsConfigPath: path.join(connectorsRoot, 'default', 'mcp.json'),
    };
}
class InvalidMcpConfigError extends Error {
}
function asConfig(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new InvalidMcpConfigError('MCP 配置必须是 JSON 对象');
    }
    const config = value;
    if (config.mcpServers !== undefined &&
        (!config.mcpServers ||
            typeof config.mcpServers !== 'object' ||
            Array.isArray(config.mcpServers))) {
        throw new InvalidMcpConfigError('mcpServers 必须是 JSON 对象');
    }
    return config;
}
function parseConfig(content) {
    return asConfig(JSON.parse(content));
}
function readConfig(filePath) {
    try {
        return parseConfig(fs.readFileSync(filePath, 'utf8'));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return { mcpServers: {} };
        throw error;
    }
}
function stringifyConfig(config) {
    return `${JSON.stringify({ ...config, mcpServers: config.mcpServers ?? {} }, null, 4)}\n`;
}
function writeConfig(filePath, config) {
    const content = stringifyConfig(config);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', mode: 0o600 });
    const previousPath = `${filePath}.previous-${process.pid}-${Date.now()}`;
    const existed = fs.existsSync(filePath);
    try {
        if (existed)
            fs.renameSync(filePath, previousPath);
        fs.renameSync(temporaryPath, filePath);
        if (existed)
            fs.rmSync(previousPath, { force: true });
    }
    catch (error) {
        fs.rmSync(temporaryPath, { force: true });
        if (existed && fs.existsSync(previousPath) && !fs.existsSync(filePath)) {
            fs.renameSync(previousPath, filePath);
        }
        throw error;
    }
    fs.chmodSync(filePath, 0o600);
    return content;
}
function readConnectorState(filePath) {
    try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { version: 1, connectors: {} };
        }
        const value = parsed;
        if (!value.connectors || typeof value.connectors !== 'object') {
            return { version: 1, connectors: {} };
        }
        const connectors = {};
        for (const [connectorId, entry] of Object.entries(value.connectors)) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry))
                continue;
            const state = entry;
            connectors[connectorId] = {
                enabled: state.enabled === true,
                ...(typeof state.serverUrl === 'string' && state.serverUrl
                    ? { serverUrl: state.serverUrl }
                    : {}),
            };
        }
        return { version: 1, connectors };
    }
    catch (error) {
        if (error.code === 'ENOENT') {
            return { version: 1, connectors: {} };
        }
        throw error;
    }
}
function writeConnectorState(filePath, state) {
    const content = `${JSON.stringify(state, null, 2)}\n`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', mode: 0o600 });
    const previousPath = `${filePath}.previous-${process.pid}-${Date.now()}`;
    const existed = fs.existsSync(filePath);
    try {
        if (existed)
            fs.renameSync(filePath, previousPath);
        fs.renameSync(temporaryPath, filePath);
        if (existed)
            fs.rmSync(previousPath, { force: true });
    }
    catch (error) {
        fs.rmSync(temporaryPath, { force: true });
        if (existed && fs.existsSync(previousPath) && !fs.existsSync(filePath)) {
            fs.renameSync(previousPath, filePath);
        }
        throw error;
    }
    fs.chmodSync(filePath, 0o600);
}
function normalizeServerUrl(value) {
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
function materializeConnectorConfig(state) {
    const servers = {};
    for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
        if (definition.type !== 'mcp')
            continue;
        const connectorState = state.connectors[definition.id];
        if (!connectorState)
            continue;
        const templates = (0, connectorRegistry_1.buildMcpConnectorConfig)(definition).mcpServers;
        for (const name of definition.mcpServerNames) {
            const template = templates[name];
            if (!template)
                continue;
            const server = {
                ...template,
                _connectorId: definition.id,
                _connectorName: definition.name,
                disabled: !connectorState.enabled,
            };
            if (definition.credential?.kind === 'server-url') {
                const url = normalizeServerUrl(connectorState.serverUrl);
                if (!url)
                    continue;
                server.url = url;
            }
            servers[name] = server;
        }
    }
    return { mcpServers: servers };
}
function connectorStateFromConfig(config) {
    const servers = config.mcpServers ?? {};
    const connectors = {};
    for (const definition of connectorRegistry_1.CONNECTOR_REGISTRY) {
        if (definition.type !== 'mcp')
            continue;
        const configuredServers = definition.mcpServerNames.map(name => servers[name]).filter(Boolean);
        if (!configuredServers.length)
            continue;
        const entry = {
            enabled: configuredServers.length === definition.mcpServerNames.length &&
                configuredServers.every(server => server.disabled !== true),
        };
        if (definition.credential?.kind === 'server-url') {
            const url = configuredServers
                .map(server => normalizeServerUrl(server.url))
                .find((value) => Boolean(value));
            if (!url)
                continue;
            entry.serverUrl = url;
        }
        connectors[definition.id] = entry;
    }
    return { version: 1, connectors };
}
function snapshotFile(filePath) {
    const existed = fs.existsSync(filePath);
    return { path: filePath, existed, content: existed ? fs.readFileSync(filePath) : null };
}
function restoreFile(snapshot) {
    if (!snapshot.existed) {
        fs.rmSync(snapshot.path, { force: true });
        return;
    }
    fs.mkdirSync(path.dirname(snapshot.path), { recursive: true });
    fs.writeFileSync(snapshot.path, snapshot.content);
}
class ConnectorMcpManager {
    isRuntimeAvailable;
    paths;
    statuses = [];
    reconcileRuntime;
    replaceConnectorRuntimeSource;
    getRuntimeStatus;
    setRuntimeCredential;
    clearRuntimeCredential;
    constructor(options) {
        this.isRuntimeAvailable = options.isRuntimeAvailable ?? (() => true);
        this.paths = { ...getConnectorMcpPaths(), ...options.paths };
        this.reconcileRuntime = options.reconcile;
        this.replaceConnectorRuntimeSource = options.replaceConnectorSource;
        this.getRuntimeStatus = options.getStatus;
        this.setRuntimeCredential = options.setCredential;
        this.clearRuntimeCredential = options.clearCredential;
    }
    getUserConfig() {
        const exists = fs.existsSync(this.paths.userConfigPath);
        const config = readConfig(this.paths.userConfigPath);
        const { user, managed } = (0, connectorOwnership_1.partitionUserMcpServers)(config.mcpServers ?? {});
        return {
            configPath: this.paths.userConfigPath,
            content: stringifyConfig({ ...config, mcpServers: user }),
            exists,
            managedNames: [
                ...new Set([
                    ...(0, connectorOwnership_1.getReservedMcpServerNames)(),
                    ...Object.keys(managed),
                    ...Object.keys(this.readSystemMcpConfig().mcpServers ?? {}),
                ]),
            ],
            conflictNames: Object.keys(user).filter(name => (0, connectorOwnership_1.resolveMcpOwner)(name, user[name]).kind === 'conflict'),
        };
    }
    saveUserConfig(content) {
        const config = parseConfig(content);
        const current = readConfig(this.paths.userConfigPath);
        const systemNames = new Set(Object.keys(this.readSystemMcpConfig().mcpServers ?? {}));
        for (const [name, server] of Object.entries(config.mcpServers ?? {})) {
            if (systemNames.has(name))
                throw new Error(`MCP Server 名称“${name}”由应用管理，请更换名称`);
            if ((0, connectorOwnership_1.resolveMcpOwner)(name, server).kind === 'conflict' &&
                JSON.stringify(server) === JSON.stringify(current.mcpServers?.[name]))
                continue;
            if ((0, connectorOwnership_1.resolveMcpOwner)(name, server).kind !== 'user') {
                throw new Error(`MCP Server 名称“${name}”由应用管理，请更换名称`);
            }
        }
        const { managed } = (0, connectorOwnership_1.partitionUserMcpServers)(current.mcpServers ?? {});
        for (const name of Object.keys(config.mcpServers ?? {})) {
            if (Object.prototype.hasOwnProperty.call(managed, name)) {
                throw new Error(`MCP Server 名称“${name}”由应用管理`);
            }
        }
        // Reads expose only the user partition. Keep hidden legacy entries intact
        // until startup migration transfers their configuration and credentials.
        writeConfig(this.paths.userConfigPath, {
            ...config,
            mcpServers: { ...managed, ...config.mcpServers },
        });
        return {
            configPath: this.paths.userConfigPath,
            content: stringifyConfig(config),
        };
    }
    resetUserConfig() {
        let current;
        try {
            current = readConfig(this.paths.userConfigPath);
        }
        catch (error) {
            // Only an explicit reset may recover malformed JSON. Preserve the raw file first.
            if (!(error instanceof SyntaxError) && !(error instanceof InvalidMcpConfigError))
                throw error;
            fs.copyFileSync(this.paths.userConfigPath, `${this.paths.userConfigPath}.invalid-${Date.now()}.bak`, fs.constants.COPYFILE_EXCL);
            return {
                configPath: this.paths.userConfigPath,
                content: writeConfig(this.paths.userConfigPath, { mcpServers: {} }),
            };
        }
        return this.saveUserConfig(stringifyConfig({ ...current, mcpServers: {} }));
    }
    readConnectorsMcpConfig() {
        return materializeConnectorConfig(readConnectorState(this.paths.connectorStatePath));
    }
    writeConnectorsMcpConfig(config) {
        const state = connectorStateFromConfig(asConfig(config));
        writeConnectorState(this.paths.connectorStatePath, state);
        return stringifyConfig(materializeConnectorConfig(state));
    }
    readSystemMcpConfig() {
        return readConfig(this.paths.systemConfigPath);
    }
    writeSystemMcpConfig(config) {
        return writeConfig(this.paths.systemConfigPath, config);
    }
    async reconcile(source, connectorId) {
        // 所有配置已由调用方保存；环境就绪后的新 ACP 从最新配置恢复，不排队旧连接操作。
        if (!this.isRuntimeAvailable())
            return { success: true };
        const result = source === 'connector'
            ? connectorId
                ? await this.replaceConnectorRuntimeSource(this.readConnectorsMcpConfig(), [connectorId])
                : await this.replaceConnectorRuntimeSource(this.readConnectorsMcpConfig())
            : await this.reconcileRuntime(source);
        await this.refreshStatuses();
        return result;
    }
    async refreshStatuses() {
        if (!this.isRuntimeAvailable()) {
            this.statuses = [];
            return;
        }
        const status = await this.getRuntimeStatus();
        this.statuses = Array.isArray(status.servers) ? status.servers : [];
    }
    async setCredential(credentialRef, headers) {
        if (!this.isRuntimeAvailable())
            return { success: true };
        if (!this.setRuntimeCredential)
            return { success: false, error: 'Runtime 不支持临时凭证' };
        return this.setRuntimeCredential(credentialRef, headers);
    }
    async clearCredential(credentialRef) {
        if (!this.isRuntimeAvailable())
            return { success: true };
        if (!this.clearRuntimeCredential)
            return { success: true };
        return this.clearRuntimeCredential(credentialRef);
    }
    getUserStatuses() {
        const config = readConfig(this.paths.userConfigPath);
        return this.statuses.filter(status => status.owner === 'user' &&
            (0, connectorOwnership_1.resolveMcpOwner)(status.name, config.mcpServers?.[status.name]).kind === 'user');
    }
    getConnectorStatuses(connectorId) {
        return this.statuses.filter(status => status.owner === 'connector' && status.connectorId === connectorId);
    }
    getReservedNames() {
        return connectorRegistry_1.CONNECTOR_REGISTRY.flatMap(definition => definition.mcpServerNames.map(name => ({ name, displayName: definition.name })));
    }
    migrateLegacyConfig() {
        const snapshots = [
            snapshotFile(this.paths.userConfigPath),
            snapshotFile(this.paths.systemConfigPath),
            snapshotFile(this.paths.connectorStatePath),
        ];
        const userConfig = readConfig(this.paths.userConfigPath);
        const userServers = { ...(userConfig.mcpServers ?? {}) };
        const systemConfig = this.readSystemMcpConfig();
        const systemServers = { ...(systemConfig.mcpServers ?? {}) };
        const legacyConnectorConfig = readConfig(this.paths.legacyConnectorsConfigPath);
        const connectorServers = {
            ...(legacyConnectorConfig.mcpServers ?? {}),
            ...(this.readConnectorsMcpConfig().mcpServers ?? {}),
        };
        const movedSystem = [];
        const movedConnectors = [];
        const conflicts = [];
        for (const [name, server] of Object.entries(userServers)) {
            const owner = (0, connectorOwnership_1.resolveMcpOwner)(name, server);
            if (owner.kind === 'system') {
                if (!Object.prototype.hasOwnProperty.call(systemServers, name)) {
                    systemServers[name] = server;
                }
                delete userServers[name];
                movedSystem.push(name);
            }
            else if (owner.kind === 'connector') {
                const definition = connectorRegistry_1.CONNECTOR_REGISTRY.find(item => item.id === owner.connectorId);
                connectorServers[name] = {
                    ...server,
                    _connectorId: owner.connectorId,
                    ...(definition ? { _connectorName: definition.name } : {}),
                };
                delete userServers[name];
                movedConnectors.push(name);
            }
            else if (owner.kind === 'conflict') {
                conflicts.push(name);
            }
        }
        const combinedLegacyConnectorConfig = { mcpServers: connectorServers };
        const needsStateMigration = fs.existsSync(this.paths.legacyConnectorsConfigPath) || movedConnectors.length > 0;
        if (!movedSystem.length && !needsStateMigration) {
            return {
                movedSystem,
                movedConnectors,
                conflicts,
                legacyConnectorConfig: combinedLegacyConnectorConfig,
            };
        }
        const backupPath = `${this.paths.userConfigPath}.pre-connectors-p0.bak`;
        try {
            if (fs.existsSync(this.paths.userConfigPath) && !fs.existsSync(backupPath)) {
                fs.copyFileSync(this.paths.userConfigPath, backupPath);
            }
            this.writeSystemMcpConfig({ ...systemConfig, mcpServers: systemServers });
            this.writeConnectorsMcpConfig(combinedLegacyConnectorConfig);
            writeConfig(this.paths.userConfigPath, { ...userConfig, mcpServers: userServers });
        }
        catch (error) {
            for (const snapshot of snapshots)
                restoreFile(snapshot);
            throw error;
        }
        return {
            movedSystem,
            movedConnectors,
            conflicts,
            legacyConnectorConfig: combinedLegacyConnectorConfig,
        };
    }
    finalizeLegacyConnectorMigration() {
        fs.rmSync(this.paths.legacyConnectorsConfigPath, { force: true });
    }
}
exports.ConnectorMcpManager = ConnectorMcpManager;
//# sourceMappingURL=connectorMcpManager.js.map