"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseScenarioExamplesSummaryEnvelope = parseScenarioExamplesSummaryEnvelope;
exports.parseScenarioExampleAssetsEnvelope = parseScenarioExampleAssetsEnvelope;
exports.createScenarioSummaryLogicalFingerprint = createScenarioSummaryLogicalFingerprint;
/** 增量接口解析与指纹规则；远端输入在进入缓存前必须通过这里的结构校验。 */
const node_crypto_1 = require("node:crypto");
const scenario_example_schema_1 = require("../scenario-example-schema");
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const PREVIEW_KINDS = new Set([
    'image',
    'image_gallery',
    'html',
    'file',
    'fallback',
]);
function asRecord(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${label} must be an object`);
    }
    return value;
}
function requiredString(value, label) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${label} must be a non-empty string`);
    }
    return value;
}
function optionalString(value, label) {
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'string')
        throw new Error(`${label} must be a string`);
    return value;
}
function positiveInteger(value, label) {
    if (!Number.isInteger(value) || Number(value) < 1) {
        throw new Error(`${label} must be a positive integer`);
    }
    return Number(value);
}
function sha256String(value, label) {
    const digest = requiredString(value, label);
    if (!SHA256_PATTERN.test(digest))
        throw new Error(`${label} must be a SHA-256 digest`);
    return digest;
}
function categoryIconString(value, label) {
    const icon = optionalString(value, label);
    return icon?.trim() ? icon : '';
}
function remoteHttpsUrl(value, label) {
    const raw = optionalString(value, label);
    if (raw === undefined)
        return undefined;
    let parsed;
    try {
        parsed = new URL(raw);
    }
    catch {
        throw new Error(`${label} must be a valid URL`);
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw new Error(`${label} must use HTTPS without credentials`);
    }
    return raw;
}
function parseDetail(value, label) {
    const record = asRecord(value, label);
    if (!Array.isArray(record.deliverables)) {
        throw new Error(`${label}.deliverables must be an array`);
    }
    return {
        overview: requiredString(record.overview, `${label}.overview`),
        deliverables: record.deliverables.map((item, index) => requiredString(item, `${label}.deliverables[${index}]`)),
        buttonLabel: requiredString(record.buttonLabel, `${label}.buttonLabel`),
        recommendedUsage: optionalString(record.recommendedUsage, `${label}.recommendedUsage`),
        badgeLabel: optionalString(record.badgeLabel, `${label}.badgeLabel`),
    };
}
function previewKind(value, label) {
    const kind = requiredString(value, label);
    if (!PREVIEW_KINDS.has(kind))
        throw new Error(`${label} is unsupported`);
    return kind;
}
function parseSummaryExample(value, label) {
    const record = asRecord(value, label);
    const previewFileRecord = record.previewFile === undefined || record.previewFile === null
        ? undefined
        : asRecord(record.previewFile, `${label}.previewFile`);
    const cronExpr = optionalString(record.cronExpr, `${label}.cronExpr`);
    if (cronExpr !== undefined && !cronExpr.trim()) {
        throw new Error(`${label}.cronExpr must be non-empty when present`);
    }
    return {
        id: requiredString(record.id, `${label}.id`),
        exampleRevision: positiveInteger(record.exampleRevision, `${label}.exampleRevision`),
        assetFingerprint: sha256String(record.assetFingerprint, `${label}.assetFingerprint`),
        name: requiredString(record.name, `${label}.name`),
        desc: requiredString(record.desc, `${label}.desc`),
        prompt: requiredString(record.prompt, `${label}.prompt`),
        estimatedCredits: (0, scenario_example_schema_1.parseEstimatedCredits)(record.estimatedCredits, `${label}.estimatedCredits`),
        externalUrls: (0, scenario_example_schema_1.parseScenarioExternalUrls)(record.externalUrls, `${label}.externalUrls`),
        cases: (0, scenario_example_schema_1.parseScenarioCases)(record.cases, `${label}.cases`),
        capabilities: (0, scenario_example_schema_1.parseScenarioCapabilities)(record.capabilities ?? record.capability, `${label}.capabilities`),
        executionFlow: (0, scenario_example_schema_1.parseScenarioExecutionFlow)(record.executionFlow, `${label}.executionFlow`),
        previewKind: previewKind(record.previewKind, `${label}.previewKind`),
        coverImage: remoteHttpsUrl(record.coverImage, `${label}.coverImage`),
        previewFile: previewFileRecord
            ? {
                label: requiredString(previewFileRecord.label, `${label}.previewFile.label`),
                type: requiredString(previewFileRecord.type, `${label}.previewFile.type`),
            }
            : undefined,
        previewTone: optionalString(record.previewTone, `${label}.previewTone`),
        previewFallbackTone: optionalString(record.previewFallbackTone, `${label}.previewFallbackTone`),
        cronExpr,
        detail: parseDetail(record.detail, `${label}.detail`),
    };
}
function parseScenarioExamplesSummaryEnvelope(value) {
    const envelope = asRecord(value, 'response');
    if (envelope.code !== 0)
        throw new Error('response.code must equal 0');
    const record = asRecord(envelope.data, 'data');
    const schemaVersion = requiredString(record.schemaVersion, 'data.schemaVersion');
    if (schemaVersion !== scenario_example_schema_1.SCENARIO_EXAMPLES_SCHEMA_VERSION) {
        throw new Error(`unsupported scenario examples schemaVersion: ${schemaVersion}`);
    }
    if (!Array.isArray(record.categories))
        throw new Error('data.categories must be an array');
    const categoryIds = new Set();
    const exampleIds = new Set();
    const categories = record.categories.map((value, categoryIndex) => {
        const category = asRecord(value, `data.categories[${categoryIndex}]`);
        const id = requiredString(category.id, `data.categories[${categoryIndex}].id`);
        if (categoryIds.has(id))
            throw new Error(`duplicate category id: ${id}`);
        categoryIds.add(id);
        if (!Array.isArray(category.examples)) {
            throw new Error(`data.categories[${categoryIndex}].examples must be an array`);
        }
        const examples = category.examples.map((example, exampleIndex) => {
            const parsed = parseSummaryExample(example, `data.categories[${categoryIndex}].examples[${exampleIndex}]`);
            if (exampleIds.has(parsed.id))
                throw new Error(`duplicate example id: ${parsed.id}`);
            exampleIds.add(parsed.id);
            return parsed;
        });
        return {
            id,
            name: requiredString(category.name, `data.categories[${categoryIndex}].name`),
            icon: categoryIconString(category.icon, `data.categories[${categoryIndex}].icon`),
            examples,
        };
    });
    return {
        schemaVersion,
        revision: requiredString(record.revision, 'data.revision'),
        defaultCategoryId: (0, scenario_example_schema_1.parseScenarioDefaultCategoryId)(record.defaultCategoryId, categoryIds),
        categories,
    };
}
function parseScenarioExampleAssetsEnvelope(value) {
    const envelope = asRecord(value, 'response');
    if (envelope.code !== 0)
        throw new Error('response.code must equal 0');
    const record = asRecord(envelope.data, 'data');
    const previewImages = record.previewImages;
    if (previewImages !== undefined && !Array.isArray(previewImages)) {
        throw new Error('data.previewImages must be an array');
    }
    const previewFileRecord = record.previewFile === undefined || record.previewFile === null
        ? undefined
        : asRecord(record.previewFile, 'data.previewFile');
    const previewFileUrl = previewFileRecord
        ? remoteHttpsUrl(previewFileRecord.url, 'data.previewFile.url')
        : undefined;
    if (previewFileRecord && !previewFileUrl) {
        throw new Error('data.previewFile.url must be present');
    }
    return {
        id: requiredString(record.id, 'data.id'),
        exampleRevision: positiveInteger(record.exampleRevision, 'data.exampleRevision'),
        assetFingerprint: sha256String(record.assetFingerprint, 'data.assetFingerprint'),
        previewKind: previewKind(record.previewKind, 'data.previewKind'),
        coverImage: remoteHttpsUrl(record.coverImage, 'data.coverImage'),
        previewFile: previewFileRecord
            ? {
                label: requiredString(previewFileRecord.label, 'data.previewFile.label'),
                url: previewFileUrl,
                type: requiredString(previewFileRecord.type, 'data.previewFile.type'),
            }
            : undefined,
        previewImages: Array.isArray(previewImages)
            ? previewImages.map((item, index) => remoteHttpsUrl(item, `data.previewImages[${index}]`))
            : undefined,
        previewTone: optionalString(record.previewTone, 'data.previewTone'),
        previewFallbackTone: optionalString(record.previewFallbackTone, 'data.previewFallbackTone'),
        previewUrl: remoteHttpsUrl(record.previewUrl, 'data.previewUrl'),
        cases: record.cases === undefined ? undefined : (0, scenario_example_schema_1.parseScenarioCases)(record.cases, 'data.cases'),
    };
}
function createScenarioSummaryLogicalFingerprint(payload) {
    const normalized = {
        ...payload,
        categories: payload.categories.map(category => ({
            ...category,
            examples: category.examples.map(({ coverImage: _coverImage, ...example }) => example),
        })),
    };
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(normalized)).digest('hex');
}
//# sourceMappingURL=incremental-schema.js.map