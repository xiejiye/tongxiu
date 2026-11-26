"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.imagePresetDraftPatch = imagePresetDraftPatch;
const advancedModelSettings_1 = require("./advancedModelSettings");
const imagePresetState_1 = require("./imagePresetState");
const savedImageSettings_1 = require("./savedImageSettings");
function imagePresetDraftPatch(current, payload) {
    if (payload.revision !== (0, imagePresetState_1.imagePresetRevision)(current))
        throw new Error('IMAGE_PRESETS_STALE');
    if (!Array.isArray(payload.presets) ||
        payload.presets.length > 100 ||
        typeof payload.activeId !== 'string')
        throw new Error('IMAGE_PRESETS_INVALID');
    const ids = new Set();
    const presets = payload.presets.map(raw => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            throw new Error('IMAGE_PRESETS_INVALID');
        const value = raw;
        if (typeof value.id !== 'string' ||
            !/^[a-zA-Z0-9_-]{1,100}$/.test(value.id) ||
            ids.has(value.id) ||
            value.id === savedImageSettings_1.BUILT_IN_IMAGE_GENERATION_ID ||
            typeof value.name !== 'string' ||
            !value.name.trim() ||
            value.name.length > 80 ||
            /[\u0000-\u001f\u007f]/.test(value.name) ||
            typeof value.endpoint !== 'string' ||
            !value.endpoint.trim())
            throw new Error('IMAGE_PRESETS_INVALID');
        ids.add(value.id);
        const existing = current.savedImageGenerationConfigs?.find(item => item.id === value.id);
        const image = (0, advancedModelSettings_1.advancedModelSettingsPatch)({ ...current, imageGeneration: existing }, {
            imageGeneration: {
                endpoint: value.endpoint,
                model: value.model,
                apiKey: value.apiKey,
                timeout: value.timeout,
            },
        }).imageGeneration;
        return { ...existing, ...image, id: value.id, name: value.name.trim() };
    });
    const next = { ...current, savedImageGenerationConfigs: presets };
    const builtin = (0, savedImageSettings_1.getBuiltInSavedImageGenerationConfig)(current);
    if (payload.activeId === savedImageSettings_1.BUILT_IN_IMAGE_GENERATION_ID) {
        if (!builtin)
            throw new Error('IMAGE_PRESETS_INVALID');
        return (0, savedImageSettings_1.applyBuiltInSavedImageGenerationConfig)(next, builtin);
    }
    const selected = presets.find(item => item.id === payload.activeId);
    if (selected)
        return (0, savedImageSettings_1.applySavedImageGenerationConfig)(next, selected, presets);
    if (payload.activeId)
        throw new Error('IMAGE_PRESETS_INVALID');
    if (current.activeSavedImageGenerationId &&
        !ids.has(current.activeSavedImageGenerationId) &&
        builtin)
        return (0, savedImageSettings_1.applyBuiltInSavedImageGenerationConfig)(next, builtin);
    return { ...next, activeSavedImageGenerationId: '' };
}
//# sourceMappingURL=imagePresetDrafts.js.map