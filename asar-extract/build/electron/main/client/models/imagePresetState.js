"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.imagePresetRevision = imagePresetRevision;
exports.imagePresetState = imagePresetState;
const node_crypto_1 = require("node:crypto");
const advancedModelSettings_1 = require("./advancedModelSettings");
const savedImageSettings_1 = require("./savedImageSettings");
const publicImage = (imageGeneration) => (0, advancedModelSettings_1.publicAdvancedModelSettings)({ imageGeneration }).imageGeneration;
function imagePresetRevision(current) {
    return (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify({
        settings: current.imageGeneration,
        defaults: current.defaultImageGeneration,
        presets: current.savedImageGenerationConfigs || [],
        active: current.activeSavedImageGenerationId || '',
        builtin: current.useDefaultImageGenerationPreset === true,
    }))
        .digest('hex');
}
/** Renderer projection only: keys stay in the native settings store. */
function imagePresetState(current) {
    const presets = (current.savedImageGenerationConfigs || []).filter(preset => preset.id !== savedImageSettings_1.BUILT_IN_IMAGE_GENERATION_ID);
    const builtin = (0, savedImageSettings_1.getBuiltInSavedImageGenerationConfig)(current);
    return {
        revision: imagePresetRevision(current),
        settings: (0, advancedModelSettings_1.publicAdvancedModelSettings)(current).imageGeneration,
        activeId: builtin && current.useDefaultImageGenerationPreset
            ? builtin.id
            : (0, savedImageSettings_1.resolveActiveSavedImageGenerationId)(current, presets),
        presets: [
            ...(builtin
                ? [{ ...publicImage(builtin), id: builtin.id, name: builtin.name, readOnly: true }]
                : []),
            ...presets.map(preset => ({
                ...publicImage(preset),
                id: preset.id,
                name: preset.name,
                readOnly: false,
            })),
        ],
    };
}
//# sourceMappingURL=imagePresetState.js.map