"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveBrowserToolsEnabledPreference = resolveBrowserToolsEnabledPreference;
/** Preserve intent separately from disabled, which also reflects missing browser files. */
function resolveBrowserToolsEnabledPreference(entry, enabled) {
    if (typeof enabled === 'boolean')
        return enabled;
    if (typeof entry?.raccoonEnabledPreference === 'boolean') {
        return entry.raccoonEnabledPreference;
    }
    // Legacy disabled entries may represent a deliberate user choice.
    return entry?.disabled !== true;
}
//# sourceMappingURL=browserToolsPreference.js.map