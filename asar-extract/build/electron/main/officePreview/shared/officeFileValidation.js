"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MAX_OPEN_XML_ENTRY_BYTES = void 0;
exports.validateLegacyOfficeFile = validateLegacyOfficeFile;
exports.validateOpenXmlFile = validateOpenXmlFile;
const promises_1 = __importDefault(require("fs/promises"));
const yauzl_1 = __importDefault(require("yauzl"));
const ZIP_SIGNATURES = ['504b0304', '504b0506', '504b0708'];
const COMPOUND_FILE_SIGNATURE = 'd0cf11e0a1b11ae1';
exports.DEFAULT_MAX_OPEN_XML_ENTRY_BYTES = 128 * 1024 * 1024;
async function readPrefix(filePath, length) {
    const handle = await promises_1.default.open(filePath, 'r');
    try {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, 0);
        return buffer.subarray(0, bytesRead);
    }
    finally {
        await handle.close();
    }
}
async function validateLegacyOfficeFile(filePath) {
    const prefix = await readPrefix(filePath, 8);
    if (prefix.toString('hex') !== COMPOUND_FILE_SIGNATURE) {
        return { ok: false, reason: 'invalid_file', messageKey: 'legacyFormatMismatch' };
    }
    return { ok: true };
}
async function validateOpenXmlFile(params) {
    const prefix = await readPrefix(params.filePath, 4);
    if (!ZIP_SIGNATURES.includes(prefix.toString('hex'))) {
        const compoundPrefix = await readPrefix(params.filePath, 8);
        if (compoundPrefix.toString('hex') === COMPOUND_FILE_SIGNATURE) {
            return {
                ok: false,
                reason: 'password_required',
                messageKey: 'filePasswordRequired',
            };
        }
        return {
            ok: false,
            reason: 'invalid_file',
            messageKey: 'openXmlFormatMismatch',
        };
    }
    const maxEntries = params.maxEntries ?? 10_000;
    const maxUncompressedBytes = params.maxUncompressedBytes ?? 512 * 1024 * 1024;
    const maxEntryBytes = params.maxEntryBytes ?? exports.DEFAULT_MAX_OPEN_XML_ENTRY_BYTES;
    return new Promise(resolve => {
        yauzl_1.default.open(params.filePath, { lazyEntries: true }, (openError, zipFile) => {
            if (openError || !zipFile) {
                resolve({ ok: false, reason: 'invalid_file', messageKey: 'containerUnreadable' });
                return;
            }
            let entries = 0;
            let totalBytes = 0;
            let hasContentTypes = false;
            let hasRequiredEntry = false;
            let settled = false;
            const finish = (result) => {
                if (settled)
                    return;
                settled = true;
                zipFile.close();
                resolve(result);
            };
            zipFile.on('entry', entry => {
                entries += 1;
                totalBytes += entry.uncompressedSize;
                const oversizedEntryAllowance = params.oversizedEntryAllowance;
                const oversizedEntryName = oversizedEntryAllowance
                    ? entry.fileName.slice(oversizedEntryAllowance.entryDirectory.length)
                    : '';
                const isAllowedOversizedEntry = Boolean(oversizedEntryAllowance &&
                    entry.fileName.startsWith(oversizedEntryAllowance.entryDirectory) &&
                    oversizedEntryName &&
                    !oversizedEntryName.includes('/') &&
                    oversizedEntryName
                        .toLowerCase()
                        .endsWith(oversizedEntryAllowance.entryExtension.toLowerCase()));
                const allowedEntryBytes = oversizedEntryAllowance && isAllowedOversizedEntry
                    ? Math.max(maxEntryBytes, oversizedEntryAllowance.maxEntryBytes)
                    : maxEntryBytes;
                if (entry.fileName === '[Content_Types].xml')
                    hasContentTypes = true;
                if (entry.fileName.startsWith(params.requiredEntryPrefix))
                    hasRequiredEntry = true;
                if (entries > maxEntries ||
                    totalBytes > maxUncompressedBytes ||
                    entry.uncompressedSize > allowedEntryBytes) {
                    finish({ ok: false, reason: 'too_large', messageKey: 'decompressedTooLarge' });
                    return;
                }
                zipFile.readEntry();
            });
            zipFile.on('end', () => {
                finish(hasContentTypes && hasRequiredEntry
                    ? { ok: true }
                    : { ok: false, reason: 'invalid_file', messageKey: 'structureIncomplete' });
            });
            zipFile.on('error', () => {
                finish({ ok: false, reason: 'invalid_file', messageKey: 'containerDamaged' });
            });
            zipFile.readEntry();
        });
    });
}
//# sourceMappingURL=officeFileValidation.js.map