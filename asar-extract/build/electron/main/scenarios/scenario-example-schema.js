"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCENARIO_CACHE_PROTOCOL = exports.SCENARIO_ASSET_REF_PREFIX = exports.SCENARIO_EXAMPLES_MANIFEST_VERSION = exports.SCENARIO_EXAMPLES_SCHEMA_VERSION = void 0;
exports.parseScenarioCases = parseScenarioCases;
exports.parseScenarioExternalUrls = parseScenarioExternalUrls;
exports.parseEstimatedCredits = parseEstimatedCredits;
exports.parseScenarioCapabilities = parseScenarioCapabilities;
exports.parseScenarioExecutionFlow = parseScenarioExecutionFlow;
exports.parseScenarioDefaultCategoryId = parseScenarioDefaultCategoryId;
exports.parseScenarioExamplesEnvelope = parseScenarioExamplesEnvelope;
exports.getScenarioResourceIdentity = getScenarioResourceIdentity;
exports.hashScenarioResourceIdentity = hashScenarioResourceIdentity;
exports.collectScenarioRemoteAssets = collectScenarioRemoteAssets;
exports.createScenarioLogicalFingerprint = createScenarioLogicalFingerprint;
exports.replaceScenarioRemoteAssets = replaceScenarioRemoteAssets;
exports.parseScenarioExamplesManifest = parseScenarioExamplesManifest;
exports.scenarioManifestToSnapshot = scenarioManifestToSnapshot;
exports.listManifestAssetFileNames = listManifestAssetFileNames;
/** 场景远端协议、缓存 manifest 与资源身份的严格解析和规范化。 */
const node_crypto_1 = require("node:crypto");
exports.SCENARIO_EXAMPLES_SCHEMA_VERSION = '1.0';
exports.SCENARIO_EXAMPLES_MANIFEST_VERSION = 1;
exports.SCENARIO_ASSET_REF_PREFIX = 'asset:';
exports.SCENARIO_CACHE_PROTOCOL = 'scenario-cache';
function parseScenarioCases(value, label) {
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        throw new Error(`${label} must be an array`);
    return value.map((item, caseIndex) => {
        const caseLabel = `${label}[${caseIndex}]`;
        const record = asRecord(item, caseLabel);
        return {
            name: requiredString(record.name, `${caseLabel}.name`),
            artifacts: parseScenarioArtifacts(record.artifacts, `${caseLabel}.artifacts`),
        };
    });
}
function parseScenarioArtifacts(value, label) {
    if (!Array.isArray(value))
        throw new Error(`${label} must be an array`);
    return value.map((item, artifactIndex) => {
        const artifactLabel = `${label}[${artifactIndex}]`;
        const record = asRecord(item, artifactLabel);
        const file = remoteHttpUrl(record.file, `${artifactLabel}.file`) ?? null;
        const url = remoteHttpUrl(record.url, `${artifactLabel}.url`) ?? null;
        if (!file && !url)
            throw new Error(`${artifactLabel} must include file or url`);
        return { label: requiredString(record.label, `${artifactLabel}.label`), file, url };
    });
}
const SHA256_FILE_PATTERN = /^[a-f0-9]{64}\.(?:png|jpe?g|webp|gif|html|xlsx)$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SIGNED_QUERY_PARAMETER_NAMES = new Set([
    'signature',
    'expires',
    'awsaccesskeyid',
    'accesskeyid',
    'ossaccesskeyid',
    'security-token',
]);
const MEDIA_TYPE_BY_EXTENSION = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    html: 'text/html',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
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
function optionalPositiveInteger(value, label) {
    if (value === undefined || value === null)
        return undefined;
    return positiveInteger(value, label);
}
function sha256String(value, label) {
    const digest = requiredString(value, label);
    if (!SHA256_PATTERN.test(digest))
        throw new Error(`${label} must be a SHA-256 digest`);
    return digest;
}
function optionalSha256String(value, label) {
    if (value === undefined || value === null)
        return undefined;
    return sha256String(value, label);
}
function categoryIconString(value, label) {
    const icon = optionalString(value, label);
    return icon?.trim() ? icon : '';
}
function parseScenarioExternalUrls(value, label) {
    if (value === undefined || value === null)
        return [];
    if (!Array.isArray(value))
        throw new Error(`${label} must be an array`);
    if (value.length > 20)
        throw new Error(`${label} must contain at most 20 URLs`);
    return value.map((item, index) => {
        const itemLabel = `${label}[${index}]`;
        const raw = requiredString(item, itemLabel);
        if (raw.length > 512)
            throw new Error(`${itemLabel} must contain at most 512 characters`);
        let parsed;
        try {
            parsed = new URL(raw);
        }
        catch {
            throw new Error(`${itemLabel} must be a valid URL`);
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
            throw new Error(`${itemLabel} must use HTTP or HTTPS without credentials`);
        }
        return raw;
    });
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
function remoteHttpUrl(value, label) {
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
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new Error(`${label} must use HTTP or HTTPS without credentials`);
    }
    return raw;
}
function parseEstimatedCredits(value, label) {
    if (value === undefined || value === null)
        return null;
    if (!Number.isInteger(value) || Number(value) < 0) {
        throw new Error(`${label} must be a non-negative integer or null`);
    }
    return Number(value);
}
function parseDetail(value, label) {
    const record = asRecord(value, label);
    if (!Array.isArray(record.deliverables)) {
        throw new Error(`${label}.deliverables must be an array`);
    }
    const deliverables = record.deliverables.map((item, index) => requiredString(item, `${label}.deliverables[${index}]`));
    return {
        overview: requiredString(record.overview, `${label}.overview`),
        deliverables,
        buttonLabel: requiredString(record.buttonLabel, `${label}.buttonLabel`),
        recommendedUsage: optionalString(record.recommendedUsage, `${label}.recommendedUsage`),
        badgeLabel: optionalString(record.badgeLabel, `${label}.badgeLabel`),
    };
}
/** 各能力种类在接口里的 ID 字段名；缓存统一归一成 id。 */
const CAPABILITY_ID_KEY = {
    skill: 'skillId',
    expert: 'expertId',
    expert_team: 'expertTeamId',
    tool: 'toolId',
};
/** 接口既可能下发单个 capability，也可能下发 capabilities 数组，这里统一成数组。 */
function parseScenarioCapabilities(value, label) {
    if (value === undefined || value === null)
        return [];
    const entries = Array.isArray(value) ? value : [value];
    return entries.map((item, index) => {
        const itemLabel = `${label}[${index}]`;
        const record = asRecord(item, itemLabel);
        const kind = requiredString(record.kind, `${itemLabel}.kind`);
        if (kind !== 'skill' && kind !== 'expert' && kind !== 'expert_team' && kind !== 'tool') {
            throw new Error(`${itemLabel}.kind is unsupported`);
        }
        const source = record.source ?? record.skillSource ?? null;
        if (source !== null && source !== 'BUILTIN' && source !== 'SKILLHUB') {
            throw new Error(`${itemLabel}.source is unsupported`);
        }
        // 只有 Skill 区分内置与市场来源，专家/专家团/工具带 source 说明数据有误。
        if (kind !== 'skill' && source !== null)
            throw new Error(`${itemLabel}.source is invalid`);
        return {
            kind,
            // 内置绑定以 slug 为身份；市场、专家及专家团仍必须提供 ID。
            id: kind === 'skill' && source === 'BUILTIN' && optionalString(record.slug, `${itemLabel}.slug`)
                ? optionalString(record.id, `${itemLabel}.id`) || ''
                : requiredString(record.id ?? record[CAPABILITY_ID_KEY[kind]], `${itemLabel}.id`),
            name: optionalString(record.name, `${itemLabel}.name`) || '',
            source,
            ...(record.slug !== undefined && {
                slug: kind === 'skill' ? optionalString(record.slug, `${itemLabel}.slug`) || null : null,
            }),
        };
    });
}
function parseScenarioExecutionFlow(value, label) {
    // 兼容升级前的本地缓存；新接口返回时仍严格校验数组中的每一步。
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        throw new Error(`${label} must be an array`);
    return value.map((item, index) => requiredString(item, `${label}[${index}]`));
}
/** 空列表允许 categories=[] 且 defaultCategoryId=null；非空时必须指向已存在的分类。 */
function parseScenarioDefaultCategoryId(value, categoryIds) {
    const defaultCategoryId = value === null ? null : requiredString(value, 'data.defaultCategoryId');
    if (categoryIds.size > 0 && (!defaultCategoryId || !categoryIds.has(defaultCategoryId))) {
        throw new Error('data.defaultCategoryId must reference an existing category');
    }
    if (categoryIds.size === 0 && defaultCategoryId !== null) {
        throw new Error('data.defaultCategoryId must be null when categories is empty');
    }
    return defaultCategoryId;
}
function parseExample(value, label, parseAsset = remoteHttpsUrl) {
    const record = asRecord(value, label);
    const previewImages = record.previewImages;
    if (previewImages !== undefined && !Array.isArray(previewImages)) {
        throw new Error(`${label}.previewImages must be an array`);
    }
    const previewTone = optionalString(record.previewTone, `${label}.previewTone`);
    const previewFallbackTone = optionalString(record.previewFallbackTone, `${label}.previewFallbackTone`);
    const previewFileRecord = record.previewFile === undefined || record.previewFile === null
        ? undefined
        : asRecord(record.previewFile, `${label}.previewFile`);
    const previewFileUrl = previewFileRecord
        ? parseAsset(previewFileRecord.url, `${label}.previewFile.url`)
        : undefined;
    if (previewFileRecord && !previewFileUrl) {
        throw new Error(`${label}.previewFile.url must be present`);
    }
    const cronExpr = optionalString(record.cronExpr, `${label}.cronExpr`);
    if (cronExpr !== undefined && !cronExpr.trim()) {
        throw new Error(`${label}.cronExpr must be non-empty when present`);
    }
    return {
        id: requiredString(record.id, `${label}.id`),
        exampleRevision: optionalPositiveInteger(record.exampleRevision, `${label}.exampleRevision`),
        assetFingerprint: optionalSha256String(record.assetFingerprint, `${label}.assetFingerprint`),
        name: requiredString(record.name, `${label}.name`),
        desc: requiredString(record.desc, `${label}.desc`),
        prompt: requiredString(record.prompt, `${label}.prompt`),
        estimatedCredits: parseEstimatedCredits(record.estimatedCredits, `${label}.estimatedCredits`),
        externalUrls: parseScenarioExternalUrls(record.externalUrls, `${label}.externalUrls`),
        cases: parseScenarioCases(record.cases, `${label}.cases`),
        capabilities: parseScenarioCapabilities(record.capabilities ?? record.capability, `${label}.capabilities`),
        executionFlow: parseScenarioExecutionFlow(record.executionFlow, `${label}.executionFlow`),
        coverImage: parseAsset(record.coverImage, `${label}.coverImage`),
        previewFile: previewFileRecord
            ? {
                label: requiredString(previewFileRecord.label, `${label}.previewFile.label`),
                url: previewFileUrl,
                type: requiredString(previewFileRecord.type, `${label}.previewFile.type`),
            }
            : undefined,
        previewImages: Array.isArray(previewImages)
            ? previewImages.map((item, index) => parseAsset(item, `${label}.previewImages[${index}]`))
            : undefined,
        previewTone,
        previewFallbackTone,
        previewUrl: parseAsset(record.previewUrl, `${label}.previewUrl`),
        cronExpr,
        detail: parseDetail(record.detail, `${label}.detail`),
    };
}
function parsePayload(value, parseAsset = remoteHttpsUrl) {
    const record = asRecord(value, 'data');
    const schemaVersion = requiredString(record.schemaVersion, 'data.schemaVersion');
    if (schemaVersion !== exports.SCENARIO_EXAMPLES_SCHEMA_VERSION) {
        throw new Error(`unsupported scenario examples schemaVersion: ${schemaVersion}`);
    }
    if (!Array.isArray(record.categories))
        throw new Error('data.categories must be an array');
    const categoryIds = new Set();
    const exampleIds = new Set();
    const categories = record.categories.map((item, categoryIndex) => {
        const category = asRecord(item, `data.categories[${categoryIndex}]`);
        const id = requiredString(category.id, `data.categories[${categoryIndex}].id`);
        if (categoryIds.has(id))
            throw new Error(`duplicate category id: ${id}`);
        categoryIds.add(id);
        if (!Array.isArray(category.examples)) {
            throw new Error(`data.categories[${categoryIndex}].examples must be an array`);
        }
        const examples = category.examples.map((example, exampleIndex) => {
            const parsed = parseExample(example, `data.categories[${categoryIndex}].examples[${exampleIndex}]`, parseAsset);
            if (exampleIds.has(parsed.id))
                throw new Error(`duplicate example id: ${parsed.id}`);
            exampleIds.add(parsed.id);
            return parsed;
        });
        return {
            id,
            name: requiredString(category.name, `data.categories[${categoryIndex}].name`),
            // Rolling deployments can briefly expose categories created before the backend
            // icon column is available. Keep the content usable and let the renderer's
            // generic icon handle a missing/blank key instead of rejecting the whole snapshot.
            icon: categoryIconString(category.icon, `data.categories[${categoryIndex}].icon`),
            examples,
        };
    });
    return {
        schemaVersion,
        revision: requiredString(record.revision, 'data.revision'),
        defaultCategoryId: parseScenarioDefaultCategoryId(record.defaultCategoryId, categoryIds),
        categories,
    };
}
function parseScenarioExamplesEnvelope(value) {
    const envelope = asRecord(value, 'response');
    if (envelope.code !== 0)
        throw new Error('response.code must equal 0');
    return parsePayload(envelope.data);
}
function getScenarioResourceIdentity(rawUrl) {
    const url = new URL(rawUrl);
    for (const key of Array.from(url.searchParams.keys())) {
        const normalizedKey = key.toLowerCase();
        if (SIGNED_QUERY_PARAMETER_NAMES.has(normalizedKey) ||
            normalizedKey.startsWith('x-amz-') ||
            normalizedKey.startsWith('x-goog-')) {
            url.searchParams.delete(key);
        }
    }
    url.searchParams.sort();
    const query = url.searchParams.toString();
    return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
}
function hashScenarioResourceIdentity(rawUrl) {
    return (0, node_crypto_1.createHash)('sha256').update(getScenarioResourceIdentity(rawUrl)).digest('hex');
}
function mapAssetUrls(payload, mapper) {
    return {
        ...payload,
        categories: payload.categories.map(category => ({
            ...category,
            examples: category.examples.map(example => ({
                ...example,
                coverImage: example.coverImage
                    ? mapper(example.coverImage, 'image', example.id)
                    : undefined,
                previewImages: example.previewImages?.map(url => mapper(url, 'image', example.id)),
                previewFile: example.previewFile
                    ? {
                        ...example.previewFile,
                        url: mapper(example.previewFile.url, 'file', example.id),
                    }
                    : undefined,
                previewUrl: example.previewUrl ? mapper(example.previewUrl, 'html', example.id) : undefined,
            })),
        })),
    };
}
function collectScenarioRemoteAssets(payload) {
    const assets = [];
    mapAssetUrls(payload, (url, kind, exampleId) => {
        assets.push({ exampleId, kind, url });
        return url;
    });
    return assets;
}
function createScenarioLogicalFingerprint(payload) {
    const normalized = mapAssetUrls(payload, url => getScenarioResourceIdentity(url));
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(normalized)).digest('hex');
}
function replaceScenarioRemoteAssets(payload, resolveFileName) {
    return mapAssetUrls(payload, url => `${exports.SCENARIO_ASSET_REF_PREFIX}${resolveFileName(url)}`);
}
function validateAssetRef(value, label) {
    if (!value.startsWith(exports.SCENARIO_ASSET_REF_PREFIX)) {
        throw new Error(`${label} must be a local asset reference`);
    }
    const fileName = value.slice(exports.SCENARIO_ASSET_REF_PREFIX.length);
    if (!SHA256_FILE_PATTERN.test(fileName))
        throw new Error(`${label} has an invalid asset name`);
    return value;
}
function parseCachedPayload(value) {
    const record = asRecord(value, 'manifest.payload');
    return parsePayload(record, (assetValue, label) => {
        const raw = optionalString(assetValue, label);
        return raw === undefined ? undefined : validateAssetRef(raw, label);
    });
}
function parseScenarioExamplesManifest(value) {
    const record = asRecord(value, 'manifest');
    if (record.version !== exports.SCENARIO_EXAMPLES_MANIFEST_VERSION) {
        throw new Error('unsupported scenario examples manifest version');
    }
    if (!Number.isFinite(record.updatedAt) || Number(record.updatedAt) < 0) {
        throw new Error('manifest.updatedAt must be a non-negative finite number');
    }
    const assetsRecord = asRecord(record.assets, 'manifest.assets');
    const assets = {};
    for (const [fileName, assetValue] of Object.entries(assetsRecord)) {
        if (!SHA256_FILE_PATTERN.test(fileName))
            throw new Error('invalid manifest asset file name');
        const asset = asRecord(assetValue, `manifest.assets.${fileName}`);
        if (requiredString(asset.fileName, `manifest.assets.${fileName}.fileName`) !== fileName) {
            throw new Error('manifest asset fileName mismatch');
        }
        const sha256 = requiredString(asset.sha256, `manifest.assets.${fileName}.sha256`);
        if (!SHA256_PATTERN.test(sha256) || !fileName.startsWith(`${sha256}.`)) {
            throw new Error('manifest asset digest mismatch');
        }
        if (!Number.isFinite(asset.size) || Number(asset.size) < 0) {
            throw new Error('manifest asset size must be non-negative');
        }
        const mediaType = requiredString(asset.mediaType, `manifest.assets.${fileName}.mediaType`);
        const extension = fileName.slice(fileName.lastIndexOf('.') + 1);
        if (MEDIA_TYPE_BY_EXTENSION[extension] !== mediaType) {
            throw new Error('manifest asset mediaType mismatch');
        }
        const sourceIdentityHash = requiredString(asset.sourceIdentityHash, `manifest.assets.${fileName}.sourceIdentityHash`);
        if (!SHA256_PATTERN.test(sourceIdentityHash)) {
            throw new Error('manifest asset source identity hash is invalid');
        }
        assets[fileName] = {
            fileName,
            sha256,
            mediaType,
            size: Number(asset.size),
            sourceIdentityHash,
        };
    }
    const payload = parseCachedPayload(record.payload);
    const referencedAssets = new Set();
    for (const asset of collectScenarioRemoteAssets(payload)) {
        const fileName = asset.url.slice(exports.SCENARIO_ASSET_REF_PREFIX.length);
        if (!assets[fileName])
            throw new Error(`manifest payload references missing asset: ${fileName}`);
        referencedAssets.add(fileName);
    }
    if (Object.keys(assets).some(fileName => !referencedAssets.has(fileName))) {
        throw new Error('manifest contains an unreferenced asset');
    }
    const schemaVersion = requiredString(record.schemaVersion, 'manifest.schemaVersion');
    const revision = requiredString(record.revision, 'manifest.revision');
    if (schemaVersion !== payload.schemaVersion || revision !== payload.revision) {
        throw new Error('manifest metadata does not match its payload');
    }
    const fingerprint = requiredString(record.fingerprint, 'manifest.fingerprint');
    if (!SHA256_PATTERN.test(fingerprint))
        throw new Error('manifest fingerprint is invalid');
    return {
        version: 1,
        updatedAt: Number(record.updatedAt),
        schemaVersion,
        revision,
        fingerprint,
        payload,
        assets,
    };
}
function scenarioManifestToSnapshot(manifest) {
    const payload = mapAssetUrls(manifest.payload, ref => {
        const fileName = validateAssetRef(ref, 'snapshot asset').slice(exports.SCENARIO_ASSET_REF_PREFIX.length);
        return `${exports.SCENARIO_CACHE_PROTOCOL}://asset/${fileName}`;
    });
    return {
        ...payload,
        updatedAt: manifest.updatedAt,
        fingerprint: manifest.fingerprint,
    };
}
function listManifestAssetFileNames(manifest) {
    return new Set(Object.keys(manifest.assets));
}
//# sourceMappingURL=scenario-example-schema.js.map