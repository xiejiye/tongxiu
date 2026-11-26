"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LLM_STORAGE_FIELDS = exports.REMOTE_PROVIDER_ANTHROPIC = exports.REMOTE_PROVIDER_OPENAI = exports.LLM_MODE_LOCAL_LLAMA = exports.LLM_MODE_REMOTE_SERVER = void 0;
exports.stripLlmStorageFields = stripLlmStorageFields;
exports.hasLlmSettingsPatch = hasLlmSettingsPatch;
exports.isModelProfileOnlySettingsPatch = isModelProfileOnlySettingsPatch;
exports.stripModelProfileFields = stripModelProfileFields;
exports.isModelProfileOnlySettingsChange = isModelProfileOnlySettingsChange;
exports.collectChangedModelPresetNames = collectChangedModelPresetNames;
exports.getLlmMode = getLlmMode;
exports.normalizeStoredSystemSettings = normalizeStoredSystemSettings;
exports.applyRemoteCatalogModelSelection = applyRemoteCatalogModelSelection;
exports.validateSystemSettings = validateSystemSettings;
exports.resolveLocalLlamaLaunchConfig = resolveLocalLlamaLaunchConfig;
exports.LLM_MODE_REMOTE_SERVER = 'remote_server';
exports.LLM_MODE_LOCAL_LLAMA = 'local_llama';
exports.REMOTE_PROVIDER_OPENAI = 'openai';
exports.REMOTE_PROVIDER_ANTHROPIC = 'anthropic';
exports.LLM_STORAGE_FIELDS = new Set([
    'Authorization',
    'API',
    'model',
    'llmMode',
    'remoteProvider',
    'remoteBaseUrl',
    'remoteApiKey',
    'remoteModelId',
    'hostedModelImageInput',
    'customModelImageInput',
    'lightweightProvider',
    'lightweightBaseUrl',
    'lightweightApiKey',
    'lightweightModelId',
    'useDefaultRemotePreset',
    'useDefaultImageGenerationPreset',
    'localLlamaAutoStart',
    'localLlamaServerPath',
    'localLlamaModelPath',
    'localLlamaModelId',
    'localLlamaPort',
    'localLlamaTemplateFile',
    'localLlamaExtraArgs',
    'imageGeneration',
    'image_generation',
    'savedImageGenerationConfigs',
    'activeSavedImageGenerationId',
    'savedModelConfigs',
    'activeSavedModelId',
]);
const MODEL_PROFILE_ONLY_FIELDS = new Set([
    'Authorization',
    'API',
    'model',
    'llmMode',
    'remoteProvider',
    'remoteBaseUrl',
    'remoteApiKey',
    'remoteModelId',
    'remoteCatalogModelId',
    'hostedModelImageInput',
    'customModelImageInput',
    'lightweightProvider',
    'lightweightBaseUrl',
    'lightweightApiKey',
    'lightweightModelId',
    'enableLightweightModel',
    'lightweightMaxOutputTokens',
    'useDefaultRemotePreset',
    'savedModelConfigs',
    'activeSavedModelId',
    'contextWindow',
    'maxOutputTokens',
]);
function stripLlmStorageFields(rawSettings = {}) {
    const settings = { ...rawSettings };
    for (const field of exports.LLM_STORAGE_FIELDS) {
        delete settings[field];
    }
    return settings;
}
function hasLlmSettingsPatch(rawSettings = {}) {
    return Object.keys(rawSettings).some(key => exports.LLM_STORAGE_FIELDS.has(key));
}
function isModelProfileOnlySettingsPatch(rawSettings = {}) {
    const keys = Object.keys(rawSettings);
    return keys.length > 0 && keys.every(key => MODEL_PROFILE_ONLY_FIELDS.has(key));
}
function stripModelProfileFields(rawSettings = {}) {
    const settings = { ...rawSettings };
    for (const field of MODEL_PROFILE_ONLY_FIELDS) {
        delete settings[field];
    }
    return settings;
}
function isModelProfileOnlySettingsChange(currentSettings, incomingSettings, mergedSettings) {
    return (hasLlmSettingsPatch(incomingSettings) &&
        (isModelProfileOnlySettingsPatch(incomingSettings) ||
            JSON.stringify(stripModelProfileFields(currentSettings)) ===
                JSON.stringify(stripModelProfileFields(mergedSettings))));
}
function collectChangedModelPresetNames(previous, next) {
    const saved = new Set((previous?.savedModelConfigs || []).map(item => `${item.id || ''}\n${String(item.name || '').trim()}`));
    return (next?.savedModelConfigs || [])
        .map(item => ({
        id: item.id || '',
        name: String(item.name || '').trim(),
        // 新增或重命名后的展示名都需要检测；接口地址和兜底文案不送检。
        generatedNames: [item.remoteBaseUrl, '远端模型']
            .map(value => String(value || '').trim())
            .filter(Boolean),
    }))
        .filter(item => !item.generatedNames.includes(item.name))
        .filter(item => item.name && !saved.has(`${item.id}\n${item.name}`))
        .map(item => ({ name: 'name', value: item.name }));
}
const DEFAULT_LOCAL_LLAMA_PORT = 11435;
const DEFAULT_MEMORY_RECALL_DAYS = 3;
const DEFAULT_FILE_ACCESS_SCOPE = 'session_workspace';
function normalizeClientLanguage(value) {
    return value === 'zh' || value === 'en' || value === 'ja' ? value : undefined;
}
function normalizeLanguageByUserId(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return undefined;
    const languageByUserId = Object.entries(value).reduce((result, [rawUserId, rawLanguage]) => {
        const userId = rawUserId.trim();
        const language = normalizeClientLanguage(rawLanguage);
        if (userId && userId.length <= 128 && language) {
            result[userId] = language;
        }
        return result;
    }, {});
    return Object.keys(languageByUserId).length ? languageByUserId : undefined;
}
function normalizeRemoteUrl(value) {
    const trimmed = value.trim();
    if (!trimmed)
        return '';
    return trimmed;
}
function deriveRemoteUrlFromLegacyApi(api) {
    const normalized = normalizeRemoteUrl(api);
    if (!normalized)
        return '';
    return normalized;
}
function stripRemoteEndpointPath(pathname) {
    let normalizedPathname = pathname.replace(/\/+$/, '');
    if (normalizedPathname.endsWith('/chat/completions')) {
        normalizedPathname = normalizedPathname.slice(0, -'/chat/completions'.length);
    }
    else if (normalizedPathname.endsWith('/messages')) {
        normalizedPathname = normalizedPathname.slice(0, -'/messages'.length);
    }
    return normalizedPathname;
}
function normalizeRemoteBaseUrl(value) {
    const normalized = normalizeRemoteUrl(value);
    if (!normalized)
        return '';
    try {
        const url = new URL(normalized);
        const pathname = stripRemoteEndpointPath(url.pathname || '');
        return `${url.origin}${pathname || ''}`;
    }
    catch {
        return stripRemoteEndpointPath(normalized);
    }
}
function deriveRemoteProvider(value, remoteUrl) {
    if (value === exports.REMOTE_PROVIDER_ANTHROPIC) {
        return exports.REMOTE_PROVIDER_ANTHROPIC;
    }
    if (value === exports.REMOTE_PROVIDER_OPENAI) {
        return exports.REMOTE_PROVIDER_OPENAI;
    }
    const normalizedUrl = remoteUrl.toLowerCase();
    if (normalizedUrl.includes('anthropic')) {
        return exports.REMOTE_PROVIDER_ANTHROPIC;
    }
    try {
        const pathname = new URL(remoteUrl).pathname.toLowerCase();
        if (pathname.endsWith('/messages')) {
            return exports.REMOTE_PROVIDER_ANTHROPIC;
        }
    }
    catch {
        // validation handles malformed URLs elsewhere
    }
    return exports.REMOTE_PROVIDER_OPENAI;
}
function buildRemoteApiUrl(baseUrl, provider) {
    const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
    if (!normalizedBaseUrl)
        return '';
    return provider === exports.REMOTE_PROVIDER_ANTHROPIC
        ? `${normalizedBaseUrl}/messages`
        : `${normalizedBaseUrl}/chat/completions`;
}
function normalizePort(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value;
    }
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return DEFAULT_LOCAL_LLAMA_PORT;
}
function normalizeMemoryRecallDays(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return Math.floor(value);
    }
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.floor(parsed);
        }
    }
    return DEFAULT_MEMORY_RECALL_DAYS;
}
function normalizeFileAccessScope(value) {
    if (value === 'session_workspace' || value === 'user_home' || value === 'custom') {
        return value;
    }
    return DEFAULT_FILE_ACCESS_SCOPE;
}
function isAbsoluteLocalPath(value) {
    return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value);
}
function normalizeAbsoluteDirectoryList(value) {
    const input = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    const out = [];
    for (const item of input) {
        if (typeof item !== 'string')
            continue;
        const trimmed = item.trim();
        if (!trimmed)
            continue;
        if (!isAbsoluteLocalPath(trimmed))
            continue;
        if (!out.includes(trimmed))
            out.push(trimmed);
    }
    return out;
}
function normalizeCustomAllowedDirectories(value) {
    return normalizeAbsoluteDirectoryList(value);
}
function normalizeLocalAgentWorkspaceDir(value) {
    return normalizeAbsoluteDirectoryList(value)[0] || '';
}
function splitExtraArgs(value) {
    return value
        .split(/\s+/)
        .map(item => item.trim())
        .filter(Boolean);
}
function getLlmMode() {
    return exports.LLM_MODE_REMOTE_SERVER;
}
function normalizeStoredSystemSettings(input) {
    const settings = { ...(input || {}) };
    const { useMiniAgentAnalysis: legacyUseMiniAgentAnalysis, language: rawLanguage, languageByUserId: rawLanguageByUserId, ...restSettings } = settings;
    const language = normalizeClientLanguage(rawLanguage);
    const languageByUserId = normalizeLanguageByUserId(rawLanguageByUserId);
    const llmMode = getLlmMode();
    const rawRemoteUrl = String(settings.remoteBaseUrl || deriveRemoteUrlFromLegacyApi(String(settings.API || '')));
    const remoteProvider = deriveRemoteProvider(settings.remoteProvider, rawRemoteUrl);
    const remoteBaseUrl = normalizeRemoteBaseUrl(rawRemoteUrl);
    const remoteApiKey = String(settings.remoteApiKey ?? settings.Authorization ?? '').trim();
    const remoteModelId = String(settings.remoteModelId || settings.model || '').trim();
    const rawLightweightUrl = String(settings.lightweightBaseUrl || '');
    const lightweightProvider = deriveRemoteProvider(settings.lightweightProvider, rawLightweightUrl);
    const lightweightBaseUrl = normalizeRemoteBaseUrl(rawLightweightUrl);
    const localLlamaPort = normalizePort(settings.localLlamaPort);
    const api = buildRemoteApiUrl(remoteBaseUrl, remoteProvider);
    return {
        ...restSettings,
        llmMode,
        remoteProvider,
        remoteBaseUrl,
        remoteApiKey,
        remoteModelId,
        remoteCatalogModelId: String(settings.remoteCatalogModelId || '').trim(),
        lightweightProvider,
        lightweightBaseUrl,
        lightweightApiKey: String(settings.lightweightApiKey || '').trim(),
        lightweightModelId: String(settings.lightweightModelId || '').trim(),
        localLlamaAutoStart: !!settings.localLlamaAutoStart,
        localLlamaServerPath: String(settings.localLlamaServerPath || '').trim(),
        localLlamaModelPath: String(settings.localLlamaModelPath || '').trim(),
        localLlamaModelId: String(settings.localLlamaModelId || '').trim(),
        localLlamaPort,
        localLlamaTemplateFile: String(settings.localLlamaTemplateFile || '').trim(),
        localLlamaExtraArgs: String(settings.localLlamaExtraArgs || '').trim(),
        useBoxAgentAnalysis: !!(settings.useBoxAgentAnalysis ?? legacyUseMiniAgentAnalysis ?? true),
        enableMemory: settings.enableMemory !== false,
        memoryRecallDays: normalizeMemoryRecallDays(settings.memoryRecallDays),
        manualMemory: String(settings.manualMemory || ''),
        allowOpenClawMemoryImport: settings.allowOpenClawMemoryImport === true,
        fileAccessScope: normalizeFileAccessScope(settings.fileAccessScope),
        customAllowedDirectories: normalizeCustomAllowedDirectories(settings.customAllowedDirectories),
        localAgentWorkspaceDir: normalizeLocalAgentWorkspaceDir(settings.localAgentWorkspaceDir),
        memoryBootstrapCompleted: settings.memoryBootstrapCompleted === true,
        memoryBootstrapMethod: String(settings.memoryBootstrapMethod || '').trim(),
        memoryBootstrapAt: String(settings.memoryBootstrapAt || '').trim(),
        enableLanguagePolish: settings.enableLanguagePolish !== false,
        autoSkipLocalAgentPlanApproval: settings.autoSkipLocalAgentPlanApproval !== false,
        ...(language ? { language } : {}),
        ...(languageByUserId ? { languageByUserId } : {}),
        Authorization: remoteApiKey,
        API: api,
        model: remoteModelId,
    };
}
function applyRemoteCatalogModelSelection(settings) {
    const remoteCatalogModelId = String(settings.remoteCatalogModelId || '').trim();
    if (!remoteCatalogModelId || settings.useDefaultRemotePreset !== true) {
        return settings;
    }
    return {
        ...settings,
        remoteCatalogModelId,
        remoteModelId: remoteCatalogModelId,
        model: remoteCatalogModelId,
    };
}
function validateSystemSettings(input) {
    const settings = normalizeStoredSystemSettings(input);
    if (!settings.remoteBaseUrl) {
        return '服务器 URL 是必填项';
    }
    try {
        new URL(settings.remoteBaseUrl);
    }
    catch {
        return '服务器 URL 格式无效';
    }
    if (settings.lightweightBaseUrl) {
        try {
            new URL(settings.lightweightBaseUrl);
        }
        catch {
            return '轻量模型 URL 格式无效';
        }
    }
    return null;
}
function resolveLocalLlamaLaunchConfig(input) {
    const settings = normalizeStoredSystemSettings(input);
    if (settings.llmMode !== exports.LLM_MODE_LOCAL_LLAMA) {
        return null;
    }
    if (!settings.localLlamaServerPath ||
        !settings.localLlamaModelPath ||
        !settings.localLlamaModelId) {
        return null;
    }
    return {
        source: 'local_llama',
        serverPath: settings.localLlamaServerPath,
        modelPath: settings.localLlamaModelPath,
        modelId: settings.localLlamaModelId,
        port: settings.localLlamaPort || DEFAULT_LOCAL_LLAMA_PORT,
        templateFile: settings.localLlamaTemplateFile || undefined,
        extraArgs: splitExtraArgs(settings.localLlamaExtraArgs || ''),
    };
}
//# sourceMappingURL=llmSettings.js.map