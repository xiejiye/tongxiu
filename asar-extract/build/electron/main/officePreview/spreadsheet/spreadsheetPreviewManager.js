"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpreadsheetPreviewExpiredError = void 0;
exports.prepareSpreadsheetPreview = prepareSpreadsheetPreview;
exports.getSpreadsheetPreviewSheet = getSpreadsheetPreviewSheet;
exports.releaseSpreadsheetPreview = releaseSpreadsheetPreview;
exports.releaseSpreadsheetPreviewsForOwner = releaseSpreadsheetPreviewsForOwner;
const crypto_1 = require("crypto");
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const spreadsheetPreviewWorkerRunner_1 = require("./spreadsheetPreviewWorkerRunner");
const spreadsheetStreamingPreview_1 = require("./spreadsheetStreamingPreview");
const libreOfficeRunner_1 = require("../shared/libreOfficeRunner");
const officeFileValidation_1 = require("../shared/officeFileValidation");
const officePreviewRequestRegistry_1 = require("../shared/officePreviewRequestRegistry");
const officePreviewSourceSnapshot_1 = require("../shared/officePreviewSourceSnapshot");
const officePreviewTaskQueue_1 = require("../shared/officePreviewTaskQueue");
const types_1 = require("../shared/types");
const SPREADSHEET_PREVIEW_PROTOCOL_VERSION = 'spreadsheet-preview-v36-cell-compatibility';
const SPREADSHEET_EXTENSIONS = new Set(['.xls', '.xlsx']);
const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
const HANDLE_TTL_MS = 30 * 60 * 1000;
const CACHE_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
async function validateSpreadsheetOpenXmlForPreview(filePath, limits) {
    try {
        return await (0, spreadsheetStreamingPreview_1.inspectSpreadsheetZipForPreview)(filePath, limits);
    }
    catch {
        return {
            validation: await (0, officeFileValidation_1.validateOpenXmlFile)({
                filePath,
                requiredEntryPrefix: 'xl/',
            }),
        };
    }
}
const previewHandles = new Map();
const inFlightPreparations = new Map();
const inFlightSheetPreparations = new Map();
const streamingSheetTaskQueue = new officePreviewTaskQueue_1.OfficePreviewTaskQueue(1, 8);
let cleanupPromise = null;
let lastCleanupAt = 0;
class SpreadsheetPreviewExpiredError extends Error {
    code = 'preview_expired';
    constructor() {
        super('Spreadsheet preview has expired');
        this.name = 'SpreadsheetPreviewExpiredError';
    }
}
exports.SpreadsheetPreviewExpiredError = SpreadsheetPreviewExpiredError;
function toAsset(absolutePath) {
    return { name: path_1.default.basename(absolutePath), absolutePath };
}
async function ensureSpreadsheetCacheCleanup(cacheDir) {
    if (cleanupPromise)
        return cleanupPromise;
    if (Date.now() - lastCleanupAt < CACHE_CLEANUP_INTERVAL_MS)
        return;
    const protectedPaths = new Set([...inFlightPreparations.keys()].map(cacheKey => path_1.default.join(cacheDir, cacheKey)));
    for (const handle of previewHandles.values()) {
        protectedPaths.add(path_1.default.dirname(handle.workbookDirectory));
    }
    for (const job of inFlightSheetPreparations.values()) {
        protectedPaths.add(path_1.default.dirname(job.workbookDirectory));
    }
    cleanupPromise = (0, libreOfficeRunner_1.cleanupOfficePreviewCache)({ cacheDir, protectedPaths })
        .then(() => {
        lastCleanupAt = Date.now();
    })
        .catch(error => {
        electron_log_1.default.warn('[spreadsheet-preview] cache cleanup failed', { error: String(error) });
    })
        .finally(() => {
        cleanupPromise = null;
    });
    return cleanupPromise;
}
async function readCachedMetadata(workbookDirectory) {
    try {
        const metadata = JSON.parse(await promises_1.default.readFile(path_1.default.join(workbookDirectory, 'manifest.json'), 'utf8'));
        if (metadata.protocolVersion !== SPREADSHEET_PREVIEW_PROTOCOL_VERSION)
            return null;
        const activeSheet = metadata.sheets.find(sheet => sheet.id === metadata.activeSheetId);
        if (!activeSheet)
            return null;
        const requiredSheets = metadata.loadingMode === 'lazy' ? [] : metadata.sheets;
        await Promise.all(requiredSheets.map(sheet => promises_1.default.access(path_1.default.join(workbookDirectory, `${sheet.id}.json`))));
        const now = new Date();
        await promises_1.default.utimes(path_1.default.dirname(workbookDirectory), now, now).catch(() => undefined);
        const { protocolVersion: _protocolVersion, ...manifest } = metadata;
        return manifest;
    }
    catch {
        return null;
    }
}
async function prepareParsedWorkbook(params) {
    const workbookDirectory = path_1.default.join(params.cacheDirectory, 'workbook');
    const cached = await readCachedMetadata(workbookDirectory);
    if (cached) {
        return {
            metadata: cached,
            workbookDirectory,
            cached: true,
            parseSourcePath: params.sourcePath,
        };
    }
    await promises_1.default.mkdir(params.cacheDirectory, { recursive: true });
    const stagingDirectory = await promises_1.default.mkdtemp(path_1.default.join(params.cacheDirectory, '.tmp-workbook-'));
    try {
        const zipProfile = params.zipProfile || (await (0, spreadsheetStreamingPreview_1.inspectSpreadsheetZip)(params.sourcePath));
        const workerInput = {
            filePath: params.sourcePath,
            outputDirectory: stagingDirectory,
            sourceExtension: params.sourceExtension,
            protocolVersion: SPREADSHEET_PREVIEW_PROTOCOL_VERSION,
            limits: params.limits,
        };
        const routeReason = (0, spreadsheetStreamingPreview_1.getSpreadsheetPreviewRouteReason)(zipProfile, params.limits);
        electron_log_1.default.info?.('[spreadsheet-preview] selected parse route', {
            tier: params.limits.tier,
            workerMemoryMb: params.limits.workerMemoryMb,
            initialRoute: routeReason ? 'streaming-manifest' : 'workbook',
            finalRoute: routeReason ? 'streaming-manifest' : 'workbook',
            reason: routeReason || 'within_full_parse_budget',
            entryCount: zipProfile.entryCount,
            totalUncompressedBytes: zipProfile.totalUncompressedBytes,
            worksheetCount: zipProfile.worksheetCount,
            worksheetBytes: zipProfile.worksheetBytes,
            maxWorksheetBytes: zipProfile.maxWorksheetBytes,
            sharedStringBytes: zipProfile.sharedStringBytes,
            estimatedCellCount: zipProfile.estimatedCellCount,
        });
        let metadata;
        if (routeReason) {
            metadata = await params.runWorker({ ...workerInput, operation: 'streaming-manifest' }, params.signal);
        }
        else {
            try {
                metadata = await params.runWorker(workerInput, params.signal);
            }
            catch (error) {
                if (error?.code !== 'ERR_WORKER_OUT_OF_MEMORY')
                    throw error;
                await promises_1.default.rm(stagingDirectory, { recursive: true, force: true });
                await promises_1.default.mkdir(stagingDirectory, { recursive: true });
                electron_log_1.default.warn('[spreadsheet-preview] retrying worker through streaming route', {
                    tier: params.limits.tier,
                    workerMemoryMb: params.limits.workerMemoryMb,
                    initialRoute: 'workbook',
                    finalRoute: 'streaming-manifest',
                    reason: 'worker_oom_retry',
                    retryCount: 1,
                });
                metadata = await params.runWorker({ ...workerInput, operation: 'streaming-manifest' }, params.signal);
            }
        }
        await promises_1.default.rm(workbookDirectory, { recursive: true, force: true });
        await promises_1.default.rename(stagingDirectory, workbookDirectory);
        return {
            metadata,
            workbookDirectory,
            cached: false,
            parseSourcePath: params.sourcePath,
        };
    }
    finally {
        await promises_1.default.rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
}
async function prepareWorkbook(params) {
    let parseSourcePath = params.sourcePath;
    let zipProfile = params.zipProfile;
    if (params.sourceExtension === '.xls') {
        const convertedPath = path_1.default.join(params.cacheDirectory, 'source.xlsx');
        try {
            const convertedStats = await promises_1.default.stat(convertedPath);
            if (!convertedStats.isFile() || convertedStats.size === 0)
                throw new Error('empty cache');
        }
        catch {
            await (0, libreOfficeRunner_1.runLibreOfficeConversion)({
                sourcePath: params.sourcePath,
                outputDirectory: params.cacheDirectory,
                finalFileName: 'source.xlsx',
                outputFormat: 'xlsx',
                sofficePath: params.sofficePath,
                signal: params.signal,
            });
        }
        parseSourcePath = convertedPath;
        const converted = await validateSpreadsheetOpenXmlForPreview(parseSourcePath, params.limits);
        zipProfile = converted.zipProfile;
        if (!converted.validation.ok)
            throw new Error('LibreOffice produced an invalid XLSX file');
    }
    return prepareParsedWorkbook({
        sourcePath: parseSourcePath,
        sourceExtension: params.sourceExtension,
        cacheDirectory: params.cacheDirectory,
        signal: params.signal,
        runWorker: params.runWorker,
        limits: params.limits,
        zipProfile,
    });
}
function pruneExpiredHandles() {
    const now = Date.now();
    for (const [previewId, handle] of previewHandles) {
        if (handle.expiresAt > now)
            continue;
        previewHandles.delete(previewId);
    }
}
async function readSheetJson(handle, sheetId, signal) {
    if (signal?.aborted) {
        throw new officePreviewTaskQueue_1.OfficePreviewTaskError('Spreadsheet preview request was cancelled', 'cancelled');
    }
    if (!handle.manifest.sheets.some(sheet => sheet.id === sheetId)) {
        throw new Error('Spreadsheet preview sheet is not available');
    }
    const sheetPath = path_1.default.join(handle.workbookDirectory, `${sheetId}.json`);
    const stats = await promises_1.default.stat(sheetPath);
    if (!stats.isFile() ||
        stats.size > Math.min(types_1.MAX_PREVIEW_SHEET_JSON_BYTES, handle.limits.maxSheetPayloadBytes)) {
        throw new Error('Spreadsheet preview sheet exceeds the transfer limit');
    }
    let payload;
    try {
        payload = await promises_1.default.readFile(sheetPath, { encoding: 'utf8', signal });
    }
    catch (error) {
        if (signal?.aborted || error.code === 'ABORT_ERR') {
            throw new officePreviewTaskQueue_1.OfficePreviewTaskError('Spreadsheet preview request was cancelled', 'cancelled');
        }
        throw error;
    }
    if (signal?.aborted) {
        throw new officePreviewTaskQueue_1.OfficePreviewTaskError('Spreadsheet preview request was cancelled', 'cancelled');
    }
    handle.expiresAt = Date.now() + HANDLE_TTL_MS;
    return payload;
}
async function pruneInactiveLazySheetCache(handle, activeSheetId) {
    if (handle.manifest.loadingMode !== 'lazy')
        return;
    await Promise.all(handle.manifest.sheets
        .filter(sheet => sheet.id !== activeSheetId)
        .map(sheet => promises_1.default
        .rm(path_1.default.join(handle.workbookDirectory, `${sheet.id}.json`), { force: true })
        .catch(() => undefined)));
}
function toErrorResult(error) {
    const code = error?.code;
    if (code === 'password_required') {
        return {
            status: 'error',
            reason: 'password_required',
            messageKey: 'workbookPasswordRequired',
        };
    }
    if (code === 'too_large') {
        return { status: 'error', reason: 'too_large', messageKey: 'workbookTooLarge' };
    }
    if (code === 'ERR_WORKER_OUT_OF_MEMORY') {
        return { status: 'error', reason: 'too_large', messageKey: 'workbookMemoryLimit' };
    }
    if (code === 'timeout') {
        return { status: 'error', reason: 'timeout', messageKey: 'workbookTimeout' };
    }
    if (code === 'busy') {
        return { status: 'error', reason: 'parse_failed', messageKey: 'workbookBusy' };
    }
    if (code === 'cancelled') {
        return { status: 'error', reason: 'parse_failed', messageKey: 'workbookFailed' };
    }
    if (error instanceof libreOfficeRunner_1.LibreOfficeConversionError) {
        if (error.reason === 'password_required') {
            return {
                status: 'error',
                reason: 'password_required',
                messageKey: 'workbookPasswordRequired',
            };
        }
        return {
            status: 'error',
            reason: error.reason === 'timeout' ? 'timeout' : 'conversion_failed',
            messageKey: error.reason === 'timeout' ? 'legacyWorkbookTimeout' : 'legacyWorkbookConversionFailed',
        };
    }
    return { status: 'error', reason: 'parse_failed', messageKey: 'workbookParseFailed' };
}
async function withCompanionFallback(workspaceRoot, sourcePath, errorResult) {
    const companion = await (0, libreOfficeRunner_1.findOfficeCompanionPdf)(workspaceRoot, sourcePath);
    return companion
        ? {
            status: 'ready',
            mode: 'pdf',
            preview: toAsset(companion),
            cached: false,
        }
        : errorResult;
}
async function installSpreadsheetSourceSnapshot(params) {
    const snapshotPath = path_1.default.join(params.cacheDirectory, `original-source${params.extension}`);
    await promises_1.default.mkdir(params.cacheDirectory, { recursive: true });
    try {
        await promises_1.default.rename(params.temporaryPath, snapshotPath);
    }
    catch (error) {
        if (!['EEXIST', 'EPERM'].includes(error.code || ''))
            throw error;
        await promises_1.default.access(snapshotPath);
    }
    return snapshotPath;
}
async function prepareSpreadsheetPreviewInternal(params) {
    pruneExpiredHandles();
    if (params.signal.aborted) {
        return { status: 'error', reason: 'parse_failed', messageKey: 'workbookFailed' };
    }
    const extension = path_1.default.extname(params.sourcePath).toLowerCase();
    const limits = params.limits ||
        (0, types_1.resolveSpreadsheetPreviewLimits)({
            logicalCores: os_1.default.cpus().length,
            totalMemoryBytes: os_1.default.totalmem(),
        });
    if (!SPREADSHEET_EXTENSIONS.has(extension)) {
        return { status: 'error', reason: 'invalid_file', messageKey: 'unsupportedWorkbook' };
    }
    const sourcePath = await (0, libreOfficeRunner_1.resolveSafeOfficeFile)(params.workspaceRoot, params.sourcePath);
    if (!sourcePath) {
        return { status: 'error', reason: 'invalid_file', messageKey: 'workbookMissing' };
    }
    const stats = await promises_1.default.stat(sourcePath);
    if (stats.size > MAX_SOURCE_BYTES) {
        return withCompanionFallback(params.workspaceRoot, sourcePath, {
            status: 'error',
            reason: 'too_large',
            messageKey: 'workbookFileTooLarge',
        });
    }
    await ensureSpreadsheetCacheCleanup(params.cacheDir);
    const snapshot = await (0, officePreviewSourceSnapshot_1.createOfficePreviewSourceSnapshot)({
        workspaceRoot: params.workspaceRoot,
        sourcePath,
        snapshotRoot: params.cacheDir,
        maxBytes: MAX_SOURCE_BYTES,
        signal: params.signal,
    });
    try {
        const sourceExtension = extension;
        let sourceZipProfile;
        let validation;
        if (extension === '.xls') {
            validation = await (0, officeFileValidation_1.validateLegacyOfficeFile)(snapshot.temporaryPath);
        }
        else {
            const validated = await validateSpreadsheetOpenXmlForPreview(snapshot.temporaryPath, limits);
            validation = validated.validation;
            sourceZipProfile = validated.zipProfile;
        }
        if (!validation.ok) {
            return withCompanionFallback(params.workspaceRoot, sourcePath, {
                status: 'error',
                reason: validation.reason,
                messageKey: validation.messageKey,
            });
        }
        let sofficePath = params.sofficePath;
        let sofficeVersion = params.sofficeVersion;
        if (extension === '.xls' && !sofficePath && params.resolveSoffice) {
            const resolvedSoffice = await params.resolveSoffice();
            sofficePath = resolvedSoffice.path;
            sofficeVersion = resolvedSoffice.version;
        }
        if (extension === '.xls' && !sofficePath) {
            return withCompanionFallback(params.workspaceRoot, sourcePath, {
                status: 'unavailable',
                reason: 'libreoffice_missing',
                messageKey: 'xlsComponentRequired',
            });
        }
        const cacheKey = await (0, libreOfficeRunner_1.getOfficePreviewCacheKey)({
            sourcePath: snapshot.temporaryPath,
            sourceIdentity: snapshot.originalRealPath,
            sourceDigest: snapshot.sha256,
            sourceSize: snapshot.size,
            sourceMtimeMs: snapshot.sourceMtimeMs,
            converterPath: extension === '.xls' ? sofficePath : null,
            converterVersion: extension === '.xls' ? sofficeVersion : null,
            protocolVersion: `${SPREADSHEET_PREVIEW_PROTOCOL_VERSION}-${limits.tier}`,
        });
        const cacheDirectory = path_1.default.join(params.cacheDir, cacheKey);
        const snapshotPath = await installSpreadsheetSourceSnapshot({
            temporaryPath: snapshot.temporaryPath,
            cacheDirectory,
            extension: sourceExtension,
        });
        let job = inFlightPreparations.get(cacheKey);
        while (job?.controller.signal.aborted) {
            try {
                await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, `${params.consumerId}:settlement`, params.signal);
            }
            catch (error) {
                if (params.signal.aborted)
                    throw error;
            }
            job = inFlightPreparations.get(cacheKey);
        }
        if (!job) {
            const controller = new AbortController();
            const promise = prepareWorkbook({
                sourcePath: snapshotPath,
                sourceExtension,
                cacheDirectory,
                sofficePath,
                signal: controller.signal,
                runWorker: params.runWorker,
                limits,
                zipProfile: sourceZipProfile,
            }).finally(() => {
                if (inFlightPreparations.get(cacheKey)?.controller === controller) {
                    inFlightPreparations.delete(cacheKey);
                }
            });
            void promise.catch(() => undefined);
            job = { controller, consumers: new Set(), promise };
            inFlightPreparations.set(cacheKey, job);
        }
        const prepared = await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, params.consumerId, params.signal);
        electron_log_1.default.info?.('[spreadsheet-preview] preparation completed', {
            tier: limits.tier,
            loadingMode: prepared.metadata.loadingMode,
            sheetCount: prepared.metadata.sheets.length,
            totalPayloadBytes: prepared.metadata.totalPayloadBytes || 0,
            uncachedFormulaCount: prepared.metadata.uncachedFormulaCount || 0,
            cached: prepared.cached,
        });
        const previewId = (0, crypto_1.randomUUID)();
        const manifest = { previewId, ...prepared.metadata };
        const handle = {
            workbookDirectory: prepared.workbookDirectory,
            manifest,
            ownerWebContentsId: params.ownerWebContentsId,
            expiresAt: Date.now() + HANDLE_TTL_MS,
            parseSourcePath: prepared.parseSourcePath,
            sourceExtension,
            limits,
            runWorker: params.runWorker,
        };
        previewHandles.set(previewId, handle);
        try {
            if (manifest.loadingMode === 'lazy') {
                return {
                    status: 'ready',
                    mode: 'workbook',
                    manifest: { ...manifest, loadingMode: 'lazy' },
                    cached: prepared.cached,
                };
            }
            const eagerManifest = { ...manifest, loadingMode: 'eager' };
            handle.manifest = eagerManifest;
            return {
                status: 'ready',
                mode: 'workbook',
                manifest: eagerManifest,
                sheetJson: await readSheetJson(handle, manifest.activeSheetId, params.signal),
                cached: prepared.cached,
            };
        }
        catch (error) {
            previewHandles.delete(previewId);
            throw error;
        }
    }
    catch (error) {
        if (error?.code !== 'cancelled') {
            electron_log_1.default.warn('[spreadsheet-preview] preparation failed', {
                fileName: path_1.default.basename(sourcePath),
                code: error?.code,
            });
        }
        const errorResult = toErrorResult(error);
        return error?.code === 'cancelled'
            ? errorResult
            : withCompanionFallback(params.workspaceRoot, sourcePath, errorResult);
    }
    finally {
        await snapshot.cleanup().catch(() => undefined);
    }
}
async function prepareSpreadsheetPreview(params) {
    const previewRequestId = params.requestId || (0, crypto_1.randomUUID)();
    return prepareSpreadsheetPreviewInternal({
        ...params,
        consumerId: `${params.ownerWebContentsId}:${previewRequestId}`,
        signal: params.signal || new AbortController().signal,
        runWorker: params.runWorker || spreadsheetPreviewWorkerRunner_1.runSpreadsheetPreviewWorker,
    });
}
async function getSpreadsheetPreviewSheet(params) {
    pruneExpiredHandles();
    const handle = previewHandles.get(params.previewId);
    if (!handle)
        throw new SpreadsheetPreviewExpiredError();
    if (handle.ownerWebContentsId !== params.ownerWebContentsId) {
        throw new Error('Spreadsheet preview belongs to another window');
    }
    try {
        const serialized = await readSheetJson(handle, params.sheetId, params.signal);
        await pruneInactiveLazySheetCache(handle, params.sheetId);
        return serialized;
    }
    catch (error) {
        if (error.code !== 'ENOENT' ||
            handle.manifest.loadingMode !== 'lazy') {
            throw error;
        }
    }
    await pruneInactiveLazySheetCache(handle, params.sheetId);
    const jobKey = `${handle.workbookDirectory}\0${params.sheetId}`;
    let job = inFlightSheetPreparations.get(jobKey);
    if (!job) {
        const controller = new AbortController();
        const promise = streamingSheetTaskQueue
            .run(() => handle.runWorker({
            filePath: handle.parseSourcePath,
            outputDirectory: handle.workbookDirectory,
            sourceExtension: handle.sourceExtension,
            protocolVersion: SPREADSHEET_PREVIEW_PROTOCOL_VERSION,
            limits: handle.limits,
            operation: 'streaming-sheet',
            sheetId: params.sheetId,
        }, controller.signal), controller.signal)
            .finally(() => {
            if (inFlightSheetPreparations.get(jobKey)?.controller === controller) {
                inFlightSheetPreparations.delete(jobKey);
            }
        });
        void promise.catch(() => undefined);
        job = {
            controller,
            consumers: new Set(),
            promise,
            workbookDirectory: handle.workbookDirectory,
        };
        inFlightSheetPreparations.set(jobKey, job);
    }
    const metadata = await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, `${params.ownerWebContentsId}:${params.requestId || (0, crypto_1.randomUUID)()}`, params.signal || new AbortController().signal);
    handle.manifest = { previewId: params.previewId, ...metadata };
    const serialized = await readSheetJson(handle, params.sheetId, params.signal);
    await pruneInactiveLazySheetCache(handle, params.sheetId);
    return serialized;
}
function releaseSpreadsheetPreview(previewId, ownerWebContentsId) {
    const handle = previewHandles.get(previewId);
    if (!handle || handle.ownerWebContentsId !== ownerWebContentsId)
        return false;
    return previewHandles.delete(previewId);
}
function releaseSpreadsheetPreviewsForOwner(ownerWebContentsId) {
    let released = 0;
    for (const [previewId, handle] of previewHandles) {
        if (handle.ownerWebContentsId !== ownerWebContentsId)
            continue;
        if (previewHandles.delete(previewId))
            released += 1;
    }
    return released;
}
//# sourceMappingURL=spreadsheetPreviewManager.js.map