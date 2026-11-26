"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeConnectorIds = normalizeConnectorIds;
exports.buildLocalAgentConnectorStatuses = buildLocalAgentConnectorStatuses;
function normalizeConnectorIds(value) {
    if (!Array.isArray(value))
        return [];
    return [
        ...new Set(value
            .filter((id) => typeof id === 'string')
            .map(id => id.trim())
            .filter(Boolean)),
    ];
}
function buildLocalAgentConnectorStatuses(configs, states, selectedConnectorIds) {
    const stateByConnectorId = new Map(states.map(state => [state.connectorId, state.status]));
    const selectedConnectorIdSet = new Set(selectedConnectorIds);
    return configs.map(config => ({
        id: config.id,
        name: config.name,
        status: selectedConnectorIdSet.has(config.id) && stateByConnectorId.get(config.id) === 'connected'
            ? 'connected'
            : 'disconnected',
    }));
}
//# sourceMappingURL=connector-status.js.map