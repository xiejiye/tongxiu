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
exports.downloadArchiveFile = downloadArchiveFile;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const fs = __importStar(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const node_stream_1 = require("node:stream");
const promises_1 = require("node:stream/promises");
const electron_log_1 = __importDefault(require("electron-log"));
const SHA256_RE = /^[0-9a-f]{64}$/i;
const IDLE_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
function reportProgress(callback, receivedBytes, totalBytes) {
    try {
        callback?.({ receivedBytes, totalBytes });
    }
    catch {
        // A progress observer must not interrupt a verified archive download.
    }
}
function invalid() {
    throw new Error('ARCHIVE_INVALID_RESPONSE');
}
function parseIdentity(value, resourceId) {
    if (!value || typeof value !== 'object')
        return invalid();
    const row = value;
    if (row.resourceId !== resourceId ||
        typeof row.versionId !== 'string' ||
        !row.versionId ||
        row.versionId.length > 128 ||
        !SHA256_RE.test(row.sha256) ||
        !Number.isSafeInteger(row.sizeBytes) ||
        row.sizeBytes <= 0)
        return invalid();
    return {
        resourceId,
        versionId: row.versionId,
        sha256: row.sha256.toLowerCase(),
        sizeBytes: row.sizeBytes,
    };
}
function parseArchive(value, resourceId) {
    if (!value || typeof value !== 'object')
        return invalid();
    const identity = parseIdentity(value, resourceId);
    const row = value;
    if (!Number.isSafeInteger(row.expiresAt) ||
        row.expiresAt <= Date.now() ||
        typeof row.downloadUrl !== 'string')
        return invalid();
    let url;
    try {
        url = new URL(row.downloadUrl);
    }
    catch {
        return invalid();
    }
    // 只信任已鉴权服务返回的 HTTPS 地址；对象请求不带业务凭证，也不跟随重定向。
    if (url.protocol !== 'https:' || url.username || url.password || url.hash)
        return invalid();
    return { ...identity, downloadUrl: url.href, expiresAt: row.expiresAt };
}
function sameArchive(left, right) {
    return (left.resourceId === right.resourceId &&
        left.versionId === right.versionId &&
        left.sha256 === right.sha256 &&
        left.sizeBytes === right.sizeBytes);
}
async function fileSize(filename) {
    try {
        return (await fs.stat(filename)).size;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return 0;
        throw error;
    }
}
async function verifyArchive(filename, archive) {
    if ((await fileSize(filename)) !== archive.sizeBytes)
        throw new Error('ARCHIVE_INTERRUPTED');
    const hash = (0, node_crypto_1.createHash)('sha256');
    for await (const chunk of (0, node_fs_1.createReadStream)(filename))
        hash.update(chunk);
    if (hash.digest('hex') !== archive.sha256) {
        await fs.rm(filename, { force: true });
        throw new Error('ARCHIVE_CHECKSUM');
    }
}
// 只记录稳定错误码，禁止输出底层 message/stack/cause，避免泄露签名 URL。
function safeErrorCode(error) {
    const value = error;
    if (typeof value?.message === 'string' && /^ARCHIVE_[A-Z_]+$/.test(value.message))
        return value.message;
    if (typeof value?.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(value.code))
        return value.code;
    if (typeof value?.cause?.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(value.cause.code))
        return value.cause.code;
    return 'UNCLASSIFIED';
}
async function receiveArchive(response, filename, archive, offset, signal, trace, onProgress) {
    if (!response.body)
        return invalid();
    // 忽略 Range 的服务器返回 200 时必须重新覆盖，不能将整包追加到残留片段。
    if (response.status === 200) {
        if (offset > 0)
            trace('range_ignored_restart', { requestedOffset: offset, writeOffset: 0 });
        offset = 0;
    }
    else if (response.status === 206) {
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
        if (!range ||
            Number(range[1]) !== offset ||
            Number(range[2]) !== archive.sizeBytes - 1 ||
            Number(range[3]) !== archive.sizeBytes) {
            trace('range_rejected', { requestedOffset: offset });
            await response.body.cancel();
            return invalid();
        }
    }
    else {
        await response.body.cancel();
        return invalid();
    }
    const encoding = response.headers.get('content-encoding');
    const length = response.headers.get('content-length');
    if ((encoding && encoding !== 'identity') ||
        (length !== null && Number(length) !== archive.sizeBytes - offset)) {
        await response.body.cancel();
        return invalid();
    }
    trace(offset > 0 ? 'resume_accepted' : 'full_download', {
        writeOffset: offset,
        status: response.status,
    });
    reportProgress(onProgress, offset, archive.sizeBytes);
    const idle = new AbortController();
    let timer;
    const resetIdle = () => {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS);
        timer.unref?.();
    };
    let total = offset;
    let lastProgressAt = Date.now();
    let lastUiProgressAt = Date.now();
    let oversized = false;
    const bounded = new node_stream_1.Transform({
        transform(chunk, _encoding, callback) {
            resetIdle();
            total += chunk.length;
            if (Date.now() - lastProgressAt >= 10_000) {
                lastProgressAt = Date.now();
                // 此处是收到的字节，最终落盘量由 body_complete/failed 单独记录。
                trace('progress', {
                    receivedBytes: total - offset,
                    totalReceivedBytes: total,
                    expectedBytes: archive.sizeBytes,
                });
            }
            if (Date.now() - lastUiProgressAt >= 250) {
                lastUiProgressAt = Date.now();
                reportProgress(onProgress, Math.min(total, archive.sizeBytes), archive.sizeBytes);
            }
            oversized = total > archive.sizeBytes;
            callback(oversized ? new Error('ARCHIVE_OVERSIZE') : null, chunk);
        },
    });
    resetIdle();
    try {
        await (0, promises_1.pipeline)(node_stream_1.Readable.fromWeb(response.body), bounded, (0, node_fs_1.createWriteStream)(filename, { flags: offset ? 'a' : 'w', mode: 0o600 }), { signal: AbortSignal.any([signal, idle.signal]) });
        trace('body_complete', {
            writeOffset: offset,
            receivedBytes: total - offset,
            persistedBytes: await fileSize(filename).catch(() => null),
        });
        reportProgress(onProgress, total, archive.sizeBytes);
    }
    catch (error) {
        trace('body_failed', {
            receivedBytes: total - offset,
            idleTimeout: idle.signal.aborted,
            requestAborted: signal.aborted,
            oversized,
            errorCode: safeErrorCode(error),
        });
        if (oversized) {
            await fs.rm(filename, { force: true });
            throw new Error('ARCHIVE_OVERSIZE');
        }
        // 连接中断留下已经写入的字节；下次点击安装重新鉴权后继续。
        if (idle.signal.aborted ||
            signal.aborted ||
            error instanceof TypeError ||
            error.name === 'AbortError')
            throw new Error('ARCHIVE_INTERRUPTED');
        // 不向上层暴露包含签名地址的底层网络错误。
        throw new Error('ARCHIVE_DOWNLOAD_FAILED');
    }
    finally {
        clearTimeout(timer);
    }
}
const activeDownloads = new Map();
/** 持久化原版本标识与部分文件；签名 URL 仅在内存中存在。 */
async function downloadArchiveFile(options) {
    const key = options.cacheDirectory;
    const downloadId = (0, node_crypto_1.randomUUID)();
    const prefix = options.resourceKind === 'skillhub' ? '[SkillHubDownload]' : '[ExpertPackageDownload]';
    const startedAt = Date.now();
    let lastEvent = 'start';
    const trace = (event, fields = {}) => {
        lastEvent = event;
        electron_log_1.default.info(prefix, {
            downloadId,
            resourceId: options.resourceId,
            resourceKind: options.resourceKind,
            event,
            elapsedMs: Date.now() - startedAt,
            ...fields,
        });
    };
    // 市场、专家依赖与 agent 都经过同一下载入口，避免同时追加同一文件。
    const previous = activeDownloads.get(key);
    const operation = (async () => {
        trace('start', { queued: Boolean(previous) });
        await previous?.catch(() => undefined);
        try {
            return await downloadArchive(options, trace);
        }
        catch (error) {
            const retainedBytes = await fileSize(node_path_1.default.join(key, 'archive.part')).catch(() => null);
            electron_log_1.default.warn(prefix, {
                downloadId,
                resourceId: options.resourceId,
                resourceKind: options.resourceKind,
                event: 'failed',
                lastEvent,
                elapsedMs: Date.now() - startedAt,
                retainedBytes,
                errorCode: safeErrorCode(error),
            });
            throw error;
        }
    })();
    activeDownloads.set(key, operation);
    try {
        return await operation;
    }
    finally {
        if (activeDownloads.get(key) === operation)
            activeDownloads.delete(key);
    }
}
async function downloadArchive(options, trace) {
    const { resourceId, cacheDirectory, destination, requestArchive, fetchImpl, onProgress } = options;
    const metadataPath = node_path_1.default.join(cacheDirectory, 'archive.json');
    const partial = node_path_1.default.join(cacheDirectory, 'archive.part');
    await fs.mkdir(cacheDirectory, { recursive: true, mode: 0o700 });
    let saved;
    try {
        saved = parseIdentity(JSON.parse(await fs.readFile(metadataPath, 'utf8')), resourceId);
    }
    catch (error) {
        if (error.code !== 'ENOENT' &&
            !(error instanceof SyntaxError) &&
            error.message !== 'ARCHIVE_INVALID_RESPONSE')
            throw error;
        await fs.rm(partial, { force: true });
    }
    trace('cache_loaded', {
        savedVersionId: saved?.versionId ?? null,
        retainedBytes: await fileSize(partial).catch(() => null),
    });
    const authorizedArchive = async (versionId) => {
        trace('descriptor_request', { requestedVersionId: versionId ?? null });
        try {
            const result = parseArchive(await requestArchive(versionId), resourceId);
            trace('descriptor_received', {
                versionId: result.versionId,
                expectedBytes: result.sizeBytes,
                expiresAt: result.expiresAt,
            });
            return result;
        }
        catch (error) {
            // 下架或删除后撤销残留文件，下次用户重试可重新解析当前版本；本次不自动换包。
            const status = error.status;
            trace('descriptor_failed', {
                status: typeof status === 'number' ? status : null,
                errorCode: safeErrorCode(error),
            });
            if (status === 404 || status === 409) {
                await fs.rm(cacheDirectory, { recursive: true, force: true });
                trace('cache_discarded', { reason: 'not_distributable' });
            }
            throw error;
        }
    };
    // 即使缓存已完整，也必须先经业务服务确认此版本仍可分发。
    let archive = await authorizedArchive(saved?.versionId);
    if (saved && !sameArchive(saved, archive)) {
        await fs.rm(cacheDirectory, { recursive: true, force: true });
        trace('cache_discarded', { reason: 'archive_changed' });
        throw new Error('ARCHIVE_CHANGED');
    }
    const identity = {
        resourceId,
        versionId: archive.versionId,
        sha256: archive.sha256,
        sizeBytes: archive.sizeBytes,
    };
    await fs.writeFile(metadataPath, JSON.stringify(identity), { mode: 0o600 });
    let offset = await fileSize(partial);
    if (offset > archive.sizeBytes) {
        trace('cache_discarded', {
            reason: 'oversized',
            retainedBytes: offset,
            expectedBytes: archive.sizeBytes,
        });
        await fs.rm(partial, { force: true });
        offset = 0;
    }
    if (offset === archive.sizeBytes)
        reportProgress(onProgress, offset, archive.sizeBytes);
    if (offset < archive.sizeBytes) {
        // 403 可能表示签名过期、416 表示残留偏移已不可续传，各自最多回退一次，且必须锁定首次返回的版本与摘要。
        let refreshed = false;
        let restarted = false;
        for (let attempt = 0; attempt < 3; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]);
            let response;
            const requestStartedAt = Date.now();
            trace('object_request', {
                attempt: attempt + 1,
                versionId: archive.versionId,
                offset,
                range: offset ? `bytes=${offset}-` : null,
            });
            try {
                response = await fetchImpl(archive.downloadUrl, {
                    method: 'GET',
                    headers: {
                        Accept: 'application/zip, application/octet-stream',
                        'Accept-Encoding': 'identity',
                        ...(offset ? { Range: `bytes=${offset}-` } : {}),
                    },
                    credentials: 'omit',
                    cache: 'no-store',
                    redirect: 'manual',
                    signal,
                });
            }
            catch (error) {
                trace('object_request_failed', {
                    attempt: attempt + 1,
                    requestMs: Date.now() - requestStartedAt,
                    requestAborted: signal.aborted,
                    errorCode: safeErrorCode(error),
                });
                // 无残留进度时是普通下载失败而非中断；报"已保留进度"会误导用户。
                throw new Error(offset > 0 ? 'ARCHIVE_INTERRUPTED' : 'ARCHIVE_DOWNLOAD_FAILED');
            }
            finally {
                clearTimeout(timer);
            }
            const contentRange = response.headers.get('content-range');
            const contentLength = response.headers.get('content-length');
            trace('object_response', {
                attempt: attempt + 1,
                status: response.status,
                requestMs: Date.now() - requestStartedAt,
                contentRange: contentRange === null || /^bytes (?:\d+-\d+|\*)\/\d+$/.test(contentRange)
                    ? contentRange
                    : 'INVALID',
                contentLength: contentLength === null || /^\d+$/.test(contentLength) ? contentLength : 'INVALID',
            });
            if (response.status === 403 && !refreshed) {
                refreshed = true;
                trace('signature_refresh', { versionId: archive.versionId, offset, reason: 'HTTP_403' });
                await response.body?.cancel();
                const refreshedDescriptor = await authorizedArchive(archive.versionId);
                if (!sameArchive(archive, refreshedDescriptor)) {
                    await fs.rm(cacheDirectory, { recursive: true, force: true });
                    trace('cache_discarded', { reason: 'archive_changed' });
                    throw new Error('ARCHIVE_CHANGED');
                }
                archive = refreshedDescriptor;
                continue;
            }
            if (response.status === 416 && offset > 0 && !restarted) {
                // 服务端对象已更换或 Range 被拒时，丢弃残留并从零重下，避免永久卡在 416。
                restarted = true;
                await response.body?.cancel();
                await fs.rm(partial, { force: true });
                trace('range_unsatisfiable_restart', {
                    versionId: archive.versionId,
                    retainedBytes: offset,
                });
                offset = 0;
                reportProgress(onProgress, 0, archive.sizeBytes);
                continue;
            }
            if (!response.ok) {
                await response.body?.cancel();
                throw new Error('ARCHIVE_DOWNLOAD_FAILED');
            }
            await receiveArchive(response, partial, archive, offset, signal, trace, onProgress);
            break;
        }
    }
    trace('verify_start', {
        versionId: archive.versionId,
        expectedBytes: archive.sizeBytes,
        cachedComplete: offset === archive.sizeBytes,
    });
    await verifyArchive(partial, archive);
    trace('verify_passed', {
        versionId: archive.versionId,
        sizeBytes: archive.sizeBytes,
        sha256Matched: true,
    });
    await fs.copyFile(partial, destination);
    await fs.rm(cacheDirectory, { recursive: true, force: true });
    trace('complete', {
        versionId: archive.versionId,
        sizeBytes: archive.sizeBytes,
        cacheRemoved: true,
    });
    return identity;
}
//# sourceMappingURL=archiveDownload.js.map