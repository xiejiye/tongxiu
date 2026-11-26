"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeArtifactRelativePath = normalizeArtifactRelativePath;
exports.isEligibleArtifactRelativePath = isEligibleArtifactRelativePath;
const node_path_1 = __importDefault(require("node:path"));
const security_1 = require("../../../security");
const BLOCKED_NAMES = new Set([
    '.env',
    '.npmrc',
    '.pypirc',
    'credentials',
    'credentials.json',
    'id_dsa',
    'id_ecdsa',
    'id_ed25519',
    'id_rsa',
]);
const BLOCKED_EXTENSIONS = new Set([
    '.app',
    '.bat',
    '.cmd',
    '.command',
    '.com',
    '.cpl',
    '.db',
    '.deb',
    '.dll',
    '.dmg',
    '.exe',
    '.jar',
    '.js',
    '.jse',
    '.key',
    '.lnk',
    '.msi',
    '.pem',
    '.pfx',
    '.pkg',
    '.ps1',
    '.reg',
    '.rpm',
    '.scr',
    '.sqlite',
    '.sqlite3',
    '.sh',
    '.so',
    '.sys',
    '.vb',
    '.vbs',
    '.wsf',
]);
const BLOCKED_SEGMENTS = new Set(['.git', '.next', '.remote-input', '__pycache__', 'node_modules']);
function normalizeArtifactRelativePath(value) {
    const normalized = value.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normalized ||
        normalized.startsWith('/') ||
        /^[A-Za-z]:\//.test(normalized) ||
        normalized.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
        return undefined;
    }
    return normalized;
}
function isEligibleArtifactRelativePath(relativePath, explicit) {
    const segments = relativePath.toLowerCase().split('/');
    const name = segments.at(-1) || '';
    if (!explicit && segments[0] !== 'output')
        return false;
    if (segments.some(segment => BLOCKED_SEGMENTS.has(segment)))
        return false;
    if (segments.some(segment => segment.startsWith('.')))
        return false;
    if (BLOCKED_NAMES.has(name) || name.startsWith('.env.'))
        return false;
    if (BLOCKED_EXTENSIONS.has(node_path_1.default.extname(name).toLowerCase()))
        return false;
    return (0, security_1.isSafeExternalFilename)(name);
}
//# sourceMappingURL=artifactEligibility.js.map