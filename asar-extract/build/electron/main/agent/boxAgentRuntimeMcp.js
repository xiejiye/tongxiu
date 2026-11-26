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
exports.BOX_AGENT_BOOTSTRAP_MCP_CONFIG_ARG = exports.BOX_AGENT_MANAGED_MCP_CONFIG_VERSION = exports.BOX_AGENT_WEB_EXTRACT_MCP_NAME = void 0;
exports.readManagedMcpBootstrapRuntime = readManagedMcpBootstrapRuntime;
exports.readBundledRuntimeMcpServers = readBundledRuntimeMcpServers;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
exports.BOX_AGENT_WEB_EXTRACT_MCP_NAME = 'box-agent-web-extract';
exports.BOX_AGENT_MANAGED_MCP_CONFIG_VERSION = 1;
exports.BOX_AGENT_BOOTSTRAP_MCP_CONFIG_ARG = '--bootstrap-mcp-config';
const MCP_SERVER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const asRecord = (value) => value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null;
const isPathWithinRoot = (root, candidate) => {
    const relative = path.relative(root, candidate);
    return (relative !== '' &&
        relative !== '..' &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative));
};
const readRuntimeManifest = (runtimeDir) => {
    try {
        return asRecord(JSON.parse(fs.readFileSync(path.join(runtimeDir, 'manifest.json'), 'utf8')));
    }
    catch {
        return null;
    }
};
const resolveRuntimeEntry = (runtimeDir, entry) => {
    if (typeof entry !== 'string' || !entry.trim() || path.isAbsolute(entry))
        return null;
    let resolvedRuntimeDir;
    let resolvedCommand;
    try {
        resolvedRuntimeDir = fs.realpathSync(runtimeDir);
        resolvedCommand = fs.realpathSync(path.resolve(resolvedRuntimeDir, entry));
    }
    catch {
        return null;
    }
    if (!isPathWithinRoot(resolvedRuntimeDir, resolvedCommand))
        return null;
    return { runtimeDir: resolvedRuntimeDir, command: resolvedCommand };
};
function readManagedMcpBootstrapRuntime(runtimeDir) {
    const manifest = readRuntimeManifest(runtimeDir);
    if (!manifest || manifest.managed_mcp_config_version !== exports.BOX_AGENT_MANAGED_MCP_CONFIG_VERSION) {
        return null;
    }
    const resolved = resolveRuntimeEntry(runtimeDir, manifest.entry);
    if (!resolved)
        return null;
    return {
        command: resolved.command,
        args: [exports.BOX_AGENT_BOOTSTRAP_MCP_CONFIG_ARG],
    };
}
function readBundledRuntimeMcpServers(runtimeDir) {
    const manifest = readRuntimeManifest(runtimeDir);
    if (!manifest)
        return {};
    const rawServers = asRecord(manifest.mcp_servers);
    if (!rawServers)
        return {};
    const servers = {};
    for (const [name, value] of Object.entries(rawServers)) {
        const server = asRecord(value);
        const entry = typeof server?.entry === 'string' ? server.entry.trim() : '';
        const args = server?.args ?? [];
        if (!MCP_SERVER_NAME_PATTERN.test(name) ||
            server?.transport !== 'stdio' ||
            !entry ||
            path.isAbsolute(entry) ||
            !Array.isArray(args) ||
            !args.every(arg => typeof arg === 'string')) {
            continue;
        }
        const resolved = resolveRuntimeEntry(runtimeDir, entry);
        if (!resolved)
            continue;
        const managed = {
            description: `Box-Agent bundled MCP server: ${name}`,
            command: resolved.command,
            args: [...args],
            alwaysLoad: true,
            disabled: false,
        };
        if (name === exports.BOX_AGENT_WEB_EXTRACT_MCP_NAME) {
            managed.description =
                'Box-Agent Web Extract MCP - direct HTTP page extraction with configured-model summarization';
            managed.connect_timeout = 15;
            managed.execute_timeout = 240;
        }
        servers[name] = managed;
    }
    return servers;
}
//# sourceMappingURL=boxAgentRuntimeMcp.js.map