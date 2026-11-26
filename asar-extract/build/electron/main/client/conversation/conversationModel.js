"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.modelPresetChoice = modelPresetChoice;
exports.modelPresetDisplay = modelPresetDisplay;
exports.publicModelPresetChoice = publicModelPresetChoice;
exports.prepareConversationModel = prepareConversationModel;
exports.pendingConversationModel = pendingConversationModel;
const modelProfileRegistry_1 = require("../../agent/modelProfileRegistry");
const modelPresets_1 = require("../models/modelPresets");
function modelPresetChoice(binding, presetId) {
    return {
        presetId,
        profileId: binding.profileId,
        profileRevision: binding.profileRevision,
        model: binding.model,
    };
}
/** Safe display projection, called only after selection or fingerprint confirmation. */
function modelPresetDisplay(settings, presetId) {
    const name = presetId === null
        ? undefined
        : settings.savedModelConfigs?.find(preset => preset.id === presetId)?.name;
    return {
        selectionId: presetId === null ? 'default' : `preset:${presetId}`,
        ...(typeof name === 'string' &&
            name.trim() &&
            name.length <= 200 &&
            !Array.from(name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
            ? { selectionLabel: name.trim() }
            : {}),
    };
}
function publicModelPresetChoice(settings, binding, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return {};
    const choice = value;
    if (choice.presetId !== null &&
        (typeof choice.presetId !== 'string' || !choice.presetId || choice.presetId.length > 200))
        return {};
    const current = binding;
    if (!current ||
        !['profileId', 'profileRevision', 'model'].every(key => typeof choice[key] === 'string' &&
            choice[key] === current[key]))
        return { selectionStale: true };
    // Retain the verified preset identity so the client can distinguish deletion
    // from an edited configuration and switch through the normal selection API.
    if (typeof choice.presetId === 'string' &&
        !settings.savedModelConfigs?.some(preset => preset.id === choice.presetId))
        return { selectionId: `preset:${choice.presetId}`, selectionStale: true };
    try {
        const selected = choice.presetId === null
            ? settings
            : (0, modelPresets_1.modelPresetPatch)(settings, 'select', { id: choice.presetId });
        return (0, modelProfileRegistry_1.matchesSessionModelProfile)(selected, current)
            ? modelPresetDisplay(settings, choice.presetId)
            : { selectionStale: true };
    }
    catch {
        return { selectionStale: true };
    }
}
/** Freeze the chosen host-owned configuration without changing the app default. */
function prepareConversationModel(settings, presetId) {
    if (presetId !== null && (typeof presetId !== 'string' || !presetId || presetId.length > 200))
        throw new Error('模型方案无效');
    const selected = presetId === null ? settings : (0, modelPresets_1.modelPresetPatch)(settings, 'select', { id: presetId });
    return (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(selected);
}
function pendingConversationModel(value) {
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'object' || Array.isArray(value))
        throw new Error('待切换模型记录无效');
    const binding = value;
    if (binding.source !== 'profile' ||
        binding.version !== 2 ||
        !['manual', 'auto'].includes(binding.routingMode) ||
        !['bindingId', 'profileId', 'profileRevision', 'model'].every(key => typeof value[key] === 'string' &&
            String(value[key]).trim()))
        throw new Error('待切换模型记录无效');
    if (binding.routingMode === 'auto') {
        const candidates = binding.autoRouting?.models;
        if (!Array.isArray(candidates) ||
            !candidates.length ||
            !candidates.some(item => item?.model === binding.model) ||
            !candidates.every(item => item &&
                typeof item.model === 'string' &&
                item.model.trim() &&
                Array.isArray(item.tags) &&
                item.tags.every(tag => typeof tag === 'string') &&
                Number.isSafeInteger(item.abilityLevel) &&
                item.abilityLevel > 0 &&
                (item.contextWindow === undefined ||
                    (Number.isSafeInteger(item.contextWindow) && item.contextWindow > 0)) &&
                (item.maxTokens === undefined ||
                    (Number.isSafeInteger(item.maxTokens) && item.maxTokens > 0))))
            throw new Error('待切换模型记录无效');
    }
    return binding;
}
//# sourceMappingURL=conversationModel.js.map