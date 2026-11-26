"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createArtifactPreview = createArtifactPreview;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const node_stream_1 = require("node:stream");
const artifactTypes_1 = require("./artifactTypes");
const controlledDeckPreview_1 = require("./controlledDeckPreview");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
const MAX_EMBEDDED_ASSET_BYTES = 16 * 1024 * 1024;
const MAX_ACTIVE_ARTIFACT_STREAMS = 4;
const types = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.csv': 'text/csv; charset=utf-8',
    '.tsv': 'text/tab-separated-values; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.mdx': 'text/markdown; charset=utf-8',
    '.markdown': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.pdf': 'application/pdf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.ogg': 'video/ogg',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
};
const forbidden = new Set(['auth.json', 'credentials.json', 'config.yaml', 'config.yml']);
function primaryFileLimit(kind) {
    return kind === 'pdf' || kind === 'video'
        ? workspaceFiles_1.MAX_CLIENT_WORKSPACE_FILE_BYTES
        : MAX_EMBEDDED_ASSET_BYTES;
}
function encodeArtifactPath(relative) {
    return relative
        .split('/')
        .map(part => encodeURIComponent(part))
        .join('/');
}
function singleByteRange(value, size) {
    if (!value)
        return undefined;
    const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
    if (!match || (!match[1] && !match[2]) || size === 0)
        return null;
    if (!match[1]) {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix < 1)
            return null;
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) ||
        !Number.isSafeInteger(requestedEnd) ||
        start < 0 ||
        start >= size ||
        requestedEnd < start)
        return null;
    return { start, end: Math.min(requestedEnd, size - 1) };
}
/** One preview lease per owning window. Artifacts never receive a native bridge. */
function createArtifactPreview(ownerId) {
    let revision = 0, retired = false;
    let grant;
    const reads = new Set();
    const bodies = new Set();
    const streams = new Set();
    function stopStreams() {
        for (const stream of streams)
            stream.destroy();
    }
    function reserveBody() {
        if (bodies.size >= MAX_ACTIVE_ARTIFACT_STREAMS)
            return;
        let resolve;
        const done = new Promise(finished => {
            resolve = finished;
        });
        let released = false;
        bodies.add(done);
        return {
            release() {
                if (released)
                    return;
                released = true;
                bodies.delete(done);
                resolve();
            },
        };
    }
    function lookup(value) {
        if (retired || !grant)
            return null;
        try {
            const url = new URL(value);
            if (url.protocol !== `${artifactTypes_1.ARTIFACT_SCHEME}:` ||
                url.hostname !== grant.id ||
                url.username ||
                url.password ||
                url.port)
                return null;
            const relative = url.pathname
                .slice(1)
                .split('/')
                .map(part => decodeURIComponent(part))
                .join('/');
            if (!relative ||
                relative.includes('\\') ||
                relative.includes('\0') ||
                relative
                    .split('/')
                    .some(part => !part || part.startsWith('.') || forbidden.has(part.toLowerCase())))
                return null;
            if (!types[node_path_1.default.extname(relative).toLowerCase()])
                return null;
            return {
                grant,
                relative,
                maxBytes: relative === grant.primary ? grant.primaryLimit : MAX_EMBEDDED_ASSET_BYTES,
            };
        }
        catch {
            return null;
        }
    }
    const service = {
        async open(workspace, requested, check) {
            const own = ++revision;
            grant = undefined;
            stopStreams();
            const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(workspace, requested);
            if (!entry.stat.isFile() || entry.stat.nlink !== 1)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR);
            const kind = (0, artifactTypes_1.clientPreviewKind)(entry.path), limit = primaryFileLimit(kind);
            if (entry.stat.size > limit)
                throw new Error(artifactTypes_1.ARTIFACT_TOO_LARGE_ERROR);
            const root = kind === 'markdown' ? entry.root : node_path_1.default.dirname(entry.path), relative = kind === 'markdown'
                ? node_path_1.default.relative(root, entry.path).split(node_path_1.default.sep).join('/')
                : node_path_1.default.basename(entry.path), stat = await promises_1.default.lstat(root);
            check();
            if (retired || own !== revision)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_EXPIRED_ERROR);
            const id = (0, node_crypto_1.randomUUID)();
            grant = {
                id,
                root,
                dev: stat.dev,
                ino: stat.ino,
                primary: relative,
                primaryLimit: limit,
                workspace: entry.root,
                sourceDev: entry.stat.dev,
                sourceIno: entry.stat.ino,
                sourceSize: entry.stat.size,
                sourceMtime: entry.stat.mtimeMs,
            };
            return {
                id,
                url: `${artifactTypes_1.ARTIFACT_SCHEME}://${id}/${encodeArtifactPath(relative)}`,
                name: node_path_1.default.basename(entry.path),
                kind,
            };
        },
        allows(value, requesterId) {
            return requesterId === ownerId && !!lookup(value);
        },
        async assertCurrent(id, workspace, requested) {
            const current = grant;
            if (retired || !current || current.id !== id)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_EXPIRED_ERROR);
            const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(workspace, requested);
            if (grant !== current ||
                retired ||
                entry.root !== current.workspace ||
                entry.path !== node_path_1.default.join(current.root, current.primary) ||
                !entry.stat.isFile() ||
                entry.stat.nlink !== 1 ||
                entry.stat.dev !== current.sourceDev ||
                entry.stat.ino !== current.sourceIno ||
                entry.stat.size !== current.sourceSize ||
                entry.stat.mtimeMs !== current.sourceMtime)
                throw new Error(artifactTypes_1.ARTIFACT_PREVIEW_EXPIRED_ERROR);
        },
        revoke(id) {
            if (grant?.id !== id)
                return;
            ++revision;
            grant = undefined;
            stopStreams();
        },
        retire() {
            retired = true;
            ++revision;
            grant = undefined;
            stopStreams();
        },
        invalidate() {
            ++revision;
            grant = undefined;
            stopStreams();
        },
        async settled() {
            await Promise.allSettled([...reads, ...bodies]);
        },
        async respond(request) {
            if (!['GET', 'HEAD'].includes(request.method))
                return new Response('Forbidden', { status: 403 });
            const match = lookup(request.url);
            if (!match)
                return new Response('Not found', { status: 404 });
            const reservation = request.method === 'GET' ? reserveBody() : undefined;
            if (request.method === 'GET' && !reservation)
                return new Response('Too many requests', {
                    status: 429,
                    headers: { 'Retry-After': '1' },
                });
            let handle;
            try {
                const current = await promises_1.default.lstat(match.grant.root);
                if (current.isSymbolicLink() ||
                    current.dev !== match.grant.dev ||
                    current.ino !== match.grant.ino)
                    throw new Error('Changed');
                const target = node_path_1.default.join(match.grant.root, match.relative);
                const info = await (0, workspaceFiles_1.resolveWorkspaceEntry)(match.grant.root, target);
                if (info.path !== target)
                    throw new Error('Linked asset');
                if (!info.stat.isFile() || info.stat.nlink !== 1 || info.stat.size > match.maxBytes)
                    throw new Error('Unavailable asset');
                handle = await promises_1.default.open(info.path, 'r');
                const opened = await handle.stat(), verified = await (0, workspaceFiles_1.resolveWorkspaceEntry)(match.grant.root, target);
                if (opened.dev !== info.stat.dev ||
                    opened.ino !== info.stat.ino ||
                    opened.nlink !== 1 ||
                    opened.size > match.maxBytes ||
                    verified.path !== info.path ||
                    verified.stat.dev !== opened.dev ||
                    verified.stat.ino !== opened.ino)
                    throw new Error('Changed asset');
                const after = await promises_1.default.lstat(match.grant.root);
                if (grant !== match.grant ||
                    retired ||
                    after.dev !== current.dev ||
                    after.ino !== current.ino)
                    throw new Error('Retired');
                let previewBytes;
                if (match.relative === match.grant.primary && /\.html?$/i.test(match.relative)) {
                    // Generated decks put their generator marker before the embedded runtime styles.
                    const prefix = Buffer.alloc(Math.min(opened.size, 4096));
                    await handle.read(prefix, 0, prefix.length, 0);
                    if (/Box Agent controlled deck v1/i.test(prefix.toString('utf8'))) {
                        const bytes = Buffer.alloc(opened.size);
                        let offset = 0;
                        while (offset < bytes.length) {
                            const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
                            if (!bytesRead)
                                throw new Error('Changed artifact');
                            offset += bytesRead;
                        }
                        const content = bytes.toString('utf8');
                        const adapted = (0, controlledDeckPreview_1.adaptControlledDeckPreview)(content);
                        if (adapted !== content)
                            previewBytes = Buffer.from(adapted);
                    }
                }
                if (grant !== match.grant || retired)
                    throw new Error('Retired');
                const responseSize = previewBytes?.length ?? opened.size;
                const range = singleByteRange(request.headers.get('range'), responseSize);
                if (range === null) {
                    await handle.close();
                    handle = undefined;
                    reservation?.release();
                    return new Response(request.method === 'HEAD' ? null : 'Range not satisfiable', {
                        status: 416,
                        headers: {
                            'Accept-Ranges': 'bytes',
                            'Content-Range': `bytes */${responseSize}`,
                        },
                    });
                }
                const start = range?.start ?? 0, end = range?.end ?? Math.max(0, responseSize - 1), length = responseSize === 0 ? 0 : end - start + 1, headers = new Headers({
                    'Content-Type': types[node_path_1.default.extname(match.relative).toLowerCase()],
                    // Resource loading is unrestricted; the iframe sandbox and owning-window
                    // lease still isolate artifacts from the client and unrelated local files.
                    'Cache-Control': 'no-store',
                    'X-Content-Type-Options': 'nosniff',
                    'Access-Control-Allow-Origin': '*',
                    'Referrer-Policy': 'no-referrer',
                    'Accept-Ranges': 'bytes',
                    'Content-Length': String(length),
                });
                if (range)
                    headers.set('Content-Range', `bytes ${start}-${end}/${responseSize}`);
                const status = range ? 206 : 200;
                if (request.method === 'HEAD' || responseSize === 0 || previewBytes) {
                    await handle.close();
                    handle = undefined;
                    reservation?.release();
                    return new Response(request.method === 'HEAD'
                        ? null
                        : previewBytes
                            ? new Uint8Array(previewBytes.subarray(start, end + 1))
                            : new Uint8Array(), {
                        status,
                        headers,
                    });
                }
                const stream = handle.createReadStream({ start, end, autoClose: true });
                handle = undefined;
                streams.add(stream);
                let finished = false;
                const finish = () => {
                    if (finished)
                        return;
                    finished = true;
                    request.signal.removeEventListener('abort', abort);
                    streams.delete(stream);
                    reservation?.release();
                };
                const abort = () => stream.destroy(new Error('Artifact request aborted'));
                stream.once('close', finish);
                if (request.signal.aborted)
                    abort();
                else
                    request.signal.addEventListener('abort', abort, { once: true });
                const source = node_stream_1.Readable.toWeb(stream), reader = source.getReader(), body = new ReadableStream({
                    async pull(controller) {
                        try {
                            const chunk = await reader.read();
                            if (chunk.done) {
                                finish();
                                controller.close();
                            }
                            else {
                                controller.enqueue(chunk.value);
                            }
                        }
                        catch (error) {
                            finish();
                            controller.error(error);
                        }
                    },
                    async cancel(reason) {
                        try {
                            await reader.cancel(reason);
                        }
                        finally {
                            stream.destroy();
                            finish();
                        }
                    },
                });
                return new Response(body, { status, headers });
            }
            catch {
                await handle?.close().catch(() => { });
                reservation?.release();
                return new Response('Not found', { status: 404 });
            }
        },
    };
    const respond = service.respond;
    service.respond = request => {
        const result = respond(request);
        reads.add(result);
        void result.finally(() => reads.delete(result)).catch(() => { });
        return result;
    };
    return service;
}
//# sourceMappingURL=artifactPreview.js.map