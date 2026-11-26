"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hotReloadChangedUserMcpServers = hotReloadChangedUserMcpServers;
const node_util_1 = require("node:util");
const connectorOwnership_1 = require("./connectorOwnership");
function isEnabled(config) {
    return Boolean(config && typeof config === 'object' && config.disabled !== true);
}
/** User-file changes must not retry unrelated failed servers in the source. */
async function hotReloadChangedUserMcpServers(oldServers, newServers, runtime) {
    const operations = [];
    for (const name of new Set([...Object.keys(oldServers), ...Object.keys(newServers)])) {
        const before = oldServers[name];
        const after = newServers[name];
        if ((0, node_util_1.isDeepStrictEqual)(before, after))
            continue;
        if ((0, connectorOwnership_1.resolveMcpOwner)(name, after ?? before).kind !== 'user')
            continue;
        if (after === undefined) {
            operations.push({ name, action: 'removed', connect: false });
        }
        else if (!isEnabled(after)) {
            if (isEnabled(before))
                operations.push({ name, action: 'disabled', connect: false });
        }
        else {
            operations.push({
                name,
                action: before === undefined ? 'added' : !isEnabled(before) ? 'enabled' : 'modified',
                connect: true,
            });
        }
    }
    return Promise.all(operations.map(async ({ name, action, connect }) => {
        try {
            const result = connect
                ? await runtime.reconnectMcpServer(name)
                : await runtime.disconnectMcpServer(name);
            return { name, action, ...result };
        }
        catch (error) {
            return {
                name,
                action,
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }));
}
//# sourceMappingURL=userMcpHotReload.js.map