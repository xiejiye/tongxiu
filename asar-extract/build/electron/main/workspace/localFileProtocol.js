"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLocalFileUrl = createLocalFileUrl;
exports.getLocalFileContentType = getLocalFileContentType;
exports.resolveWindowsLocalFilePath = resolveWindowsLocalFilePath;
const mime_types_1 = __importDefault(require("mime-types"));
function encodeLocalFilePath(filePath) {
    return filePath
        .split('/')
        .map((segment, index) => {
        if (index === 0 && /^[A-Za-z]:$/.test(segment)) {
            return segment;
        }
        return encodeURIComponent(segment);
    })
        .join('/');
}
/**
 * Builds a standard path-based local-file URL for Windows.
 *
 * Windows drive letters must live in the URL pathname (`local-file:///D:/...`).
 * Putting `D:` in the authority (`local-file://D:/...`) makes Chromium parse it
 * as a host/port and discard the real path before the protocol handler sees it.
 */
function createWindowsLocalFileUrl(filePath) {
    const normalizedPath = filePath.replace(/\\/g, '/');
    if (normalizedPath.startsWith('//')) {
        const encodedUncPath = encodeLocalFilePath(normalizedPath.slice(2));
        return `local-file:///%2F%2F${encodedUncPath}`;
    }
    const encodedPath = encodeLocalFilePath(normalizedPath);
    return normalizedPath.startsWith('/')
        ? `local-file://${encodedPath}`
        : `local-file:///${encodedPath}`;
}
function createLocalFileUrl(filePath, platform) {
    if (platform === 'win32') {
        return createWindowsLocalFileUrl(filePath);
    }
    return `local-file://${encodeURI(filePath)}`;
}
function getLocalFileContentType(filePath, platform) {
    const detectedMimeType = mime_types_1.default.lookup(filePath);
    if (platform === 'win32' && detectedMimeType) {
        return mime_types_1.default.contentType(detectedMimeType) || detectedMimeType;
    }
    return detectedMimeType || 'application/octet-stream';
}
/**
 * Windows-only parser for renderer-generated local-file:// URLs.
 *
 * The old Mac/POSIX path stays on the original new URL(...).pathname flow in
 * main.ts. Windows needs this string parser because legacy URLs such as
 * local-file://D:%5CUsers%5Cfoo%5Cbar.png are not safe to parse with WHATWG URL.
 */
function resolveWindowsLocalFilePath(rawUrl) {
    if (typeof rawUrl !== 'string') {
        throw new Error('local-file URL must be a string');
    }
    if (!/^local-file:/i.test(rawUrl)) {
        throw new Error(`Not a local-file URL: ${rawUrl}`);
    }
    try {
        const url = new URL(rawUrl);
        const hostname = decodeURIComponent(url.hostname);
        let pathname = decodeURIComponent(url.pathname);
        if (/^\/%2F%2F/i.test(url.pathname)) {
            pathname = pathname.slice(1);
        }
        if (/^[A-Za-z]$/.test(hostname)) {
            return `${hostname.toUpperCase()}:${pathname.replace(/\//g, '\\')}`;
        }
        if (hostname) {
            return `\\\\${hostname}${pathname.replace(/\//g, '\\')}`;
        }
        if (/^\/[A-Za-z]:\//.test(pathname)) {
            pathname = pathname.slice(1);
        }
        return pathname.replace(/\//g, '\\');
    }
    catch {
        /* Fall through to the legacy string parser. */
    }
    let raw = rawUrl.replace(/^local-file:\/+/i, '');
    try {
        raw = decodeURIComponent(raw);
    }
    catch {
        /* Keep the raw value if the renderer sends malformed percent encoding. */
    }
    if (!raw) {
        throw new Error('local-file URL path is empty');
    }
    return raw.replace(/\//g, '\\');
}
//# sourceMappingURL=localFileProtocol.js.map