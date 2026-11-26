"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applySavedModelConfig = applySavedModelConfig;
exports.snapshotSavedModelConfig = snapshotSavedModelConfig;
function applySavedModelConfig(settings, selected, savedModelConfigs = settings.savedModelConfigs) {
    return {
        ...settings,
        llmMode: 'remote_server',
        remoteProvider: selected.remoteProvider || 'openai',
        remoteBaseUrl: selected.remoteBaseUrl || '',
        remoteApiKey: selected.remoteApiKey || '',
        remoteModelId: selected.remoteModelId || '',
        customModelImageInput: selected.customModelImageInput,
        contextWindow: selected.contextWindow,
        maxOutputTokens: selected.maxOutputTokens,
        enableLightweightModel: selected.enableLightweightModel === true,
        lightweightProvider: selected.lightweightProvider || 'openai',
        lightweightBaseUrl: selected.lightweightBaseUrl || '',
        lightweightApiKey: selected.lightweightApiKey || '',
        lightweightModelId: selected.lightweightModelId || '',
        lightweightMaxOutputTokens: selected.lightweightMaxOutputTokens,
        imageGeneration: selected.imageGeneration || settings.imageGeneration,
        savedModelConfigs,
        activeSavedModelId: selected.id,
        useDefaultRemotePreset: false,
        useDefaultImageGenerationPreset: selected.imageGeneration
            ? false
            : settings.useDefaultImageGenerationPreset,
    };
}
function snapshotSavedModelConfig(settings, existing) {
    return {
        ...(existing || {}),
        id: String(settings.activeSavedModelId || existing?.id || '').trim(),
        name: existing?.name?.trim() || settings.remoteModelId || settings.remoteBaseUrl || '远端模型',
        llmMode: 'remote_server',
        remoteProvider: settings.remoteProvider || 'openai',
        remoteBaseUrl: settings.remoteBaseUrl || '',
        remoteApiKey: settings.remoteApiKey || '',
        remoteModelId: settings.remoteModelId || '',
        customModelImageInput: settings.customModelImageInput,
        contextWindow: settings.contextWindow,
        maxOutputTokens: settings.maxOutputTokens,
        enableLightweightModel: settings.enableLightweightModel === true,
        lightweightProvider: settings.lightweightProvider || 'openai',
        lightweightBaseUrl: settings.lightweightBaseUrl || '',
        lightweightApiKey: settings.lightweightApiKey || '',
        lightweightModelId: settings.lightweightModelId || '',
        lightweightMaxOutputTokens: settings.lightweightMaxOutputTokens,
        imageGeneration: settings.imageGeneration || existing?.imageGeneration,
    };
}
//# sourceMappingURL=savedModelSettings.js.map