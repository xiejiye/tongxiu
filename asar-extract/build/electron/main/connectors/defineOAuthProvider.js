"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defineOAuthProvider = defineOAuthProvider;
/** Defaults are local conventions; remote endpoints and resource audiences stay explicit. */
function defineOAuthProvider(input) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(input.id))
        throw new Error('OAuth connector id 非法');
    if (input.clientId !== undefined && !input.clientId.trim()) {
        throw new Error('OAuth clientId 不能为空');
    }
    const credentialRef = input.credentialRef ?? `connector:${input.id}:default`;
    return {
        ...input,
        oauthLabel: input.oauthLabel ?? input.name,
        clientName: input.clientName ?? 'raccoon work',
        redirectUri: input.redirectUri ?? `raccoon-work://oauth/mcp/${input.id}/callback`,
        credentialRef,
        authorizedResources: input.authorizedResources ?? [input.entryResource],
        mcpServers: Object.fromEntries(Object.entries(input.mcpServers).map(([name, server]) => [
            name,
            {
                ...server,
                _connectorId: input.id,
                _connectorName: input.name,
                credentialRef,
                disabled: true,
            },
        ])),
    };
}
//# sourceMappingURL=defineOAuthProvider.js.map