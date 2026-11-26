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
exports.normalizeShareAssetCandidate = normalizeShareAssetCandidate;
exports.collectShareAssetCandidates = collectShareAssetCandidates;
exports.isRemoteShareAsset = isRemoteShareAsset;
exports.getShareAssetExtension = getShareAssetExtension;
exports.getShareAssetBaseName = getShareAssetBaseName;
exports.isDownloadableRemoteShareAsset = isDownloadableRemoteShareAsset;
exports.safeFileName = safeFileName;
const path = __importStar(require("path"));
const RESOURCE_PATTERN = /(https?:\/\/[^"'\s<>]+|sandbox:[^"'\s)<>]+|local-file:\/\/[^"'\s)<>]+|[A-Za-z]:[\\/][^"'\n\r<>]+\.(?:png|jpe?g|gif|webp|svg|html|css|js|csv|xlsx?|pdf|txt|md)(?:\?[^"'\s<>]+)?|\/[^"'\n\r<>]+\.(?:png|jpe?g|gif|webp|svg|html|css|js|csv|xlsx?|pdf|txt|md)(?:\?[^"'\s<>]+)?)/gi;
const REMOTE_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
function normalizeShareAssetCandidate(candidate) {
    return String(candidate || '')
        .replace(/\\u0026/gi, '&')
        .replace(/&amp;/gi, '&')
        .trim()
        .replace(/[),.;，。；]+$/g, '');
}
function collectShareAssetCandidates(payload) {
    const text = JSON.stringify(payload ?? {});
    const candidates = new Set();
    let match;
    while ((match = RESOURCE_PATTERN.exec(text))) {
        const candidate = normalizeShareAssetCandidate(match[1]);
        if (candidate) {
            candidates.add(candidate);
        }
    }
    return [...candidates];
}
function isRemoteShareAsset(candidate) {
    return /^https?:\/\//i.test(candidate);
}
function getShareAssetExtension(candidate, fallback = '.bin') {
    try {
        const pathname = isRemoteShareAsset(candidate) ? new URL(candidate).pathname : candidate;
        return path.extname(pathname) || fallback;
    }
    catch {
        return path.extname(candidate) || fallback;
    }
}
function getShareAssetBaseName(candidate, fallback = 'resource') {
    try {
        const pathname = isRemoteShareAsset(candidate) ? new URL(candidate).pathname : candidate;
        const ext = path.extname(pathname);
        const basename = /^[A-Za-z]:[\\/]/.test(pathname)
            ? path.win32.basename(pathname, ext)
            : path.basename(pathname, ext);
        return safeFileName(basename, fallback);
    }
    catch {
        const ext = path.extname(candidate);
        const basename = /^[A-Za-z]:[\\/]/.test(candidate)
            ? path.win32.basename(candidate, ext)
            : path.basename(candidate, ext);
        return safeFileName(basename, fallback);
    }
}
function isDownloadableRemoteShareAsset(candidate) {
    if (!isRemoteShareAsset(candidate))
        return false;
    return REMOTE_IMAGE_EXTENSIONS.has(getShareAssetExtension(candidate, '').toLowerCase());
}
function safeFileName(value, fallback) {
    const cleaned = value
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, ' ')
        .slice(0, 80);
    return cleaned || fallback;
}
//# sourceMappingURL=shareAssetReferences.js.map