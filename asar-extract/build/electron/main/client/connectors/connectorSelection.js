"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectorSelectionMeta = connectorSelectionMeta;
/** Selection is client intent, not authorization. Connection state comes from the native service. */
function connectorSelectionMeta(input, snapshot) {
    if (!Array.isArray(input) ||
        input.length > 100 ||
        input.some(id => typeof id !== 'string' || !id || id.length > 200))
        throw new Error('连接器选择无效');
    const ids = [...new Set(input)];
    const known = new Set(snapshot.configs.map(config => config.id));
    if (ids.some(id => !known.has(id)))
        throw new Error('选择了未知连接器');
    const states = new Map(snapshot.states.map(state => [state.connectorId, state.status]));
    return {
        selected_connector_ids: ids,
        connector_statuses: snapshot.configs.map(config => ({
            id: config.id,
            name: config.name,
            status: ids.includes(config.id) && states.get(config.id) === 'connected'
                ? 'connected'
                : 'disconnected',
        })),
    };
}
//# sourceMappingURL=connectorSelection.js.map