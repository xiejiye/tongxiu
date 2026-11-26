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
exports.SKILL_ZIP_MAX_COMPRESSED_BYTES = void 0;
exports.extractSkillZip = extractSkillZip;
exports.extractSkillZipFile = extractSkillZipFile;
exports.findExtractedSkillRoot = findExtractedSkillRoot;
const fs_1 = require("fs");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const stream_1 = require("stream");
const promises_1 = require("stream/promises");
const zlib_1 = require("zlib");
const yauzl = __importStar(require("yauzl"));
const SKILL_MD = 'SKILL.md';
exports.SKILL_ZIP_MAX_COMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ENTRY_COUNT = 512;
const MEBIBYTE = 1024 * 1024;
class SkillZipValidationError extends Error {
}
function resolveResourceLimit(configured, fallback) {
    return configured === undefined ? fallback : configured;
}
function compressedSizeLimitError(packageLabel, bytes) {
    return bytes % MEBIBYTE === 0
        ? `${packageLabel}超过 ${bytes / MEBIBYTE}MB 上限`
        : `${packageLabel}超过 ${bytes} 字节限制`;
}
function openReadOnlyFileDescriptor(filePath) {
    return new Promise((resolve, reject) => {
        (0, fs_1.open)(filePath, 'r', (error, descriptor) => {
            if (error)
                reject(error);
            else
                resolve(descriptor);
        });
    });
}
function statFileDescriptor(descriptor) {
    return new Promise((resolve, reject) => {
        (0, fs_1.fstat)(descriptor, (error, stats) => {
            if (error)
                reject(error);
            else
                resolve(stats);
        });
    });
}
function closeFileDescriptor(descriptor) {
    return new Promise((resolve, reject) => {
        (0, fs_1.close)(descriptor, error => {
            if (error)
                reject(error);
            else
                resolve();
        });
    });
}
class BoundedCrc32Transform extends stream_1.Transform {
    entryPath;
    addExtractedBytes;
    maxFileBytes;
    crc = 0;
    fileBytes = 0;
    constructor(entryPath, addExtractedBytes, maxFileBytes) {
        super();
        this.entryPath = entryPath;
        this.addExtractedBytes = addExtractedBytes;
        this.maxFileBytes = maxFileBytes;
    }
    _transform(chunk, _encoding, callback) {
        try {
            this.fileBytes += chunk.byteLength;
            if (this.maxFileBytes !== null && this.fileBytes > this.maxFileBytes) {
                throw new SkillZipValidationError(`技能包文件过大：${this.entryPath}`);
            }
            this.addExtractedBytes(chunk.byteLength);
            this.crc = (0, zlib_1.crc32)(chunk, this.crc);
            callback(null, chunk);
        }
        catch (error) {
            callback(error);
        }
    }
    digest() {
        return this.crc;
    }
}
function zipEntryMode(entry) {
    const madeBy = entry.versionMadeBy >>> 8;
    if (madeBy !== 3)
        return undefined;
    return (entry.externalFileAttributes >>> 16) & 0xffff;
}
function isZipDirectory(entry, unixMode) {
    const madeBy = entry.versionMadeBy >>> 8;
    const dosDirectory = madeBy === 0 && (entry.externalFileAttributes & 0x10) !== 0;
    return ((unixMode !== undefined && (unixMode & 0o170000) === 0o040000) ||
        dosDirectory ||
        entry.fileName.endsWith('/'));
}
function validateEntryType(entry, isDirectory) {
    const unixMode = zipEntryMode(entry);
    if (unixMode === undefined)
        return undefined;
    const fileType = unixMode & 0o170000;
    if (fileType && fileType !== 0o100000 && fileType !== 0o040000) {
        throw new SkillZipValidationError(`技能包包含不支持的链接或特殊文件：${entry.fileName}`);
    }
    if (isDirectory && fileType === 0o100000) {
        throw new SkillZipValidationError(`技能包目录类型无效：${entry.fileName}`);
    }
    return unixMode & 0o777;
}
function normalizeZipPath(entry, isDirectory) {
    const rawName = entry.fileName;
    if (!rawName ||
        rawName.includes('\0') ||
        rawName.includes('\\') ||
        rawName.startsWith('/') ||
        /^[a-zA-Z]:/.test(rawName)) {
        throw new SkillZipValidationError(`技能包包含非法路径：${rawName || '(empty)'}`);
    }
    const trimmed = isDirectory ? rawName.replace(/\/+$/, '') : rawName;
    const segments = trimmed.split('/');
    if (segments.some(segment => !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.startsWith(' ') ||
        /[ .]$/.test(segment) ||
        // eslint-disable-next-line no-control-regex -- ZIP 文件名必须拒绝控制字符。
        /[\u0001-\u001f<>:"|?*]/.test(segment) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(segment))) {
        throw new SkillZipValidationError(`技能包包含非法路径：${rawName}`);
    }
    return segments.join('/');
}
function invalidPathFromYauzl(error) {
    const message = error instanceof Error ? error.message : String(error);
    return (message.includes('invalid characters in fileName') ||
        message.includes('invalid relative path') ||
        message.includes('absolute path'));
}
async function inspectZipEntries(zip, options) {
    const packageLabel = options.packageLabel || '技能包';
    const maxEntryCount = resolveResourceLimit(options.maxEntryCount, MAX_ENTRY_COUNT);
    const maxFileBytes = resolveResourceLimit(options.maxFileBytes, MAX_FILE_BYTES);
    const maxUncompressedBytes = resolveResourceLimit(options.maxUncompressedBytes, MAX_UNCOMPRESSED_BYTES);
    if (zip.entryCount === 0 || (maxEntryCount !== null && zip.entryCount > maxEntryCount)) {
        throw new SkillZipValidationError(`${packageLabel}文件数量无效`);
    }
    const prepared = [];
    const normalizedPaths = new Set();
    let declaredTotal = 0;
    let hasRootSkillMd = false;
    try {
        for await (const entry of zip.eachEntry()) {
            const unixMode = zipEntryMode(entry);
            const isDirectory = isZipDirectory(entry, unixMode);
            const entryPath = normalizeZipPath(entry, isDirectory);
            if (normalizedPaths.has(entryPath)) {
                throw new SkillZipValidationError(`技能包包含重复路径：${entryPath}`);
            }
            normalizedPaths.add(entryPath);
            const mode = validateEntryType(entry, isDirectory);
            if (!isDirectory) {
                if (!entry.canDecodeFileData()) {
                    throw new SkillZipValidationError(`技能包包含不支持的压缩或加密文件：${entryPath}`);
                }
                if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0) {
                    throw new SkillZipValidationError(`技能包文件大小无效：${entryPath}`);
                }
                if (maxFileBytes !== null && entry.uncompressedSize > maxFileBytes) {
                    throw new SkillZipValidationError(`技能包文件过大：${entryPath}`);
                }
                declaredTotal += entry.uncompressedSize;
                if (maxUncompressedBytes !== null && declaredTotal > maxUncompressedBytes) {
                    throw new SkillZipValidationError(`${packageLabel}解压后超过大小上限`);
                }
                if (entryPath === SKILL_MD)
                    hasRootSkillMd = true;
            }
            prepared.push({ entry, entryPath, isDirectory, mode });
        }
    }
    catch (error) {
        if (error instanceof SkillZipValidationError)
            throw error;
        if (invalidPathFromYauzl(error)) {
            throw new SkillZipValidationError('技能包包含非法路径');
        }
        throw error;
    }
    if (options.requireRootSkillMd && !hasRootSkillMd) {
        throw new SkillZipValidationError(`${packageLabel}根目录缺少 ${SKILL_MD}`);
    }
    return prepared;
}
function resolveExtractionTarget(destination, entryPath) {
    const root = path.resolve(destination);
    const target = path.join(destination, ...entryPath.split('/'));
    const resolved = path.resolve(target);
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
        throw new SkillZipValidationError(`技能包包含非法路径：${entryPath}`);
    }
    return target;
}
async function extractPreparedFile(zip, prepared, destination, addExtractedBytes, maxFileBytes) {
    const target = resolveExtractionTarget(destination, prepared.entryPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const input = await zip.openReadStreamPromise(prepared.entry);
    const limiter = new BoundedCrc32Transform(prepared.entryPath, addExtractedBytes, maxFileBytes);
    const output = (0, fs_1.createWriteStream)(target, {
        flags: 'wx',
        ...(prepared.mode === undefined ? {} : { mode: prepared.mode }),
    });
    let outputCreated = false;
    output.once('open', () => {
        outputCreated = true;
    });
    try {
        await (0, promises_1.pipeline)(input, limiter, output);
        if (limiter.digest() !== prepared.entry.crc32 >>> 0) {
            throw new SkillZipValidationError(`技能包文件 CRC-32 校验失败：${prepared.entryPath}`);
        }
    }
    catch (error) {
        if (outputCreated) {
            await fs.rm(target, { force: true }).catch(() => undefined);
        }
        throw error;
    }
}
async function extractOpenedZip(zip, destination, options) {
    const packageLabel = options.packageLabel || '技能包';
    const maxUncompressedBytes = resolveResourceLimit(options.maxUncompressedBytes, MAX_UNCOMPRESSED_BYTES);
    const maxFileBytes = resolveResourceLimit(options.maxFileBytes, MAX_FILE_BYTES);
    const prepared = await inspectZipEntries(zip, options);
    await fs.mkdir(destination, { recursive: true });
    let extractedTotal = 0;
    const addExtractedBytes = (bytes) => {
        extractedTotal += bytes;
        if (maxUncompressedBytes !== null && extractedTotal > maxUncompressedBytes) {
            throw new SkillZipValidationError(`${packageLabel}解压后超过大小上限`);
        }
    };
    for (const entry of prepared) {
        const target = resolveExtractionTarget(destination, entry.entryPath);
        if (entry.isDirectory) {
            await fs.mkdir(target, { recursive: true });
            continue;
        }
        await extractPreparedFile(zip, entry, destination, addExtractedBytes, maxFileBytes);
    }
}
async function withZipFile(openZip, destination, options) {
    const packageLabel = options.packageLabel || '技能包';
    let zip;
    try {
        zip = await openZip();
    }
    catch (error) {
        if (error instanceof SkillZipValidationError)
            throw error;
        throw new SkillZipValidationError(`${packageLabel}损坏或格式无效`);
    }
    try {
        await extractOpenedZip(zip, destination, options);
    }
    catch (error) {
        if (error instanceof SkillZipValidationError)
            throw error;
        if (invalidPathFromYauzl(error)) {
            throw new SkillZipValidationError('技能包包含非法路径');
        }
        throw error;
    }
    finally {
        zip.close();
    }
}
async function extractSkillZip(buffer, destination, options = {}) {
    const packageLabel = options.packageLabel || '技能包';
    const maxCompressedBytes = resolveResourceLimit(options.maxCompressedBytes, exports.SKILL_ZIP_MAX_COMPRESSED_BYTES);
    if (maxCompressedBytes !== null && buffer.byteLength > maxCompressedBytes) {
        throw new SkillZipValidationError(compressedSizeLimitError(packageLabel, maxCompressedBytes));
    }
    await withZipFile(() => yauzl.fromBufferPromise(buffer, {
        lazyEntries: true,
        strictFileNames: true,
        validateEntrySizes: true,
    }), destination, options);
}
async function extractSkillZipFile(zipPath, destination, options = {}) {
    const packageLabel = options.packageLabel || '技能包';
    const maxCompressedBytes = resolveResourceLimit(options.maxCompressedBytes, exports.SKILL_ZIP_MAX_COMPRESSED_BYTES);
    const descriptor = await openReadOnlyFileDescriptor(zipPath);
    let zipOwnsDescriptor = false;
    try {
        const stat = await statFileDescriptor(descriptor);
        if (!stat.isFile())
            throw new SkillZipValidationError(`${packageLabel}不是普通文件`);
        if (maxCompressedBytes !== null && stat.size > maxCompressedBytes) {
            throw new SkillZipValidationError(compressedSizeLimitError(packageLabel, maxCompressedBytes));
        }
        await withZipFile(async () => {
            const zip = await yauzl.fromFdPromise(descriptor, {
                autoClose: false,
                lazyEntries: true,
                strictFileNames: true,
                validateEntrySizes: true,
            });
            zipOwnsDescriptor = true;
            if (maxCompressedBytes !== null && zip.fileSize > maxCompressedBytes) {
                zip.close();
                throw new SkillZipValidationError(compressedSizeLimitError(packageLabel, maxCompressedBytes));
            }
            return zip;
        }, destination, options);
    }
    finally {
        if (!zipOwnsDescriptor)
            await closeFileDescriptor(descriptor);
    }
}
async function findExtractedSkillRoot(extractionDirectory) {
    try {
        await fs.access(path.join(extractionDirectory, SKILL_MD));
        return extractionDirectory;
    }
    catch {
        const entries = await fs.readdir(extractionDirectory, { withFileTypes: true });
        const subDirectories = entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('__'));
        for (const entry of subDirectories) {
            const candidate = path.join(extractionDirectory, entry.name);
            try {
                await fs.access(path.join(candidate, SKILL_MD));
                return candidate;
            }
            catch {
                // Continue looking for a one-level wrapped Skill package.
            }
        }
    }
    throw new Error('zip 包中未找到 SKILL.md 文件，不是有效的技能包');
}
//# sourceMappingURL=skillZip.js.map