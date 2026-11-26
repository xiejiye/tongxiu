"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isModelProfileOnlySettingsUpdate = isModelProfileOnlySettingsUpdate;
exports.describeModelSettingsUpdate = describeModelSettingsUpdate;
exports.publicModelSettings = publicModelSettings;
exports.modelSettingsPatch = modelSettingsPatch;
const advancedModelSettings_1 = require("./advancedModelSettings");
const llmSettings_1 = require("../../agent/llmSettings");
/** Compare effective settings, excluding host-derived workspace and preset display metadata. */
function isModelProfileOnlySettingsUpdate(current, next, workspace) {
    return describeModelSettingsUpdate(current, next, workspace).modelProfileOnly;
}
/** Field names only: never include credentials, endpoint values or saved preset contents. */
function describeModelSettingsUpdate(current, next, workspace) {
    const comparableSettings = (settings) => {
        const comparable = (0, llmSettings_1.normalizeStoredSystemSettings)({
            ...settings,
            localAgentWorkspaceDir: workspace,
        });
        delete comparable.defaultImageGeneration;
        comparable.activeSavedImageGenerationId = settings.activeSavedImageGenerationId || '';
        // Stored preset JSON can reorder nested fields without changing the effective service.
        return JSON.parse(JSON.stringify(comparable, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
            : value));
    };
    const before = comparableSettings(current);
    const after = comparableSettings(next);
    const changedFields = (left, right) => [...new Set([...Object.keys(left), ...Object.keys(right)])]
        .filter(key => JSON.stringify(left[key]) !== JSON.stringify(right[key]))
        .sort();
    return {
        modelProfileOnly: (0, llmSettings_1.isModelProfileOnlySettingsChange)(before, next, after),
        changedFields: changedFields(before, after),
        nonModelChangedFields: changedFields((0, llmSettings_1.stripModelProfileFields)(before), (0, llmSettings_1.stripModelProfileFields)(after)),
    };
}
function publicModelSettings(settings) {
    return {
        provider: settings.remoteProvider === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(settings.remoteBaseUrl || ''),
        model: String(settings.remoteModelId || ''),
        hasApiKey: !!settings.remoteApiKey,
        imageInput: settings.customModelImageInput,
        advanced: (0, advancedModelSettings_1.publicAdvancedModelSettings)(settings),
    };
}
/** Native settings adapter; unrelated settings stay with the existing Office config serializer. */
function modelSettingsPatch(current, value, workspaceDir) {
    if (!['openai', 'anthropic'].includes(String(value.provider)) ||
        typeof value.baseUrl !== 'string' ||
        typeof value.model !== 'string' ||
        !value.model.trim() ||
        value.model.length > 200 ||
        Array.from(value.model).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
        typeof value.apiKey !== 'string' ||
        (value.clearApiKey !== undefined && typeof value.clearApiKey !== 'boolean') ||
        (value.imageInput !== undefined && typeof value.imageInput !== 'boolean'))
        throw new Error('请填写有效的模型协议、地址和模型名称');
    let url;
    try {
        url = new URL(value.baseUrl.trim());
    }
    catch {
        throw new Error('模型地址格式无效');
    }
    if (!['https:', 'http:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash)
        throw new Error('模型地址必须是不含凭据或查询参数的 HTTP(S) 服务地址');
    const baseUrl = url.href.replace(/\/+$/, '');
    const sameEndpoint = baseUrl === String(current.remoteBaseUrl || '').replace(/\/+$/, '') &&
        value.provider === current.remoteProvider;
    const apiKey = value.apiKey.trim();
    if (value.clearApiKey && apiKey)
        throw new Error('清除主模型密钥时不能同时填写新密钥');
    if (!sameEndpoint && current.remoteApiKey && !apiKey && !value.clearApiKey)
        throw new Error('更换服务地址或协议时请重新填写 API Key，避免将原密钥发给其他服务');
    const settings = (0, llmSettings_1.normalizeStoredSystemSettings)({
        ...(0, advancedModelSettings_1.advancedModelSettingsPatch)(current, value.advanced),
        customModelImageInput: value.imageInput,
        remoteProvider: value.provider,
        remoteBaseUrl: baseUrl,
        remoteModelId: value.model.trim(),
        remoteApiKey: value.clearApiKey ? '' : apiKey || (sameEndpoint ? current.remoteApiKey : ''),
        useDefaultRemotePreset: false,
        localAgentWorkspaceDir: workspaceDir,
    });
    const error = (0, llmSettings_1.validateSystemSettings)(settings);
    if (error)
        throw new Error(error);
    return settings;
}
//# sourceMappingURL=modelSettings.js.map