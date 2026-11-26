"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH = exports.BOX_AGENT_MCP_CONFIG_PATH = void 0;
exports.resolveEffectiveMainMaxOutputTokens = resolveEffectiveMainMaxOutputTokens;
exports.resolveEffectiveLightweightLlmConfig = resolveEffectiveLightweightLlmConfig;
exports.readBoxAgentGeneralSettingsContent = readBoxAgentGeneralSettingsContent;
exports.readBoxAgentLlmSettingsSource = readBoxAgentLlmSettingsSource;
exports.mergeBoxAgentGeneralSettingsContent = mergeBoxAgentGeneralSettingsContent;
exports.syncBoxAgentGeneralSettings = syncBoxAgentGeneralSettings;
exports.getBoxAgentHostedSearchUrl = getBoxAgentHostedSearchUrl;
exports.getBoxAgentMcpHostOverrides = getBoxAgentMcpHostOverrides;
exports.refreshPkulawMcpServer = refreshPkulawMcpServer;
exports.mergeBuiltInMcpServers = mergeBuiltInMcpServers;
exports.persistMcpConfigFile = persistMcpConfigFile;
exports.readBoxAgentMcpConfig = readBoxAgentMcpConfig;
exports.writeBoxAgentMcpConfig = writeBoxAgentMcpConfig;
exports.refreshPkulawMcpConfig = refreshPkulawMcpConfig;
exports.resetBoxAgentMcpConfig = resetBoxAgentMcpConfig;
exports.readBoxAgentSystemMcpConfig = readBoxAgentSystemMcpConfig;
exports.writeBoxAgentSystemMcpConfig = writeBoxAgentSystemMcpConfig;
exports.syncBoxAgentMcpConfig = syncBoxAgentMcpConfig;
exports.syncBoxAgentAuth = syncBoxAgentAuth;
exports.hasBoxAgentAuth = hasBoxAgentAuth;
exports.readBoxAgentAuthUserId = readBoxAgentAuthUserId;
exports.clearBoxAgentAuth = clearBoxAgentAuth;
exports.mergeBoxAgentConfigContent = mergeBoxAgentConfigContent;
exports.checkpointBoxAgentConfig = checkpointBoxAgentConfig;
exports.syncBoxAgentConfig = syncBoxAgentConfig;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const boxAgentAuthFile_1 = require("./boxAgentAuthFile");
const boxAgentMemory_1 = require("./boxAgentMemory");
const boxAgentProfilePath_1 = require("./boxAgentProfilePath");
const boxAgentRuntimeMcp_1 = require("./boxAgentRuntimeMcp");
const llmSettings_1 = require("./llmSettings");
const hostedGateway_1 = require("../api/hostedGateway");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const runtimeLocation_1 = require("../runtimes/runtimeLocation");
const BOX_AGENT_CONFIG_DIR = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config');
const BOX_AGENT_CONFIG_PATH = path.join(BOX_AGENT_CONFIG_DIR, 'config.yaml');
const BOX_AGENT_AUTH_PATH = (0, boxAgentAuthFile_1.getBoxAgentAuthPath)();
const BOX_AGENT_REMOTE_API_KEY_PLACEHOLDER = 'box-agent-no-auth';
const DEFAULT_MEMORY_RECALL_DAYS = 3;
const XIAOHUANXIONG_MAX_OUTPUT_TOKENS = 80000;
const USER_CONFIGURED_MAX_OUTPUT_TOKENS = 63999;
const HOSTED_LIGHTWEIGHT_MODEL_IDS = new Set(['sn-sensenova-6-8-flash-lite']);
function toYamlScalar(value) {
    if (typeof value === 'string') {
        return JSON.stringify(value);
    }
    return String(value);
}
function parseYamlScalar(value) {
    if (value === undefined)
        return undefined;
    const trimmed = value.trim();
    if (!trimmed)
        return '';
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
        try {
            return JSON.parse(trimmed);
        }
        catch {
            return trimmed.slice(1, -1);
        }
    }
    const withoutComment = trimmed.replace(/\s+#.*$/, '').trim();
    if (withoutComment === 'true')
        return true;
    if (withoutComment === 'false')
        return false;
    const numberValue = Number(withoutComment);
    if (withoutComment && Number.isFinite(numberValue))
        return numberValue;
    return withoutComment;
}
function readTopLevelScalar(content, key) {
    const match = content.match(new RegExp(`^${key}:\\s*([^\\n]*)`, 'm'));
    return parseYamlScalar(match?.[1]);
}
function readIndentedScalar(block, indent, key) {
    const spaces = ' '.repeat(indent);
    const match = block.match(new RegExp(`^${spaces}${key}:\\s*([^\\n]*)`, 'm'));
    return parseYamlScalar(match?.[1]);
}
function readOfficev3LlmBlock(content) {
    const officev3Match = content.match(/^officev3:\n((?:^[ \t].*(?:\n|$))*)/m);
    if (!officev3Match)
        return '';
    const llmMatch = officev3Match[1].match(/^ {2}llm:\n((?:^ {4}.*(?:\n|$))*)/m);
    return llmMatch?.[1] || '';
}
function readImageGenerationBlock(content) {
    const match = content.match(/^image_generation:\n((?:^[ \t].*(?:\n|$))*)/m);
    return match?.[1] || '';
}
function normalizeSavedModelName(config) {
    if (config.name?.trim())
        return config.name.trim();
    return config.remoteModelId || config.remoteBaseUrl || '远端模型';
}
function normalizeSavedModelId(config) {
    return `${llmSettings_1.LLM_MODE_REMOTE_SERVER}:${config.remoteBaseUrl || ''}:${config.remoteModelId || ''}`;
}
function normalizeSavedModelConfig(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return null;
    const raw = value;
    const llmMode = llmSettings_1.LLM_MODE_REMOTE_SERVER;
    const config = {
        id: String(raw.id || '').trim(),
        name: String(raw.name || '').trim(),
        llmMode,
        remoteProvider: normalizeRemoteProviderFromConfig(raw.remoteProvider || raw.remote_provider),
        remoteBaseUrl: String(raw.remoteBaseUrl || raw.remote_base_url || '').trim(),
        remoteApiKey: String(raw.remoteApiKey || raw.remote_api_key || '').trim(),
        remoteModelId: String(raw.remoteModelId || raw.remote_model_id || '').trim(),
        customModelImageInput: typeof raw.customModelImageInput === 'boolean' ? raw.customModelImageInput : undefined,
        lightweightProvider: normalizeRemoteProviderFromConfig(raw.lightweightProvider || raw.lightweight_provider),
        lightweightBaseUrl: String(raw.lightweightBaseUrl || raw.lightweight_base_url || '').trim(),
        lightweightApiKey: String(raw.lightweightApiKey || raw.lightweight_api_key || '').trim(),
        lightweightModelId: String(raw.lightweightModelId || raw.lightweight_model_id || '').trim(),
        enableLightweightModel: raw.enableLightweightModel === true || raw.enable_lightweight_model === true,
        lightweightMaxOutputTokens: normalizeLightweightMaxOutputTokens(raw.lightweightMaxOutputTokens ?? raw.lightweight_max_output_tokens),
        contextWindow: normalizePositiveInt(raw.contextWindow ?? raw.context_window),
        maxOutputTokens: normalizePositiveInt(raw.maxOutputTokens ?? raw.max_output_tokens),
        localLlamaAutoStart: raw.localLlamaAutoStart === true || raw.local_llama_auto_start === true,
        localLlamaServerPath: String(raw.localLlamaServerPath || raw.local_llama_server_path || '').trim(),
        localLlamaModelPath: String(raw.localLlamaModelPath || raw.local_llama_model_path || '').trim(),
        localLlamaModelId: String(raw.localLlamaModelId || raw.local_llama_model_id || '').trim(),
        localLlamaPort: Number(raw.localLlamaPort || raw.local_llama_port || 11435),
        localLlamaTemplateFile: String(raw.localLlamaTemplateFile || raw.local_llama_template_file || '').trim(),
        localLlamaExtraArgs: String(raw.localLlamaExtraArgs || raw.local_llama_extra_args || '').trim(),
        imageGeneration: normalizeImageGenerationConfig(raw.imageGeneration || raw.image_generation),
    };
    if (!config.remoteBaseUrl) {
        return null;
    }
    config.id = config.id || normalizeSavedModelId(config);
    config.name = normalizeSavedModelName(config);
    return config;
}
function normalizeSavedModelConfigs(value) {
    const input = Array.isArray(value) ? value : [];
    const out = [];
    const seen = new Set();
    for (const item of input) {
        const config = normalizeSavedModelConfig(item);
        if (!config || seen.has(config.id))
            continue;
        seen.add(config.id);
        out.push(config);
    }
    return out;
}
function normalizeSavedImageGenerationName(config) {
    if (config.name?.trim())
        return config.name.trim();
    return config.model || config.endpoint || '生图模型';
}
function normalizeSavedImageGenerationId(config) {
    return `image:${config.endpoint || ''}:${config.model || ''}`;
}
function normalizeSavedImageGenerationConfig(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return null;
    const raw = value;
    const config = {
        id: String(raw.id || '').trim(),
        name: String(raw.name || '').trim(),
        type: String(raw.type || raw.imageType || raw.image_type || 'remote').trim() || 'remote',
        endpoint: String(raw.endpoint || raw.imageEndpoint || raw.image_endpoint || '').trim(),
        apiKey: String(raw.apiKey || raw.api_key || '').trim(),
        model: String(raw.model || '').trim(),
        timeout: normalizeImageGenerationTimeout(raw.timeout),
    };
    if (!config.endpoint) {
        return null;
    }
    config.id = config.id || normalizeSavedImageGenerationId(config);
    config.name = normalizeSavedImageGenerationName(config);
    return config;
}
function normalizeSavedImageGenerationConfigs(value) {
    const input = Array.isArray(value) ? value : [];
    const out = [];
    const seen = new Set();
    for (const item of input) {
        const config = normalizeSavedImageGenerationConfig(item);
        if (!config || seen.has(config.id))
            continue;
        seen.add(config.id);
        out.push(config);
    }
    return out;
}
function getCurrentSavedModelConfig(settings) {
    const config = normalizeSavedModelConfig({
        llmMode: llmSettings_1.LLM_MODE_REMOTE_SERVER,
        remoteProvider: settings.remoteProvider,
        remoteBaseUrl: settings.remoteBaseUrl,
        remoteApiKey: settings.remoteApiKey,
        remoteModelId: settings.remoteModelId || settings.model,
        customModelImageInput: settings.customModelImageInput,
        lightweightProvider: settings.lightweightProvider,
        lightweightBaseUrl: settings.lightweightBaseUrl,
        lightweightApiKey: settings.lightweightApiKey,
        lightweightModelId: settings.lightweightModelId,
        enableLightweightModel: settings.enableLightweightModel,
        lightweightMaxOutputTokens: settings.lightweightMaxOutputTokens,
        contextWindow: settings.contextWindow,
        maxOutputTokens: settings.maxOutputTokens,
        imageGeneration: settings.imageGeneration,
    });
    return config;
}
function readSavedModelConfigsFromLlmBlock(llmBlock) {
    const raw = readIndentedScalar(llmBlock, 4, 'saved_models_json');
    if (typeof raw !== 'string' || !raw.trim())
        return [];
    try {
        return normalizeSavedModelConfigs(JSON.parse(raw));
    }
    catch {
        return [];
    }
}
function readSavedImageGenerationConfigsFromLlmBlock(llmBlock) {
    const raw = readIndentedScalar(llmBlock, 4, 'saved_image_generation_json');
    if (typeof raw !== 'string' || !raw.trim())
        return [];
    try {
        return normalizeSavedImageGenerationConfigs(JSON.parse(raw));
    }
    catch {
        return [];
    }
}
function mergeSavedModelConfigs(existing, current) {
    const candidates = current ? [current, ...existing] : existing;
    return normalizeSavedModelConfigs(candidates);
}
function upsertTopLevelScalar(content, key, value) {
    const line = `${key}: ${toYamlScalar(value)}`;
    const pattern = new RegExp(`^${key}:[^\\n]*(?:\\n|$)`, 'm');
    if (pattern.test(content)) {
        return content.replace(pattern, `${line}\n`);
    }
    return `${content}${content && !content.endsWith('\n') ? '\n' : ''}${line}\n`;
}
function deleteTopLevelScalar(content, key) {
    return content.replace(new RegExp(`^${key}:[^\\n]*(?:\\n|$)`, 'm'), '');
}
function upsertTopLevelBlock(content, key, bodyLines) {
    const block = `${key}:\n${bodyLines.join('\n')}\n`;
    const pattern = new RegExp(`^${key}:\\n(?:^[ \\t].*(?:\\n|$))*`, 'm');
    if (pattern.test(content)) {
        return content.replace(pattern, block);
    }
    const normalized = ensureTrailingNewline(content);
    return `${normalized}${block}`;
}
function deleteTopLevelBlock(content, key) {
    const pattern = new RegExp(`^${key}:\\n(?:^[ \\t].*(?:\\n|$))*`, 'm');
    return content.replace(pattern, '');
}
function readTopLevelBlock(content, key) {
    const match = content.match(new RegExp(`^${key}:\\n((?:^[ \\t].*(?:\\n|$))*)`, 'm'));
    return match ? match[1] : '';
}
function ensureTrailingNewline(content) {
    if (!content)
        return '';
    return content.endsWith('\n') ? content : `${content}\n`;
}
function upsertOfficev3Config(content, settings, permissions, userConfigured, savedModelConfigs, savedImageGenerationConfigs) {
    const sessionWorkspaceRoot = JSON.stringify(electron_1.app.getPath('userData'));
    const llmMode = llmSettings_1.LLM_MODE_REMOTE_SERVER;
    // Runtime today only understands 'session_workspace' | 'user_home'. When the user picks
    // 'custom', downgrade the runtime scope to 'session_workspace' (tightest) and emit the
    // additive allowed_directories field so intent is persisted. When the runtime learns to
    // honor allowed_directories, access widens — never silently grants more than approved.
    const runtimeScope = permissions.filesystem.scope === 'custom' ? 'session_workspace' : permissions.filesystem.scope;
    const lines = [
        'officev3:',
        '  llm:',
        `    type: ${toYamlScalar(llmMode)}`,
        `    user_configured: ${toYamlScalar(userConfigured)}`,
        `    use_default_remote_preset: ${toYamlScalar(settings.useDefaultRemotePreset === true)}`,
        `    use_default_image_generation_preset: ${toYamlScalar(settings.useDefaultImageGenerationPreset === true)}`,
        `    remote_provider: ${toYamlScalar(settings.remoteProvider || 'openai')}`,
        `    remote_base_url: ${toYamlScalar(settings.remoteBaseUrl || '')}`,
        `    remote_api_key: ${toYamlScalar(settings.remoteApiKey || '')}`,
        `    remote_model_id: ${toYamlScalar(settings.remoteModelId || settings.model || '')}`,
        `    lightweight_provider: ${toYamlScalar(settings.lightweightProvider || 'openai')}`,
        `    lightweight_base_url: ${toYamlScalar(settings.lightweightBaseUrl || '')}`,
        `    lightweight_api_key: ${toYamlScalar(settings.lightweightApiKey || '')}`,
        `    lightweight_model_id: ${toYamlScalar(settings.lightweightModelId || '')}`,
        `    enable_lightweight_model: ${toYamlScalar(settings.enableLightweightModel === true)}`,
        `    lightweight_max_output_tokens: ${toYamlScalar(settings.lightweightMaxOutputTokens ?? 0)}`,
        `    context_window: ${toYamlScalar(settings.contextWindow ?? 0)}`,
        `    max_output_tokens: ${toYamlScalar(settings.maxOutputTokens ?? 0)}`,
        `    saved_models_json: ${toYamlScalar(JSON.stringify(savedModelConfigs))}`,
        `    active_saved_model_id: ${toYamlScalar(settings.activeSavedModelId || '')}`,
        `    saved_image_generation_json: ${toYamlScalar(JSON.stringify(savedImageGenerationConfigs))}`,
        `    active_saved_image_generation_id: ${toYamlScalar(settings.activeSavedImageGenerationId || '')}`,
        '  permissions:',
        '    memory:',
        `      openclaw_import: ${toYamlScalar(permissions.memory.openClawImport)}`,
        '    filesystem:',
        `      scope: ${toYamlScalar(runtimeScope)}`,
    ];
    if (permissions.filesystem.allowedDirectories.length > 0) {
        lines.push('      allowed_directories:');
        for (const dir of permissions.filesystem.allowedDirectories) {
            lines.push(`        - ${toYamlScalar(dir)}`);
        }
    }
    lines.push('  paths:');
    lines.push(`    session_workspace_root: ${sessionWorkspaceRoot}`);
    lines.push('');
    const block = lines.join('\n');
    const pattern = /^officev3:\n(?:^[ \t].*(?:\n|$))*/m;
    if (pattern.test(content)) {
        return content.replace(pattern, block);
    }
    const normalized = ensureTrailingNewline(content);
    return `${normalized}${block}`;
}
function stripSuffix(value, suffix) {
    return value.endsWith(suffix) ? value.slice(0, -suffix.length) : value;
}
function resolveBoxAgentApiBase(apiUrl, provider) {
    const trimmed = apiUrl.trim().replace(/\/+$/, '');
    if (!trimmed)
        return '';
    if (provider === llmSettings_1.REMOTE_PROVIDER_ANTHROPIC) {
        return stripSuffix(trimmed, '/messages');
    }
    return stripSuffix(trimmed, '/chat/completions');
}
function isXiaohuanxiongApiBase(apiBase) {
    try {
        const hostname = new URL(apiBase).hostname.toLowerCase();
        return hostname === 'xiaohuanxiong.com' || hostname.endsWith('.xiaohuanxiong.com');
    }
    catch {
        return false;
    }
}
function getDefaultMaxOutputTokens(apiBase) {
    return isXiaohuanxiongApiBase(apiBase)
        ? XIAOHUANXIONG_MAX_OUTPUT_TOKENS
        : USER_CONFIGURED_MAX_OUTPUT_TOKENS;
}
const LIGHTWEIGHT_MAX_OUTPUT_TOKENS_HARD_LIMIT = 65536;
function normalizePositiveInt(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return Math.floor(value);
    }
    if (typeof value === 'string') {
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return undefined;
}
function normalizeLightweightMaxOutputTokens(value) {
    const parsed = normalizePositiveInt(value);
    if (parsed === undefined)
        return undefined;
    return Math.min(parsed, LIGHTWEIGHT_MAX_OUTPUT_TOKENS_HARD_LIMIT);
}
function resolveEffectiveMainMaxOutputTokens(settings, apiBase, model) {
    const configuredMainMax = normalizePositiveInt(settings.maxOutputTokens) ?? getDefaultMaxOutputTokens(apiBase);
    const normalizedModel = model.trim().toLowerCase();
    if (!(0, hostedGateway_1.isOfficialHostedGatewayUrl)(apiBase) || !HOSTED_LIGHTWEIGHT_MODEL_IDS.has(normalizedModel)) {
        return configuredMainMax;
    }
    return (normalizeLightweightMaxOutputTokens(settings.lightweightMaxOutputTokens) ??
        USER_CONFIGURED_MAX_OUTPUT_TOKENS);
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
function normalizeImageGenerationTimeout(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return Math.floor(value);
    }
    if (typeof value === 'string' && value.trim() !== '') {
        const normalized = Number(value);
        if (Number.isFinite(normalized) && normalized > 0) {
            return Math.floor(normalized);
        }
    }
    return undefined;
}
function normalizeImageGenerationConfig(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return undefined;
    }
    const raw = value;
    const endpoint = String(raw.endpoint || raw.imageEndpoint || raw.image_endpoint || '').trim();
    if (!endpoint) {
        return undefined;
    }
    return {
        type: String(raw.type || raw.imageType || raw.image_type || 'remote').trim() || 'remote',
        endpoint,
        apiKey: String(raw.apiKey || raw.api_key || '').trim(),
        model: String(raw.model || '').trim() || undefined,
        timeout: normalizeImageGenerationTimeout(raw.timeout),
    };
}
function getImageGenerationConfigFromSettings(settings) {
    const settingsRecord = settings;
    return (normalizeImageGenerationConfig(settingsRecord.imageGeneration) ||
        normalizeImageGenerationConfig(settingsRecord.image_generation) ||
        undefined);
}
function upsertImageGenerationBlock(content, imageGeneration) {
    if (!imageGeneration?.endpoint) {
        return content;
    }
    const lines = [
        'image_generation:',
        `  type: ${toYamlScalar(imageGeneration.type || 'remote')}`,
        `  endpoint: ${toYamlScalar(imageGeneration.endpoint)}`,
    ];
    if (imageGeneration.apiKey !== undefined) {
        lines.push(`  api_key: ${toYamlScalar(imageGeneration.apiKey)}`);
    }
    if (imageGeneration.model) {
        lines.push(`  model: ${toYamlScalar(imageGeneration.model)}`);
    }
    if (imageGeneration.timeout !== undefined) {
        lines.push(`  timeout: ${toYamlScalar(imageGeneration.timeout)}`);
    }
    lines.push('');
    const block = lines.join('\n');
    const pattern = /^image_generation:\n(?:^[ \t].*(?:\n|$))*/m;
    if (pattern.test(content)) {
        return content.replace(pattern, block);
    }
    const normalized = ensureTrailingNewline(content);
    return `${normalized}${block}`;
}
function normalizeAllowedDirectoriesFromSettings(settings) {
    const raw = settings.customAllowedDirectories;
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const item of raw) {
        if (typeof item !== 'string')
            continue;
        const trimmed = item.trim();
        if (!trimmed)
            continue;
        const isAbsolute = trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmed);
        if (!isAbsolute)
            continue;
        if (!out.includes(trimmed))
            out.push(trimmed);
    }
    return out;
}
function resolveEffectiveLightweightLlmConfig(_settings, _main) {
    // Independent lite-model routing is retired. Box-Agent resolves every
    // internal call from the session binding and the host-provided auto pool.
    return {
        lightweightEnabled: false,
        lightweightProvider: undefined,
        lightweightApiBase: undefined,
        lightweightApiKey: undefined,
        lightweightModel: undefined,
        lightweightMaxOutputTokens: undefined,
    };
}
function resolveBoxAgentLlmConfig(settings) {
    const imageGeneration = getImageGenerationConfigFromSettings(settings);
    const provider = settings.remoteProvider || 'openai';
    const apiUrl = String(settings.remoteBaseUrl || settings.API || '').trim();
    const apiBase = resolveBoxAgentApiBase(apiUrl, provider);
    const model = String(settings.remoteModelId || settings.model || '').trim();
    const configuredApiKey = String(settings.remoteApiKey ?? settings.Authorization ?? '').trim();
    const lightweightConfig = resolveEffectiveLightweightLlmConfig(settings, {
        provider,
        apiUrl,
        apiKey: configuredApiKey,
        model,
    });
    const contextWindow = normalizePositiveInt(settings.contextWindow);
    const maxOutputTokens = resolveEffectiveMainMaxOutputTokens(settings, apiBase, model);
    if (!apiBase) {
        return null;
    }
    return {
        type: llmSettings_1.LLM_MODE_REMOTE_SERVER,
        provider,
        apiBase,
        apiKey: configuredApiKey || BOX_AGENT_REMOTE_API_KEY_PLACEHOLDER,
        model,
        contextWindow,
        maxOutputTokens,
        ...lightweightConfig,
        imageGeneration,
        enableMemory: settings.enableMemory !== false,
        memoryDir: boxAgentMemory_1.BOX_AGENT_DEFAULT_MEMORY_DIR,
        memoryRecallDays: normalizeMemoryRecallDays(settings.memoryRecallDays),
        permissions: {
            memory: {
                openClawImport: settings.allowOpenClawMemoryImport === true,
            },
            filesystem: {
                scope: settings.fileAccessScope || 'session_workspace',
                allowedDirectories: normalizeAllowedDirectoriesFromSettings(settings),
            },
        },
        paths: {
            sessionWorkspaceRoot: electron_1.app.getPath('userData'),
        },
    };
}
function normalizeRemoteProviderFromConfig(value) {
    return value === llmSettings_1.REMOTE_PROVIDER_ANTHROPIC ? llmSettings_1.REMOTE_PROVIDER_ANTHROPIC : 'openai';
}
function normalizeImageGenerationFromConfig(content) {
    const block = readImageGenerationBlock(content);
    if (!block)
        return undefined;
    return normalizeImageGenerationConfig({
        type: readIndentedScalar(block, 2, 'type'),
        endpoint: readIndentedScalar(block, 2, 'endpoint'),
        apiKey: readIndentedScalar(block, 2, 'api_key'),
        model: readIndentedScalar(block, 2, 'model'),
        timeout: readIndentedScalar(block, 2, 'timeout'),
    });
}
function readBoxAgentGeneralSettingsContent(content) {
    const settings = {};
    const enableMemory = readTopLevelScalar(content, 'enable_memory');
    if (typeof enableMemory === 'boolean')
        settings.enableMemory = enableMemory;
    const enableLanguagePolish = readTopLevelScalar(content, 'enable_language_polish');
    if (typeof enableLanguagePolish === 'boolean')
        settings.enableLanguagePolish = enableLanguagePolish;
    const autoSkipPlanApproval = readTopLevelScalar(content, 'auto_skip_plan_approval');
    if (typeof autoSkipPlanApproval === 'boolean')
        settings.autoSkipLocalAgentPlanApproval = autoSkipPlanApproval;
    const language = readTopLevelScalar(content, 'client_language');
    if (language === 'zh' || language === 'en' || language === 'ja')
        settings.language = language;
    return settings;
}
function readBoxAgentLlmSettingsSource() {
    if (!fs.existsSync(BOX_AGENT_CONFIG_PATH)) {
        return {
            configPath: BOX_AGENT_CONFIG_PATH,
            userConfigured: false,
            settings: {},
        };
    }
    const content = fs.readFileSync(BOX_AGENT_CONFIG_PATH, 'utf8');
    const llmBlock = readOfficev3LlmBlock(content);
    // Preserve the distinction between legacy standalone settings and an explicitly
    // saved (possibly empty after deletion) preset list.
    const savedModelConfigs = readIndentedScalar(llmBlock, 4, 'saved_models_json') === undefined
        ? undefined
        : readSavedModelConfigsFromLlmBlock(llmBlock);
    const savedImageGenerationConfigs = readSavedImageGenerationConfigsFromLlmBlock(llmBlock);
    const generalSettings = readBoxAgentGeneralSettingsContent(content);
    const userConfigured = readIndentedScalar(llmBlock, 4, 'user_configured') === true;
    const imageGeneration = normalizeImageGenerationFromConfig(content);
    const useDefaultImageGenerationPreset = readIndentedScalar(llmBlock, 4, 'use_default_image_generation_preset') === true;
    if (!userConfigured) {
        return {
            configPath: BOX_AGENT_CONFIG_PATH,
            userConfigured: false,
            // The hosted model comes from the catalog, but these process settings are already
            // persisted. Omitting them makes every session preparation look like an image change.
            settings: {
                savedModelConfigs,
                savedImageGenerationConfigs,
                ...generalSettings,
                imageGeneration,
                useDefaultImageGenerationPreset,
            },
        };
    }
    const settings = {
        ...generalSettings,
        llmMode: llmSettings_1.LLM_MODE_REMOTE_SERVER,
        imageGeneration,
        savedImageGenerationConfigs,
        savedModelConfigs,
        useDefaultRemotePreset: readIndentedScalar(llmBlock, 4, 'use_default_remote_preset') === true,
        useDefaultImageGenerationPreset,
    };
    settings.remoteProvider = normalizeRemoteProviderFromConfig(readIndentedScalar(llmBlock, 4, 'remote_provider') || readTopLevelScalar(content, 'provider'));
    settings.remoteBaseUrl = String(readIndentedScalar(llmBlock, 4, 'remote_base_url') ||
        readTopLevelScalar(content, 'api_base') ||
        '');
    const remoteApiKey = readIndentedScalar(llmBlock, 4, 'remote_api_key') || readTopLevelScalar(content, 'api_key');
    settings.remoteApiKey =
        remoteApiKey && remoteApiKey !== BOX_AGENT_REMOTE_API_KEY_PLACEHOLDER
            ? String(remoteApiKey)
            : '';
    settings.remoteModelId = String(readIndentedScalar(llmBlock, 4, 'remote_model_id') ||
        readTopLevelScalar(content, 'model') ||
        '');
    const storedLightweightProvider = readIndentedScalar(llmBlock, 4, 'lightweight_provider');
    const storedLightweightBaseUrl = readIndentedScalar(llmBlock, 4, 'lightweight_base_url');
    const storedLightweightApiKey = readIndentedScalar(llmBlock, 4, 'lightweight_api_key');
    const storedLightweightModelId = readIndentedScalar(llmBlock, 4, 'lightweight_model_id');
    const hasOfficev3LightweightFields = storedLightweightProvider !== undefined ||
        storedLightweightBaseUrl !== undefined ||
        storedLightweightApiKey !== undefined ||
        storedLightweightModelId !== undefined;
    settings.lightweightProvider = normalizeRemoteProviderFromConfig(storedLightweightProvider !== undefined
        ? storedLightweightProvider
        : readTopLevelScalar(content, 'lightweight_provider'));
    settings.lightweightBaseUrl = String(storedLightweightBaseUrl !== undefined
        ? storedLightweightBaseUrl
        : readTopLevelScalar(content, 'lightweight_api_base') ||
            readTopLevelScalar(content, 'lightweight_base_url') ||
            '');
    settings.lightweightApiKey = String(storedLightweightApiKey !== undefined
        ? storedLightweightApiKey
        : readTopLevelScalar(content, 'lightweight_api_key') || '');
    settings.lightweightModelId = String(storedLightweightModelId !== undefined
        ? storedLightweightModelId
        : readTopLevelScalar(content, 'lightweight_model') ||
            readTopLevelScalar(content, 'lightweight_model_id') ||
            '');
    const liteBlock = readTopLevelBlock(content, 'lite_llm');
    const liteApiBase = liteBlock ? String(readIndentedScalar(liteBlock, 2, 'api_base') || '') : '';
    const liteApiKey = liteBlock ? readIndentedScalar(liteBlock, 2, 'api_key') : undefined;
    const liteModel = liteBlock ? String(readIndentedScalar(liteBlock, 2, 'model') || '') : '';
    const liteProvider = liteBlock
        ? normalizeRemoteProviderFromConfig(readIndentedScalar(liteBlock, 2, 'provider'))
        : undefined;
    const liteMaxOutput = liteBlock
        ? normalizeLightweightMaxOutputTokens(readIndentedScalar(liteBlock, 2, 'max_output_tokens'))
        : undefined;
    const persistedEnable = readIndentedScalar(llmBlock, 4, 'enable_lightweight_model');
    if (typeof persistedEnable === 'boolean') {
        settings.enableLightweightModel = persistedEnable;
    }
    else {
        // Migration: infer from any prior lightweight config (block or flat keys).
        settings.enableLightweightModel = !!(liteApiBase || settings.lightweightBaseUrl);
    }
    if (liteBlock && !hasOfficev3LightweightFields) {
        if (liteProvider)
            settings.lightweightProvider = liteProvider;
        if (liteApiBase)
            settings.lightweightBaseUrl = liteApiBase;
        if (liteApiKey && liteApiKey !== BOX_AGENT_REMOTE_API_KEY_PLACEHOLDER) {
            settings.lightweightApiKey = String(liteApiKey);
        }
        if (liteModel)
            settings.lightweightModelId = liteModel;
        if (liteMaxOutput !== undefined)
            settings.lightweightMaxOutputTokens = liteMaxOutput;
    }
    const persistedLightweightMax = normalizeLightweightMaxOutputTokens(readIndentedScalar(llmBlock, 4, 'lightweight_max_output_tokens'));
    if (persistedLightweightMax !== undefined && settings.lightweightMaxOutputTokens === undefined) {
        settings.lightweightMaxOutputTokens = persistedLightweightMax;
    }
    const persistedContextWindow = normalizePositiveInt(readIndentedScalar(llmBlock, 4, 'context_window') ||
        readTopLevelScalar(content, 'context_window'));
    if (persistedContextWindow !== undefined) {
        settings.contextWindow = persistedContextWindow;
    }
    const persistedMaxOutput = normalizePositiveInt(readIndentedScalar(llmBlock, 4, 'max_output_tokens') ||
        readTopLevelScalar(content, 'max_output_tokens'));
    if (persistedMaxOutput !== undefined) {
        settings.maxOutputTokens = persistedMaxOutput;
    }
    const persistedActiveId = readIndentedScalar(llmBlock, 4, 'active_saved_model_id');
    if (typeof persistedActiveId === 'string' && persistedActiveId.trim()) {
        settings.activeSavedModelId = persistedActiveId.trim();
        settings.customModelImageInput = savedModelConfigs?.find(preset => preset.id === settings.activeSavedModelId)?.customModelImageInput;
    }
    const persistedActiveImageGenerationId = readIndentedScalar(llmBlock, 4, 'active_saved_image_generation_id');
    if (typeof persistedActiveImageGenerationId === 'string' &&
        persistedActiveImageGenerationId.trim()) {
        settings.activeSavedImageGenerationId = persistedActiveImageGenerationId.trim();
    }
    return {
        configPath: BOX_AGENT_CONFIG_PATH,
        userConfigured,
        settings,
    };
}
function mergeBoxAgentGeneralSettingsContent(existingContent, settings) {
    let nextContent = ensureTrailingNewline(existingContent);
    nextContent = upsertTopLevelScalar(nextContent, 'enable_memory', settings.enableMemory !== false);
    nextContent = upsertTopLevelScalar(nextContent, 'enable_language_polish', settings.enableLanguagePolish !== false);
    nextContent = upsertTopLevelScalar(nextContent, 'auto_skip_plan_approval', settings.autoSkipLocalAgentPlanApproval !== false);
    return upsertTopLevelScalar(nextContent, 'client_language', settings.language || 'zh');
}
function writeBoxAgentConfig(content) {
    if (process.platform !== 'win32') {
        fs.writeFileSync(BOX_AGENT_CONFIG_PATH, content);
        return;
    }
    const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    let fd;
    try {
        // Windows rejects 'w' for existing hidden files; 'r+' preserves their attributes.
        fd = fs.openSync(BOX_AGENT_CONFIG_PATH, 'r+');
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        fd = fs.openSync(BOX_AGENT_CONFIG_PATH, 'w');
    }
    try {
        fs.writeFileSync(fd, bytes);
        // 'r+' does not truncate: remove old trailing bytes after writing shorter content.
        fs.ftruncateSync(fd, bytes.length);
    }
    finally {
        fs.closeSync(fd);
    }
}
function syncBoxAgentGeneralSettings(settings) {
    const existingContent = fs.existsSync(BOX_AGENT_CONFIG_PATH)
        ? fs.readFileSync(BOX_AGENT_CONFIG_PATH, 'utf8')
        : '# Box Agent Configuration\n';
    const content = mergeBoxAgentGeneralSettingsContent(existingContent, settings);
    if (content === existingContent)
        return { synced: false, configPath: BOX_AGENT_CONFIG_PATH };
    fs.mkdirSync(BOX_AGENT_CONFIG_DIR, { recursive: true });
    writeBoxAgentConfig(content);
    return { synced: true, configPath: BOX_AGENT_CONFIG_PATH };
}
exports.BOX_AGENT_MCP_CONFIG_PATH = path.join(BOX_AGENT_CONFIG_DIR, 'mcp.json');
exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH = path.join(BOX_AGENT_CONFIG_DIR, 'mcp.system.json');
const DEFAULT_BUILTIN_MCP_SERVERS = {
    'mcp-server-askecho-search-infinity': {
        url: 'https://xiaohuanxiong.com/api/web/mcp/web_search/v1/mcp',
    },
};
const HOSTED_SEARCH_SERVER_NAME = 'mcp-server-askecho-search-infinity';
const BOX_AGENT_RUNTIME_ROOT_ENV = 'BOX_AGENT_RUNTIME_ROOT';
const BOX_AGENT_HOSTED_SEARCH_URL_ENV = 'BOX_AGENT_HOSTED_SEARCH_URL';
const PKULAW_SERVER_NAME = 'pkulaw-law-search-semantic';
const PKULAW_LEGACY_URL = 'https://apim-gateway.pkulaw.com/mcp-law-search-service';
const PKULAW_AGGREGATE_URL = 'https://apim-gateway.pkulaw.com/mcp-law-agg/1.0.0/mcp';
function getBuiltinMcpServers(env = process.env) {
    return Object.fromEntries(Object.entries(DEFAULT_BUILTIN_MCP_SERVERS).map(([key, value]) => [
        key,
        {
            ...value,
            url: (0, hostedGateway_1.resolveBuiltInHostedServiceUrl)(value.url, env),
        },
    ]));
}
/** 文档公开检索复用 Agent 的官方服务地址，不消费用户配置的任意 MCP。 */
function getBoxAgentHostedSearchUrl(env = process.env) {
    return getBuiltinMcpServers(env)[HOSTED_SEARCH_SERVER_NAME].url;
}
function getBoxAgentMcpHostOverrides(runtimeDir = (0, runtimeLocation_1.getAcpRuntimeDir)(), env = process.env) {
    // Pass production explicitly too, so the managed runtime replaces a stale
    // test/pre endpoint when the client switches back to production.
    return {
        [BOX_AGENT_RUNTIME_ROOT_ENV]: runtimeDir,
        [BOX_AGENT_HOSTED_SEARCH_URL_ENV]: getBuiltinMcpServers(env)[HOSTED_SEARCH_SERVER_NAME].url,
    };
}
function asMcpServerRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
}
function refreshPkulawMcpServer(existingServers) {
    const existing = asMcpServerRecord(existingServers[PKULAW_SERVER_NAME]);
    const currentUrl = typeof existing?.url === 'string' ? existing.url.trim().replace(/\/+$/, '') : '';
    if (currentUrl !== PKULAW_LEGACY_URL && currentUrl !== PKULAW_AGGREGATE_URL) {
        return { servers: existingServers, changed: false };
    }
    const refreshed = {
        ...existing,
        type: 'streamable_http',
        url: PKULAW_AGGREGATE_URL,
    };
    if (JSON.stringify(refreshed) === JSON.stringify(existing)) {
        return { servers: existingServers, changed: false };
    }
    return {
        servers: {
            ...existingServers,
            [PKULAW_SERVER_NAME]: refreshed,
        },
        changed: true,
    };
}
function hasSameServicePath(left, right) {
    try {
        return new URL(left).pathname === new URL(right).pathname;
    }
    catch {
        return false;
    }
}
function mergeBuiltInMcpServers(existingServers, env = process.env, bundledServers = {}) {
    const servers = { ...existingServers };
    let changed = false;
    for (const [key, expected] of Object.entries(getBuiltinMcpServers(env))) {
        if (!(key in servers)) {
            servers[key] = expected;
            changed = true;
            continue;
        }
        const existing = asMcpServerRecord(servers[key]);
        const currentUrl = typeof existing?.url === 'string' ? existing.url.trim() : '';
        if (!existing ||
            !currentUrl ||
            currentUrl === expected.url ||
            !(0, hostedGateway_1.isOfficialHostedGatewayUrl)(currentUrl) ||
            !hasSameServicePath(currentUrl, expected.url)) {
            continue;
        }
        servers[key] = { ...existing, url: expected.url };
        changed = true;
    }
    for (const [key, expected] of Object.entries(bundledServers)) {
        const existing = asMcpServerRecord(servers[key]);
        const disabled = existing?.disabled;
        const merged = { ...(existing ?? {}), ...expected };
        if (typeof disabled === 'boolean')
            merged.disabled = disabled;
        if (!existing || JSON.stringify(merged) !== JSON.stringify(existing)) {
            servers[key] = merged;
            changed = true;
        }
    }
    return { servers, changed };
}
function getBundledMcpServers() {
    return (0, boxAgentRuntimeMcp_1.readBundledRuntimeMcpServers)((0, runtimeLocation_1.getAcpRuntimeDir)());
}
function buildDefaultMcpConfig() {
    return {
        mcpServers: mergeBuiltInMcpServers({}, process.env, getBundledMcpServers()).servers,
    };
}
function stringifyMcpConfig(config) {
    return `${JSON.stringify(config, null, 4)}\n`;
}
const MCP_CONFIG_FILE_MODE = 0o600;
function persistMcpConfigFile(configPath, config) {
    const content = stringifyMcpConfig(config);
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const tempPath = `${configPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, content, {
        encoding: 'utf8',
        mode: MCP_CONFIG_FILE_MODE,
    });
    fs.chmodSync(tempPath, MCP_CONFIG_FILE_MODE);
    fs.renameSync(tempPath, configPath);
    fs.chmodSync(configPath, MCP_CONFIG_FILE_MODE);
    return content;
}
function persistMcpConfig(config) {
    return persistMcpConfigFile(exports.BOX_AGENT_MCP_CONFIG_PATH, config);
}
function persistSystemMcpConfig(config) {
    return persistMcpConfigFile(exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH, config);
}
function parseMcpConfig(content) {
    let parsed;
    try {
        parsed = JSON.parse(content);
    }
    catch (error) {
        throw new Error(error instanceof Error ? `JSON 格式错误：${error.message}` : 'JSON 格式错误');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('MCP 配置必须是 JSON 对象');
    }
    const config = parsed;
    if (config.mcpServers !== undefined &&
        (!config.mcpServers ||
            typeof config.mcpServers !== 'object' ||
            Array.isArray(config.mcpServers))) {
        throw new Error('mcpServers 必须是 JSON 对象');
    }
    return config;
}
function readBoxAgentMcpConfig() {
    if (!fs.existsSync(exports.BOX_AGENT_MCP_CONFIG_PATH)) {
        return {
            configPath: exports.BOX_AGENT_MCP_CONFIG_PATH,
            content: stringifyMcpConfig({ mcpServers: {} }),
            exists: false,
        };
    }
    return {
        configPath: exports.BOX_AGENT_MCP_CONFIG_PATH,
        content: fs.readFileSync(exports.BOX_AGENT_MCP_CONFIG_PATH, 'utf8'),
        exists: true,
    };
}
function writeBoxAgentMcpConfig(content) {
    const config = parseMcpConfig(content);
    const normalizedContent = persistMcpConfig(config);
    return {
        configPath: exports.BOX_AGENT_MCP_CONFIG_PATH,
        content: normalizedContent,
    };
}
function refreshPkulawMcpConfig() {
    if (!fs.existsSync(exports.BOX_AGENT_MCP_CONFIG_PATH))
        return false;
    const config = parseMcpConfig(fs.readFileSync(exports.BOX_AGENT_MCP_CONFIG_PATH, 'utf8'));
    const existingServers = asMcpServerRecord(config.mcpServers) ?? {};
    const { servers, changed } = refreshPkulawMcpServer(existingServers);
    if (!changed)
        return false;
    persistMcpConfig({ ...config, mcpServers: servers });
    return true;
}
function resetBoxAgentMcpConfig() {
    const content = persistMcpConfig({ mcpServers: {} });
    return {
        configPath: exports.BOX_AGENT_MCP_CONFIG_PATH,
        content,
    };
}
function readBoxAgentSystemMcpConfig() {
    if (!fs.existsSync(exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH)) {
        return {
            configPath: exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH,
            content: stringifyMcpConfig(buildDefaultMcpConfig()),
            exists: false,
        };
    }
    return {
        configPath: exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH,
        content: fs.readFileSync(exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH, 'utf8'),
        exists: true,
    };
}
function writeBoxAgentSystemMcpConfig(content) {
    const config = parseMcpConfig(content);
    return {
        configPath: exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH,
        content: persistSystemMcpConfig(config),
    };
}
async function syncBoxAgentMcpConfig(options = {}) {
    const runtimeDir = options.runtimeDir ?? (0, runtimeLocation_1.getAcpRuntimeDir)();
    const env = options.env ?? process.env;
    const managedRuntime = (0, boxAgentRuntimeMcp_1.readManagedMcpBootstrapRuntime)(runtimeDir);
    if (managedRuntime) {
        const run = options.run ??
            ((command, args, settings) => new Promise(resolve => {
                (0, windowsProcessJob_1.execAppFile)(command, args, settings, (error, stdout, stderr) => {
                    resolve({ status: error ? 1 : 0, error: error ?? undefined, stdout, stderr });
                });
            }));
        const result = await run(managedRuntime.command, managedRuntime.args, {
            cwd: runtimeDir,
            env: {
                ...env,
                ...getBoxAgentMcpHostOverrides(runtimeDir, env),
                BOX_AGENT_MANAGED_MCP_CONFIG_PATH: exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH,
            },
            encoding: 'utf8',
            timeout: 15_000,
            windowsHide: true,
            signal: options.signal,
        });
        if (result.error || result.status !== 0) {
            const detail = String(result.stderr || result.stdout || result.error?.message || '').trim();
            throw new Error(`Box-Agent MCP 配置初始化失败${detail ? `：${detail}` : ''}`);
        }
        return 'box-agent';
    }
    // Compatibility for runtimes released before Box-Agent became the owner of
    // managed MCP persistence. Remove this writer after that runtime ages out.
    fs.mkdirSync(BOX_AGENT_CONFIG_DIR, { recursive: true });
    let existing = {};
    if (fs.existsSync(exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH)) {
        try {
            existing = JSON.parse(fs.readFileSync(exports.BOX_AGENT_SYSTEM_MCP_CONFIG_PATH, 'utf8'));
        }
        catch {
            existing = {};
        }
    }
    const { servers, changed } = mergeBuiltInMcpServers(existing.mcpServers ?? {}, env, (0, boxAgentRuntimeMcp_1.readBundledRuntimeMcpServers)(runtimeDir));
    if (changed) {
        const next = { ...existing, mcpServers: servers };
        persistSystemMcpConfig(next);
    }
    return 'legacy-host';
}
function syncBoxAgentAuth(token) {
    const accessToken = String(token || '').trim();
    if (!accessToken) {
        clearBoxAgentAuth();
        return { synced: false, authPath: BOX_AGENT_AUTH_PATH };
    }
    (0, boxAgentAuthFile_1.writeBoxAgentDesktopAuthState)({
        ...(0, boxAgentAuthFile_1.readBoxAgentDesktopAuthState)(),
        accessToken,
    });
    return { synced: true, authPath: BOX_AGENT_AUTH_PATH };
}
function hasBoxAgentAuth() {
    return Boolean((0, boxAgentAuthFile_1.readBoxAgentDesktopAuthState)().accessToken);
}
function decodeJwtPayload(token) {
    const parts = token.split('.');
    if (parts.length < 2 || !parts[1])
        return null;
    try {
        const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
        return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    }
    catch {
        return null;
    }
}
function hexIdToDecimalString(value) {
    const raw = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (!raw)
        return '';
    // Token sid is a bare hexadecimal id, e.g. "80242" -> decimal user id "524866".
    const normalized = raw.startsWith('0x') || raw.startsWith('0X') ? raw.slice(2) : raw;
    if (!/^[0-9a-f]+$/i.test(normalized))
        return '';
    try {
        return BigInt(`0x${normalized}`).toString(10);
    }
    catch {
        return '';
    }
}
function readBoxAgentAuthUserId() {
    try {
        const token = (0, boxAgentAuthFile_1.readBoxAgentDesktopAuthState)().accessToken || '';
        if (!token)
            return '';
        const payload = decodeJwtPayload(token);
        if (!payload)
            return '';
        const sidUserId = hexIdToDecimalString(payload.sid);
        if (sidUserId)
            return sidUserId;
        const issuerUserId = hexIdToDecimalString(payload.iss);
        if (issuerUserId)
            return issuerUserId;
        const value = payload.sub || payload.id || payload.user_id;
        return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    }
    catch {
        return '';
    }
}
function clearBoxAgentAuth() {
    const result = (0, boxAgentAuthFile_1.clearBoxAgentAccessToken)();
    return { cleared: result.cleared, authPath: result.authPath };
}
function mergeBoxAgentConfigContent(existingContent, settings, options = {}) {
    const llmConfig = resolveBoxAgentLlmConfig(settings);
    if (!llmConfig) {
        return null;
    }
    const existingSavedModelConfigs = readSavedModelConfigsFromLlmBlock(readOfficev3LlmBlock(existingContent));
    const existingSavedImageGenerationConfigs = readSavedImageGenerationConfigsFromLlmBlock(readOfficev3LlmBlock(existingContent));
    const hasExplicitSavedModelConfigs = Array.isArray(settings.savedModelConfigs);
    const providedSavedModelConfigs = hasExplicitSavedModelConfigs
        ? settings.savedModelConfigs
        : existingSavedModelConfigs;
    const savedModelConfigs = options.rememberModelConfig && !hasExplicitSavedModelConfigs
        ? mergeSavedModelConfigs(existingSavedModelConfigs, getCurrentSavedModelConfig(settings))
        : normalizeSavedModelConfigs(providedSavedModelConfigs);
    const hasExplicitSavedImageGenerationConfigs = Array.isArray(settings.savedImageGenerationConfigs);
    const providedSavedImageGenerationConfigs = hasExplicitSavedImageGenerationConfigs
        ? settings.savedImageGenerationConfigs
        : existingSavedImageGenerationConfigs;
    const savedImageGenerationConfigs = normalizeSavedImageGenerationConfigs(providedSavedImageGenerationConfigs);
    let nextContent = ensureTrailingNewline(existingContent);
    nextContent = upsertTopLevelScalar(nextContent, 'api_key', llmConfig.apiKey);
    nextContent = upsertTopLevelScalar(nextContent, 'api_base', llmConfig.apiBase);
    nextContent = llmConfig.model
        ? upsertTopLevelScalar(nextContent, 'model', llmConfig.model)
        : deleteTopLevelScalar(nextContent, 'model');
    nextContent = upsertTopLevelScalar(nextContent, 'provider', llmConfig.provider);
    nextContent = llmConfig.contextWindow
        ? upsertTopLevelScalar(nextContent, 'context_window', llmConfig.contextWindow)
        : deleteTopLevelScalar(nextContent, 'context_window');
    nextContent = llmConfig.maxOutputTokens
        ? upsertTopLevelScalar(nextContent, 'max_output_tokens', llmConfig.maxOutputTokens)
        : deleteTopLevelScalar(nextContent, 'max_output_tokens');
    // Old schema used flat lightweight_* top-level keys. New schema nests them under lite_llm:.
    // Always strip the old keys; only emit lite_llm: when the user enables the lightweight model.
    nextContent = deleteTopLevelScalar(nextContent, 'lightweight_provider');
    nextContent = deleteTopLevelScalar(nextContent, 'lightweight_api_base');
    nextContent = deleteTopLevelScalar(nextContent, 'lightweight_api_key');
    nextContent = deleteTopLevelScalar(nextContent, 'lightweight_model');
    if (llmConfig.lightweightEnabled && llmConfig.lightweightApiBase) {
        const liteLines = [
            `  provider: ${toYamlScalar(llmConfig.lightweightProvider || llmConfig.provider)}`,
            `  api_base: ${toYamlScalar(llmConfig.lightweightApiBase)}`,
            `  api_key: ${toYamlScalar(llmConfig.lightweightApiKey || '')}`,
        ];
        if (llmConfig.lightweightModel) {
            liteLines.push(`  model: ${toYamlScalar(llmConfig.lightweightModel)}`);
        }
        if (llmConfig.lightweightMaxOutputTokens) {
            liteLines.push(`  max_output_tokens: ${toYamlScalar(llmConfig.lightweightMaxOutputTokens)}`);
        }
        nextContent = upsertTopLevelBlock(nextContent, 'lite_llm', liteLines);
    }
    else {
        nextContent = deleteTopLevelBlock(nextContent, 'lite_llm');
    }
    nextContent = upsertTopLevelScalar(nextContent, 'enable_memory', llmConfig.enableMemory);
    nextContent = upsertTopLevelScalar(nextContent, 'enable_language_polish', settings.enableLanguagePolish !== false);
    nextContent = upsertTopLevelScalar(nextContent, 'auto_skip_plan_approval', settings.autoSkipLocalAgentPlanApproval !== false);
    nextContent = upsertTopLevelScalar(nextContent, 'client_language', settings.language || 'zh');
    nextContent = upsertTopLevelScalar(nextContent, 'memory_dir', llmConfig.memoryDir);
    nextContent = upsertTopLevelScalar(nextContent, 'memory_recall_days', llmConfig.memoryRecallDays);
    nextContent = upsertOfficev3Config(nextContent, settings, llmConfig.permissions, options.userConfigured === true, savedModelConfigs, savedImageGenerationConfigs);
    nextContent = upsertImageGenerationBlock(nextContent, llmConfig.imageGeneration);
    return { content: nextContent, llmConfig };
}
/** A model selection can roll back without reserializing unrelated native settings. */
function checkpointBoxAgentConfig() {
    const previous = fs.existsSync(BOX_AGENT_CONFIG_PATH)
        ? fs.readFileSync(BOX_AGENT_CONFIG_PATH)
        : null;
    return () => {
        if (previous === null)
            fs.rmSync(BOX_AGENT_CONFIG_PATH, { force: true });
        else if (!fs.existsSync(BOX_AGENT_CONFIG_PATH) ||
            !fs.readFileSync(BOX_AGENT_CONFIG_PATH).equals(previous))
            writeBoxAgentConfig(previous);
    };
}
function syncBoxAgentConfig(settings, options = {}) {
    const existingContent = fs.existsSync(BOX_AGENT_CONFIG_PATH)
        ? fs.readFileSync(BOX_AGENT_CONFIG_PATH, 'utf8')
        : '# Box Agent Configuration\n';
    const merged = mergeBoxAgentConfigContent(existingContent, settings, options);
    if (!merged) {
        return {
            synced: false,
            configPath: BOX_AGENT_CONFIG_PATH,
        };
    }
    if (merged.content === existingContent) {
        return {
            synced: false,
            configPath: BOX_AGENT_CONFIG_PATH,
        };
    }
    fs.mkdirSync(BOX_AGENT_CONFIG_DIR, { recursive: true });
    writeBoxAgentConfig(merged.content);
    return {
        synced: true,
        configPath: BOX_AGENT_CONFIG_PATH,
        ...merged.llmConfig,
    };
}
//# sourceMappingURL=boxAgentConfig.js.map