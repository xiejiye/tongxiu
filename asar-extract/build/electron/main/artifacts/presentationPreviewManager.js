"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLibreOfficeProfileDirectory = void 0;
exports.findPresentationCompanionPreview = findPresentationCompanionPreview;
exports.preparePresentationPreview = preparePresentationPreview;
const crypto_1 = require("crypto");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const libreOfficeRunner_1 = require("../officePreview/shared/libreOfficeRunner");
const officePreviewRequestRegistry_1 = require("../officePreview/shared/officePreviewRequestRegistry");
const officePreviewTaskQueue_1 = require("../officePreview/shared/officePreviewTaskQueue");
const PRESENTATION_EXTENSIONS = new Set(['.ppt', '.pptx']);
const SLIDE_IMAGE_PATTERN = /^slide[-_ ]?(\d+)\.(png|jpe?g|webp)$/i;
const inFlightConversions = new Map();
var libreOfficeRunner_2 = require("../officePreview/shared/libreOfficeRunner");
Object.defineProperty(exports, "createLibreOfficeProfileDirectory", { enumerable: true, get: function () { return libreOfficeRunner_2.createLibreOfficeProfileDirectory; } });
async function resolveSafeFile(workspaceRoot, candidate) {
    return (0, libreOfficeRunner_1.resolveSafeOfficeFile)(workspaceRoot, candidate);
}
function toAsset(absolutePath) {
    return {
        name: path_1.default.basename(absolutePath),
        absolutePath,
    };
}
function getSlideNumber(fileName) {
    const match = fileName.match(SLIDE_IMAGE_PATTERN);
    return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}
async function collectSlideImages(workspaceRoot, directoryPath) {
    let dirents;
    try {
        dirents = await promises_1.default.readdir(directoryPath, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const candidates = dirents
        .filter(dirent => dirent.isFile() && SLIDE_IMAGE_PATTERN.test(dirent.name))
        .sort((a, b) => {
        const numberDiff = getSlideNumber(a.name) - getSlideNumber(b.name);
        return numberDiff || a.name.localeCompare(b.name, undefined, { numeric: true });
    });
    const slides = [];
    for (const candidate of candidates) {
        const safePath = await resolveSafeFile(workspaceRoot, path_1.default.join(directoryPath, candidate.name));
        if (safePath)
            slides.push(toAsset(safePath));
    }
    return slides;
}
async function findFirstSafeFile(workspaceRoot, candidates) {
    for (const candidate of candidates) {
        const safePath = await resolveSafeFile(workspaceRoot, candidate);
        if (safePath)
            return toAsset(safePath);
    }
    return undefined;
}
async function findPresentationCompanionPreview(params) {
    const sourcePath = await resolveSafeFile(params.workspaceRoot, params.sourcePath);
    if (!sourcePath)
        return null;
    const sourceDirectory = path_1.default.dirname(sourcePath);
    const sourceBaseName = path_1.default.basename(sourcePath, path_1.default.extname(sourcePath));
    const sourceDirents = await promises_1.default.readdir(sourceDirectory, { withFileTypes: true });
    const presentationCount = sourceDirents.filter(dirent => dirent.isFile() && PRESENTATION_EXTENSIONS.has(path_1.default.extname(dirent.name).toLowerCase())).length;
    const canUseGenericCompanions = presentationCount === 1;
    const exactHtml = await findFirstSafeFile(params.workspaceRoot, [
        path_1.default.join(sourceDirectory, `${sourceBaseName}.html`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}.preview.html`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}-preview.html`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}_preview.html`),
    ]);
    const html = exactHtml ||
        (canUseGenericCompanions
            ? await findFirstSafeFile(params.workspaceRoot, [path_1.default.join(sourceDirectory, 'deck.html')])
            : undefined);
    const exactSlideDirectories = [
        path_1.default.join(sourceDirectory, `${sourceBaseName}.slides`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}-slides`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}_slides`),
    ];
    const slideDirectories = canUseGenericCompanions
        ? [...exactSlideDirectories, path_1.default.join(sourceDirectory, 'slides')]
        : exactSlideDirectories;
    for (const slideDirectory of slideDirectories) {
        const slides = await collectSlideImages(params.workspaceRoot, slideDirectory);
        if (slides.length) {
            return {
                status: 'ready',
                mode: 'slides',
                source: 'companion',
                slides,
                html,
                cached: false,
            };
        }
    }
    const pdf = await findFirstSafeFile(params.workspaceRoot, [
        path_1.default.join(sourceDirectory, `${sourceBaseName}.pdf`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}.preview.pdf`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}-preview.pdf`),
        path_1.default.join(sourceDirectory, `${sourceBaseName}_preview.pdf`),
    ]);
    if (pdf) {
        return {
            status: 'ready',
            mode: 'pdf',
            source: 'companion',
            preview: pdf,
            cached: false,
        };
    }
    if (html) {
        return {
            status: 'ready',
            mode: 'html',
            source: 'companion',
            preview: html,
            cached: false,
        };
    }
    return null;
}
async function getConversionCacheKey(sourcePath, sofficePath) {
    const [realPath, stats] = await Promise.all([promises_1.default.realpath(sourcePath), promises_1.default.stat(sourcePath)]);
    let converterIdentity = sofficePath;
    try {
        const [realConverterPath, converterStats] = await Promise.all([
            promises_1.default.realpath(sofficePath),
            promises_1.default.stat(sofficePath),
        ]);
        converterIdentity = `${realConverterPath}\n${converterStats.size}\n${converterStats.mtimeMs}`;
    }
    catch {
        // Falling back to the configured converter path keeps cache identity deterministic.
    }
    return (0, crypto_1.createHash)('sha256')
        .update(`${realPath}\n${stats.size}\n${stats.mtimeMs}\n${converterIdentity}`)
        .digest('hex');
}
async function convertPresentationToPdf(params) {
    const outputDirectory = path_1.default.join(params.cacheDir, params.cacheKey);
    const previewPath = path_1.default.join(outputDirectory, 'preview.pdf');
    try {
        const existing = await promises_1.default.stat(previewPath);
        if (existing.isFile()) {
            return {
                status: 'ready',
                mode: 'pdf',
                source: 'converted',
                preview: toAsset(previewPath),
                cached: true,
            };
        }
    }
    catch {
        // A missing cache entry is the ordinary first-conversion path.
    }
    try {
        await (0, libreOfficeRunner_1.runLibreOfficeConversion)({
            sourcePath: params.sourcePath,
            outputDirectory,
            finalFileName: 'preview.pdf',
            outputFormat: 'pdf',
            sofficePath: params.sofficePath,
            signal: params.signal,
        });
        return {
            status: 'ready',
            mode: 'pdf',
            source: 'converted',
            preview: toAsset(previewPath),
            cached: false,
        };
    }
    catch (error) {
        if (!(error instanceof libreOfficeRunner_1.LibreOfficeConversionError && error.reason === 'cancelled')) {
            electron_log_1.default.warn('[presentation-preview] LibreOffice conversion failed', {
                sourcePath: params.sourcePath,
                error: String(error),
            });
        }
        return {
            status: 'error',
            mode: 'none',
            source: 'none',
            reason: 'conversion_failed',
            message: 'LibreOffice 无法生成此演示文稿的预览。',
        };
    }
}
async function preparePresentationPreview(params) {
    const signal = params.signal || new AbortController().signal;
    if (signal.aborted) {
        return {
            status: 'error',
            mode: 'none',
            source: 'none',
            reason: 'conversion_failed',
            message: '演示文稿预览已取消。',
        };
    }
    const extension = path_1.default.extname(params.sourcePath).toLowerCase();
    if (!PRESENTATION_EXTENSIONS.has(extension)) {
        return {
            status: 'error',
            mode: 'none',
            source: 'none',
            reason: 'invalid_file',
            message: '当前文件不是支持的演示文稿格式。',
        };
    }
    const sourcePath = await resolveSafeFile(params.workspaceRoot, params.sourcePath);
    if (!sourcePath) {
        return {
            status: 'error',
            mode: 'none',
            source: 'none',
            reason: 'invalid_file',
            message: '演示文稿不存在或已被移动。',
        };
    }
    const companion = await findPresentationCompanionPreview({
        sourcePath,
        workspaceRoot: params.workspaceRoot,
    });
    if (!params.sofficePath) {
        if (companion)
            return companion;
        return {
            status: 'unavailable',
            mode: 'none',
            source: 'none',
            reason: 'libreoffice_missing',
            message: '未检测到 LibreOffice 预览插件。',
        };
    }
    const conversionCacheKey = await getConversionCacheKey(sourcePath, params.sofficePath);
    const jobKey = `${params.cacheDir}\n${conversionCacheKey}`;
    const consumerId = `${params.ownerWebContentsId ?? -1}:${params.requestId || (0, crypto_1.randomUUID)()}`;
    let job = inFlightConversions.get(jobKey);
    while (job?.controller.signal.aborted) {
        try {
            await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, `${consumerId}:settlement`, signal);
        }
        catch (error) {
            if (signal.aborted)
                throw error;
        }
        job = inFlightConversions.get(jobKey);
    }
    if (!job) {
        const controller = new AbortController();
        const promise = convertPresentationToPdf({
            sourcePath,
            cacheDir: params.cacheDir,
            cacheKey: conversionCacheKey,
            sofficePath: params.sofficePath,
            signal: controller.signal,
        }).finally(() => {
            if (inFlightConversions.get(jobKey)?.controller === controller) {
                inFlightConversions.delete(jobKey);
            }
        });
        job = { controller, consumers: new Set(), promise };
        inFlightConversions.set(jobKey, job);
    }
    let converted;
    try {
        converted = await (0, officePreviewRequestRegistry_1.waitForSharedOfficePreviewJob)(job, consumerId, signal);
    }
    catch (error) {
        if (error instanceof officePreviewTaskQueue_1.OfficePreviewTaskError && error.code === 'cancelled') {
            return {
                status: 'error',
                mode: 'none',
                source: 'none',
                reason: 'conversion_failed',
                message: '演示文稿预览已取消。',
            };
        }
        throw error;
    }
    if (converted.status === 'ready')
        return converted;
    return companion || converted;
}
//# sourceMappingURL=presentationPreviewManager.js.map