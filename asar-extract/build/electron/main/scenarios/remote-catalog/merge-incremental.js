"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.examplesById = examplesById;
exports.mergeSummaryWithCachedAssets = mergeSummaryWithCachedAssets;
exports.mergeSummaryWithRemoteAssets = mergeSummaryWithRemoteAssets;
exports.payloadForRemoteExamples = payloadForRemoteExamples;
exports.assembleIncrementalScenarioPayload = assembleIncrementalScenarioPayload;
const scenario_example_schema_1 = require("../scenario-example-schema");
function examplesById(payload) {
    return new Map(payload?.categories.flatMap(category => category.examples.map(example => [example.id, example])) ?? []);
}
function mergeSummaryWithCachedAssets(summary, cached) {
    return {
        id: summary.id,
        exampleRevision: summary.exampleRevision,
        assetFingerprint: summary.assetFingerprint,
        name: summary.name,
        desc: summary.desc,
        prompt: summary.prompt,
        estimatedCredits: summary.estimatedCredits,
        externalUrls: summary.externalUrls,
        cases: summary.cases,
        // 只复用旧预览资源；能力绑定和执行步骤必须始终采用最新列表语义。
        capabilities: summary.capabilities,
        executionFlow: summary.executionFlow,
        coverImage: cached.coverImage,
        previewFile: cached.previewFile && summary.previewFile
            ? {
                ...cached.previewFile,
                label: summary.previewFile.label,
                type: summary.previewFile.type,
            }
            : cached.previewFile,
        previewImages: cached.previewImages,
        previewTone: summary.previewTone,
        previewFallbackTone: summary.previewFallbackTone,
        previewUrl: cached.previewUrl,
        cronExpr: summary.cronExpr,
        detail: summary.detail,
    };
}
function mergeSummaryWithRemoteAssets(summary, assets) {
    if (assets.id !== summary.id ||
        assets.exampleRevision !== summary.exampleRevision ||
        assets.assetFingerprint !== summary.assetFingerprint ||
        assets.previewKind !== summary.previewKind) {
        throw new Error(`scenario asset response changed during sync: ${summary.id}`);
    }
    if (summary.previewKind === 'image' && !assets.coverImage) {
        throw new Error(`scenario image asset is missing: ${summary.id}`);
    }
    if (summary.previewKind === 'image_gallery' && !assets.previewImages?.length) {
        throw new Error(`scenario image gallery assets are missing: ${summary.id}`);
    }
    if (summary.previewKind === 'html' && !assets.previewUrl) {
        throw new Error(`scenario HTML asset is missing: ${summary.id}`);
    }
    if (summary.previewKind === 'file' && !assets.previewFile) {
        throw new Error(`scenario file asset is missing: ${summary.id}`);
    }
    return {
        id: summary.id,
        exampleRevision: summary.exampleRevision,
        assetFingerprint: summary.assetFingerprint,
        name: summary.name,
        desc: summary.desc,
        prompt: summary.prompt,
        estimatedCredits: summary.estimatedCredits,
        externalUrls: summary.externalUrls,
        cases: assets.cases ?? summary.cases,
        capabilities: summary.capabilities,
        executionFlow: summary.executionFlow,
        coverImage: assets.coverImage,
        previewFile: assets.previewFile,
        previewImages: assets.previewImages,
        previewTone: summary.previewTone,
        previewFallbackTone: summary.previewFallbackTone,
        previewUrl: assets.previewUrl,
        cronExpr: summary.cronExpr,
        detail: summary.detail,
    };
}
function payloadForRemoteExamples(summary, examples) {
    return {
        schemaVersion: summary.schemaVersion,
        revision: summary.revision,
        defaultCategoryId: summary.defaultCategoryId,
        categories: summary.categories.map(category => ({
            id: category.id,
            name: category.name,
            icon: category.icon,
            examples: category.examples.flatMap(example => {
                const resolved = examples.get(example.id);
                return resolved ? [resolved] : [];
            }),
        })),
    };
}
function assembleIncrementalScenarioPayload(params) {
    const fallbackExamples = examplesById(params.fallbackManifest?.payload);
    const incompleteExampleIds = [];
    let reusedExampleCount = 0;
    let freshExampleCount = 0;
    let fallbackExampleCount = 0;
    let omittedExampleCount = 0;
    const categories = params.summary.categories
        .map(category => ({
        id: category.id,
        name: category.name,
        icon: category.icon,
        examples: category.examples.flatMap(summaryExample => {
            const resolved = params.resolvedExamples.get(summaryExample.id);
            if (resolved) {
                if (params.reusedExampleIds.has(summaryExample.id))
                    reusedExampleCount += 1;
                if (params.downloadedExampleIds.has(summaryExample.id))
                    freshExampleCount += 1;
                return [resolved];
            }
            incompleteExampleIds.push(summaryExample.id);
            const fallback = fallbackExamples.get(summaryExample.id);
            if (fallback) {
                fallbackExampleCount += 1;
                return [fallback];
            }
            omittedExampleCount += 1;
            return [];
        }),
    }))
        .filter(category => category.examples.length > 0);
    const defaultCategoryId = categories.some(category => category.id === params.summary.defaultCategoryId)
        ? params.summary.defaultCategoryId
        : (categories[0]?.id ?? params.summary.defaultCategoryId);
    const payload = {
        schemaVersion: params.summary.schemaVersion,
        revision: params.summary.revision,
        defaultCategoryId,
        categories,
    };
    const availableAssets = new Map();
    for (const record of Object.values(params.fallbackManifest?.assets ?? {})) {
        availableAssets.set(record.fileName, record);
    }
    for (const record of Object.values(params.resolvedAssetRecords)) {
        availableAssets.set(record.fileName, record);
    }
    const assets = {};
    for (const asset of (0, scenario_example_schema_1.collectScenarioRemoteAssets)(payload)) {
        if (!asset.url.startsWith(scenario_example_schema_1.SCENARIO_ASSET_REF_PREFIX)) {
            throw new Error('incremental scenario payload contains a remote asset');
        }
        const fileName = asset.url.slice(scenario_example_schema_1.SCENARIO_ASSET_REF_PREFIX.length);
        const record = availableAssets.get(fileName);
        if (!record)
            throw new Error(`incremental scenario payload is missing asset: ${fileName}`);
        assets[fileName] = record;
    }
    return {
        payload,
        assets,
        incompleteExampleIds,
        reusedExampleCount,
        freshExampleCount,
        fallbackExampleCount,
        omittedExampleCount,
    };
}
//# sourceMappingURL=merge-incremental.js.map