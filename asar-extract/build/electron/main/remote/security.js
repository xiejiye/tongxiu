"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES = exports.MAX_EXTERNAL_ATTACHMENT_BYTES = exports.MAX_EXTERNAL_ATTACHMENT_COUNT = void 0;
exports.sanitizeExternalFilename = sanitizeExternalFilename;
exports.isSafeExternalFilename = isSafeExternalFilename;
exports.getMimeFromFilename = getMimeFromFilename;
exports.createExternalIdempotencyKey = createExternalIdempotencyKey;
exports.createExternalConversationKey = createExternalConversationKey;
exports.stableDigest = stableDigest;
exports.sha256Buffer = sha256Buffer;
exports.redactIdentifier = redactIdentifier;
exports.redactPath = redactPath;
exports.getExternalAuditFields = getExternalAuditFields;
const crypto_1 = require("crypto");
const path_1 = __importDefault(require("path"));
exports.MAX_EXTERNAL_ATTACHMENT_COUNT = 5;
exports.MAX_EXTERNAL_ATTACHMENT_BYTES = 100 * 1024 * 1024;
exports.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES = 150 * 1024 * 1024;
const DANGEROUS_EXTENSIONS = new Set([
    '.app',
    '.bat',
    '.cmd',
    '.com',
    '.dll',
    '.dmg',
    '.exe',
    '.js',
    '.jse',
    '.msi',
    '.ps1',
    '.scr',
    '.sh',
    '.vbs',
]);
function sanitizeExternalFilename(filename, fallback = 'external-file') {
    const basename = path_1.default.basename(filename || fallback);
    const normalized = basename.normalize('NFKC');
    const sanitized = normalized
        .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
    return sanitized || fallback;
}
function isSafeExternalFilename(filename) {
    const ext = path_1.default.extname(filename).toLowerCase();
    return !DANGEROUS_EXTENSIONS.has(ext);
}
function getMimeFromFilename(filename) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.markdown'))
        return 'text/markdown';
    if (lower.endsWith('.txt'))
        return 'text/plain';
    if (lower.endsWith('.csv'))
        return 'text/csv';
    if (lower.endsWith('.json'))
        return 'application/json';
    if (lower.endsWith('.pdf'))
        return 'application/pdf';
    if (lower.endsWith('.doc'))
        return 'application/msword';
    if (lower.endsWith('.docx')) {
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (lower.endsWith('.xls'))
        return 'application/vnd.ms-excel';
    if (lower.endsWith('.xlsx')) {
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    if (lower.endsWith('.ppt'))
        return 'application/vnd.ms-powerpoint';
    if (lower.endsWith('.pptx')) {
        return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    }
    if (lower.endsWith('.png'))
        return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
        return 'image/jpeg';
    if (lower.endsWith('.gif'))
        return 'image/gif';
    if (lower.endsWith('.webp'))
        return 'image/webp';
    if (lower.endsWith('.mp3'))
        return 'audio/mpeg';
    if (lower.endsWith('.wav'))
        return 'audio/wav';
    if (lower.endsWith('.mp4'))
        return 'video/mp4';
    return 'application/octet-stream';
}
function createExternalIdempotencyKey(request) {
    return [
        request.source,
        request.connectorAccountId || request.accountId || '',
        request.externalTenantId || '',
        request.externalConversationId || '',
        request.externalMessageId || '',
        request.messageType || 'message',
    ].join(':');
}
function createExternalConversationKey(request) {
    return [
        request.source,
        request.accountId || '',
        request.connectorAccountId || '',
        request.externalTenantId || '',
        request.externalConversationId || request.externalMessageId,
    ].join(':');
}
function stableDigest(value, length = 16) {
    return (0, crypto_1.createHash)('sha1').update(value).digest('hex').slice(0, length);
}
function sha256Buffer(buffer) {
    return (0, crypto_1.createHash)('sha256').update(buffer).digest('hex');
}
function redactIdentifier(value) {
    if (!value)
        return '';
    if (value.length <= 8)
        return `${value.slice(0, 2)}***`;
    return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
function redactPath(value) {
    if (!value)
        return '';
    const basename = path_1.default.basename(value);
    const parent = path_1.default.basename(path_1.default.dirname(value));
    return parent ? `.../${parent}/${basename}` : basename;
}
function getExternalAuditFields(request) {
    return {
        source: request.source,
        accountId: redactIdentifier(request.accountId),
        connectorAccountId: redactIdentifier(request.connectorAccountId),
        externalTenantId: redactIdentifier(request.externalTenantId),
        externalConversationId: redactIdentifier(request.externalConversationId),
        externalMessageId: redactIdentifier(request.externalMessageId),
        externalUserId: redactIdentifier(request.externalUserId),
        conversationType: request.conversationType || 'unknown',
        trustLevel: request.trustLevel || 'unknown',
        attachmentCount: request.attachments?.length || 0,
    };
}
//# sourceMappingURL=security.js.map