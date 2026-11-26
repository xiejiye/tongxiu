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
exports.BOX_AGENT_MODEL_PROFILES_PATH = void 0;
exports.sessionModelProfileIdentity = sessionModelProfileIdentity;
exports.matchesSessionModelProfile = matchesSessionModelProfile;
exports.materializeSessionModelProfileBinding = materializeSessionModelProfileBinding;
exports.restoreMissingSessionModelProfile = restoreMissingSessionModelProfile;
exports.isSessionModelProfileMissing = isSessionModelProfileMissing;
exports.sessionModelProfileSettings = sessionModelProfileSettings;
exports.refreshSessionModelCredential = refreshSessionModelCredential;
exports.resolveExistingSessionModelBinding = resolveExistingSessionModelBinding;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const boxAgentAuthFile_1 = require("./boxAgentAuthFile");
const boxAgentProfilePath_1 = require("./boxAgentProfilePath");
const hostedGateway_1 = require("../api/hostedGateway");
exports.BOX_AGENT_MODEL_PROFILES_PATH = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config', 'model-profiles.json');
function normalizedProvider(value) {
    return value === 'anthropic' ? 'anthropic' : 'openai';
}
function positiveInt(value, fallback) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
function readRegistry() {
    if (!fs.existsSync(exports.BOX_AGENT_MODEL_PROFILES_PATH)) {
        return { version: 1, profiles: {} };
    }
    try {
        const parsed = JSON.parse(fs.readFileSync(exports.BOX_AGENT_MODEL_PROFILES_PATH, 'utf8'));
        if (parsed?.version === 1 && parsed.profiles && typeof parsed.profiles === 'object') {
            return parsed;
        }
    }
    catch (error) {
        throw new Error(`模型配置档案损坏，无法创建会话：${error instanceof Error ? error.message : String(error)}`);
    }
    throw new Error('模型配置档案版本无效，无法创建会话');
}
function writeRegistry(registry) {
    const dir = path.dirname(exports.BOX_AGENT_MODEL_PROFILES_PATH);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tempPath = `${exports.BOX_AGENT_MODEL_PROFILES_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tempPath, exports.BOX_AGENT_MODEL_PROFILES_PATH);
    try {
        fs.chmodSync(exports.BOX_AGENT_MODEL_PROFILES_PATH, 0o600);
    }
    catch {
        // Windows does not implement POSIX modes; the file remains inside the user profile.
    }
}
function profileRevisionFor(profile) {
    return (0, crypto_1.createHash)('sha256').update(JSON.stringify(profile)).digest('hex');
}
function prepareSessionModelProfile(settings, draft) {
    const provider = normalizedProvider(settings.remoteProvider);
    const apiBase = String(settings.remoteBaseUrl || '')
        .trim()
        .replace(/\/+$/, '');
    const configuredModel = String(settings.remoteModelId || settings.model || '').trim();
    const selectedModel = String(draft?.model || configuredModel).trim();
    if (!apiBase || !selectedModel) {
        throw new Error('当前模型配置不完整，无法创建会话模型绑定');
    }
    const hosted = (0, hostedGateway_1.isOfficialHostedGatewayUrl)(apiBase);
    const profileSeed = `${provider}:${apiBase}:${configuredModel}`;
    const profileId = hosted
        ? `hosted:${(0, crypto_1.createHash)('sha256').update(apiBase).digest('hex').slice(0, 16)}`
        : String(settings.activeSavedModelId || '').trim() ||
            `custom:${(0, crypto_1.createHash)('sha256').update(profileSeed).digest('hex').slice(0, 16)}`;
    const profileWithoutRevision = {
        profileId,
        provider,
        apiBase,
        apiKey: String(settings.remoteApiKey || (hosted ? 'box-agent-auth-json' : '')),
        authFile: hosted ? (0, boxAgentAuthFile_1.getBoxAgentAuthPath)() : '',
        defaultModel: configuredModel || selectedModel,
        contextWindow: positiveInt(settings.contextWindow, 180_000),
        maxTokens: positiveInt(settings.maxOutputTokens, hosted ? 80_000 : 63_999),
        timeout: 1200,
        ...(!settings.useDefaultRemotePreset &&
            !draft?.autoRouting &&
            selectedModel === configuredModel &&
            typeof settings.customModelImageInput === 'boolean'
            ? { imageInput: settings.customModelImageInput }
            : {}),
        // Auto routing resolves vision from each candidate's tags in Box-Agent.
        // A fixed declaration here would override those tags after a model switch.
        ...(hosted &&
            settings.useDefaultRemotePreset === true &&
            !draft?.autoRouting &&
            selectedModel === configuredModel &&
            typeof settings.hostedModelImageInput === 'boolean'
            ? { imageInput: settings.hostedModelImageInput }
            : {}),
    };
    return { profileWithoutRevision, selectedModel };
}
/** Native-only comparison; does not read or write the model registry or expose credentials. */
function sessionModelProfileIdentity(settings) {
    const { profileWithoutRevision } = prepareSessionModelProfile(settings);
    return {
        profileId: profileWithoutRevision.profileId,
        profileRevision: profileRevisionFor(profileWithoutRevision),
    };
}
function matchesSessionModelProfile(settings, value) {
    if (!value || typeof value !== 'object')
        return false;
    const binding = value;
    if (binding.source !== 'profile' || binding.version !== 2 || binding.routingMode !== 'manual')
        return false;
    try {
        const { profileWithoutRevision: profile, selectedModel } = prepareSessionModelProfile(settings);
        const matchesRevision = binding.profileRevision === profileRevisionFor(profile) ||
            // Stored settings omit catalog-only capability metadata. Compare both
            // frozen declarations without weakening the rest of the profile identity.
            (settings.hostedModelImageInput === undefined &&
                settings.useDefaultRemotePreset === true &&
                (0, hostedGateway_1.isOfficialHostedGatewayUrl)(profile.apiBase) &&
                [true, false].some(imageInput => binding.profileRevision === profileRevisionFor({ ...profile, imageInput })));
        return (binding.profileId === profile.profileId &&
            matchesRevision &&
            binding.model === selectedModel &&
            (binding.contextWindow ?? profile.contextWindow) === profile.contextWindow &&
            (binding.maxTokens ?? profile.maxTokens) === profile.maxTokens);
    }
    catch {
        return false;
    }
}
function materializeSessionModelProfileBinding(settings, draft) {
    const { profileWithoutRevision, selectedModel } = prepareSessionModelProfile(settings, draft);
    const profileId = profileWithoutRevision.profileId;
    const profileRevision = profileRevisionFor(profileWithoutRevision);
    const registry = readRegistry();
    if (!registry.profiles[profileRevision]) {
        registry.profiles[profileRevision] = {
            ...profileWithoutRevision,
            profileRevision,
            createdAt: new Date().toISOString(),
        };
        writeRegistry(registry);
    }
    return {
        source: 'profile',
        version: 2,
        bindingId: (0, crypto_1.randomUUID)(),
        profileId,
        profileRevision,
        routingMode: draft?.autoRouting ? 'auto' : 'manual',
        model: selectedModel,
        contextWindow: draft?.contextWindow ?? profileWithoutRevision.contextWindow,
        maxTokens: draft?.maxTokens ?? profileWithoutRevision.maxTokens,
        ...(draft?.autoRouting ? { autoRouting: draft.autoRouting } : {}),
    };
}
/** Recreate a missing local archive only when the complete frozen identity matches. */
function restoreMissingSessionModelProfile(binding, settings) {
    const registry = readRegistry();
    if (registry.profiles[binding.profileRevision])
        return false;
    const draft = {
        source: 'builtin',
        model: binding.model,
        ...(binding.autoRouting ? { autoRouting: binding.autoRouting } : {}),
    };
    let profileWithoutRevision;
    try {
        ({ profileWithoutRevision } = prepareSessionModelProfile(settings, draft));
    }
    catch {
        return false;
    }
    if (profileWithoutRevision.profileId !== binding.profileId ||
        profileRevisionFor(profileWithoutRevision) !== binding.profileRevision)
        return false;
    registry.profiles[binding.profileRevision] = {
        ...profileWithoutRevision,
        profileRevision: binding.profileRevision,
        createdAt: new Date().toISOString(),
    };
    writeRegistry(registry);
    return true;
}
function isSessionModelProfileMissing(binding) {
    return !readRegistry().profiles[binding.profileRevision];
}
/** Native-only startup settings for an owned, frozen profile; never return these to the renderer. */
function sessionModelProfileSettings(binding) {
    const profile = readRegistry().profiles[binding.profileRevision];
    if (!profile ||
        profile.profileId !== binding.profileId ||
        profile.profileRevision !== binding.profileRevision)
        throw new Error('会话模型配置不可用，请重新选择模型');
    return {
        llmMode: 'remote_server',
        useDefaultRemotePreset: !!profile.authFile,
        remoteProvider: profile.provider,
        remoteBaseUrl: profile.apiBase,
        remoteApiKey: profile.apiKey,
        remoteModelId: binding.model,
        model: binding.model,
        contextWindow: binding.contextWindow ?? profile.contextWindow,
        maxOutputTokens: binding.maxTokens ?? profile.maxTokens,
        ...(binding.routingMode === 'manual' &&
            binding.model === profile.defaultModel &&
            typeof profile.imageInput === 'boolean'
            ? profile.authFile
                ? { hostedModelImageInput: profile.imageInput }
                : { customModelImageInput: profile.imageInput }
            : {}),
    };
}
/** Refresh only the credential of the same saved provider and endpoint. */
function refreshSessionModelCredential(binding, settings) {
    if (binding.source !== 'profile')
        return binding;
    const registry = readRegistry();
    const profile = registry.profiles[binding.profileRevision];
    if (!profile || profile.profileId !== binding.profileId || profile.authFile)
        return binding;
    const saved = settings.savedModelConfigs?.find(item => item.id === binding.profileId);
    const current = saved || (settings.activeSavedModelId === binding.profileId ? settings : undefined);
    if (!current ||
        normalizedProvider(current.remoteProvider) !== profile.provider ||
        String(current.remoteBaseUrl || '')
            .trim()
            .replace(/\/+$/, '') !== profile.apiBase)
        return binding;
    const apiKey = String(current.remoteApiKey || '').trim();
    if (apiKey === profile.apiKey)
        return binding;
    const { profileRevision: _revision, createdAt: _createdAt, ...frozen } = profile;
    const updated = { ...frozen, apiKey };
    const profileRevision = profileRevisionFor(updated);
    if (!registry.profiles[profileRevision]) {
        registry.profiles[profileRevision] = {
            ...updated,
            profileRevision,
            createdAt: new Date().toISOString(),
        };
        writeRegistry(registry);
    }
    return { ...binding, bindingId: (0, crypto_1.randomUUID)(), profileRevision };
}
function resolveExistingSessionModelBinding(existing, requested) {
    if (existing.source !== 'profile' ||
        existing.routingMode !== 'auto' ||
        requested?.source !== 'profile' ||
        requested.routingMode !== 'auto' ||
        requested.bindingId !== existing.bindingId ||
        requested.profileId !== existing.profileId ||
        requested.profileRevision !== existing.profileRevision ||
        JSON.stringify(requested.autoRouting ?? null) !== JSON.stringify(existing.autoRouting ?? null)) {
        return existing;
    }
    const candidates = existing.autoRouting?.models ?? [];
    const previous = candidates.find(candidate => candidate.model === existing.model);
    const next = candidates.find(candidate => candidate.model === requested.model);
    if (!previous || !next || next.abilityLevel < previous.abilityLevel) {
        return existing;
    }
    return {
        ...existing,
        model: next.model,
        ...(next.contextWindow ? { contextWindow: next.contextWindow } : {}),
        ...(next.maxTokens ? { maxTokens: next.maxTokens } : {}),
    };
}
//# sourceMappingURL=modelProfileRegistry.js.map