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
exports.localRuntimeManifest = exports.RuntimeResourceClient = void 0;
exports.resourceUrl = resourceUrl;
exports.getBundledRuntimeResourcesDir = getBundledRuntimeResourcesDir;
exports.getRuntimeResourceClient = getRuntimeResourceClient;
exports.extractRuntimeResource = extractRuntimeResource;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const runtimeResourceDownload_1 = require("./runtimeResourceDownload");
const runtimeResources_manifest_json_1 = __importDefault(require("./runtimeResources.manifest.json"));
const runtimeResourceSchema_1 = require("./runtimeResourceSchema");
const skillZip_1 = require("../skills/skillZip");
function resourceUrl(base, relative) {
    const root = new URL(base.endsWith('/') ? base : `${base}/`);
    if (!(0, runtimeResourceDownload_1.isRuntimeResourceProtocolAllowed)(root) ||
        root.username ||
        root.password ||
        root.search ||
        root.hash ||
        !(0, runtimeResourceSchema_1.safePath)(relative))
        throw new Error('RUNTIME_RESOURCE_INVALID_URL');
    return new URL(relative, root);
}
class RuntimeResourceClient {
    options;
    snapshot;
    constructor(options) {
        this.options = options;
        this.snapshot = (0, runtimeResourceSchema_1.validateResourceIndex)(options.manifest, options.manifest.indexVersion);
    }
    cached() {
        return this.snapshot;
    }
    // 保留调用契约，但清单只读随包文件，绝不请求或采用远端/旧缓存的 manifest。
    load() {
        return Promise.resolve(this.snapshot);
    }
    async resource(kind, target = `${process.platform}-${process.arch}`) {
        const matches = (await this.load()).artifacts.filter(item => item.kind === kind && item.platforms.includes(target));
        if (matches.length !== 1)
            throw new Error('RUNTIME_RESOURCE_MISSING_OR_AMBIGUOUS');
        return matches[0];
    }
    async download(resource, signal, onProgress) {
        const cua = resource.kind === 'cua-driver';
        const urls = [
            ...(this.options.baseUrl ? [resourceUrl(this.options.baseUrl, resource.path).href] : []),
            ...(['libreoffice', 'poppler'].includes(resource.kind) || (cua && this.options.baseUrl)
                ? []
                : (resource.candidateSourceUrls ?? (resource.sourceUrl ? [resource.sourceUrl] : []))),
        ];
        // CUA keeps its stricter policy, including ToB: no HTTP or configured-CDN fallback.
        if (cua &&
            !this.options.bundledDirectory &&
            urls.some(value => new URL(value).protocol !== 'https:'))
            throw new Error('RUNTIME_RESOURCE_INVALID_URL');
        return (0, runtimeResourceDownload_1.downloadVerifiedResource)({ ...resource, urls }, {
            destination: path.join(this.options.cacheDir, 'archives', resource.sha256, path.posix.basename(resource.path)),
            fetch: this.options.fetch,
            bundledDirectory: this.options.bundledDirectory,
            httpsOnly: cua,
            signal,
            onProgress,
            onTrace: this.options.onTrace,
        });
    }
    downloadSource(source, signal, onProgress) {
        return (0, runtimeResourceDownload_1.downloadVerifiedResource)(source, {
            destination: path.join(this.options.cacheDir, 'upstream', source.sha256),
            fetch: this.options.fetch,
            bundledDirectory: this.options.bundledDirectory,
            signal,
            onProgress,
            onTrace: this.options.onTrace,
        });
    }
}
exports.RuntimeResourceClient = RuntimeResourceClient;
exports.localRuntimeManifest = (0, runtimeResourceSchema_1.validateResourceIndex)(runtimeResources_manifest_json_1.default, runtimeResources_manifest_json_1.default.indexVersion);
let current;
function getBundledRuntimeResourcesDir() {
    if (!electron_1.app.isPackaged)
        return undefined;
    const metadata = JSON.parse(fs.readFileSync(path.join(electron_1.app.getAppPath(), 'package.json'), 'utf8'));
    return metadata.raccoonOfflineResources === true
        ? path.join(process.resourcesPath, 'offline-resources')
        : undefined;
}
function getRuntimeResourceClient() {
    const baseUrl = process.env.RACCOON_RUNTIME_CDN_BASE_URL?.trim() || '';
    const cacheDir = path.join(electron_1.app.getPath('userData'), 'runtime-resources');
    const key = `${baseUrl}\n${cacheDir}`;
    if (!current || current.key !== key)
        current = {
            key,
            client: new RuntimeResourceClient({
                baseUrl,
                manifest: exports.localRuntimeManifest,
                cacheDir,
                bundledDirectory: getBundledRuntimeResourcesDir(),
                onTrace: entry => electron_log_1.default.info('[runtime-resource]', entry),
            }),
        };
    return current.client;
}
async function extractRuntimeResource(archive, directory, resource) {
    await (0, skillZip_1.extractSkillZipFile)(archive, directory, {
        requireRootSkillMd: false,
        packageLabel: 'Runtime',
        maxCompressedBytes: resource.sizeBytes,
        maxUncompressedBytes: resource.unpackedBytes,
        maxFileBytes: resource.maxFileBytes,
        maxEntryCount: resource.entryCount,
    });
}
//# sourceMappingURL=runtimeResourceIndex.js.map