"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CUA_VERSION = void 0;
exports.cuaRelease = cuaRelease;
exports.isCuaDirectory = isCuaDirectory;
exports.safeArchivePath = safeArchivePath;
const runtimeResources_manifest_json_1 = __importDefault(require("../runtimes/runtimeResources.manifest.json"));
const runtimeResourceSchema_1 = require("../runtimes/runtimeResourceSchema");
// Use the bundled manifest, never a remote index or renderer-provided version/hash.
const releases = (0, runtimeResourceSchema_1.validateResourceIndex)(runtimeResources_manifest_json_1.default, runtimeResources_manifest_json_1.default.indexVersion).artifacts.filter(resource => resource.kind === 'cua-driver');
function manifestVersion() {
    const version = releases[0]?.version;
    if (!version)
        throw new Error('Missing CUA manifest version');
    return version;
}
exports.CUA_VERSION = manifestVersion();
function cuaRelease(platform, arch) {
    const matches = releases.filter(resource => resource.platforms.includes(`${platform}-${arch}`));
    if (matches.length !== 1)
        throw new Error('Unsupported or ambiguous CUA platform');
    return { ...matches[0], version: exports.CUA_VERSION };
}
function isCuaDirectory(value) {
    return (typeof value === 'string' &&
        new RegExp(`^${exports.CUA_VERSION.replaceAll('.', '\\.')}-(darwin|linux|win32)-(arm64|x64)-[a-f0-9-]+$`).test(value));
}
function safeArchivePath(value) {
    const normalized = value.replace(/^\.\//, '');
    if (!normalized ||
        normalized.includes('\\') ||
        normalized.includes('\0') ||
        normalized.startsWith('/') ||
        /^[a-z]:/i.test(normalized) ||
        normalized.split('/').includes('..'))
        throw new Error('Unsafe CUA archive entry');
    return normalized;
}
//# sourceMappingURL=cuaRelease.js.map