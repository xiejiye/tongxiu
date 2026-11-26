"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_MCP_NAMES = void 0;
exports.getConnectorForServerName = getConnectorForServerName;
exports.resolveMcpOwner = resolveMcpOwner;
exports.isReservedMcpServerName = isReservedMcpServerName;
exports.partitionUserMcpServers = partitionUserMcpServers;
exports.getReservedMcpServerNames = getReservedMcpServerNames;
const connectorRegistry_1 = require("./connectorRegistry");
exports.SYSTEM_MCP_NAMES = new Set([
    'playwright',
    'browser-gateway',
    'mcp-server-askecho-search-infinity',
    'box-agent-web-extract',
]);
function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
}
function getConnectorForServerName(name) {
    return connectorRegistry_1.CONNECTOR_REGISTRY.find(definition => definition.mcpServerNames.includes(name));
}
function matchesConnectorSignature(name, candidate, definition) {
    if (candidate._connectorId === definition.id)
        return true;
    if (definition.id === 'jiandaoyun') {
        try {
            const url = new URL(String(candidate.url || ''));
            return url.protocol === 'https:' && url.hostname.endsWith('.jiandaoyun.com');
        }
        catch {
            return false;
        }
    }
    const template = (0, connectorRegistry_1.buildMcpConnectorConfig)(definition, (0, connectorRegistry_1.getBundledConnectorsRoot)()).mcpServers[name];
    return (Boolean(template) && candidate.url === template.url && candidate.command === template.command);
}
function resolveMcpOwner(name, value) {
    if (exports.SYSTEM_MCP_NAMES.has(name))
        return { kind: 'system' };
    const definition = getConnectorForServerName(name);
    const candidate = asRecord(value);
    if (!definition) {
        return asRecord(candidate?._dbMeta)?.kind === 'database'
            ? { kind: 'system' }
            : { kind: 'user' };
    }
    if (candidate && matchesConnectorSignature(name, candidate, definition)) {
        return { kind: 'connector', connectorId: definition.id };
    }
    return { kind: 'conflict', connectorId: definition.id };
}
function isReservedMcpServerName(name) {
    return exports.SYSTEM_MCP_NAMES.has(name) || Boolean(getConnectorForServerName(name));
}
function partitionUserMcpServers(servers) {
    const entries = Object.entries(servers);
    return {
        user: Object.fromEntries(entries.filter(([name, server]) => ['user', 'conflict'].includes(resolveMcpOwner(name, server).kind))),
        managed: Object.fromEntries(entries.filter(([name, server]) => ['system', 'connector'].includes(resolveMcpOwner(name, server).kind))),
    };
}
function getReservedMcpServerNames() {
    return Array.from(new Set([
        ...exports.SYSTEM_MCP_NAMES,
        ...connectorRegistry_1.CONNECTOR_REGISTRY.flatMap(definition => definition.mcpServerNames),
    ])).sort();
}
//# sourceMappingURL=connectorOwnership.js.map