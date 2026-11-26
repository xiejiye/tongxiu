"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.modelPresetDraftPatch = modelPresetDraftPatch;
const modelPresets_1 = require("./modelPresets");
const modelSettings_1 = require("./modelSettings");
const savedModelSettings_1 = require("./savedModelSettings");
/** Validate the whole draft before the existing owner writes one settings update. */
function modelPresetDraftPatch(current, payload, workspace) {
    if (payload.revision !== (0, modelPresets_1.modelPresetRevision)(current))
        throw new Error('MODEL_PRESETS_STALE');
    if (!Array.isArray(payload.presets) ||
        payload.presets.length > 100 ||
        typeof payload.activeId !== 'string')
        throw new Error('MODEL_PRESETS_INVALID');
    const seen = new Set();
    const presets = payload.presets.map(raw => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            throw new Error('MODEL_PRESETS_INVALID');
        const value = raw;
        if (typeof value.id !== 'string' ||
            !/^[a-zA-Z0-9_-]{1,100}$/.test(value.id) ||
            seen.has(value.id) ||
            typeof value.name !== 'string' ||
            !value.name.trim() ||
            value.name.length > 80 ||
            Array.from(value.name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
            throw new Error('MODEL_PRESETS_INVALID');
        seen.add(value.id);
        const existing = current.savedModelConfigs?.find(item => item.id === value.id);
        // Never seed a new provider with the currently active provider's credential.
        const seed = existing
            ? (0, savedModelSettings_1.applySavedModelConfig)(current, existing)
            : {
                ...current,
                remoteApiKey: '',
                remoteBaseUrl: '',
                remoteModelId: '',
                contextWindow: undefined,
                maxOutputTokens: undefined,
                enableLightweightModel: false,
                lightweightApiKey: '',
                lightweightBaseUrl: '',
                lightweightModelId: '',
            };
        const advanced = value.advanced;
        if (advanced &&
            (!advanced ||
                typeof advanced !== 'object' ||
                Array.isArray(advanced) ||
                advanced.imageGeneration !== undefined))
            throw new Error('MODEL_PRESETS_INVALID');
        const next = (0, modelSettings_1.modelSettingsPatch)(seed, value, workspace);
        if (next.contextWindow && next.maxOutputTokens && next.maxOutputTokens >= next.contextWindow)
            throw new Error('MODEL_PRESETS_LIMIT');
        return (0, savedModelSettings_1.snapshotSavedModelConfig)({ ...next, activeSavedModelId: value.id }, {
            ...existing,
            id: value.id,
            name: value.name.trim(),
            llmMode: 'remote_server',
        });
    });
    if (payload.activeId && !seen.has(payload.activeId))
        throw new Error('MODEL_PRESETS_INVALID');
    const selected = presets.find(item => item.id === payload.activeId);
    if (selected) {
        const next = (0, savedModelSettings_1.applySavedModelConfig)(current, selected, presets);
        // Model configuration must not overwrite the separate image settings pane.
        return {
            ...next,
            imageGeneration: current.imageGeneration,
            useDefaultImageGenerationPreset: current.useDefaultImageGenerationPreset,
        };
    }
    // Office restores its native built-in snapshot when deleting the active
    // custom preset. Never manufacture credentials when no such snapshot exists.
    if (current.activeSavedModelId &&
        !seen.has(current.activeSavedModelId) &&
        current.defaultRemoteBaseUrl) {
        const url = new URL(current.defaultRemoteBaseUrl);
        const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
        const builtin = (0, modelSettings_1.modelSettingsPatch)({ ...current, remoteApiKey: '' }, {
            provider: current.defaultRemoteProvider || 'openai',
            baseUrl: current.defaultRemoteBaseUrl,
            model: current.defaultRemoteModelId || '',
            apiKey: current.defaultRemoteApiKey || '',
            advanced: {
                contextWindow: 256000,
                maxOutputTokens: hostname === 'xiaohuanxiong.com' || hostname.endsWith('.xiaohuanxiong.com')
                    ? 80000
                    : 64000,
            },
        }, workspace);
        return {
            ...builtin,
            savedModelConfigs: presets,
            activeSavedModelId: '',
            useDefaultRemotePreset: true,
        };
    }
    // Older Lab profiles have no bundled snapshot. Let settingsForSave resolve the
    // authenticated built-in default instead of keeping a deleted provider active.
    if ((current.activeSavedModelId && !seen.has(current.activeSavedModelId)) ||
        (presets.length === 0 && current.useDefaultRemotePreset !== true)) {
        return {
            ...current,
            savedModelConfigs: presets,
            activeSavedModelId: '',
            useDefaultRemotePreset: true,
            remoteProvider: 'openai',
            remoteBaseUrl: '',
            remoteModelId: '',
            remoteApiKey: '',
            model: '',
            enableLightweightModel: false,
            lightweightBaseUrl: '',
            lightweightModelId: '',
            lightweightApiKey: '',
        };
    }
    return { ...current, savedModelConfigs: presets, activeSavedModelId: '' };
}
//# sourceMappingURL=modelPresetDrafts.js.map