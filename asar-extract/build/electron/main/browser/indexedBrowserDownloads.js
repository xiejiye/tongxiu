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
exports.resolveBrowserResourceTarget = resolveBrowserResourceTarget;
exports.startIndexedBrowserDownloads = startIndexedBrowserDownloads;
const fs = __importStar(require("node:fs"));
const http = __importStar(require("node:http"));
const os = __importStar(require("node:os"));
function resolveBrowserResourceTarget(platform = process.platform, arch = process.arch, cpuModels = os.cpus().map(cpu => cpu.model)) {
    // Playwright 在 macOS 按硬件选择浏览器；Rosetta 的 x64 进程仍下载 ARM 浏览器。
    const browserArch = platform === 'darwin' && cpuModels.some(model => model.includes('Apple')) ? 'arm64' : arch;
    return `${platform}-${browserArch}`;
}
/** Playwright 仍负责解压及系统依赖检查；这里只为它提供索引指定且已校验的文件。 */
async function startIndexedBrowserDownloads(client, target, signal, onProgress) {
    const entries = (await client.load()).artifacts.filter(item => item.kind.startsWith('browser-') && item.platforms.includes(target));
    if (!entries.length)
        throw new Error('RUNTIME_RESOURCE_BROWSER_MISSING');
    const files = new Map();
    for (const resource of entries) {
        if (!resource.downloadPath || files.has(`/${resource.downloadPath}`))
            throw new Error('RUNTIME_RESOURCE_BROWSER_INVALID_PATH');
        files.set(`/${resource.downloadPath}`, await client.download(resource, signal, onProgress));
    }
    signal.throwIfAborted();
    const server = http.createServer((request, response) => {
        const file = files.get(request.url ?? '');
        if (request.method !== 'GET' || !file) {
            response.writeHead(404).end();
            return;
        }
        response.writeHead(200, {
            'Content-Length': fs.statSync(file).size,
            'Content-Type': 'application/zip',
        });
        const stream = fs.createReadStream(file);
        stream.on('error', () => response.destroy());
        response.on('close', () => stream.destroy());
        stream.pipe(response);
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
        server.close();
        throw new Error('RUNTIME_RESOURCE_BROWSER_SERVER_FAILED');
    }
    return {
        host: `http://127.0.0.1:${address.port}`,
        close: () => new Promise(resolve => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}
//# sourceMappingURL=indexedBrowserDownloads.js.map