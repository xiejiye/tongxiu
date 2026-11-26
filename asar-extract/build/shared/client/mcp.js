"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isMcpRecord = isMcpRecord;
exports.parseMcpConfig = parseMcpConfig;
exports.appendMcpServers = appendMcpServers;
function isMcpRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
function parseMcpConfig(content) {
    let parsed;
    try {
        parsed = JSON.parse(content);
    }
    catch {
        throw new Error('invalidJson');
    }
    if (!isMcpRecord(parsed) || (parsed.mcpServers !== undefined && !isMcpRecord(parsed.mcpServers)))
        throw new Error('invalidConfig');
    const servers = parsed.mcpServers || {};
    if (Object.entries(servers).some(([name, server]) => !name.trim() || !isMcpRecord(server)))
        throw new Error('invalidConfig');
    return { ...parsed, mcpServers: servers };
}
/** Accept complete MCP JSON, a server map, or the named JSON fragment copied from a provider. */
function appendMcpServers(current, input, reserved) {
    const trimmed = input.trim().replace(/,\s*$/, '');
    let parsed;
    try {
        parsed = JSON.parse(trimmed.startsWith('{') ? trimmed : `{${trimmed}}`);
    }
    catch {
        throw new Error('invalidJson');
    }
    if (!isMcpRecord(parsed))
        throw new Error('invalidConfig');
    const incoming = parseMcpConfig(JSON.stringify(Object.hasOwn(parsed, 'mcpServers') ? parsed : { mcpServers: parsed })).mcpServers;
    if (!Object.keys(incoming).length)
        throw new Error('emptyInput');
    if (Object.keys(incoming).some(name => reserved.includes(name)))
        throw new Error('reserved');
    return { ...current, mcpServers: { ...current.mcpServers, ...incoming } };
}
//# sourceMappingURL=mcp.js.map