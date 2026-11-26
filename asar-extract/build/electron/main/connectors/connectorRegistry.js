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
exports.CONNECTOR_REGISTRY = void 0;
exports.normalizeConnectorId = normalizeConnectorId;
exports.resolveBundledConnectorsRoot = resolveBundledConnectorsRoot;
exports.getBundledConnectorsRoot = getBundledConnectorsRoot;
exports.getConnectorDefinition = getConnectorDefinition;
exports.toConnectorConfigDto = toConnectorConfigDto;
exports.buildMcpConnectorConfig = buildMcpConnectorConfig;
exports.buildCliConnectorConfig = buildCliConnectorConfig;
exports.buildConnectorConfig = buildConnectorConfig;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const laiyeAdpConnector_1 = require("./laiyeAdpConnector");
const CONNECTOR_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
function normalizeConnectorId(value) {
    const connectorId = value.trim().toLowerCase();
    if (!CONNECTOR_ID_PATTERN.test(connectorId)) {
        throw new Error(`连接器 id 非法：${value}`);
    }
    return connectorId;
}
function resolveBundledConnectorsRoot(isPackaged, appPath, resourcesPath = process.resourcesPath) {
    if (isPackaged && resourcesPath) {
        return path.join(resourcesPath, 'connectors');
    }
    return path.join(appPath, 'resources', 'connectors');
}
function getBundledConnectorsRoot() {
    return resolveBundledConnectorsRoot(electron_1.app?.isPackaged ?? false, electron_1.app?.getAppPath?.() ?? process.cwd());
}
function assertCatalogType(type, connectorId) {
    if (type !== 'mcp' && type !== 'cli') {
        throw new Error(`连接器 ${connectorId} 的 catalog type 必须是 mcp 或 cli`);
    }
}
function normalizeDefinition(raw) {
    if (!raw || typeof raw !== 'object' || !raw.id?.trim()) {
        throw new Error('Connector manifest 缺少有效 id');
    }
    const id = normalizeConnectorId(raw.id);
    assertCatalogType(raw.type, id);
    return { ...raw, id, type: raw.type, skills: raw.skills ?? [] };
}
function loadRegistry(root = getBundledConnectorsRoot()) {
    const manifestPath = path.join(root, 'manifest.json');
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!Array.isArray(parsed))
        throw new Error('Connector manifest 必须是数组');
    const definitions = parsed.map(item => normalizeDefinition(item));
    const ids = new Set();
    for (const definition of definitions) {
        if (ids.has(definition.id))
            throw new Error(`Connector manifest id 重复：${definition.id}`);
        ids.add(definition.id);
    }
    return definitions;
}
exports.CONNECTOR_REGISTRY = loadRegistry();
function getConnectorDefinition(connectorId) {
    const normalizedId = normalizeConnectorId(connectorId);
    const definition = exports.CONNECTOR_REGISTRY.find(item => item.id === normalizedId);
    if (!definition)
        throw new Error(`未知连接器：${connectorId}`);
    return definition;
}
function toConnectorConfigDto(definition) {
    return {
        id: definition.id,
        name: definition.name,
        description: definition.description,
        icon: definition.icon,
        type: definition.type,
        authMode: definition.auth_mode,
        consoleUrl: definition.consoleUrl,
        credential: definition.credential,
    };
}
function readPayload(definition, root) {
    const payloadPath = path.join(root, definition.id, definition.payload);
    const parsed = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`连接器 ${definition.id} payload 必须是 JSON 对象`);
    }
    return parsed;
}
function buildMcpConnectorConfig(definition, root = getBundledConnectorsRoot()) {
    const payload = readPayload(definition, root);
    const servers = payload.mcpServers;
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
        throw new Error(`连接器 ${definition.id} 的 mcp.json 缺少 mcpServers`);
    }
    if (definition.id === 'laiye-adp') {
        const server = servers['Laiye-ADP'];
        if (!server)
            throw new Error('Laiye ADP server definition missing');
        Object.assign(server, (0, laiyeAdpConnector_1.laiyeAdpLaunch)());
    }
    return {
        connectorId: definition.id,
        configId: `connector:${definition.id}`,
        type: 'mcp',
        mcpServers: servers,
    };
}
function buildCliConnectorConfig(definition, root = getBundledConnectorsRoot()) {
    return {
        connectorId: definition.id,
        configId: `connector:${definition.id}`,
        type: 'cli',
        cli: readPayload(definition, root),
    };
}
function buildConnectorConfig(rawType, definition, root = getBundledConnectorsRoot()) {
    if (rawType === 'skill-only') {
        throw new Error(`连接器 ${definition.id} 不支持 skill-only type`);
    }
    if (rawType === 'cli')
        return buildCliConnectorConfig(definition, root);
    return buildMcpConnectorConfig(definition, root);
}
//# sourceMappingURL=connectorRegistry.js.map