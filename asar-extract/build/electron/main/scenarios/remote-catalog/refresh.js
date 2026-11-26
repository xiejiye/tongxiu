"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncScenarioExamples = syncScenarioExamples;
/** 场景后台同步主流程：读取 summary、增量拉取变化案例、缓存资源并原子发布。 */
const node_util_1 = require("node:util");
const scenario_example_schema_1 = require("../scenario-example-schema");
const incremental_schema_1 = require("./incremental-schema");
const merge_incremental_1 = require("./merge-incremental");
const partial_fallback_1 = require("./partial-fallback");
const DEFAULT_API_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const DEFAULT_HTML_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_FILE_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_BATCH_MAX_BYTES = 150 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_CONCURRENCY = 4;
function scenarioApiUrl(baseUrl) {
    if (!baseUrl?.trim())
        return null;
    let parsed;
    try {
        parsed = new URL(baseUrl.trim());
    }
    catch {
        return null;
    }
    if (parsed.protocol !== 'https:' ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash) {
        return null;
    }
    const basePath = parsed.pathname.replace(/\/+$/, '');
    const apiBasePath = basePath.endsWith('/api') ? basePath : `${basePath}/api`;
    parsed.pathname = `${apiBasePath}/client/v1/home/examples`;
    return parsed;
}
function assertAllowedAssetUrl(rawUrl) {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw new Error('scenario asset URL is not allowed');
    }
    return parsed;
}
async function readBoundedResponse(response, maxBytes, onChunk) {
    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        throw new Error('response exceeds size limit');
    }
    if (!response.body) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > maxBytes)
            throw new Error('response exceeds size limit');
        onChunk?.(bytes.byteLength);
        return bytes;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            total += value.byteLength;
            if (total > maxBytes)
                throw new Error('response exceeds size limit');
            onChunk?.(value.byteLength);
            chunks.push(value);
        }
    }
    catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return result;
}
function startsWith(bytes, signature) {
    return signature.every((byte, index) => bytes[index] === byte);
}
function detectAsset(bytes, kind) {
    if (kind === 'html') {
        const sample = new node_util_1.TextDecoder('utf-8', { fatal: true })
            .decode(bytes)
            .slice(0, 4096)
            .replace(/^\uFEFF/, '')
            .trimStart()
            .toLowerCase();
        if (!sample.startsWith('<!doctype html') && !sample.startsWith('<html')) {
            throw new Error('scenario HTML content is invalid');
        }
        return { extension: 'html', mediaType: 'text/html' };
    }
    if (kind === 'file') {
        if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
            throw new Error('scenario file content is invalid');
        }
        return {
            extension: 'xlsx',
            mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    }
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return { extension: 'png', mediaType: 'image/png' };
    }
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
        return { extension: 'jpg', mediaType: 'image/jpeg' };
    }
    const ascii6 = new node_util_1.TextDecoder().decode(bytes.slice(0, 6));
    if (ascii6 === 'GIF87a' || ascii6 === 'GIF89a') {
        return { extension: 'gif', mediaType: 'image/gif' };
    }
    const ascii12 = new node_util_1.TextDecoder().decode(bytes.slice(0, 12));
    if (ascii12.startsWith('RIFF') && ascii12.slice(8, 12) === 'WEBP') {
        return { extension: 'webp', mediaType: 'image/webp' };
    }
    throw new Error('scenario image content is invalid');
}
function validateDeclaredMediaType(response, detected) {
    const raw = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!raw || raw === 'application/octet-stream')
        return;
    if (raw !== detected.mediaType && !(detected.mediaType === 'image/jpeg' && raw === 'image/jpg')) {
        throw new Error('scenario asset Content-Type does not match its content');
    }
}
async function runWithConcurrency(values, concurrency, worker) {
    let index = 0;
    const runners = Array.from({ length: Math.min(Math.max(1, concurrency), values.length) }, async () => {
        while (index < values.length) {
            const value = values[index++];
            await worker(value);
        }
    });
    await Promise.all(runners);
}
async function downloadScenarioAssets(payload, context) {
    const uniqueAssets = new Map();
    for (const asset of (0, scenario_example_schema_1.collectScenarioRemoteAssets)(payload)) {
        const identity = (0, scenario_example_schema_1.getScenarioResourceIdentity)(asset.url);
        if (!uniqueAssets.has(identity))
            uniqueAssets.set(identity, asset);
    }
    const recordByIdentity = new Map();
    const assetErrors = new Map();
    let batchBytes = 0;
    const batchMaxBytes = context.options.batchMaxBytes ?? DEFAULT_BATCH_MAX_BYTES;
    await runWithConcurrency(Array.from(uniqueAssets.entries()), context.options.concurrency ?? DEFAULT_CONCURRENCY, async ([identity, asset]) => {
        try {
            assertAllowedAssetUrl(asset.url);
            const response = await context.fetchImpl(asset.url, {
                method: 'GET',
                signal: AbortSignal.timeout(context.timeoutMs),
            });
            if (!response.ok)
                throw new Error(`scenario ${asset.kind} download returned ${response.status}`);
            const finalUrl = response.url || asset.url;
            assertAllowedAssetUrl(finalUrl);
            const maxBytes = asset.kind === 'html'
                ? (context.options.htmlMaxBytes ?? DEFAULT_HTML_MAX_BYTES)
                : asset.kind === 'file'
                    ? (context.options.fileMaxBytes ?? DEFAULT_FILE_MAX_BYTES)
                    : (context.options.imageMaxBytes ?? DEFAULT_IMAGE_MAX_BYTES);
            const bytes = await readBoundedResponse(response, maxBytes, size => {
                batchBytes += size;
                if (batchBytes > batchMaxBytes)
                    throw new Error('scenario asset batch exceeds size limit');
            });
            const detected = detectAsset(bytes, asset.kind);
            validateDeclaredMediaType(response, detected);
            const staged = await context.options.store.stageAsset({
                stagingDirectory: context.stagingDirectory,
                bytes,
                extension: detected.extension,
                mediaType: detected.mediaType,
                sourceIdentityHash: (0, scenario_example_schema_1.hashScenarioResourceIdentity)(asset.url),
            });
            recordByIdentity.set(identity, staged.record);
        }
        catch (error) {
            assetErrors.set(identity, error instanceof Error ? error.message : String(error));
        }
    });
    return { recordByIdentity, assetErrors };
}
function exampleAssetsUrl(summaryUrl, exampleId) {
    const url = new URL(summaryUrl);
    url.search = '';
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/${encodeURIComponent(exampleId)}/assets`;
    return url;
}
function looksLikeSummaryResponse(value) {
    if (!value || typeof value !== 'object')
        return false;
    const data = value.data;
    if (!data || typeof data !== 'object')
        return false;
    const categories = data.categories;
    if (!Array.isArray(categories))
        return false;
    return categories.some(category => {
        if (!category || typeof category !== 'object')
            return false;
        const examples = category.examples;
        return (Array.isArray(examples) &&
            examples.some(example => !!example &&
                typeof example === 'object' &&
                ('exampleRevision' in example || 'previewKind' in example)));
    });
}
async function fetchJsonResponse(url, headers, context, label) {
    const response = await context.fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(context.timeoutMs),
        headers,
    });
    if (response.status !== 200)
        throw new Error(`${label} returned ${response.status}`);
    if (response.url && new URL(response.url).origin !== url.origin) {
        throw new Error(`${label} redirected to an untrusted origin`);
    }
    const bytes = await readBoundedResponse(response, context.options.apiMaxBytes ?? DEFAULT_API_MAX_BYTES);
    try {
        return JSON.parse(new node_util_1.TextDecoder().decode(bytes));
    }
    catch {
        throw new Error(`${label} returned invalid JSON`);
    }
}
async function syncLegacyScenarioExamples(payload, context) {
    const fingerprint = (0, scenario_example_schema_1.createScenarioLogicalFingerprint)(payload);
    const current = context.options.store.getCurrentManifest();
    if (current?.revision === payload.revision &&
        current.fingerprint === fingerprint &&
        (await context.options.store.hasAllAssets(current))) {
        await context.options.store.discardStaging(context.stagingDirectory);
        return { status: 'unchanged' };
    }
    const { recordByIdentity, assetErrors } = await downloadScenarioAssets(payload, context);
    const partial = (0, partial_fallback_1.buildPartialScenarioExamplesPayload)({
        remotePayload: payload,
        recordByIdentity,
        fallbackManifest: current,
    });
    const publishedExampleCount = partial.freshExampleCount + partial.fallbackExampleCount;
    if (publishedExampleCount === 0) {
        throw new Error(assetErrors.values().next().value ?? 'no complete scenario example available');
    }
    const isPartial = partial.incompleteExampleIds.length > 0;
    const publishedFingerprint = isPartial
        ? (0, partial_fallback_1.createPartialScenarioFingerprint)(fingerprint, partial.incompleteExampleIds)
        : fingerprint;
    const manifest = context.options.store.createManifest({
        revision: payload.revision,
        fingerprint: publishedFingerprint,
        payload: partial.payload,
        assets: partial.assets,
    });
    if (current?.revision === manifest.revision &&
        current.fingerprint === manifest.fingerprint &&
        (await context.options.store.hasAllAssets(current))) {
        await context.options.store.discardStaging(context.stagingDirectory);
    }
    else {
        await context.options.store.publish(manifest, context.stagingDirectory);
    }
    return isPartial
        ? {
            status: 'partial',
            failedAssetCount: assetErrors.size,
            freshExampleCount: partial.freshExampleCount,
            fallbackExampleCount: partial.fallbackExampleCount,
            omittedExampleCount: partial.omittedExampleCount,
        }
        : { status: 'updated' };
}
async function syncIncrementalScenarioExamples(summary, summaryUrl, apiHeaders, context) {
    const fingerprint = (0, incremental_schema_1.createScenarioSummaryLogicalFingerprint)(summary);
    const current = context.options.store.getCurrentManifest();
    const currentAssetsValid = current ? await context.options.store.hasAllAssets(current) : false;
    if (currentAssetsValid &&
        current?.revision === summary.revision &&
        current.fingerprint === fingerprint) {
        await context.options.store.discardStaging(context.stagingDirectory);
        return { status: 'unchanged' };
    }
    const fallbackManifest = currentAssetsValid ? current : null;
    const currentExamples = (0, merge_incremental_1.examplesById)(fallbackManifest?.payload);
    const summaryExamples = summary.categories.flatMap(category => category.examples);
    const resolvedExamples = new Map();
    const reusedExampleIds = new Set();
    const changedExamples = [];
    for (const summaryExample of summaryExamples) {
        const cached = currentExamples.get(summaryExample.id);
        if (cached?.assetFingerprint === summaryExample.assetFingerprint) {
            resolvedExamples.set(summaryExample.id, (0, merge_incremental_1.mergeSummaryWithCachedAssets)(summaryExample, cached));
            reusedExampleIds.add(summaryExample.id);
        }
        else {
            changedExamples.push(summaryExample);
        }
    }
    const remoteExamples = new Map();
    const exampleErrors = new Map();
    await runWithConcurrency(changedExamples, context.options.concurrency ?? DEFAULT_CONCURRENCY, async (summaryExample) => {
        try {
            const json = await fetchJsonResponse(exampleAssetsUrl(summaryUrl, summaryExample.id), apiHeaders, context, 'scenario assets API');
            remoteExamples.set(summaryExample.id, (0, merge_incremental_1.mergeSummaryWithRemoteAssets)(summaryExample, (0, incremental_schema_1.parseScenarioExampleAssetsEnvelope)(json)));
        }
        catch (error) {
            exampleErrors.set(summaryExample.id, error instanceof Error ? error.message : String(error));
        }
    });
    const remotePayload = (0, merge_incremental_1.payloadForRemoteExamples)(summary, remoteExamples);
    const { recordByIdentity, assetErrors } = await downloadScenarioAssets(remotePayload, context);
    let freshPayload = null;
    let freshAssets = {};
    if (remoteExamples.size > 0) {
        const fresh = (0, partial_fallback_1.buildPartialScenarioExamplesPayload)({
            remotePayload,
            recordByIdentity,
            fallbackManifest: null,
        });
        freshPayload = fresh.payload;
        freshAssets = fresh.assets;
    }
    const downloadedExamples = (0, merge_incremental_1.examplesById)(freshPayload ?? undefined);
    const downloadedExampleIds = new Set(downloadedExamples.keys());
    for (const [id, example] of downloadedExamples)
        resolvedExamples.set(id, example);
    const assembled = (0, merge_incremental_1.assembleIncrementalScenarioPayload)({
        summary,
        resolvedExamples,
        resolvedAssetRecords: freshAssets,
        fallbackManifest,
        reusedExampleIds,
        downloadedExampleIds,
    });
    const publishedExampleCount = assembled.reusedExampleCount + assembled.freshExampleCount + assembled.fallbackExampleCount;
    if (publishedExampleCount === 0) {
        throw new Error(exampleErrors.values().next().value ??
            assetErrors.values().next().value ??
            'no complete scenario example available');
    }
    const isPartial = assembled.incompleteExampleIds.length > 0;
    const publishedFingerprint = isPartial
        ? (0, partial_fallback_1.createPartialScenarioFingerprint)(fingerprint, assembled.incompleteExampleIds)
        : fingerprint;
    const manifest = context.options.store.createManifest({
        revision: summary.revision,
        fingerprint: publishedFingerprint,
        payload: assembled.payload,
        assets: assembled.assets,
    });
    if (currentAssetsValid &&
        current?.revision === manifest.revision &&
        current.fingerprint === manifest.fingerprint) {
        await context.options.store.discardStaging(context.stagingDirectory);
    }
    else {
        await context.options.store.publish(manifest, context.stagingDirectory);
    }
    return isPartial
        ? {
            status: 'partial',
            failedAssetCount: exampleErrors.size + assetErrors.size,
            freshExampleCount: assembled.freshExampleCount + assembled.reusedExampleCount,
            fallbackExampleCount: assembled.fallbackExampleCount,
            omittedExampleCount: assembled.omittedExampleCount,
        }
        : { status: 'updated' };
}
async function syncScenarioExamples(options) {
    const apiUrl = scenarioApiUrl(options.baseUrl);
    if (!apiUrl)
        return { status: 'skipped', reason: 'TEAM_SERVICE_URL is missing or invalid' };
    const fetchImpl = options.fetchImpl ?? fetch;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const apiHeaders = new Headers({ Accept: 'application/json' });
    const accessToken = options.accessToken?.trim();
    if (accessToken)
        apiHeaders.set('Authorization', `Bearer ${accessToken}`);
    const stagingDirectory = await options.store.createStagingDirectory();
    const context = { options, fetchImpl, timeoutMs, stagingDirectory };
    try {
        const summaryUrl = new URL(apiUrl);
        summaryUrl.searchParams.set('assetMode', 'summary');
        const json = await fetchJsonResponse(summaryUrl, apiHeaders, context, 'scenario API');
        let summary;
        try {
            summary = (0, incremental_schema_1.parseScenarioExamplesSummaryEnvelope)(json);
        }
        catch {
            let legacyPayload;
            if (looksLikeSummaryResponse(json)) {
                const fullJson = await fetchJsonResponse(apiUrl, apiHeaders, context, 'scenario full API');
                legacyPayload = (0, scenario_example_schema_1.parseScenarioExamplesEnvelope)(fullJson);
            }
            else {
                legacyPayload = (0, scenario_example_schema_1.parseScenarioExamplesEnvelope)(json);
            }
            return await syncLegacyScenarioExamples(legacyPayload, context);
        }
        return await syncIncrementalScenarioExamples(summary, summaryUrl, apiHeaders, context);
    }
    catch (error) {
        await options.store.discardStaging(stagingDirectory);
        return {
            status: 'failed',
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
//# sourceMappingURL=refresh.js.map