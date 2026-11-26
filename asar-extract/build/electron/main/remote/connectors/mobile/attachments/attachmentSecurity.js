"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateDescriptor = validateDescriptor;
exports.safeFilename = safeFilename;
exports.assertSafeMimeType = assertSafeMimeType;
exports.ensureTargetDirectory = ensureTargetDirectory;
exports.installWithoutOverwrite = installWithoutOverwrite;
exports.validateDownloadUrl = validateDownloadUrl;
exports.normalizeSha256 = normalizeSha256;
exports.readSize = readSize;
exports.requireString = requireString;
exports.readString = readString;
exports.isPathInside = isPathInside;
exports.safeErrorCode = safeErrorCode;
exports.hashFile = hashFile;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_net_1 = __importDefault(require("node:net"));
const node_path_1 = __importDefault(require("node:path"));
const security_1 = require("../../../security");
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
    '.app',
    '.bat',
    '.cmd',
    '.command',
    '.com',
    '.cpl',
    '.deb',
    '.dll',
    '.dmg',
    '.exe',
    '.jar',
    '.js',
    '.jse',
    '.lnk',
    '.msi',
    '.pkg',
    '.ps1',
    '.reg',
    '.rpm',
    '.scr',
    '.sh',
    '.sys',
    '.vb',
    '.vbs',
    '.wsf',
]);
const BLOCKED_ATTACHMENT_MIME_PATTERN = /(?:x-(?:executable|msdownload|shellscript)|java-archive)/i;
function validateDescriptor(descriptor, attachmentId, conversationId) {
    const attachment = descriptor.attachment;
    if (!attachment || readString(attachment.attachment_id) !== attachmentId) {
        throw new Error('ATTACHMENT_METADATA_INVALID');
    }
    const descriptorConversationId = readString(attachment.conversation_id);
    if (descriptorConversationId && descriptorConversationId !== conversationId) {
        throw new Error('ATTACHMENT_CONVERSATION_MISMATCH');
    }
    const status = readString(attachment.status);
    if (status && status !== 'uploaded')
        throw new Error('ATTACHMENT_NOT_UPLOADED');
    return attachment;
}
function safeFilename(value, attachmentId) {
    const filename = (0, security_1.sanitizeExternalFilename)(readString(value) || `attachment-${(0, security_1.stableDigest)(attachmentId, 8)}`).replace(/[. ]+$/g, '');
    const safe = WINDOWS_RESERVED_NAME.test(filename) ? `_${filename}` : filename;
    if (!safe ||
        !(0, security_1.isSafeExternalFilename)(safe) ||
        BLOCKED_ATTACHMENT_EXTENSIONS.has(node_path_1.default.extname(safe).toLowerCase())) {
        throw new Error('ATTACHMENT_UNSAFE_TYPE');
    }
    return safe;
}
function assertSafeMimeType(mimeType) {
    if (mimeType.length > 200 ||
        /[\u0000-\u001f\u007f]/.test(mimeType) ||
        !/^[^\s/;]+\/[^\s/;]+(?:\s*;[^\r\n]+)?$/.test(mimeType) ||
        BLOCKED_ATTACHMENT_MIME_PATTERN.test(mimeType)) {
        throw new Error('ATTACHMENT_UNSAFE_TYPE');
    }
}
async function ensureTargetDirectory(workspaceDir, commandId) {
    await promises_1.default.mkdir(workspaceDir, { recursive: true });
    const workspaceRealPath = await promises_1.default.realpath(workspaceDir);
    const remoteInputDir = node_path_1.default.join(workspaceRealPath, '.remote-input');
    await ensureNonSymlinkDirectory(remoteInputDir);
    const targetDir = node_path_1.default.join(remoteInputDir, (0, security_1.stableDigest)(commandId, 24));
    await ensureNonSymlinkDirectory(targetDir);
    const targetRealPath = await promises_1.default.realpath(targetDir);
    if (!isPathInside(workspaceRealPath, targetRealPath))
        throw new Error('ATTACHMENT_PATH_UNSAFE');
    return { targetDir: targetRealPath, workspaceRealPath };
}
async function ensureNonSymlinkDirectory(directory) {
    try {
        const stat = await promises_1.default.lstat(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            throw new Error('ATTACHMENT_PATH_UNSAFE');
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        await promises_1.default.mkdir(directory, { recursive: false, mode: 0o700 });
    }
}
async function installWithoutOverwrite(partialPath, targetPath, sizeBytes, sha256) {
    try {
        await promises_1.default.link(partialPath, targetPath);
    }
    catch (error) {
        if (error.code !== 'EEXIST') {
            await promises_1.default.rm(partialPath, { force: true }).catch(() => undefined);
            throw error;
        }
        const stat = await promises_1.default.lstat(targetPath);
        if (!stat.isFile() ||
            stat.isSymbolicLink() ||
            stat.size !== sizeBytes ||
            (await hashFile(targetPath)) !== sha256) {
            await promises_1.default.rm(partialPath, { force: true }).catch(() => undefined);
            throw new Error('ATTACHMENT_TARGET_CONFLICT');
        }
        await promises_1.default.rm(partialPath, { force: true });
        return;
    }
    await promises_1.default.rm(partialPath, { force: true });
}
async function validateDownloadUrl(value, allowHttp, resolveHost) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw new Error('ATTACHMENT_DOWNLOAD_URL_INVALID');
    }
    if (url.username || url.password)
        throw new Error('ATTACHMENT_DOWNLOAD_URL_INVALID');
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
        throw new Error('ATTACHMENT_DOWNLOAD_URL_INVALID');
    }
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost')) {
        throw new Error('ATTACHMENT_DOWNLOAD_URL_BLOCKED');
    }
    let addresses;
    try {
        addresses = node_net_1.default.isIP(hostname) ? [hostname] : await resolveHost(hostname);
    }
    catch {
        throw new Error('ATTACHMENT_DOWNLOAD_URL_BLOCKED');
    }
    if (!addresses.length || addresses.some(isPrivateAddress)) {
        throw new Error('ATTACHMENT_DOWNLOAD_URL_BLOCKED');
    }
}
function isPrivateAddress(address) {
    if (node_net_1.default.isIPv4(address)) {
        const [a, b] = address.split('.').map(Number);
        return (a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 198 && (b === 18 || b === 19)) ||
            a >= 224);
    }
    if (node_net_1.default.isIPv6(address)) {
        const normalized = address.toLowerCase();
        const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized)?.[1];
        if (mappedIpv4)
            return isPrivateAddress(mappedIpv4);
        return (normalized === '::' ||
            normalized === '::1' ||
            normalized.startsWith('fe8') ||
            normalized.startsWith('fe9') ||
            normalized.startsWith('fea') ||
            normalized.startsWith('feb') ||
            normalized.startsWith('fc') ||
            normalized.startsWith('fd'));
    }
    return true;
}
function normalizeSha256(value) {
    const raw = readString(value)
        ?.toLowerCase()
        .replace(/^sha256:/, '');
    if (!raw)
        return undefined;
    if (!/^[a-f0-9]{64}$/.test(raw))
        throw new Error('ATTACHMENT_METADATA_INVALID');
    return raw;
}
function readSize(value) {
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new Error('ATTACHMENT_METADATA_INVALID');
    }
    return value;
}
function requireString(value, code) {
    const result = readString(value);
    if (!result)
        throw new Error(code);
    return result;
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function isPathInside(parent, candidate) {
    const relative = node_path_1.default.relative(parent, candidate);
    return relative === '' || (!relative.startsWith(`..${node_path_1.default.sep}`) && relative !== '..');
}
function safeErrorCode(error) {
    return error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)
        ? error.message
        : 'ATTACHMENT_DOWNLOAD_FAILED';
}
async function hashFile(filePath) {
    const handle = await promises_1.default.open(filePath, 'r');
    const hash = (0, node_crypto_1.createHash)('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    try {
        for (;;) {
            const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, null);
            if (bytesRead === 0)
                break;
            hash.update(buffer.subarray(0, bytesRead));
        }
        return hash.digest('hex');
    }
    finally {
        await handle.close();
    }
}
//# sourceMappingURL=attachmentSecurity.js.map