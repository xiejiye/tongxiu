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
exports.sha256File = sha256File;
exports.isRuntimeResourceProtocolAllowed = isRuntimeResourceProtocolAllowed;
exports.downloadVerifiedResource = downloadVerifiedResource;
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_stream_1 = require("node:stream");
const promises_1 = require("node:stream/promises");
function downloadErrorCode(error, preferOuterCode = false) {
    const value = error;
    const codes = preferOuterCode
        ? [value?.code, value?.cause?.code, value?.message]
        : [value?.cause?.code, value?.code, value?.message];
    for (const code of codes)
        if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(code))
            return code;
    return 'RUNTIME_RESOURCE_REQUEST_ERROR';
}
async function sha256File(file) {
    const hash = (0, node_crypto_1.createHash)('sha256');
    for await (const chunk of fs.createReadStream(file))
        hash.update(chunk);
    return hash.digest('hex');
}
function isRuntimeResourceProtocolAllowed(url) {
    if (url.protocol === 'https:')
        return true;
    if (url.protocol !== 'http:' || process.env.RACCOON_PACKAGING_PROFILE !== 'tob')
        return false;
    try {
        const base = new URL(process.env.RACCOON_RUNTIME_CDN_BASE_URL?.trim() || '');
        // 仅对 ToB 明确配置的 HTTP origin 放行，重定向也不能扩大到其他 HTTP 主机或端口。
        return (base.protocol === 'http:' &&
            !base.username &&
            !base.password &&
            !base.search &&
            !base.hash &&
            url.origin === base.origin);
    }
    catch {
        return false;
    }
}
function resourceDownloadUrl(value, httpsOnly = false) {
    const url = new URL(value);
    if ((httpsOnly && url.protocol !== 'https:') ||
        !isRuntimeResourceProtocolAllowed(url) ||
        url.username ||
        url.password ||
        url.hash)
        throw new Error('RUNTIME_RESOURCE_INVALID_URL');
    return url;
}
async function downloadVerifiedResource(resource, options) {
    const { destination, signal } = options;
    // 来源只记录 origin，不记录查询参数或底层异常文本，避免泄露签名 URL。
    const trace = (entry) => {
        try {
            options.onTrace?.({ ...entry, sha256: resource.sha256 });
        }
        catch {
            /* 日志不能改变安装结果。 */
        }
    };
    signal?.throwIfAborted();
    if (options.bundledDirectory) {
        // 离线包只能使用构建时锁定的归档；缺失或损坏不能静默转为用户端下载。
        const bundled = path.join(options.bundledDirectory, resource.sha256);
        const stat = await fsp.lstat(bundled).catch(() => null);
        if (!stat?.isFile() ||
            stat.size !== resource.sizeBytes ||
            (await sha256File(bundled)) !== resource.sha256)
            throw new Error('RUNTIME_RESOURCE_BUNDLED_MISMATCH');
        signal?.throwIfAborted();
        trace({ event: 'cache-hit' });
        options.onProgress?.(resource.sizeBytes, resource.sizeBytes);
        return bundled;
    }
    const stat = await fsp.lstat(destination).catch(() => null);
    if (stat?.isFile() &&
        stat.size === resource.sizeBytes &&
        (await sha256File(destination)) === resource.sha256) {
        signal?.throwIfAborted();
        trace({ event: 'cache-hit' });
        return destination;
    }
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    let lastError = new Error('RUNTIME_RESOURCE_SOURCE_UNAVAILABLE');
    for (const source of [...new Set(resource.urls)]) {
        signal?.throwIfAborted();
        const temporary = `${destination}.${(0, node_crypto_1.randomUUID)()}.part`;
        const attempt = new AbortController();
        const startedAt = performance.now();
        let bytes = 0;
        let lastDataAt;
        let abortReason;
        let timerLagMs;
        const abort = (reason, dueAt) => {
            // 记录第一个触发方；pipeline 的 ABORT_ERR 会丢失业务原因，不能再靠其 message 推断。
            if (attempt.signal.aborted)
                return;
            abortReason = reason;
            if (dueAt !== undefined)
                timerLagMs = Math.max(0, Math.round(performance.now() - dueAt));
            attempt.abort(reason === 'cancelled'
                ? signal.reason
                : Object.assign(new Error('RUNTIME_RESOURCE_DOWNLOAD_TIMEOUT'), {
                    code: 'RUNTIME_RESOURCE_DOWNLOAD_TIMEOUT',
                }));
        };
        const onAbort = () => abort('cancelled');
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted)
            onAbort();
        // 每个候选地址单独计时；清理计时器，避免完成/换源后旧定时器影响后续请求。
        const totalDueAt = startedAt + 30 * 60_000;
        const totalTimer = setTimeout(() => abort('total-timeout', totalDueAt), 30 * 60_000);
        totalTimer.unref?.();
        let timer;
        const deadline = (phase) => {
            clearTimeout(timer);
            const ms = phase === 'response-timeout' ? 15_000 : 30_000;
            const dueAt = performance.now() + ms;
            timer = setTimeout(() => abort(phase, dueAt), ms);
            timer.unref?.();
        };
        let response;
        let sourceOrigin;
        try {
            let url = resourceDownloadUrl(source, options.httpsOnly);
            for (let redirects = 0;; redirects++) {
                sourceOrigin = url.origin;
                trace({ event: 'request', source: sourceOrigin });
                attempt.signal.throwIfAborted();
                deadline('response-timeout');
                response = await (options.fetch ?? fetch)(url, {
                    signal: attempt.signal,
                    redirect: 'manual',
                    credentials: 'omit',
                });
                attempt.signal.throwIfAborted();
                trace({ event: 'response', source: sourceOrigin, status: response.status });
                if (![301, 302, 303, 307, 308].includes(response.status))
                    break;
                const location = response.headers.get('location');
                await response.body?.cancel();
                if (!location || redirects >= 5)
                    throw new Error('RUNTIME_RESOURCE_REDIRECT_FAILED');
                url = resourceDownloadUrl(new URL(location, url).href, options.httpsOnly);
            }
            if (response.status !== 200 || !response.body)
                throw new Error('RUNTIME_RESOURCE_DOWNLOAD_FAILED');
            const length = response.headers.get('content-length');
            const encoding = response.headers.get('content-encoding')?.trim().toLowerCase();
            // CDN 的 gzip/br 响应头表示传输大小，fetch 的正文已解压；仍按下方实际字节数和 SHA256 强校验。
            if ((!encoding || encoding === 'identity') &&
                length !== null &&
                Number(length) !== resource.sizeBytes)
                throw new Error('RUNTIME_RESOURCE_SIZE_MISMATCH');
            const hash = (0, node_crypto_1.createHash)('sha256');
            lastDataAt = performance.now();
            deadline('idle-timeout');
            await (0, promises_1.pipeline)(node_stream_1.Readable.fromWeb(response.body), new node_stream_1.Transform({
                transform(chunk, _encoding, callback) {
                    lastDataAt = performance.now();
                    deadline('idle-timeout');
                    bytes += chunk.length;
                    if (bytes > resource.sizeBytes)
                        return callback(new Error('RUNTIME_RESOURCE_SIZE_MISMATCH'));
                    hash.update(chunk);
                    try {
                        options.onProgress?.(bytes, resource.sizeBytes);
                    }
                    catch {
                        /* 观察者不能改变下载结果。 */
                    }
                    callback(null, chunk);
                },
            }), fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal: attempt.signal });
            attempt.signal.throwIfAborted();
            if (bytes !== resource.sizeBytes)
                throw new Error('RUNTIME_RESOURCE_SIZE_MISMATCH');
            if (hash.digest('hex') !== resource.sha256)
                throw new Error('RUNTIME_RESOURCE_HASH_MISMATCH');
            signal?.throwIfAborted();
            await fsp.rename(temporary, destination);
            trace({ event: 'verified', source: sourceOrigin });
            return destination;
        }
        catch (error) {
            lastError = attempt.signal.aborted ? attempt.signal.reason : error;
            trace({
                event: 'source-failed',
                source: sourceOrigin,
                code: abortReason === 'cancelled'
                    ? 'RUNTIME_RESOURCE_DOWNLOAD_CANCELLED'
                    : abortReason
                        ? 'RUNTIME_RESOURCE_DOWNLOAD_TIMEOUT'
                        : downloadErrorCode(error),
                ...(abortReason
                    ? { reason: abortReason, transportCode: downloadErrorCode(error, true) }
                    : {}),
                elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
                downloadedBytes: bytes,
                totalBytes: resource.sizeBytes,
                ...(lastDataAt !== undefined
                    ? { idleMs: Math.max(0, Math.round(performance.now() - lastDataAt)) }
                    : {}),
                ...(timerLagMs !== undefined ? { timerLagMs } : {}),
            });
            // 取消也记录原因，但用户取消绝不能触发下一候选地址。
            signal?.throwIfAborted();
        }
        finally {
            clearTimeout(timer);
            clearTimeout(totalTimer);
            signal?.removeEventListener('abort', onAbort);
            if (response?.body && !response.body.locked)
                await response.body.cancel().catch(() => undefined);
            await fsp.rm(temporary, { force: true });
        }
    }
    throw lastError;
}
//# sourceMappingURL=runtimeResourceDownload.js.map