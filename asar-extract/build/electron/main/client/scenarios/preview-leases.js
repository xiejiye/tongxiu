"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createScenarioPreview = createScenarioPreview;
/** 场景 HTML 原生预览租约：限制并发、校验缓存身份并负责撤销。 */
const node_crypto_1 = require("node:crypto");
const preview_scripts_1 = require("./preview-scripts");
const artifactTypes_1 = require("../artifacts/artifactTypes");
const MAX_ACTIVE_PREVIEWS = 32;
/** Verified HTML objects, never a grant to the cache directory. */
function createScenarioPreview(ownerId, cache, readScript) {
    let revision = 0;
    let retired = false;
    const active = new Map();
    const pending = new Set();
    function matching(url) {
        if (retired)
            return undefined;
        for (const preview of active.values()) {
            if (preview.url === url || preview.scripts.has(url))
                return preview;
        }
        return undefined;
    }
    async function open(fileName, check) {
        const own = revision;
        if (retired || typeof fileName !== 'string' || !/^[a-f0-9]{64}\.html$/.test(fileName))
            throw new Error('场景预览标识无效');
        const file = await cache.asset(fileName);
        check();
        if (retired || own !== revision)
            throw new Error('场景预览请求已失效');
        if (file.fileName !== fileName ||
            file.mediaType !== 'text/html' ||
            file.bytes.byteLength > 20 * 1024 * 1024)
            throw new Error('场景预览内容无效');
        const id = (0, node_crypto_1.randomUUID)();
        // Separate document identity from authorization: content-specific host, fresh lease path.
        const origin = `${artifactTypes_1.ARTIFACT_SCHEME}://scenario-${fileName.slice(0, 32)}.${fileName.slice(32, 64)}`;
        const base = `${origin}/${id}`;
        const url = `${base}/scenario.html`;
        const adapted = (0, preview_scripts_1.adaptScenarioScripts)(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes), base);
        const scripts = new Map();
        for (const name of adapted.scripts) {
            if (!readScript)
                throw new Error('场景图表资源不可用');
            scripts.set(`${base}/${name}`, (await readScript(name)).slice(0));
        }
        check();
        if (retired || own !== revision)
            throw new Error('场景预览请求已失效');
        if (active.size >= MAX_ACTIVE_PREVIEWS) {
            const oldest = active.keys().next().value;
            if (oldest)
                active.delete(oldest);
        }
        active.set(id, { id, url, bytes: new TextEncoder().encode(adapted.content).buffer, scripts });
        return { id, url, name: 'scenario.html', kind: 'html' };
    }
    return {
        open(fileName, check) {
            const request = open(fileName, check);
            pending.add(request);
            void request.finally(() => pending.delete(request)).catch(() => { });
            return request;
        },
        allows(url, requesterId) {
            return requesterId === ownerId && !!matching(url);
        },
        async respond(request) {
            if (!['GET', 'HEAD'].includes(request.method))
                return new Response('Forbidden', { status: 403 });
            const preview = matching(request.url);
            if (!preview)
                return new Response('Not found', { status: 404 });
            const script = preview.scripts.get(request.url);
            return new Response(request.method === 'HEAD' ? null : (script || preview.bytes).slice(0), {
                headers: {
                    'Content-Type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8',
                    'Content-Security-Policy': `default-src 'none'; script-src 'unsafe-inline' https: http: ${[...preview.scripts.keys()].join(' ')}; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; sandbox allow-scripts`,
                    'Cache-Control': 'no-store',
                    'X-Content-Type-Options': 'nosniff',
                    'Referrer-Policy': 'no-referrer',
                    'Access-Control-Allow-Origin': '*',
                },
            });
        },
        revoke(id) {
            if (typeof id === 'string')
                active.delete(id);
        },
        invalidate() {
            ++revision;
            active.clear();
        },
        retire() {
            retired = true;
            ++revision;
            active.clear();
        },
        async settled() {
            await Promise.allSettled([...pending]);
        },
    };
}
//# sourceMappingURL=preview-leases.js.map