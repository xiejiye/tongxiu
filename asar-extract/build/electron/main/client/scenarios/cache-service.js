"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientScenarioCache = createClientScenarioCache;
/** 场景缓存 Host 适配：隔离环境缓存，组合同步、资源读取和按需产物下载。 */
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const scenario_cache_store_1 = require("../../scenarios/cache/scenario-cache-store");
const download_artifact_1 = require("../../scenarios/download-artifact");
const refresh_1 = require("../../scenarios/remote-catalog/refresh");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
/** Native-owned, profile-local cache. No renderer path or remote URL enters this adapter. */
function createClientScenarioCache(userData, options = {}) {
    const cacheParent = node_path_1.default.join(userData, 'scenario-examples');
    const configuredBaseUrl = options.config?.().baseUrl?.trim() || '';
    // 开发环境会在 test / production 间切换。远端来源必须进入缓存身份，避免启动后先展示
    // 上一个环境的分类和案例；目录只使用哈希，不把 URL 写入本地路径。
    const cacheNamespace = configuredBaseUrl
        ? (0, node_crypto_1.createHash)('sha256').update(configuredBaseUrl.replace(/\/+$/, '')).digest('hex').slice(0, 16)
        : '';
    const root = cacheNamespace ? node_path_1.default.join(cacheParent, cacheNamespace) : cacheParent;
    const store = new scenario_cache_store_1.ScenarioExamplesStore({ rootPath: root });
    let initialized;
    let refreshing;
    let retired = false;
    const lifetime = new AbortController();
    async function initialize() {
        if (!node_path_1.default.isAbsolute(userData) || (await promises_1.default.realpath(userData)) !== userData)
            throw new Error('场景缓存配置目录无效');
        const parent = await promises_1.default.lstat(userData);
        if (!parent.isDirectory() || parent.isSymbolicLink())
            throw new Error('场景缓存配置目录无效');
        for (const directory of cacheNamespace ? [cacheParent, root] : [root]) {
            try {
                await promises_1.default.mkdir(directory, { mode: 0o700 });
            }
            catch (error) {
                if (error.code !== 'EEXIST')
                    throw error;
            }
            const stat = await promises_1.default.lstat(directory);
            if (!stat.isDirectory() ||
                stat.isSymbolicLink() ||
                (await promises_1.default.realpath(directory)) !== directory)
                throw new Error('场景缓存根目录无效');
        }
        await store.initialize();
    }
    async function ready() {
        if (retired)
            throw new Error('场景缓存已关闭');
        initialized ??= initialize().catch(error => {
            initialized = undefined;
            throw error;
        });
        await initialized;
        if (retired)
            throw new Error('场景缓存已关闭');
    }
    return {
        async refresh() {
            await ready();
            refreshing ??= Promise.resolve()
                .then(() => (0, refresh_1.syncScenarioExamples)({
                ...options.config?.(),
                store,
                fetchImpl: async (input, init) => {
                    if (retired)
                        throw new Error('场景缓存已关闭');
                    return (options.fetch || fetch)(input, {
                        ...init,
                        signal: AbortSignal.any([lifetime.signal, ...(init?.signal ? [init.signal] : [])]),
                    });
                },
            }))
                .then(result => {
                const snapshot = store.getSnapshot();
                if (!retired && snapshot && (result.status === 'updated' || result.status === 'partial'))
                    options.onUpdated?.(snapshot);
                return result;
            })
                .finally(() => {
                refreshing = undefined;
            });
            const result = await refreshing;
            if (retired)
                throw new Error('场景缓存已关闭');
            return {
                result: result.status === 'failed'
                    ? { status: 'failed', error: '场景示例同步失败，请稍后重试。' }
                    : result,
                snapshot: store.getSnapshot(),
            };
        },
        retire() {
            retired = true;
            lifetime.abort();
        },
        async settled() {
            await Promise.allSettled([initialized, refreshing]);
        },
        async snapshot() {
            await ready();
            return store.getSnapshot();
        },
        async downloadArtifact(address) {
            if (typeof address !== 'string' || address.length > 8192)
                throw new Error('Invalid artifact address');
            await ready();
            const value = await (0, download_artifact_1.downloadScenarioArtifact)(address, store.getSnapshot(), {
                fetch: options.fetch,
                signal: lifetime.signal,
            });
            if (retired)
                throw new Error('Scenario cache closed');
            return { bytes: Uint8Array.from(value.bytes).buffer, type: value.type };
        },
        async asset(fileName) {
            if (typeof fileName !== 'string' ||
                !/^[a-f0-9]{64}\.(?:png|jpe?g|webp|gif|html|xlsx)$/.test(fileName))
                throw new Error('场景资源标识无效');
            await ready();
            const record = store.getAllowedAsset(fileName);
            if (!record || record.fileName !== fileName)
                throw new Error('场景资源不在缓存清单内');
            const relativeObjectsPath = node_path_1.default.relative(userData, store.objectsPath);
            if (!relativeObjectsPath || relativeObjectsPath.startsWith(`..${node_path_1.default.sep}`))
                throw new Error('场景资源目录无效');
            const objects = await (0, workspaceFiles_1.resolveWorkspaceEntry)(userData, relativeObjectsPath);
            if (objects.path !== store.objectsPath)
                throw new Error('场景资源目录已变化');
            const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(objects.path, fileName);
            if (entry.path !== node_path_1.default.join(objects.path, fileName) ||
                entry.stat.size !== record.size ||
                record.size > 20 * 1024 * 1024)
                throw new Error('场景资源已变化或超过大小限制');
            const data = await (0, workspaceFiles_1.readClientWorkspaceFile)(objects.path, fileName, 20 * 1024 * 1024);
            if (data.bytes.byteLength !== record.size ||
                (0, node_crypto_1.createHash)('sha256').update(Buffer.from(data.bytes)).digest('hex') !== record.sha256)
                throw new Error('场景资源摘要不匹配');
            return { fileName, mediaType: record.mediaType, bytes: data.bytes };
        },
    };
}
//# sourceMappingURL=cache-service.js.map