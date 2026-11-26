"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createScenarioExamplesProtocolHandler = createScenarioExamplesProtocolHandler;
/** scenario-cache 协议处理器：只读取 manifest 允许的内容寻址资源。 */
const node_fs_1 = __importDefault(require("node:fs"));
const scenario_example_schema_1 = require("../scenario-example-schema");
const SAFE_ASSET_PATH = /^\/[a-f0-9]{64}\.(?:png|jpe?g|webp|gif|html|xlsx)$/;
const ECHARTS_SCRIPT_SOURCES = [
    'https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js',
    'https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js',
    'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js',
].join(' ');
function notFound() {
    return new Response('Not found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
function createScenarioExamplesProtocolHandler(store) {
    return async (request) => {
        let url;
        try {
            url = new URL(request.url);
        }
        catch {
            return notFound();
        }
        if (url.protocol !== `${scenario_example_schema_1.SCENARIO_CACHE_PROTOCOL}:` ||
            url.hostname !== 'asset' ||
            url.search ||
            url.hash ||
            !SAFE_ASSET_PATH.test(url.pathname)) {
            return notFound();
        }
        const fileName = url.pathname.slice(1);
        const asset = store.getAllowedAsset(fileName);
        if (!asset || asset.fileName !== fileName)
            return notFound();
        const filePath = store.resolveObjectPath(fileName);
        const stat = await node_fs_1.default.promises.lstat(filePath).catch(() => null);
        if (!stat?.isFile() || stat.isSymbolicLink() || stat.size !== asset.size)
            return notFound();
        const headers = new Headers({
            'Content-Type': asset.mediaType,
            'Content-Length': String(stat.size),
            'Cache-Control': 'private, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
        });
        if (asset.mediaType === 'text/html') {
            headers.set('Content-Security-Policy', `default-src 'none'; script-src 'unsafe-inline' ${ECHARTS_SCRIPT_SOURCES}; style-src 'unsafe-inline'; img-src data: scenario-cache:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`);
        }
        return new Response(node_fs_1.default.createReadStream(filePath), { headers });
    };
}
//# sourceMappingURL=asset-protocol.js.map