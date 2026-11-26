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
exports.isSnapshotArtifact = isSnapshotArtifact;
exports.resolveSnapshotArtifact = resolveSnapshotArtifact;
exports.downloadScenarioArtifact = downloadScenarioArtifact;
/** 案例相关产物下载：只接受当前快照声明的 HTTPS 地址，并阻止私网和重定向绕过。 */
const node_dns_1 = require("node:dns");
const https = __importStar(require("node:https"));
const node_net_1 = require("node:net");
const node_stream_1 = require("node:stream");
const scenario_example_schema_1 = require("./scenario-example-schema");
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;
const blockedAddresses = new node_net_1.BlockList();
for (const [address, prefix, family] of [
    ['0.0.0.0', 8, 'ipv4'],
    ['10.0.0.0', 8, 'ipv4'],
    ['100.64.0.0', 10, 'ipv4'],
    ['127.0.0.0', 8, 'ipv4'],
    ['169.254.0.0', 16, 'ipv4'],
    ['172.16.0.0', 12, 'ipv4'],
    ['192.0.0.0', 24, 'ipv4'],
    ['192.0.2.0', 24, 'ipv4'],
    ['192.88.99.0', 24, 'ipv4'],
    ['192.168.0.0', 16, 'ipv4'],
    ['198.18.0.0', 15, 'ipv4'],
    ['198.51.100.0', 24, 'ipv4'],
    ['203.0.113.0', 24, 'ipv4'],
    ['224.0.0.0', 4, 'ipv4'],
    ['240.0.0.0', 4, 'ipv4'],
    ['::', 128, 'ipv6'],
    ['::1', 128, 'ipv6'],
    ['100::', 64, 'ipv6'],
    ['2001:db8::', 32, 'ipv6'],
    ['fc00::', 7, 'ipv6'],
    ['fe80::', 10, 'ipv6'],
    ['ff00::', 8, 'ipv6'],
]) {
    blockedAddresses.addSubnet(address, prefix, family);
}
async function resolveHost(hostname) {
    return (await node_dns_1.promises.lookup(hostname, { all: true, verbatim: true })).map(result => result.address);
}
function isBlockedAddress(address) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith('::ffff:'))
        return isBlockedAddress(normalized.slice(7));
    const version = (0, node_net_1.isIP)(normalized);
    return version === 4
        ? blockedAddresses.check(normalized, 'ipv4')
        : version === 6
            ? blockedAddresses.check(normalized, 'ipv6')
            : true;
}
async function validateRemoteUrl(url, resolver) {
    if (url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.hostname === 'localhost' ||
        url.hostname.endsWith('.localhost')) {
        throw new Error('参考文件地址无效');
    }
    const addresses = (0, node_net_1.isIP)(url.hostname) ? [url.hostname] : await resolver(url.hostname);
    if (!addresses.length || addresses.some(isBlockedAddress)) {
        throw new Error('参考文件地址无效');
    }
    return addresses;
}
/** Connects to an address that was already validated while preserving TLS SNI and Host. */
async function fetchPinned(url, addresses, signal) {
    const address = addresses[0];
    return new Promise((resolve, reject) => {
        const request = https.request(url, {
            agent: false,
            headers: { 'accept-encoding': 'identity' },
            lookup: (_hostname, options, callback) => {
                const family = (0, node_net_1.isIP)(address);
                // Node 多地址连接模式会传 all=true，必须返回数组；两种模式均只连接已校验的 IP。
                if (options.all)
                    callback(null, [{ address, family }]);
                else
                    callback(null, address, family);
            },
            signal,
        }, incoming => {
            try {
                const headers = new Headers();
                for (const [name, value] of Object.entries(incoming.headers)) {
                    if (Array.isArray(value))
                        value.forEach(item => headers.append(name, item));
                    else if (value !== undefined)
                        headers.set(name, value);
                }
                const status = incoming.statusCode || 502;
                const bodyless = [204, 205, 304].includes(status);
                if (bodyless)
                    incoming.resume();
                resolve(new Response(bodyless ? null : node_stream_1.Readable.toWeb(incoming), {
                    headers,
                    status,
                    statusText: incoming.statusMessage,
                }));
            }
            catch (error) {
                incoming.destroy();
                reject(error);
            }
        });
        request.once('error', reject);
        request.end();
    });
}
/** 只允许下载当前缓存 cases 中的 file/url；示例级 externalUrls 不属于相关产物。 */
function isSnapshotArtifact(snapshot, address) {
    return Boolean(resolveSnapshotArtifact(snapshot, address));
}
/** 签名刷新不改变资源身份；下载始终使用 Main 当前快照里的地址。 */
function resolveSnapshotArtifact(snapshot, address) {
    let identity;
    try {
        const url = new URL(address);
        if (url.protocol !== 'https:' || url.username || url.password)
            return;
        identity = (0, scenario_example_schema_1.getScenarioResourceIdentity)(address);
    }
    catch {
        return;
    }
    for (const category of snapshot?.categories || []) {
        for (const example of category.examples) {
            // 这个 IPC 只服务“相关产物”回填。externalUrls 不在详情产物区展示，
            // 也不能借此入口被 Renderer 下载成隐藏附件。
            const addresses = (example.cases || []).flatMap(item => item.artifacts.flatMap(artifact => [artifact.file, artifact.url]));
            const current = addresses.find(candidate => candidate && (0, scenario_example_schema_1.getScenarioResourceIdentity)(candidate) === identity);
            if (current)
                return current;
        }
    }
}
async function downloadScenarioArtifact(address, snapshot, options = {}) {
    const currentAddress = resolveSnapshotArtifact(snapshot, address);
    if (!currentAddress) {
        throw new Error('该地址不属于当前场景的参考文件');
    }
    const url = new URL(currentAddress);
    const resolver = options.resolveHost || resolveHost;
    const signal = AbortSignal.any([
        AbortSignal.timeout(TIMEOUT_MS),
        ...(options.signal ? [options.signal] : []),
    ]);
    let target = url;
    let response;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
        const addresses = await validateRemoteUrl(target, resolver);
        response = options.fetch
            ? await options.fetch(target, { credentials: 'omit', redirect: 'manual', signal })
            : await fetchPinned(target, addresses, signal);
        if (![301, 302, 303, 307, 308].includes(response.status))
            break;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location || redirects === MAX_REDIRECTS)
            throw new Error('参考文件重定向无效');
        target = new URL(location, target);
    }
    if (!response)
        throw new Error('参考文件下载失败');
    if (!response.ok)
        throw new Error(`参考文件下载失败（HTTP ${response.status}）`);
    // 声明长度超限时不必开始读取；缺失或非法头部时回落到边读边累计的判断。
    if (Number(response.headers.get('content-length')) > MAX_BYTES) {
        await response.body?.cancel();
        throw new Error('参考文件超过20MB');
    }
    const reader = response.body?.getReader();
    if (!reader)
        throw new Error('参考文件内容为空');
    const chunks = [];
    let size = 0;
    try {
        let chunk = await reader.read();
        while (!chunk.done) {
            const { value } = chunk;
            size += value.byteLength;
            if (size > MAX_BYTES)
                throw new Error('参考文件超过20MB');
            chunks.push(value);
            chunk = await reader.read();
        }
    }
    finally {
        await reader.cancel();
    }
    return { bytes: Buffer.concat(chunks), type: response.headers.get('content-type') || '' };
}
//# sourceMappingURL=download-artifact.js.map