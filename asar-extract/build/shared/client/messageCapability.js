"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readMessageCapability = readMessageCapability;
function readMessageCapability(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return undefined;
    const record = value;
    if (record.kind !== 'expert' && record.kind !== 'team')
        return undefined;
    const valid = (text, limit) => typeof text === 'string' &&
        !!text.trim() &&
        text.length <= limit &&
        !/[\x00-\x1f\x7f]/.test(text);
    if (!valid(record.id, 200) || !valid(record.name, 200))
        return undefined;
    return { kind: record.kind, id: record.id.trim(), name: record.name.trim() };
}
//# sourceMappingURL=messageCapability.js.map