"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.modelPresetState = modelPresetState;
exports.modelPresetRevision = modelPresetRevision;
exports.updateActiveModelPreset = updateActiveModelPreset;
exports.modelPresetForMenu = modelPresetForMenu;
exports.modelPresetPatch = modelPresetPatch;
const node_crypto_1 = require("node:crypto");
const modelSettings_1 = require("./modelSettings");
const savedModelSettings_1 = require("./savedModelSettings");
const llmSettings_1 = require("../../agent/llmSettings");
function modelPresetState(current) {
    return {
        revision: modelPresetRevision(current),
        settings: (0, modelSettings_1.publicModelSettings)(current),
        activeId: current.activeSavedModelId || '',
        presets: (current.savedModelConfigs || []).map(preset => ({
            ...(0, modelSettings_1.publicModelSettings)({ ...preset }),
            id: preset.id,
            name: preset.name,
        })),
    };
}
function modelPresetRevision(current) {
    // Native secrets never leave this module; include them in the optimistic
    // concurrency fence so an open settings form cannot undo a key rotation.
    return (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify({
        // Image configuration is independently editable and merged from the
        // latest native settings; it must not invalidate a chat-model draft.
        presets: (current.savedModelConfigs || []).map(preset => ({
            id: preset.id,
            name: preset.name,
            mode: preset.llmMode,
            provider: preset.remoteProvider,
            url: preset.remoteBaseUrl,
            model: preset.remoteModelId,
            imageInput: preset.customModelImageInput,
            key: preset.remoteApiKey,
            context: preset.contextWindow,
            output: preset.maxOutputTokens,
        })),
        active: current.activeSavedModelId || '',
        provider: current.remoteProvider,
        url: current.remoteBaseUrl,
        model: current.remoteModelId,
        imageInput: current.customModelImageInput,
        key: current.remoteApiKey,
        context: current.contextWindow,
        output: current.maxOutputTokens,
    }))
        .digest('hex');
}
function updateActiveModelPreset(current) {
    const selected = current.savedModelConfigs?.find(item => item.id === current.activeSavedModelId);
    if (!selected)
        return current;
    return {
        ...current,
        savedModelConfigs: current.savedModelConfigs.map(item => item.id === selected.id ? (0, savedModelSettings_1.snapshotSavedModelConfig)(current, selected) : item),
    };
}
/** Office ModelPicker updates the main model profile, leaving image/lite settings independent. */
function modelPresetForMenu(current, id) {
    const selected = modelPresetPatch(current, 'select', { id });
    return {
        ...current,
        llmMode: selected.llmMode,
        remoteProvider: selected.remoteProvider,
        remoteBaseUrl: selected.remoteBaseUrl,
        remoteApiKey: selected.remoteApiKey,
        remoteModelId: selected.remoteModelId,
        customModelImageInput: selected.customModelImageInput,
        model: selected.remoteModelId,
        contextWindow: selected.contextWindow,
        maxOutputTokens: selected.maxOutputTokens,
        activeSavedModelId: selected.activeSavedModelId,
        useDefaultRemotePreset: false,
    };
}
/** Native settings operations only; Box retains model sessions, tools and execution semantics. */
function modelPresetPatch(current, action, payload) {
    const presets = current.savedModelConfigs || [];
    let name = '';
    if (action === 'create' || action === 'rename') {
        if (typeof payload.name !== 'string' ||
            !payload.name.trim() ||
            payload.name.length > 80 ||
            Array.from(payload.name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
            throw new Error('方案名称须为 1–80 个字符');
        name = payload.name.trim();
    }
    if (action === 'create') {
        const error = (0, llmSettings_1.validateSystemSettings)(current);
        if (error || !current.remoteModelId || !current.remoteBaseUrl)
            throw new Error(error || '请先保存有效的模型配置');
        const preset = {
            ...(0, savedModelSettings_1.snapshotSavedModelConfig)({ ...current, activeSavedModelId: (0, node_crypto_1.randomUUID)() }),
            name,
        };
        return (0, savedModelSettings_1.applySavedModelConfig)(current, preset, [preset, ...presets]);
    }
    const selected = presets.find(item => item.id === payload.id);
    if (!selected)
        throw new Error('已保存的模型方案不存在，请刷新后重试');
    if (action === 'select') {
        const next = (0, llmSettings_1.normalizeStoredSystemSettings)((0, savedModelSettings_1.applySavedModelConfig)(current, selected));
        const error = (0, llmSettings_1.validateSystemSettings)(next);
        if (error)
            throw new Error(error);
        return next;
    }
    if (action === 'rename')
        return {
            ...current,
            savedModelConfigs: presets.map(item => (item.id === selected.id ? { ...item, name } : item)),
        };
    return {
        ...current,
        savedModelConfigs: presets.filter(item => item.id !== selected.id),
        activeSavedModelId: current.activeSavedModelId === selected.id ? '' : current.activeSavedModelId,
    };
}
//# sourceMappingURL=modelPresets.js.map