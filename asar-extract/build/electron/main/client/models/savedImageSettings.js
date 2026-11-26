"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BUILT_IN_IMAGE_GENERATION_ID = void 0;
exports.createBlankSavedImageGenerationConfig = createBlankSavedImageGenerationConfig;
exports.getBuiltInSavedImageGenerationConfig = getBuiltInSavedImageGenerationConfig;
exports.applyBuiltInSavedImageGenerationConfig = applyBuiltInSavedImageGenerationConfig;
exports.applySavedImageGenerationConfig = applySavedImageGenerationConfig;
exports.prepareSettingsWithActiveImageGenerationForSave = prepareSettingsWithActiveImageGenerationForSave;
exports.imageGenerationPresetMatchesSettings = imageGenerationPresetMatchesSettings;
exports.isDefaultImageGenerationPresetActive = isDefaultImageGenerationPresetActive;
exports.resolveActiveSavedImageGenerationId = resolveActiveSavedImageGenerationId;
exports.BUILT_IN_IMAGE_GENERATION_ID = '__builtin_default_image_generation__';
function normalizeText(value) {
    return String(value || '').trim();
}
function normalizeTimeout(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return Math.floor(value);
    }
    if (typeof value === 'string' && value.trim()) {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.floor(parsed);
        }
    }
    return undefined;
}
function snapshotImageGenerationConfig(imageGeneration = {}, id, existing) {
    const endpoint = normalizeText(imageGeneration.endpoint);
    const model = normalizeText(imageGeneration.model);
    return {
        ...(existing || {}),
        id,
        name: existing?.name?.trim() || model || endpoint || '生图模型',
        type: normalizeText(imageGeneration.type) || 'remote',
        endpoint,
        apiKey: normalizeText(imageGeneration.apiKey),
        model,
        timeout: normalizeTimeout(imageGeneration.timeout),
    };
}
function createBlankSavedImageGenerationConfig(id) {
    return {
        id,
        name: '',
        type: 'remote',
        endpoint: '',
        apiKey: '',
        model: '',
        timeout: 500,
    };
}
function getBuiltInSavedImageGenerationConfig(settings) {
    const defaultImageGeneration = settings.defaultImageGeneration || {};
    const endpoint = normalizeText(defaultImageGeneration.endpoint);
    if (!endpoint) {
        return null;
    }
    const model = normalizeText(defaultImageGeneration.model);
    return {
        id: exports.BUILT_IN_IMAGE_GENERATION_ID,
        name: '内置默认',
        type: normalizeText(defaultImageGeneration.type) || 'remote',
        endpoint,
        apiKey: normalizeText(defaultImageGeneration.apiKey),
        model,
        timeout: normalizeTimeout(defaultImageGeneration.timeout),
    };
}
function applyBuiltInSavedImageGenerationConfig(settings, selected) {
    return {
        ...settings,
        imageGeneration: {
            type: selected.type || 'remote',
            endpoint: selected.endpoint || '',
            apiKey: selected.apiKey || '',
            model: selected.model || '',
            timeout: selected.timeout,
        },
        activeSavedImageGenerationId: '',
        useDefaultImageGenerationPreset: true,
    };
}
function applySavedImageGenerationConfig(settings, selected, savedImageGenerationConfigs = settings.savedImageGenerationConfigs) {
    return {
        ...settings,
        imageGeneration: {
            type: selected.type || 'remote',
            endpoint: selected.endpoint || '',
            apiKey: selected.apiKey || '',
            model: selected.model || '',
            timeout: selected.timeout,
        },
        savedImageGenerationConfigs,
        activeSavedImageGenerationId: selected.id,
        useDefaultImageGenerationPreset: false,
    };
}
function prepareSettingsWithActiveImageGenerationForSave(settings) {
    const activeId = normalizeText(settings.activeSavedImageGenerationId);
    if (!activeId) {
        return settings;
    }
    const savedImageGenerationConfigs = Array.isArray(settings.savedImageGenerationConfigs)
        ? settings.savedImageGenerationConfigs
        : [];
    const existing = savedImageGenerationConfigs.find(item => item.id === activeId);
    const activeSnapshot = snapshotImageGenerationConfig(settings.imageGeneration, activeId, existing);
    return {
        ...settings,
        savedImageGenerationConfigs: existing
            ? savedImageGenerationConfigs.map(item => (item.id === activeId ? activeSnapshot : item))
            : [activeSnapshot, ...savedImageGenerationConfigs],
        activeSavedImageGenerationId: activeId,
    };
}
function imageGenerationPresetMatchesSettings(settings, preset) {
    const imageGeneration = settings.imageGeneration || {};
    return (normalizeText(imageGeneration.type || 'remote') === normalizeText(preset.type || 'remote') &&
        normalizeText(imageGeneration.endpoint) === normalizeText(preset.endpoint) &&
        normalizeText(imageGeneration.apiKey) === normalizeText(preset.apiKey) &&
        normalizeText(imageGeneration.model) === normalizeText(preset.model) &&
        normalizeTimeout(imageGeneration.timeout) === normalizeTimeout(preset.timeout));
}
function isDefaultImageGenerationPresetActive(settings) {
    return settings.useDefaultImageGenerationPreset === true;
}
function resolveActiveSavedImageGenerationId(settings, presets) {
    if (isDefaultImageGenerationPresetActive(settings)) {
        return '';
    }
    const storedActiveId = normalizeText(settings.activeSavedImageGenerationId);
    const activePreset = presets.find(item => item.id === storedActiveId);
    if (activePreset && imageGenerationPresetMatchesSettings(settings, activePreset)) {
        return activePreset.id;
    }
    return presets.find(item => imageGenerationPresetMatchesSettings(settings, item))?.id || '';
}
//# sourceMappingURL=savedImageSettings.js.map