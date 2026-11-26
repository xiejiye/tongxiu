"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientMcpHost = createClientMcpHost;
const node_fs_1 = __importDefault(require("node:fs"));
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const connectorOwnership_1 = require("../../connectors/connectorOwnership");
const userMcpHotReload_1 = require("../../connectors/userMcpHotReload");
const mcpConfigWatcher_1 = require("../../connectors/mcpConfigWatcher");
const mcpTypes_1 = require("./mcpTypes");
function createClientMcpHost(manager, runtimeReady) {
    let closed = false;
    function read() {
        try {
            return manager.getUserConfig();
        }
        catch {
            // Preserve invalid on-disk JSON so the advanced editor can repair it.
            return { content: node_fs_1.default.readFileSync(manager.paths.userConfigPath, 'utf8') };
        }
    }
    return {
        register(handle) {
            handle('desktop-client:get-mcp-config', async (_payload, check) => {
                let statuses = [];
                let runtime = 'stopped';
                if (boxAgentManager_1.boxAgentManager.isRunning()) {
                    try {
                        await manager.refreshStatuses();
                        statuses = manager.getUserStatuses();
                        runtime = 'running';
                    }
                    catch {
                        runtime = 'unavailable';
                    }
                }
                check();
                return {
                    content: read().content,
                    configPath: manager.paths.userConfigPath,
                    reservedNames: (0, connectorOwnership_1.getReservedMcpServerNames)(),
                    statuses,
                    runtime,
                };
            });
            handle('desktop-client:mutate-mcp-config', (payload, check) => {
                check();
                if (closed)
                    throw new Error('unavailable');
                const current = read();
                const reserved = (0, connectorOwnership_1.getReservedMcpServerNames)();
                if (['save', 'reset', 'edit', 'delete'].includes(String(payload.action)) &&
                    payload.expectedContent !== current.content)
                    throw new Error('conflict');
                let config = ['save', 'reset'].includes(String(payload.action))
                    ? (0, mcpTypes_1.parseMcpConfig)('{}')
                    : (0, mcpTypes_1.parseMcpConfig)(current.content);
                const name = typeof payload.name === 'string' ? payload.name : '';
                const server = Object.hasOwn(config.mcpServers, name) ? config.mcpServers[name] : undefined;
                switch (payload.action) {
                    case 'save':
                    case 'add': {
                        if (typeof payload.content !== 'string' || payload.content.length > 1024 * 1024)
                            throw new Error('invalidConfig');
                        config =
                            payload.action === 'save'
                                ? (0, mcpTypes_1.parseMcpConfig)(payload.content)
                                : (0, mcpTypes_1.appendMcpServers)(config, payload.content, reserved);
                        break;
                    }
                    case 'reset':
                        config = { mcpServers: {} };
                        break;
                    case 'toggle':
                        if (!server || typeof payload.enabled !== 'boolean')
                            throw new Error('invalidConfig');
                        if (reserved.includes(name))
                            throw new Error('reserved');
                        config.mcpServers[name] = { ...server, disabled: !payload.enabled };
                        break;
                    case 'delete':
                        if (!server)
                            throw new Error('missing');
                        delete config.mcpServers[name];
                        break;
                    case 'edit': {
                        if (!server)
                            throw new Error('missing');
                        if (server.disabled !== true && !reserved.includes(name))
                            throw new Error('disableFirst');
                        const nextName = typeof payload.nextName === 'string' ? payload.nextName.trim() : '';
                        if (!/^[A-Za-z0-9_.:-]+$/.test(nextName) || !(0, mcpTypes_1.isMcpRecord)(payload.server))
                            throw new Error('invalidConfig');
                        if (reserved.includes(nextName))
                            throw new Error('reserved');
                        if (nextName !== name && Object.hasOwn(config.mcpServers, nextName))
                            throw new Error('duplicate');
                        delete config.mcpServers[name];
                        config.mcpServers = {
                            ...config.mcpServers,
                            [nextName]: { ...payload.server, disabled: true },
                        };
                        break;
                    }
                    default:
                        throw new Error('invalidConfig');
                }
                if (Object.keys(config.mcpServers).some(key => reserved.includes(key)))
                    throw new Error('reserved');
                // Synchronous read/modify/write against the latest disk snapshot; the watcher owns hot reload.
                return { content: manager.saveUserConfig(JSON.stringify(config)).content };
            });
            const startWatcher = () => {
                if (closed)
                    return;
                (0, mcpConfigWatcher_1.startMcpConfigWatcher)({
                    parseServers: content => (0, mcpTypes_1.parseMcpConfig)(content).mcpServers,
                    diffAndHotReload: (before, after) => closed || !boxAgentManager_1.boxAgentManager.isRunning()
                        ? Promise.resolve([])
                        : (0, userMcpHotReload_1.hotReloadChangedUserMcpServers)(before, after, boxAgentManager_1.boxAgentManager),
                    broadcastExternalChange: () => { }, // The settings view polls without replacing a dirty draft.
                });
            };
            if (runtimeReady)
                void runtimeReady.then(startWatcher);
            else
                startWatcher();
        },
        retire() {
            closed = true;
            (0, mcpConfigWatcher_1.stopMcpConfigWatcher)();
        },
    };
}
//# sourceMappingURL=mcpHost.js.map