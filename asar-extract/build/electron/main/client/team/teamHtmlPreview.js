"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTeamHtmlPreview = createTeamHtmlPreview;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const artifacts_1 = require("../../../../shared/client/artifacts");
// 团队快照独立持有状态，不使用个人会话文件授权或预览租约。
function createTeamHtmlPreview(ownerId) {
    const snapshots = new Map();
    let retired = false;
    const find = (url) => [...snapshots.values()].find(value => value.url === url);
    return {
        open(name, bytes) {
            if (retired ||
                typeof name !== 'string' ||
                !/\.html?$/i.test(name) ||
                node_path_1.default.basename(name) !== name ||
                !(bytes instanceof ArrayBuffer) ||
                !bytes.byteLength ||
                bytes.byteLength > 100 * 1024 * 1024)
                throw new Error('TEAM_HTML_PREVIEW_UNAVAILABLE');
            const id = (0, node_crypto_1.randomUUID)(), url = `${artifacts_1.ARTIFACT_SCHEME}://team-${id}/${encodeURIComponent(name)}`;
            if (snapshots.size >= 32)
                snapshots.delete(snapshots.keys().next().value);
            snapshots.set(id, { url, bytes: bytes.slice(0) });
            return { id, url, name, kind: 'html' };
        },
        allows(url, requesterId) {
            return !retired && requesterId === ownerId && !!find(url);
        },
        revoke(id) {
            if (typeof id === 'string')
                snapshots.delete(id);
        },
        invalidate() {
            snapshots.clear();
        },
        retire() {
            retired = true;
            snapshots.clear();
        },
        async respond(request) {
            if (!['GET', 'HEAD'].includes(request.method))
                return new Response('Forbidden', { status: 403 });
            const snapshot = !retired && find(request.url);
            if (!snapshot)
                return new Response('Not found', { status: 404 });
            const origin = `${artifacts_1.ARTIFACT_SCHEME}://${new URL(snapshot.url).hostname}`;
            // 隔离 iframe 的键盘事件不会冒泡到宿主页；只转发退出预览的按键。
            const escapeBridge = `<script>window.addEventListener('keydown', function(event) {
        if (event.key === 'Escape') window.parent.postMessage({ source: 'raccoon-team-preview', type: 'escape' }, '*');
      }, true);</script>`;
            const body = new Blob([snapshot.bytes.slice(0), escapeBridge]);
            return new Response(request.method === 'HEAD' ? null : body, {
                headers: {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Content-Security-Policy': `default-src 'none'; script-src 'unsafe-inline' ${origin}; style-src 'unsafe-inline' ${origin}; img-src ${origin} data: blob:; font-src ${origin} data:; connect-src ${origin}; object-src 'none'; frame-src 'self'; worker-src 'none'; form-action 'none'; base-uri 'none'`,
                    'Cache-Control': 'no-store',
                    'X-Content-Type-Options': 'nosniff',
                    'Referrer-Policy': 'no-referrer',
                },
            });
        },
    };
}
//# sourceMappingURL=teamHtmlPreview.js.map