"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeBatchIds = normalizeBatchIds;
function normalizeBatchIds(ids) {
    return [...new Set(ids.map(id => String(id ?? '').trim()).filter(Boolean))];
}
//# sourceMappingURL=batchIds.js.map