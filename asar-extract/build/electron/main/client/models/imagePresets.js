"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.imagePresetPatch = imagePresetPatch;
const node_crypto_1 = require("node:crypto");
const advancedModelSettings_1 = require("./advancedModelSettings");
const savedImageSettings_1 = require("./savedImageSettings");
function validateImage(current, image) {
    if (!image?.endpoint?.trim())
        throw new Error('请先保存有效的生图服务地址');
    return (0, advancedModelSettings_1.advancedModelSettingsPatch)({ ...current, imageGeneration: image }, {
        imageGeneration: {
            endpoint: image.endpoint,
            model: image.model || '',
            apiKey: image.apiKey || '',
            timeout: image.timeout ?? null,
        },
    }).imageGeneration;
}
function imagePresetPatch(current, action, payload) {
    const presets = current.savedImageGenerationConfigs || [];
    let name = '';
    if (action === 'create' || action === 'rename') {
        if (typeof payload.name !== 'string' ||
            !payload.name.trim() ||
            payload.name.length > 80 ||
            /[\u0000-\u001f\u007f]/.test(payload.name))
            throw new Error('方案名称须为 1–80 个字符');
        name = payload.name.trim();
    }
    if (action === 'create') {
        const preset = { ...validateImage(current, current.imageGeneration), id: (0, node_crypto_1.randomUUID)(), name };
        return (0, savedImageSettings_1.applySavedImageGenerationConfig)(current, preset, [preset, ...presets]);
    }
    if (payload.id === savedImageSettings_1.BUILT_IN_IMAGE_GENERATION_ID) {
        if (action !== 'select')
            throw new Error('内置生图方案不可重命名或删除');
        const builtin = (0, savedImageSettings_1.getBuiltInSavedImageGenerationConfig)(current);
        if (!builtin)
            throw new Error('当前未配置内置生图服务');
        return (0, savedImageSettings_1.applyBuiltInSavedImageGenerationConfig)(current, {
            ...builtin,
            ...validateImage(current, builtin),
        });
    }
    const selected = presets.find(preset => preset.id === payload.id);
    if (!selected)
        throw new Error('已保存的生图方案不存在，请刷新后重试');
    if (action === 'select')
        return (0, savedImageSettings_1.applySavedImageGenerationConfig)(current, {
            ...selected,
            ...validateImage(current, selected),
        });
    if (action === 'rename')
        return {
            ...current,
            savedImageGenerationConfigs: presets.map(preset => preset.id === selected.id ? { ...preset, name } : preset),
        };
    return {
        ...current,
        savedImageGenerationConfigs: presets.filter(preset => preset.id !== selected.id),
        activeSavedImageGenerationId: current.activeSavedImageGenerationId === selected.id
            ? ''
            : current.activeSavedImageGenerationId,
    };
}
//# sourceMappingURL=imagePresets.js.map