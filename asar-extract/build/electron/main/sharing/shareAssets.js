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
exports.normalizeShareAssetCandidate = exports.isRemoteShareAsset = exports.isDownloadableRemoteShareAsset = exports.getShareAssetExtension = exports.getShareAssetBaseName = exports.collectShareAssetCandidates = void 0;
exports.createShareAssetResolver = createShareAssetResolver;
exports.prepareShareAssets = prepareShareAssets;
const path = __importStar(require("path"));
const shareAssetReferences_1 = require("./shareAssetReferences");
var shareAssetReferences_2 = require("./shareAssetReferences");
Object.defineProperty(exports, "collectShareAssetCandidates", { enumerable: true, get: function () { return shareAssetReferences_2.collectShareAssetCandidates; } });
Object.defineProperty(exports, "getShareAssetBaseName", { enumerable: true, get: function () { return shareAssetReferences_2.getShareAssetBaseName; } });
Object.defineProperty(exports, "getShareAssetExtension", { enumerable: true, get: function () { return shareAssetReferences_2.getShareAssetExtension; } });
Object.defineProperty(exports, "isDownloadableRemoteShareAsset", { enumerable: true, get: function () { return shareAssetReferences_2.isDownloadableRemoteShareAsset; } });
Object.defineProperty(exports, "isRemoteShareAsset", { enumerable: true, get: function () { return shareAssetReferences_2.isRemoteShareAsset; } });
Object.defineProperty(exports, "normalizeShareAssetCandidate", { enumerable: true, get: function () { return shareAssetReferences_2.normalizeShareAssetCandidate; } });
function createShareAssetResolver(resources) {
    const resourceMap = new Map();
    for (const resource of resources) {
        resourceMap.set((0, shareAssetReferences_1.normalizeShareAssetCandidate)(resource.original), resource.sharedSrc);
        resourceMap.set((0, shareAssetReferences_1.normalizeShareAssetCandidate)(resource.source), resource.sharedSrc);
    }
    return (src) => resourceMap.get((0, shareAssetReferences_1.normalizeShareAssetCandidate)(src)) || src;
}
async function prepareShareAssets({ payload, resolveLocalResource, storeAsset, warn, }) {
    const usedNames = new Set();
    const resources = [];
    for (const candidate of (0, shareAssetReferences_1.collectShareAssetCandidates)(payload)) {
        const localPath = resolveLocalResource(candidate);
        const isRemote = !localPath && (0, shareAssetReferences_1.isDownloadableRemoteShareAsset)(candidate);
        if (!localPath && !isRemote)
            continue;
        const ext = localPath
            ? path.extname(localPath) || (0, shareAssetReferences_1.getShareAssetExtension)(candidate, '.bin')
            : (0, shareAssetReferences_1.getShareAssetExtension)(candidate, '.png');
        const baseName = localPath
            ? (0, shareAssetReferences_1.safeFileName)(/^[A-Za-z]:[\\/]/.test(localPath)
                ? path.win32.basename(localPath, path.extname(localPath))
                : path.basename(localPath, path.extname(localPath)), 'resource')
            : (0, shareAssetReferences_1.getShareAssetBaseName)(candidate);
        const fileName = getUniqueFileName(baseName, ext, usedNames);
        try {
            const stored = await storeAsset({
                candidate,
                fileName,
                input: localPath ? { type: 'local', path: localPath } : { type: 'remote', url: candidate },
            });
            if (stored) {
                resources.push(stored);
            }
        }
        catch (error) {
            warn?.('处理分享资源失败', candidate, error);
        }
    }
    return resources;
}
function getUniqueFileName(baseName, ext, usedNames) {
    let fileName = `${baseName}${ext}`;
    let index = 2;
    while (usedNames.has(fileName)) {
        fileName = `${baseName}-${index}${ext}`;
        index += 1;
    }
    usedNames.add(fileName);
    return fileName;
}
//# sourceMappingURL=shareAssets.js.map