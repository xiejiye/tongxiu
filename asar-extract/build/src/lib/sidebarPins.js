"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LEGACY_SIDEBAR_PINS_STORAGE_KEY = exports.SIDEBAR_PINS_MAX_ITEMS = exports.SIDEBAR_PINS_SCHEMA_VERSION = void 0;
exports.normalizeSidebarPinItems = normalizeSidebarPinItems;
exports.readLegacySidebarPinItems = readLegacySidebarPinItems;
exports.SIDEBAR_PINS_SCHEMA_VERSION = 1;
exports.SIDEBAR_PINS_MAX_ITEMS = 50;
exports.LEGACY_SIDEBAR_PINS_STORAGE_KEY = 'chat-history-pinned-item-ids';
const SIDEBAR_PIN_KEY_PATTERN = /^(cloud|local):[^\s]{1,512}$/;
function normalizeSidebarPinItems(value) {
    if (!Array.isArray(value))
        return [];
    const seen = new Set();
    const items = [];
    for (const item of value) {
        if (typeof item !== 'string' || !SIDEBAR_PIN_KEY_PATTERN.test(item) || seen.has(item)) {
            continue;
        }
        seen.add(item);
        items.push(item);
        if (items.length >= exports.SIDEBAR_PINS_MAX_ITEMS)
            break;
    }
    return items;
}
function readLegacySidebarPinItems(storage) {
    try {
        const rawValue = storage.getItem(exports.LEGACY_SIDEBAR_PINS_STORAGE_KEY);
        return rawValue ? normalizeSidebarPinItems(JSON.parse(rawValue)) : [];
    }
    catch {
        return [];
    }
}
//# sourceMappingURL=sidebarPins.js.map