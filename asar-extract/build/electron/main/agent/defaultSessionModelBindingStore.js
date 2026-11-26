"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.configureDefaultSessionModelBindingStore = configureDefaultSessionModelBindingStore;
exports.readDefaultSessionModelBinding = readDefaultSessionModelBinding;
exports.writeDefaultSessionModelBinding = writeDefaultSessionModelBinding;
exports.resolveBuiltinAutoModelBinding = resolveBuiltinAutoModelBinding;
exports.refreshDefaultSessionModelBinding = refreshDefaultSessionModelBinding;
exports.checkpointDefaultSessionModelBinding = checkpointDefaultSessionModelBinding;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const localAgentModelRoutingCore_1 = require("../../../src/lib/agent/localAgentModelRoutingCore");
let storePath = '';
const BUILTIN_RACCOON_AUTO_BINDING = {
    source: 'builtin',
    model: 'raccoon-405a1c',
    contextWindow: 1_000_000,
    maxTokens: 100_000,
    autoRouting: {
        models: [
            {
                model: 'raccoon-8c4485',
                tags: [
                    'general',
                    'office',
                    'code',
                    'vision',
                    'debug',
                    'analysis',
                    'html',
                    'reasoning',
                    'auto',
                ],
                abilityLevel: 3,
                contextWindow: 1_000_000,
                maxTokens: 100_000,
            },
            {
                model: 'raccoon-19b265',
                tags: ['general', 'office', 'code', 'analysis', 'auto'],
                abilityLevel: 3,
                contextWindow: 1_000_000,
                maxTokens: 100_000,
            },
            {
                model: 'raccoon-405a1c',
                tags: ['general', 'chat', 'rewrite', 'summary', 'fast', 'auto'],
                abilityLevel: 2,
                contextWindow: 1_000_000,
                maxTokens: 100_000,
            },
            {
                model: 'sn-deepseek-v4-pro',
                tags: ['general', 'code', 'html', 'analysis', 'reasoning', 'auto'],
                abilityLevel: 3,
                contextWindow: 1_000_000,
                maxTokens: 100_000,
            },
        ],
    },
};
function configureDefaultSessionModelBindingStore(userDataPath) {
    storePath = path_1.default.join(userDataPath, 'default-session-model-binding.json');
}
function createBuiltinRaccoonAutoBinding() {
    return JSON.parse(JSON.stringify(BUILTIN_RACCOON_AUTO_BINDING));
}
function isModelBinding(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const candidate = value;
    return ((candidate.source === 'builtin' || candidate.source === 'profile') &&
        typeof candidate.model === 'string' &&
        candidate.model.trim().length > 0);
}
function readDefaultSessionModelBinding() {
    if (!storePath || !fs_1.default.existsSync(storePath))
        return createBuiltinRaccoonAutoBinding();
    try {
        const stored = JSON.parse(fs_1.default.readFileSync(storePath, 'utf8'));
        return stored.version === 1 && isModelBinding(stored.modelBinding)
            ? stored.modelBinding
            : createBuiltinRaccoonAutoBinding();
    }
    catch {
        return createBuiltinRaccoonAutoBinding();
    }
}
function writeDefaultSessionModelBinding(modelBinding) {
    if (!storePath)
        throw new Error('默认会话模型绑定存储尚未初始化');
    const temporaryPath = `${storePath}.${process.pid}.tmp`;
    const stored = { version: 1, modelBinding };
    try {
        fs_1.default.writeFileSync(temporaryPath, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 });
        fs_1.default.renameSync(temporaryPath, storePath);
    }
    finally {
        fs_1.default.rmSync(temporaryPath, { force: true });
    }
}
/** Office ModelPicker refreshes its default auto pool whenever the catalog loads. */
function resolveBuiltinAutoModelBinding(catalog) {
    const candidates = catalog.models.filter(item => item.tags.includes('auto'));
    if (!candidates.length)
        throw new Error('自动选模暂无带有 auto 标签的可用模型');
    const resolved = (0, localAgentModelRoutingCore_1.resolveAutoCatalogModel)({
        catalog: { ...catalog, models: candidates },
        selection: { mode: 'auto' },
        requirements: (0, localAgentModelRoutingCore_1.resolveAutoModelRequirements)({ content: '' }),
    });
    return { ...(0, localAgentModelRoutingCore_1.toSessionModelBinding)(resolved, candidates), source: 'builtin' };
}
function refreshDefaultSessionModelBinding(catalog) {
    const previous = readDefaultSessionModelBinding();
    // A catalog refresh must not turn an explicit manual choice into automatic routing.
    if (!previous.autoRouting && !(previous.source === 'profile' && previous.routingMode === 'auto'))
        return previous;
    const binding = resolveBuiltinAutoModelBinding(catalog);
    if (JSON.stringify(previous) !== JSON.stringify(binding))
        writeDefaultSessionModelBinding(binding);
    return binding;
}
/** Preserve the exact persisted selection, including absence or an old/corrupt file. */
function checkpointDefaultSessionModelBinding() {
    if (!storePath)
        throw new Error('默认会话模型绑定存储尚未初始化');
    const file = storePath;
    const previous = fs_1.default.existsSync(file) ? fs_1.default.readFileSync(file) : null;
    return () => {
        if (previous === null)
            fs_1.default.rmSync(file, { force: true });
        else if (!fs_1.default.existsSync(file) || !fs_1.default.readFileSync(file).equals(previous))
            fs_1.default.writeFileSync(file, previous, { mode: 0o600 });
    };
}
//# sourceMappingURL=defaultSessionModelBindingStore.js.map