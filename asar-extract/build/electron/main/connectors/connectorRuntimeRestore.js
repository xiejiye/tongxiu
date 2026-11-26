"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.restoreConnectorRuntime = restoreConnectorRuntime;
/** Runs inside ACP initialization; never calls an API that awaits initialization again. */
async function restoreConnectorRuntime(snapshot, request, getLatestConfig) {
    await Promise.all(snapshot.credentials.map(async (credential) => {
        try {
            const result = await request('_mcp/credential/set', { ...credential });
            if (!result?.success)
                throw new Error('credential restore rejected');
        }
        catch {
            // Do not log credential material or let one connector block the others.
            console.warn('[connectors] runtime credential restore failed', credential.credentialRef);
        }
    }));
    const config = getLatestConfig ? getLatestConfig() : snapshot.config;
    if (config) {
        try {
            await request('_mcp/source/replace', { source: 'connector', config });
        }
        catch {
            // An unavailable MCP service is not a failed ACP handshake. Keep the
            // healthy agent process and allow normal connector actions to retry.
            console.warn('[connectors] runtime source restore failed');
        }
    }
}
//# sourceMappingURL=connectorRuntimeRestore.js.map