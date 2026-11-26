"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareDocumentPreview = prepareDocumentPreview;
exports.releaseDocumentPreview = releaseDocumentPreview;
exports.releaseDocumentPreviewsForOwner = releaseDocumentPreviewsForOwner;
const crypto_1 = require("crypto");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const documentPreviewFonts_1 = require("./documentPreviewFonts");
const documentPreviewSourceNormalizerWorkerRunner_1 = require("./documentPreviewSourceNormalizerWorkerRunner");
const libreOfficeRunner_1 = require("../shared/libreOfficeRunner");
const officeFileValidation_1 = require("../shared/officeFileValidation");
const officePreviewRequestRegistry_1 = require("../shared/officePreviewRequestRegistry");
const officePreviewSourceSnapshot_1 = require("../shared/officePreviewSourceSnapshot");
const officePreviewTaskQueue_1 = require("../shared/officePreviewTaskQueue");
const DOCUMENT_EXTENSIONS = new Set(['.doc', '.docx']);
const DOCUMENT_PREVIEW_PROTOCOL_VERSION = 'document-preview-v6-namespace-cjk-fonts';
const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
const CACHE_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const inFlightConversions = new Map();
const previewHandles = new Map();
let cleanupPromise = null;
let lastCleanupAt = 0;
function toAsset(absolutePath) {
    return { name: path_1.default.basename(absolutePath), absolutePath };
}
async function ensureDocumentCacheCleanup(cacheDir) {
    if (cleanupPromise)
        return cleanupPromise;
    if (Date.now() - lastCleanupAt < CACHE_CLEANUP_INTERVAL_MS)
        return;
    const protectedPaths = new Set([...inFlightConversions.keys()].map(cacheKey => path_1.default.join(cacheDir, cacheKey)));
    for (const handle of previewHandles.values()) {
        protectedPaths.add(handle.cacheDirectory);
    }
    cleanupPromise = (0, libreOfficeRunner_1.cleanupOfficePreviewCache)({ cacheDir, protectedPaths })
        .then(() => {
        lastCleanupAt = Date.now();
    })
        .catch(error => {
        electron_log_1.default.warn('[document-preview] cache cleanup failed', { error: String(error) });
    })
        .finally(() => {
        cleanupPromise = null;
    });
    return cleanupPromise;
}
async function validateDocument(sourcePath, extension) {
    if (extension !== '.doc') {
        return {
            validation: await (0, officeFileValidation_1.validateOpenXmlFile)({ filePath: sourcePath, requiredEntryPrefix: 'word/' }),
            warnings: [],
        };
    }
    const legacyValidation = await (0, officeFileValidation_1.validateLegacyOfficeFile)(sourcePath);
    if (legacyValidation.ok) {
        return { validation: legacyValidation, warnings: [] };
    }
    const openXmlValidation = await (0, officeFileValidation_1.validateOpenXmlFile)({
        filePath: sourcePath,
        requiredEntryPrefix: 'word/',
    });
    if (openXmlValidation.ok) {
        return {
            validation: openXmlValidation,
            warnings: ['docxContent'],
        };
    }
    return { validation: legacyValidation, warnings: [] };
}
async function convertDocument(params) {
    try {
        const previewPath = path_1.default.join(params.outputDirectory, 'preview.pdf');
        try {
            const stats = await promises_1.default.stat(previewPath);
            if (stats.isFile() && stats.size > 0 && (await (0, libreOfficeRunner_1.hasPdfSignature)(previewPath))) {
                const now = new Date();
                await promises_1.default.utimes(params.outputDirectory, now, now).catch(() => undefined);
                return {
                    status: 'ready',
                    source: 'converted',
                    preview: toAsset(previewPath),
                    cached: true,
                    warnings: params.warnings,
                };
            }
        }
        catch { }
        let previewSource = { sourcePath: params.sourcePath, cleanup: async () => { } };
        if (params.normalizeOpenXml) {
            try {
                previewSource = await (0, documentPreviewSourceNormalizerWorkerRunner_1.runDocumentPreviewSourceNormalizer)({
                    sourcePath: params.sourcePath,
                    outputDirectory: params.outputDirectory,
                    signal: params.signal || new AbortController().signal,
                    fontDirectory: params.fontDirectory,
                });
            }
            catch (error) {
                if (params.signal?.aborted) {
                    throw new libreOfficeRunner_1.LibreOfficeConversionError('Document normalization was cancelled', 'cancelled');
                }
                electron_log_1.default.warn('[document-preview] DOCX font preparation failed', {
                    fileName: path_1.default.basename(params.sourcePath),
                    error: String(error),
                });
                // Never publish a preview that silently falls back to machine-specific fonts.
                throw error;
            }
        }
        try {
            await (0, libreOfficeRunner_1.runLibreOfficeConversion)({
                sourcePath: previewSource.sourcePath,
                outputDirectory: params.outputDirectory,
                finalFileName: 'preview.pdf',
                outputFormat: 'pdf',
                sofficePath: params.sofficePath,
                signal: params.signal,
            });
        }
        finally {
            await previewSource.cleanup().catch(() => undefined);
        }
        if (!(await (0, libreOfficeRunner_1.hasPdfSignature)(previewPath))) {
            throw new Error('LibreOffice produced an invalid PDF file');
        }
        return {
            status: 'ready',
            source: 'converted',
            preview: toAsset(previewPath),
            cached: false,
            warnings: params.warnings,
        };
    }
    catch (error) {
        const rawReason = error instanceof libreOfficeRunner_1.LibreOfficeConversionError ? error.reason : 'conversion_failed';
        const reason = rawReason === 'cancelled' ? 'conversion_failed' : rawReason;
        if (rawReason !== 'cancelled') {
            electron_log_1.default.warn('[document-preview] LibreOffice conversion failed', {
                fileName: path_1.default.basename(params.sourcePath),
                reason,
            });
        }
        return {
            status: 'error',
            reason,
            messageKey: reason === 'timeout'
                ? 'documentTimeout'
                : reason === 'password_required'
                    ? 'documentPasswordRequired'
                    : 'documentConversionFailed',
        };
    }
}
async function prepareDocumentPreviewInternal(params) {
    const extension = path_1.default.extname(params.sourcePath).toLowerCase();
    if (params.signal.aborted) {
        return { status: 'error', reason: 'conversion_failed', messageKey: 'documentFailed' };
    }
    if (!DOCUMENT_EXTENSIONS.has(extension)) {
        return { status: 'error', reason: 'invalid_file', messageKey: 'unsupportedDocument' };
    }
    const sourcePath = await (0, libreOfficeRunner_1.resolveSafeOfficeFile)(params.workspaceRoot, params.sourcePath);
    if (!sourcePath) {
        return { status: 'error', reason: 'invalid_file', messageKey: 'documentMissing' };
    }
    const stats = await promises_1.default.stat(sourcePath);
    if (stats.size > MAX_DOCUMENT_BYTES) {
        return {
            status: 'error',
            reason: 'invalid_file',
            messageKey: 'documentTooLarge',
        };
    }
    const snapshot = await (0, officePreviewSourceSnapshot_1.createOfficePreviewSourceSnapshot)({
        workspaceRoot: params.workspaceRoot,
        sourcePath,
        snapshotRoot: params.cacheDir,
        maxBytes: MAX_DOCUMENT_BYTES,
        signal: params.signal,
    });
    let snapshotOwnedByJob = false;
    try {
        const { validation, warnings } = await validateDocument(snapshot.temporaryPath, extension);
        if (!validation.ok) {
            return {
                status: 'error',
                reason: validation.reason === 'password_required' ? 'password_required' : 'invalid_file',
                messageKey: validation.messageKey,
            };
        }
        const companion = await (0, libreOfficeRunner_1.findOfficeCompanionPdf)(params.workspaceRoot, sourcePath);
        if (companion) {
            return {
                status: 'ready',
                source: 'companion',
                preview: toAsset(companion),
                cached: false,
                warnings,
            };
        }
        let sofficePath = params.sofficePath;
        let sofficeVersion = params.sofficeVersion;
        if (!sofficePath && params.resolveSoffice) {
            const resolvedSoffice = await params.resolveSoffice();
            sofficePath = resolvedSoffice.path;
            sofficeVersion = resolvedSoffice.version;
        }
        if (!sofficePath) {
            return {
                status: 'unavailable',
                reason: 'libreoffice_missing',
                messageKey: 'componentMissing',
            };
        }
        await ensureDocumentCacheCleanup(params.cacheDir);
        const normalizeOpenXml = extension === '.docx' || warnings.includes('docxContent');
        const fontDirectory = normalizeOpenXml
            ? (0, documentPreviewFonts_1.documentPreviewFontDirectory)(electron_1.app.getAppPath(), electron_1.app.isPackaged)
            : undefined;
        const fontFingerprint = fontDirectory
            ? await (0, documentPreviewFonts_1.documentPreviewFontFingerprint)(fontDirectory)
            : '';
        const cacheKey = await (0, libreOfficeRunner_1.getOfficePreviewCacheKey)({
            sourcePath: snapshot.temporaryPath,
            sourceIdentity: snapshot.originalRealPath,
            sourceDigest: snapshot.sha256,
            sourceSize: snapshot.size,
            sourceMtimeMs: snapshot.sourceMtimeMs,
            converterPath: sofficePath,
            converterVersion: sofficeVersion,
            protocolVersion: `${DOCUMENT_PREVIEW_PROTOCOL_VERSION}\n${fontFingerprint}`,
        });
        const outputDirectory = path_1.default.join(params.cacheDir, cacheKey);
        let job = inFlightConversions.get(cacheKey);
        while (job?.controller.signal.aborted) {
            try {
                await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, `${params.consumerId}:settlement`, params.signal);
            }
            catch (error) {
                if (params.signal.aborted)
                    throw error;
            }
            job = inFlightConversions.get(cacheKey);
        }
        if (!job) {
            const controller = new AbortController();
            const promise = convertDocument({
                sourcePath: snapshot.temporaryPath,
                outputDirectory,
                sofficePath,
                warnings,
                normalizeOpenXml,
                fontDirectory,
                signal: controller.signal,
            }).finally(async () => {
                await snapshot.cleanup().catch(() => undefined);
                if (inFlightConversions.get(cacheKey)?.controller === controller) {
                    inFlightConversions.delete(cacheKey);
                }
            });
            job = { controller, consumers: new Set(), promise };
            inFlightConversions.set(cacheKey, job);
            snapshotOwnedByJob = true;
        }
        try {
            return await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, params.consumerId, params.signal);
        }
        catch (error) {
            if (error instanceof officePreviewTaskQueue_1.OfficePreviewTaskError && error.code === 'cancelled') {
                return { status: 'error', reason: 'conversion_failed', messageKey: 'documentFailed' };
            }
            throw error;
        }
    }
    finally {
        if (!snapshotOwnedByJob)
            await snapshot.cleanup().catch(() => undefined);
    }
}
async function prepareDocumentPreview(params) {
    const ownerWebContentsId = params.ownerWebContentsId ?? -1;
    const previewRequestId = params.requestId || (0, crypto_1.randomUUID)();
    const result = await prepareDocumentPreviewInternal({
        ...params,
        consumerId: `${ownerWebContentsId}:${previewRequestId}`,
        signal: params.signal || new AbortController().signal,
    });
    if (result.status !== 'ready' || result.source !== 'converted')
        return result;
    const previewId = (0, crypto_1.randomUUID)();
    previewHandles.set(previewId, {
        cacheDirectory: path_1.default.dirname(result.preview.absolutePath),
        ownerWebContentsId,
    });
    return { ...result, previewId };
}
function releaseDocumentPreview(previewId, ownerWebContentsId) {
    const handle = previewHandles.get(previewId);
    if (!handle || handle.ownerWebContentsId !== ownerWebContentsId)
        return false;
    return previewHandles.delete(previewId);
}
function releaseDocumentPreviewsForOwner(ownerWebContentsId) {
    let released = 0;
    for (const [previewId, handle] of previewHandles) {
        if (handle.ownerWebContentsId !== ownerWebContentsId)
            continue;
        if (previewHandles.delete(previewId))
            released += 1;
    }
    return released;
}
//# sourceMappingURL=documentPreviewManager.js.map