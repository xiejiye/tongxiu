"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildPartialScenarioExamplesPayload = buildPartialScenarioExamplesPayload;
exports.createPartialScenarioFingerprint = createPartialScenarioFingerprint;
/** 部分同步恢复策略：资源失败时复用可信旧案例，并统计省略与回退结果。 */
const node_crypto_1 = require("node:crypto");
const scenario_example_schema_1 = require("../scenario-example-schema");
function examplesById(payload) {
    return new Map(payload?.categories.flatMap(category => category.examples.map(example => [example.id, example])) ?? []);
}
function buildPartialScenarioExamplesPayload(params) {
    const requiredIdentitiesByExampleId = new Map();
    for (const asset of (0, scenario_example_schema_1.collectScenarioRemoteAssets)(params.remotePayload)) {
        const identities = requiredIdentitiesByExampleId.get(asset.exampleId) ?? new Set();
        identities.add((0, scenario_example_schema_1.getScenarioResourceIdentity)(asset.url));
        requiredIdentitiesByExampleId.set(asset.exampleId, identities);
    }
    const completeExampleIds = new Set(params.remotePayload.categories.flatMap(category => category.examples
        .filter(example => Array.from(requiredIdentitiesByExampleId.get(example.id) ?? []).every(identity => params.recordByIdentity.has(identity)))
        .map(example => example.id)));
    const freshRemotePayload = {
        ...params.remotePayload,
        categories: params.remotePayload.categories.map(category => ({
            ...category,
            examples: category.examples.filter(example => completeExampleIds.has(example.id)),
        })),
    };
    const freshCachedPayload = (0, scenario_example_schema_1.replaceScenarioRemoteAssets)(freshRemotePayload, url => {
        const record = params.recordByIdentity.get((0, scenario_example_schema_1.getScenarioResourceIdentity)(url));
        if (!record)
            throw new Error('scenario asset was not staged');
        return record.fileName;
    });
    const freshExamples = examplesById(freshCachedPayload);
    const fallbackExamples = examplesById(params.fallbackManifest?.payload);
    const incompleteExampleIds = [];
    let freshExampleCount = 0;
    let fallbackExampleCount = 0;
    let omittedExampleCount = 0;
    const categories = params.remotePayload.categories
        .map(category => ({
        ...category,
        examples: category.examples.flatMap(example => {
            const fresh = freshExamples.get(example.id);
            if (fresh) {
                freshExampleCount += 1;
                return [fresh];
            }
            incompleteExampleIds.push(example.id);
            const fallback = fallbackExamples.get(example.id);
            if (fallback) {
                fallbackExampleCount += 1;
                return [fallback];
            }
            omittedExampleCount += 1;
            return [];
        }),
    }))
        .filter(category => category.examples.length > 0);
    const defaultCategoryId = categories.some(category => category.id === params.remotePayload.defaultCategoryId)
        ? params.remotePayload.defaultCategoryId
        : (categories[0]?.id ?? params.remotePayload.defaultCategoryId);
    const payload = {
        ...params.remotePayload,
        defaultCategoryId,
        categories,
    };
    const availableAssets = new Map();
    for (const record of params.recordByIdentity.values()) {
        availableAssets.set(record.fileName, record);
    }
    for (const record of Object.values(params.fallbackManifest?.assets ?? {})) {
        availableAssets.set(record.fileName, record);
    }
    const assets = {};
    for (const asset of (0, scenario_example_schema_1.collectScenarioRemoteAssets)(payload)) {
        if (!asset.url.startsWith(scenario_example_schema_1.SCENARIO_ASSET_REF_PREFIX)) {
            throw new Error('partial scenario payload contains a remote asset');
        }
        const fileName = asset.url.slice(scenario_example_schema_1.SCENARIO_ASSET_REF_PREFIX.length);
        const record = availableAssets.get(fileName);
        if (!record)
            throw new Error(`partial scenario payload is missing asset: ${fileName}`);
        assets[fileName] = record;
    }
    return {
        payload,
        assets,
        freshExampleCount,
        fallbackExampleCount,
        omittedExampleCount,
        incompleteExampleIds,
    };
}
function createPartialScenarioFingerprint(remoteFingerprint, incompleteExampleIds) {
    return (0, node_crypto_1.createHash)('sha256')
        .update(`${remoteFingerprint}:partial:${[...incompleteExampleIds].sort().join(',')}`)
        .digest('hex');
}
//# sourceMappingURL=partial-fallback.js.map