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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientDataSourceHost = createClientDataSourceHost;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const dataSourceFileTypes_1 = require("./dataSourceFileTypes");
const externalSourceHost_1 = require("./externalSourceHost");
const cliManager_1 = require("../../data-sources/cliManager");
const dataSourceManager_1 = require("../../data-sources/dataSourceManager");
const dingtalkWorkspace_1 = require("../../data-sources/dingtalkWorkspace");
const wecomWorkspace_1 = require("../../data-sources/wecomWorkspace");
const localFileAccess_1 = require("../../workspace/localFileAccess");
const sourceIdPattern = /^local-directory-[0-9a-f-]{36}$/;
const thirdPartyProviders = new Set(['lark', 'wecom', 'dingtalk']);
const thirdPartyErrorCodes = {
    invalidProvider: 'THIRD_PARTY_INVALID_PROVIDER',
    invalidCredentials: 'THIRD_PARTY_INVALID_CREDENTIALS',
    installFailed: 'THIRD_PARTY_INSTALL_FAILED',
    authFailed: 'THIRD_PARTY_AUTH_FAILED',
    invalidQuery: 'THIRD_PARTY_INVALID_QUERY',
};
function thirdPartyFileId(file) {
    const digest = (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify([file.sourceId, file.remoteId, file.remoteToken, file.relativePath]))
        .digest('hex');
    return `third-party-${digest.slice(0, 32)}`;
}
function thirdPartyProvider(value) {
    if (typeof value !== 'string' || !thirdPartyProviders.has(value))
        throw new Error(thirdPartyErrorCodes.invalidProvider);
    return value;
}
function publicThirdPartyStatus(status) {
    return {
        provider: thirdPartyProvider(status.id),
        state: status.state,
        version: status.version,
        error: null,
        ...(status.pendingKind === 'scope_extension' ? { pendingApproval: true } : {}),
    };
}
function publicSource(source) {
    return {
        id: source.id,
        name: source.name,
        rootPath: source.rootPath,
        status: source.status,
        lastSyncedAt: source.lastSyncedAt,
        partial: source.isTruncated === true,
    };
}
async function mapConcurrent(values, concurrency, map) {
    const results = new Array(values.length);
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
        while (cursor < values.length) {
            const index = cursor++;
            results[index] = await map(values[index]);
        }
    }));
    return results;
}
function relativeFile(value, options = {}) {
    if (typeof value !== 'string' ||
        !value ||
        value.length > 4096 ||
        value.includes('\0') ||
        value.includes('\\') ||
        node_path_1.default.posix.isAbsolute(value) ||
        node_path_1.default.win32.isAbsolute(value) ||
        value.split('/').some(part => !part || part === '.' || part === '..') ||
        !(0, dataSourceFileTypes_1.isFileUsableForContext)('automation', value, { ...options, allowVirtualPath: false }))
        throw new Error('数据源文件路径或类型无效');
    return value;
}
function createClientDataSourceHost(options) {
    const requiredScopes = new Map();
    const referenceCatalog = new Map();
    const dingtalkDirectories = new Map();
    const dingtalkPages = new Map();
    function publishFile(file) {
        const id = thirdPartyFileId(file);
        if (referenceCatalog.size >= 10000)
            referenceCatalog.delete(referenceCatalog.keys().next().value);
        if (!file.isDirectory)
            referenceCatalog.set(id, file);
        return {
            id,
            title: file.fileName || node_path_1.default.posix.basename(file.relativePath),
            path: file.displayPath || file.relativePath,
            kind: file.isDirectory
                ? 'directory'
                : file.remoteKind || node_path_1.default.extname(file.relativePath).slice(1) || 'file',
            size: file.size,
        };
    }
    function revoke(sourceId) {
        for (const [id, file] of referenceCatalog)
            if (file.sourceId === sourceId ||
                file.remoteProvider === sourceId ||
                file.sourceType === `${sourceId}_link`)
                referenceCatalog.delete(id);
    }
    function resolveScheduleReferences(value) {
        if (!Array.isArray(value) || value.length > 20 || value.some(id => typeof id !== 'string'))
            throw new Error('SCHEDULE_SOURCE_INVALID');
        return [...new Set(value)].map(id => {
            const file = referenceCatalog.get(id);
            if (!file)
                throw new Error('SCHEDULE_SOURCE_EXPIRED');
            const title = file.fileName || node_path_1.default.posix.basename(file.relativePath);
            if (file.remoteProvider === 'lark') {
                if (!file.remoteUrl && (!file.remoteToken || !file.remoteKind))
                    throw new Error('SCHEDULE_SOURCE_LARK_INVALID');
                return {
                    type: 'remote_lark_document',
                    provider: 'lark',
                    title,
                    relativePath: file.relativePath,
                    url: file.remoteUrl,
                    token: file.remoteToken,
                    kind: file.remoteKind,
                    selectedAt: new Date().toISOString(),
                };
            }
            if (file.remoteProvider === 'dingtalk' && file.remoteId) {
                return {
                    type: 'remote_dingtalk_document',
                    provider: 'dingtalk',
                    title,
                    relativePath: file.relativePath,
                    remoteId: file.remoteId,
                    containerId: file.remoteContainerId,
                    kind: file.remoteKind === 'drive_file' || file.remoteKind === 'sheet'
                        ? file.remoteKind
                        : 'doc',
                    selectedAt: new Date().toISOString(),
                };
            }
            if (file.remoteProvider === 'wecom' && file.remoteId) {
                return {
                    type: 'remote_wecom_document',
                    provider: 'wecom',
                    title,
                    relativePath: file.relativePath,
                    remoteId: file.remoteId,
                    url: file.remoteUrl,
                    kind: file.remoteKind === 'disk_file' ? 'disk_file' : 'doc',
                    selectedAt: new Date().toISOString(),
                };
            }
            throw new Error('SCHEDULE_SOURCE_UNSUPPORTED');
        });
    }
    let closed = false;
    let writes = Promise.resolve();
    const providerWrites = new Map();
    const wecomQrRequests = new Set();
    let wecomQrGeneration = 0;
    let wecomQrGenerationAbort;
    let wecomQrGenerationRequest;
    let wecomQrOwnerId;
    const larkAuthorizations = new Set();
    async function cancelLarkAuthorization() {
        for (const controller of larkAuthorizations)
            controller.abort();
        await providerWrites.get('lark')?.catch(() => { });
    }
    let rendererAuthorizationReset = Promise.resolve();
    let wecomQrSession;
    let referenceSearches = 0;
    const lifetime = new AbortController();
    const scans = new Map();
    const checkOpen = (check) => {
        if (closed)
            throw new Error('数据源服务已关闭');
        check();
    };
    async function source(value) {
        if (typeof value !== 'string' || !sourceIdPattern.test(value))
            throw new Error('本地数据源标识无效');
        const found = (await (0, dataSourceManager_1.listLocalDirectorySources)()).find(item => item.id === value);
        if (!found)
            throw new Error('当前客户端中不存在该本地数据源');
        return found;
    }
    async function root(source) {
        const current = await (0, localFileAccess_1.resolveWorkspaceEntry)(source.rootPath, '');
        if (current.root !== node_path_1.default.resolve(source.rootPath))
            throw new Error('数据源目录已变化，请重新选择');
        return current;
    }
    function mutate(check, operation) {
        const request = writes
            .catch(() => { })
            .then(() => {
            checkOpen(check);
            return operation();
        });
        writes = request;
        return request;
    }
    function mutateProvider(provider, check, operation) {
        const previous = providerWrites.get(provider) ?? Promise.resolve();
        const request = previous
            .catch(() => { })
            .then(() => {
            checkOpen(check);
            return operation();
        });
        providerWrites.set(provider, request);
        const cleanup = () => {
            if (providerWrites.get(provider) === request)
                providerWrites.delete(provider);
        };
        void request.then(cleanup, cleanup);
        return request;
    }
    async function cancelWecomQrGeneration() {
        const request = wecomQrGenerationRequest;
        wecomQrGenerationAbort?.abort();
        wecomQrGenerationAbort = undefined;
        await request?.catch(() => { });
    }
    async function cancelWecomQrSession(ownerId, invalidateGeneration = true) {
        if (ownerId !== undefined && ownerId !== wecomQrOwnerId)
            return { status: 'cancelled' };
        const session = wecomQrSession;
        if (invalidateGeneration) {
            wecomQrGeneration += 1;
            await cancelWecomQrGeneration();
        }
        if (!session) {
            if (ownerId === undefined || ownerId === wecomQrOwnerId)
                wecomQrOwnerId = undefined;
            return { status: 'cancelled' };
        }
        if (session.authorizationCommitted) {
            await session.pollRequest?.catch(() => { });
            if (wecomQrSession === session)
                wecomQrSession = undefined;
            if (wecomQrOwnerId === session.ownerId)
                wecomQrOwnerId = undefined;
            return (session.terminalResult ?? {
                status: 'failed',
                errorCode: thirdPartyErrorCodes.authFailed,
            });
        }
        session.cancelled = true;
        session.abortController.abort();
        if (wecomQrSession === session)
            wecomQrSession = undefined;
        await session.pollRequest?.catch(() => { });
        if (wecomQrOwnerId === session.ownerId)
            wecomQrOwnerId = undefined;
        return { status: 'cancelled' };
    }
    async function validateBindings(value, existing = [], options = {}) {
        if (!Array.isArray(value) || value.length > 100)
            throw new Error('数据源绑定列表无效');
        const prior = new Set(existing.flatMap(binding => binding.relativePaths.map(file => JSON.stringify([binding.sourceId, file]))));
        const grouped = new Map();
        let count = 0;
        for (const binding of value) {
            if (!binding ||
                typeof binding !== 'object' ||
                typeof binding.sourceId !== 'string' ||
                !sourceIdPattern.test(binding.sourceId) ||
                !Array.isArray(binding.relativePaths))
                throw new Error('本地数据源绑定无效');
            const files = grouped.get(binding.sourceId) || new Set();
            for (const item of binding.relativePaths) {
                const file = relativeFile(item, options);
                if (!files.has(file) && ++count > 500)
                    throw new Error('每个任务最多绑定 500 个数据源文件');
                files.add(file);
            }
            if (files.size)
                grouped.set(binding.sourceId, files);
        }
        for (const [id, files] of grouped) {
            const added = [...files].filter(file => !prior.has(JSON.stringify([id, file])));
            if (!added.length)
                continue; // Existing missing bindings stay visible; execution still reports missing files.
            const record = await source(id), before = await root(record);
            if (record.status !== 'ready')
                throw new Error('数据源尚未就绪，请刷新后重试');
            for (const file of added) {
                const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(record.rootPath, file);
                if (entry.path !== node_path_1.default.resolve(record.rootPath, file) ||
                    !entry.stat.isFile() ||
                    entry.stat.nlink !== 1 ||
                    entry.stat.size > 256 * 1024 * 1024)
                    throw new Error('数据源文件不可用或超出所选目录');
            }
            const after = await root(record);
            if (before.stat.ino !== after.stat.ino || before.stat.dev !== after.stat.dev)
                throw new Error('数据源目录发生变化，请重试');
        }
        return [...grouped].map(([sourceId, paths]) => ({ sourceId, relativePaths: [...paths] }));
    }
    return {
        validateBindings,
        resolveScheduleReferences,
        async searchReferences(query, check) {
            if (typeof query !== 'string' || query.length > 200)
                throw new Error('引用搜索词无效或过长');
            if (referenceSearches >= 2)
                throw new Error('引用目录仍在查询，请稍后重试');
            ++referenceSearches;
            try {
                checkOpen(check);
                const candidates = (await (0, dataSourceManager_1.listLocalDirectorySources)()).filter(item => item.status === 'ready');
                const sources = [];
                let unavailable = false;
                const before = new Map();
                for (const item of candidates) {
                    try {
                        before.set(item.id, await root(item));
                        checkOpen(check);
                        sources.push(item);
                    }
                    catch {
                        checkOpen(check);
                        unavailable = true;
                    }
                }
                const result = await (0, dataSourceManager_1.searchDataSourceFiles)({
                    query,
                    sourceType: 'local_directory',
                    sourceIds: sources.map(item => item.id),
                    signal: lifetime.signal,
                    limit: 200,
                });
                const files = [];
                for (const item of result.files) {
                    const initial = sources.find(source => source.id === item.sourceId);
                    if (!initial ||
                        !(0, dataSourceFileTypes_1.isFileUsableForContext)('analysis', item.relativePath, { allowVirtualPath: false }))
                        continue;
                    const relativePath = relativeFile(item.relativePath);
                    const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(initial.rootPath, relativePath);
                    checkOpen(check);
                    if (entry.path !== node_path_1.default.resolve(initial.rootPath, relativePath) ||
                        !entry.stat.isFile() ||
                        entry.stat.nlink !== 1)
                        throw new Error('引用文件已变化，请重新查询');
                    files.push({
                        sourceId: initial.id,
                        sourceName: initial.name,
                        sourceRootPath: initial.rootPath,
                        sourceType: 'local_directory',
                        relativePath,
                        fileName: node_path_1.default.basename(relativePath),
                        size: entry.stat.size,
                        modifiedAt: entry.stat.mtime.toISOString(),
                    });
                }
                for (const initial of sources) {
                    const latest = await source(initial.id), after = await root(latest), prior = before.get(initial.id);
                    if (latest.rootPath !== initial.rootPath ||
                        after.stat.ino !== prior.stat.ino ||
                        after.stat.dev !== prior.stat.dev)
                        throw new Error('引用目录已变化，请重新查询');
                }
                checkOpen(check);
                return {
                    files,
                    partial: unavailable ||
                        result.partial === true ||
                        result.total >= 200 ||
                        sources.some(item => item.isTruncated === true),
                };
            }
            finally {
                --referenceSearches;
            }
        },
        async materializeReferences(value, sessionId, workspaceDir, check) {
            return mutate(check, async () => {
                if (!Array.isArray(value) || value.length > 500)
                    throw new Error('引用列表无效或过长');
                const external = value.filter(item => item?.sourceId === 'external');
                const resolved = external.map(item => {
                    const file = referenceCatalog.get(item.relativePath);
                    if (!file)
                        throw new Error('EXTERNAL_REFERENCE_EXPIRED');
                    return file;
                });
                // Resolve opaque identities only from catalog results issued by this host. Renderer metadata is never trusted.
                const bindings = await validateBindings(value
                    .filter(item => item?.sourceId !== 'external')
                    .map(item => ({ sourceId: item?.sourceId, relativePaths: [item?.relativePath] })), [], 
                // Explicit directory-tree selections may include dotfiles; automatic search and schedule bindings stay filtered.
                { allowHiddenFile: true });
                const files = [];
                for (const file of resolved) {
                    checkOpen(check);
                    if (file.sourceType === 'obsidian_vault') {
                        const source = (await (0, dataSourceManager_1.listDataSources)()).find(s => s.id === file.sourceId && s.type === 'obsidian_vault');
                        if (!source || !('rootPath' in source))
                            throw new Error('EXTERNAL_SOURCE_MISSING');
                        const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(source.rootPath, file.relativePath);
                        if (entry.path !== node_path_1.default.resolve(source.rootPath, file.relativePath) ||
                            !entry.stat.isFile() ||
                            entry.stat.nlink !== 1)
                            throw new Error('EXTERNAL_SOURCE_MISSING');
                    }
                    else {
                        const provider = file.sourceType === 'lark_link'
                            ? 'lark'
                            : file.sourceType === 'wecom_link'
                                ? 'wecom'
                                : 'dingtalk';
                        if ((await (0, cliManager_1.checkCli)(provider)).state !== 'ready')
                            throw new Error('THIRD_PARTY_AUTH_FAILED');
                    }
                    checkOpen(check);
                    const result = await (0, dataSourceManager_1.materializeDataSourceFilesToSessionWorkspace)({
                        sourceId: file.sourceId,
                        sessionId,
                        workspaceDir,
                        relativePaths: [file.relativePath],
                        remoteSelections: [file],
                    });
                    if (result.missing.length || result.files.length !== 1)
                        throw new Error('EXTERNAL_SOURCE_MISSING');
                    for (const materialized of result.files) {
                        const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(workspaceDir, materialized.workspaceRelativePath);
                        if (!entry.stat.isFile() || entry.stat.nlink !== 1)
                            throw new Error('EXTERNAL_SOURCE_MISSING');
                        files.push(materialized);
                    }
                }
                for (const binding of bindings) {
                    checkOpen(check);
                    const result = await (0, dataSourceManager_1.materializeLocalDirectorySourceFilesToSessionWorkspace)({
                        sourceId: binding.sourceId,
                        sessionId,
                        workspaceDir,
                        relativePaths: binding.relativePaths,
                    });
                    if (result.missing.length || result.files.length !== binding.relativePaths.length)
                        throw new Error('部分引用文件不可用，未发送消息，请重新选择');
                    for (const file of result.files) {
                        const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(workspaceDir, file.workspaceRelativePath);
                        if (!entry.stat.isFile() || entry.stat.nlink !== 1)
                            throw new Error('会话中的引用副本不可用');
                        files.push({
                            sourceId: file.sourceId,
                            sourceName: file.sourceName,
                            relativePath: file.relativePath,
                            workspaceRelativePath: file.workspaceRelativePath,
                            size: file.size,
                            modifiedAt: file.modifiedAt,
                        });
                    }
                }
                checkOpen(check);
                return files;
            });
        },
        register(handle) {
            (0, externalSourceHost_1.registerExternalSources)({
                handle,
                checkOpen,
                mutate,
                chooseDirectory: options.chooseDirectory,
                reconcileDatabases: options.reconcileDatabases,
                applyVaultRuntime: options.applyVaultRuntime ??
                    (async () => {
                        throw new Error('EXTERNAL_UNAVAILABLE');
                    }),
                publishFile,
                revoke,
            });
            handle('desktop-client:third-party-source-statuses', async (_payload, check) => {
                const statuses = await (0, cliManager_1.checkAllClis)([...thirdPartyProviders]);
                checkOpen(check);
                return statuses
                    .filter(status => thirdPartyProviders.has(status.id))
                    .map(publicThirdPartyStatus);
            });
            handle('desktop-client:probe-third-party-source', async (payload, check) => {
                const provider = thirdPartyProvider(payload.provider);
                if (provider === 'lark') {
                    const result = await (0, cliManager_1.listLarkFolders)({ pageSize: 1 });
                    checkOpen(check);
                    if (result.ok)
                        requiredScopes.delete(provider);
                    else if (result.needsAuth)
                        requiredScopes.set(provider, result.requiredScope);
                    return result.ok
                        ? {}
                        : result.needsAuth
                            ? { errorCode: 'permission_required', requiredScope: result.requiredScope }
                            : { errorCode: 'provider_unavailable' };
                }
                if (provider === 'wecom') {
                    const result = await (0, wecomWorkspace_1.listWecomDiskFiles)({ limit: 1 });
                    checkOpen(check);
                    return result.ok
                        ? {}
                        : {
                            errorCode: (result.errorKind === 'login_required'
                                ? 'auth_required'
                                : 'provider_unavailable'),
                        };
                }
                const result = await (0, dingtalkWorkspace_1.listDingtalkDocuments)(undefined, undefined, undefined, 1);
                checkOpen(check);
                return result.ok
                    ? {}
                    : {
                        errorCode: result.needsAuth
                            ? 'auth_required'
                            : 'provider_unavailable',
                    };
            });
            handle('desktop-client:wecom-qr-generate', async (payload, check) => {
                await rendererAuthorizationReset;
                checkOpen(check);
                const ownerId = typeof payload.requestId === 'string' ? payload.requestId : '';
                if (!/^[A-Za-z0-9_-]{1,64}$/.test(ownerId))
                    throw new Error(thirdPartyErrorCodes.invalidCredentials);
                if (wecomQrOwnerId &&
                    wecomQrOwnerId !== ownerId &&
                    (wecomQrGenerationRequest || wecomQrSession))
                    throw new Error(thirdPartyErrorCodes.authFailed);
                if (wecomQrOwnerId === ownerId)
                    await cancelWecomQrSession(ownerId);
                const generation = ++wecomQrGeneration;
                wecomQrOwnerId = ownerId;
                const controller = new AbortController();
                wecomQrGenerationAbort = controller;
                const request = (0, cliManager_1.generateWecomQr)(controller.signal);
                wecomQrGenerationRequest = request;
                let result;
                try {
                    result = await request;
                }
                catch (error) {
                    if (generation === wecomQrGeneration && wecomQrOwnerId === ownerId)
                        wecomQrOwnerId = undefined;
                    throw error;
                }
                finally {
                    if (wecomQrGenerationRequest === request)
                        wecomQrGenerationRequest = undefined;
                    if (wecomQrGenerationAbort === controller)
                        wecomQrGenerationAbort = undefined;
                }
                try {
                    checkOpen(check);
                }
                catch (error) {
                    if (generation === wecomQrGeneration && wecomQrOwnerId === ownerId)
                        wecomQrOwnerId = undefined;
                    throw error;
                }
                if (generation !== wecomQrGeneration)
                    throw new Error(thirdPartyErrorCodes.authFailed);
                const session = {
                    id: (0, node_crypto_1.randomUUID)(),
                    ownerId,
                    scode: result.scode,
                    generation,
                    cancelled: false,
                    authorizationCommitted: false,
                    abortController: new AbortController(),
                };
                wecomQrSession = session;
                return { sessionId: session.id, authUrl: result.authUrl };
            });
            handle('desktop-client:wecom-qr-poll', async (payload, check) => {
                const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
                const session = wecomQrSession;
                if (!sessionId || sessionId.length > 64 || !session || session.id !== sessionId)
                    throw new Error(thirdPartyErrorCodes.invalidCredentials);
                if (session.pollRequest)
                    return session.pollRequest;
                const request = (async () => {
                    try {
                        const result = await (0, cliManager_1.pollWecomQrCredentials)(session.scode, session.abortController.signal);
                        checkOpen(check);
                        if (result.status !== 'authed')
                            return result;
                        return mutateProvider('wecom', check, async () => {
                            if (session.cancelled ||
                                wecomQrSession !== session ||
                                session.generation !== wecomQrGeneration)
                                return { status: 'cancelled' };
                            // Once credentials arrive, finish the possibly-persisted CLI write atomically.
                            session.authorizationCommitted = true;
                            const authResult = await (0, cliManager_1.authCli)('wecom', result.credentials, undefined, {
                                signal: session.abortController.signal,
                            });
                            const providerStatus = publicThirdPartyStatus(authResult.status);
                            session.terminalResult = authResult.success
                                ? { status: 'succeeded', providerStatus }
                                : { status: 'failed', errorCode: thirdPartyErrorCodes.authFailed };
                            return {
                                status: 'authed',
                                authResult: {
                                    success: authResult.success,
                                    status: providerStatus,
                                },
                            };
                        });
                    }
                    catch (error) {
                        if (session.authorizationCommitted)
                            session.terminalResult = {
                                status: 'failed',
                                errorCode: thirdPartyErrorCodes.authFailed,
                            };
                        throw error;
                    }
                })();
                session.pollRequest = request;
                wecomQrRequests.add(request);
                try {
                    return await request;
                }
                finally {
                    wecomQrRequests.delete(request);
                    if (session.pollRequest === request)
                        session.pollRequest = undefined;
                }
            });
            handle('desktop-client:wecom-qr-cancel', async (payload, check) => {
                const ownerId = typeof payload.requestId === 'string' ? payload.requestId : '';
                const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
                if (!/^[A-Za-z0-9_-]{1,64}$/.test(ownerId))
                    return { status: 'cancelled' };
                const session = wecomQrSession;
                if (sessionId && (!session || session.id !== sessionId || session.ownerId !== ownerId))
                    return { status: 'cancelled' };
                const result = await cancelWecomQrSession(ownerId);
                checkOpen(check);
                return result;
            });
            handle('desktop-client:reopen-lark-authorization', async (_payload, check) => {
                checkOpen(check);
                const controller = [...larkAuthorizations].find(item => !item.signal.aborted);
                if (!controller)
                    return false;
                await (0, cliManager_1.reopenCliAuthorization)(controller.signal);
                checkOpen(check);
                return true;
            });
            handle('desktop-client:cancel-lark-authorization', async (_payload, check) => {
                await cancelLarkAuthorization();
                checkOpen(check);
            });
            handle('desktop-client:connect-third-party-source', async (payload, check) => {
                const provider = thirdPartyProvider(payload.provider);
                if (provider === 'wecom')
                    await cancelWecomQrSession(undefined);
                const controller = new AbortController();
                if (provider === 'lark')
                    larkAuthorizations.add(controller);
                try {
                    return await mutateProvider(provider, check, async () => {
                        controller.signal.throwIfAborted();
                        const credentials = payload.credentials;
                        if (credentials !== undefined && (!credentials || typeof credentials !== 'object'))
                            throw new Error(thirdPartyErrorCodes.invalidCredentials);
                        const fields = credentials;
                        const normalized = fields
                            ? {
                                appId: typeof fields.appId === 'string' ? fields.appId.slice(0, 256) : undefined,
                                appSecret: typeof fields.appSecret === 'string'
                                    ? fields.appSecret.slice(0, 2048)
                                    : undefined,
                                botId: typeof fields.botId === 'string' ? fields.botId.slice(0, 256) : undefined,
                                secret: typeof fields.secret === 'string' ? fields.secret.slice(0, 2048) : undefined,
                                brand: 'feishu',
                            }
                            : undefined;
                        let status = await (0, cliManager_1.checkCli)(provider);
                        checkOpen(check);
                        if (status.state === 'not_installed') {
                            const installed = await (0, cliManager_1.installCli)(provider);
                            checkOpen(check);
                            if (!installed.success)
                                throw new Error(thirdPartyErrorCodes.installFailed);
                            status = installed.status;
                        }
                        if (payload.reauthorize === true &&
                            provider === 'lark' &&
                            requiredScopes.has(provider)) {
                            const { extendLarkAuth } = await Promise.resolve().then(() => __importStar(require('../../data-sources/cliManager')));
                            status = await extendLarkAuth(requiredScopes.get(provider), controller.signal);
                            controller.signal.throwIfAborted();
                            checkOpen(check);
                            return publicThirdPartyStatus(status);
                        }
                        if (status.state !== 'ready' || payload.reauthorize === true) {
                            const authentication = provider === 'lark'
                                ? await (0, cliManager_1.authCli)(provider, normalized, undefined, { signal: controller.signal })
                                : await (0, cliManager_1.authCli)(provider, normalized);
                            controller.signal.throwIfAborted();
                            status = authentication.status;
                            const pending = status.state === 'pending_approval' || status.pendingKind === 'scope_extension';
                            if (!authentication.success && !pending)
                                throw new Error((0, cliManager_1.cliAuthErrorCode)(authentication.error) || thirdPartyErrorCodes.authFailed);
                        }
                        checkOpen(check);
                        return publicThirdPartyStatus(status);
                    });
                }
                finally {
                    larkAuthorizations.delete(controller);
                }
            });
            handle('desktop-client:disconnect-third-party-source', async (payload, check) => {
                const provider = thirdPartyProvider(payload.provider);
                if (provider === 'lark')
                    await cancelLarkAuthorization();
                if (provider === 'wecom')
                    await cancelWecomQrSession(undefined);
                return mutateProvider(provider, check, async () => {
                    const status = await (0, cliManager_1.disconnectCli)(provider);
                    revoke(provider);
                    if (provider === 'dingtalk') {
                        dingtalkDirectories.clear();
                        dingtalkPages.clear();
                    }
                    requiredScopes.delete(provider);
                    checkOpen(check);
                    return publicThirdPartyStatus(status);
                });
            });
            handle('desktop-client:search-third-party-source', async (payload, check) => {
                const provider = thirdPartyProvider(payload.provider);
                const supportsCache = provider === 'lark' || provider === 'wecom';
                const cacheOnly = supportsCache && payload.cacheOnly === true;
                if (payload.query !== undefined &&
                    (typeof payload.query !== 'string' || payload.query.length > 200))
                    throw new Error(thirdPartyErrorCodes.invalidQuery);
                const result = await (0, dataSourceManager_1.searchDataSourceFiles)({
                    query: typeof payload.query === 'string' ? payload.query : '',
                    sourceType: provider === 'lark'
                        ? 'lark_link'
                        : provider === 'wecom'
                            ? 'wecom_link'
                            : 'dingtalk_link',
                    limit: 500,
                    useCache: supportsCache && (payload.useCache === true || payload.cacheOnly === true),
                    cacheOnly,
                });
                checkOpen(check);
                if (!cacheOnly) {
                    if (result.needsAuth && result.requiredScope)
                        requiredScopes.set(provider, result.requiredScope);
                    else if (!result.needsAuth)
                        requiredScopes.delete(provider);
                }
                return {
                    partial: result.partial === true || result.total >= 500,
                    ...(result.hadSuccessfulRequest === undefined
                        ? {}
                        : { hadSuccessfulRequest: result.hadSuccessfulRequest }),
                    errorCode: result.needsAuth
                        ? result.requiredScope
                            ? 'permission_required'
                            : 'auth_required'
                        : result.issues?.length || result.message
                            ? 'provider_unavailable'
                            : undefined,
                    requiredScope: result.requiredScope,
                    files: result.files.map(publishFile),
                };
            });
            handle('desktop-client:browse-dingtalk-source', async (payload, check) => {
                const roots = [
                    { id: 'dingtalk-root-docs', title: '我的文档', scope: 'docs' },
                    { id: 'dingtalk-root-drive', title: '团队文件', scope: 'drive' },
                    { id: 'dingtalk-root-wiki', title: '知识库', scope: 'wiki' },
                ];
                if (payload.directoryId === undefined)
                    return {
                        files: roots.map(root => ({
                            id: root.id,
                            title: root.title,
                            path: root.title,
                            kind: 'directory',
                            size: 0,
                        })),
                        partial: false,
                    };
                const root = roots.find(item => item.id === payload.directoryId);
                const parent = dingtalkDirectories.get(String(payload.directoryId));
                const continuation = dingtalkPages.get(String(payload.directoryId));
                if (!root && !parent && !continuation)
                    throw new Error('EXTERNAL_SOURCE_MISSING');
                const scope = root?.scope || parent?.scope || continuation.scope;
                const parentPath = root?.title || parent?.path || continuation.path;
                const entry = parent?.item || continuation?.item;
                const spaceId = scope === 'wiki' ? entry?.containerId || entry?.id : entry?.containerId;
                const result = scope === 'docs'
                    ? await (0, dingtalkWorkspace_1.listDingtalkDocuments)(entry?.id, spaceId, continuation?.token)
                    : scope === 'drive'
                        ? await (0, dingtalkWorkspace_1.listDingtalkDrive)(entry?.isContainer ? undefined : entry?.id, spaceId, continuation?.token)
                        : root || (continuation && !entry)
                            ? await (0, dingtalkWorkspace_1.listDingtalkWikiSpaces)(continuation?.token)
                            : await (0, dingtalkWorkspace_1.listDingtalkWikiNodes)(spaceId, entry?.isContainer ? undefined : entry?.id, continuation?.token);
                checkOpen(check);
                if (!result.ok)
                    return {
                        files: [],
                        partial: true,
                        errorCode: result.needsAuth
                            ? 'auth_required'
                            : 'provider_unavailable',
                    };
                if (continuation)
                    dingtalkPages.delete(String(payload.directoryId));
                const files = result.data.map(item => {
                    const file = (0, dataSourceManager_1.toDingtalkCatalogSearchableFile)({
                        relativePath: `${parentPath}/${item.name}`,
                        parentPath,
                        title: item.name,
                        id: item.id,
                        kind: item.kind,
                        url: item.url,
                        containerId: item.containerId,
                        size: item.size,
                        modifiedAt: item.modifiedAt,
                        isDirectory: item.hasChildren === true || item.isContainer === true,
                    });
                    const published = publishFile(file);
                    if (file.isDirectory) {
                        if (dingtalkDirectories.size >= 10000)
                            dingtalkDirectories.delete(dingtalkDirectories.keys().next().value);
                        dingtalkDirectories.set(published.id, { scope, item, path: file.displayPath });
                    }
                    return published;
                });
                if (result.hasMore && result.nextPageToken) {
                    const id = `dingtalk-more-${(0, node_crypto_1.randomUUID)()}`;
                    if (dingtalkPages.size >= 10000)
                        dingtalkPages.delete(dingtalkPages.keys().next().value);
                    dingtalkPages.set(id, {
                        scope,
                        item: entry,
                        path: parentPath,
                        token: result.nextPageToken,
                    });
                    files.push({
                        id,
                        title: '加载更多',
                        path: `${parentPath}/加载更多`,
                        kind: 'load_more',
                        size: 0,
                    });
                }
                return { files, partial: result.hasMore === true && !result.nextPageToken };
            });
            handle('desktop-client:list-local-sources', async (_payload, check) => {
                const sources = await (0, dataSourceManager_1.listLocalDirectorySources)();
                checkOpen(check);
                return sources.map(publicSource);
            });
            handle('desktop-client:list-directory-source', async (payload, check) => {
                const current = (await (0, dataSourceManager_1.listDataSources)()).find(item => item.id === payload.sourceId);
                if (!current || (current.type !== 'local_directory' && current.type !== 'obsidian_vault'))
                    throw new Error('EXTERNAL_SOURCE_MISSING');
                if (payload.relativePath !== undefined &&
                    (typeof payload.relativePath !== 'string' || payload.relativePath.length > 4096))
                    throw new Error('EXTERNAL_INVALID_INPUT');
                checkOpen(check);
                const result = await (0, dataSourceManager_1.listLocalDirectoryTree)({
                    sourceId: current.id,
                    relativePath: payload.relativePath || '',
                });
                checkOpen(check);
                return {
                    files: result.entries.map(entry => current.type === 'local_directory'
                        ? {
                            id: `${current.id}/${entry.relativePath}`,
                            title: entry.name,
                            path: entry.relativePath,
                            kind: entry.kind === 'directory'
                                ? 'directory'
                                : node_path_1.default.extname(entry.name).slice(1) || 'file',
                            size: entry.size,
                        }
                        : publishFile({
                            sourceId: current.id,
                            sourceName: current.name,
                            sourceRootPath: current.rootPath,
                            sourceType: 'obsidian_vault',
                            relativePath: entry.relativePath,
                            displayPath: entry.relativePath,
                            parentPath: node_path_1.default.posix.dirname(entry.relativePath),
                            fileName: entry.name,
                            size: entry.size,
                            modifiedAt: entry.modifiedAt || new Date(0).toISOString(),
                            isDirectory: entry.kind === 'directory',
                        })),
                    partial: result.entries.length >= 500,
                };
            });
            handle('desktop-client:add-local-source', (_payload, check) => mutate(check, async () => {
                const selected = await options.chooseDirectory();
                checkOpen(check);
                if (!selected)
                    return null;
                const canonical = await promises_1.default.realpath(selected), stat = await promises_1.default.lstat(canonical);
                checkOpen(check);
                if (!stat.isDirectory())
                    throw new Error('请选择目录');
                // Keep Office's directory policy; never forward a renderer path or allowBroadDirectory.
                const result = await (0, dataSourceManager_1.createLocalDirectorySource)(canonical, { rescanExisting: false });
                checkOpen(check);
                return publicSource(result.source);
            }));
            handle('desktop-client:rescan-local-source', (payload, check) => mutate(check, async () => {
                const current = await source(payload.sourceId);
                await root(current);
                checkOpen(check);
                return publicSource((await (0, dataSourceManager_1.rescanLocalDirectorySource)(current.id)));
            }));
            handle('desktop-client:remove-local-source', (payload, check) => mutate(check, async () => {
                const current = await source(payload.sourceId);
                checkOpen(check);
                return (0, dataSourceManager_1.removeLocalDirectorySource)(current.id); // Registration only; original files are never removed.
            }));
            handle('desktop-client:list-local-source-files', async (payload, check) => {
                const current = await source(payload.sourceId), before = await root(current);
                checkOpen(check);
                if (payload.query !== undefined &&
                    (typeof payload.query !== 'string' || payload.query.length > 200))
                    throw new Error('搜索词过长或无效');
                const offset = payload.offset ?? 0;
                if (typeof offset !== 'number' ||
                    !Number.isSafeInteger(offset) ||
                    offset < 0 ||
                    offset > 50000)
                    throw new Error('分页位置无效');
                // Share only in-flight scans; subsequent refreshes must see changed files.
                let scan = scans.get(current.id);
                if (!scan) {
                    scan = (0, dataSourceManager_1.listLocalDirectorySourceFiles)(current.id);
                    scans.set(current.id, scan);
                    void scan.then(() => scans.delete(current.id), () => scans.delete(current.id));
                }
                const result = await scan;
                checkOpen(check);
                const keyword = String(payload.query || '')
                    .trim()
                    .toLocaleLowerCase();
                const candidates = result.files
                    .filter(file => (0, dataSourceFileTypes_1.isFileUsableForContext)('automation', file.relativePath, {
                    allowVirtualPath: false,
                }) && file.relativePath.toLocaleLowerCase().includes(keyword))
                    .sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-CN') ||
                    (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));
                const files = await mapConcurrent(candidates.slice(offset, offset + 201), 16, async (candidate) => {
                    const relativePath = relativeFile(candidate.relativePath);
                    const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(current.rootPath, relativePath);
                    checkOpen(check);
                    if (entry.path !== node_path_1.default.resolve(current.rootPath, relativePath) ||
                        !entry.stat.isFile() ||
                        entry.stat.nlink !== 1)
                        throw new Error('数据源目录发生变化，请刷新');
                    return {
                        relativePath,
                        size: entry.stat.size,
                        modifiedAt: entry.stat.mtime.toISOString(),
                    };
                });
                const latest = await source(current.id);
                if (latest.rootPath !== current.rootPath)
                    throw new Error('数据源登记发生变化，请刷新');
                const after = await root(latest);
                checkOpen(check);
                if (before.stat.ino !== after.stat.ino || before.stat.dev !== after.stat.dev)
                    throw new Error('数据源目录发生变化，请刷新');
                return {
                    files: files.slice(0, 200),
                    nextOffset: files.length > 200 ? offset + 200 : null,
                    partial: result.isTruncated || result.source.isTruncated === true,
                };
            });
        },
        invalidateRendererAuthorizations() {
            // Navigation does not unmount React reliably. Retire the old document's
            // QR attempt here, while allowing an already committed CLI write to finish.
            rendererAuthorizationReset = Promise.all([cancelWecomQrSession(), cancelLarkAuthorization()]);
            return rendererAuthorizationReset;
        },
        retire() {
            closed = true;
            void cancelLarkAuthorization();
            void cancelWecomQrSession();
            referenceCatalog.clear();
            dingtalkDirectories.clear();
            dingtalkPages.clear();
            lifetime.abort();
        },
        async settled() {
            await writes.catch(() => { });
            await Promise.allSettled([...providerWrites.values()]);
            await wecomQrGenerationRequest?.catch(() => { });
            await Promise.allSettled([...wecomQrRequests]);
            await Promise.allSettled([...scans.values()]);
            await (0, dataSourceManager_1.waitForLocalDirectoryScans)();
        },
    };
}
//# sourceMappingURL=dataSourceHost.js.map