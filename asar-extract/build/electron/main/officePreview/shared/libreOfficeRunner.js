"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LibreOfficeConversionError = void 0;
exports.isPathInsideOrEqual = isPathInsideOrEqual;
exports.resolveSafeOfficeFile = resolveSafeOfficeFile;
exports.hasPdfSignature = hasPdfSignature;
exports.findOfficeCompanionPdf = findOfficeCompanionPdf;
exports.getOfficePreviewCacheKey = getOfficePreviewCacheKey;
exports.createLibreOfficeProfileDirectory = createLibreOfficeProfileDirectory;
exports.createLibreOfficeEnvironment = createLibreOfficeEnvironment;
exports.runLibreOfficeConversion = runLibreOfficeConversion;
exports.cleanupOfficePreviewCache = cleanupOfficePreviewCache;
const child_process_1 = require("child_process");
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const url_1 = require("url");
const officePreviewTaskQueue_1 = require("./officePreviewTaskQueue");
const windowsProcessJob_1 = require("../../platform/windowsProcessJob");
const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000;
const TERMINATION_GRACE_MS = 5 * 1000;
const libreOfficeTaskQueue = new officePreviewTaskQueue_1.OfficePreviewTaskQueue(1, 8);
class LibreOfficeConversionError extends Error {
    reason;
    constructor(message, reason) {
        super(message);
        this.reason = reason;
        this.name = 'LibreOfficeConversionError';
    }
}
exports.LibreOfficeConversionError = LibreOfficeConversionError;
function isPathInsideOrEqual(parent, child) {
    const relative = path_1.default.relative(parent, child);
    return (relative === '' || (!!relative && !relative.startsWith('..') && !path_1.default.isAbsolute(relative)));
}
async function resolveSafeOfficeFile(workspaceRoot, candidate) {
    try {
        const [realRoot, realCandidate] = await Promise.all([
            promises_1.default.realpath(workspaceRoot),
            promises_1.default.realpath(candidate),
        ]);
        const stats = await promises_1.default.stat(realCandidate);
        if (!stats.isFile() || !isPathInsideOrEqual(realRoot, realCandidate))
            return null;
        return realCandidate;
    }
    catch {
        return null;
    }
}
async function hasPdfSignature(filePath) {
    try {
        const handle = await promises_1.default.open(filePath, 'r');
        try {
            const signature = Buffer.alloc(5);
            const { bytesRead } = await handle.read(signature, 0, signature.length, 0);
            return bytesRead === signature.length && signature.toString() === '%PDF-';
        }
        finally {
            await handle.close();
        }
    }
    catch {
        return false;
    }
}
async function findOfficeCompanionPdf(workspaceRoot, sourcePath) {
    const directory = path_1.default.dirname(sourcePath);
    const realDirectory = await promises_1.default.realpath(directory).catch(() => null);
    if (!realDirectory)
        return null;
    const baseName = path_1.default.basename(sourcePath, path_1.default.extname(sourcePath));
    for (const fileName of [
        `${baseName}.pdf`,
        `${baseName}.preview.pdf`,
        `${baseName}-preview.pdf`,
        `${baseName}_preview.pdf`,
    ]) {
        const safePath = await resolveSafeOfficeFile(workspaceRoot, path_1.default.join(directory, fileName));
        if (safePath && path_1.default.dirname(safePath) === realDirectory && (await hasPdfSignature(safePath))) {
            return safePath;
        }
    }
    return null;
}
async function getFileDigest(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto_1.default.createHash('sha256');
        const stream = fs_1.default.createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}
async function getOfficePreviewCacheKey(params) {
    const [realPath, stats, digest] = await Promise.all([
        promises_1.default.realpath(params.sourcePath),
        promises_1.default.stat(params.sourcePath),
        params.sourceDigest || getFileDigest(params.sourcePath),
    ]);
    let converterIdentity = params.converterPath || 'none';
    if (params.converterPath) {
        try {
            const [realConverterPath, converterStats] = await Promise.all([
                promises_1.default.realpath(params.converterPath),
                promises_1.default.stat(params.converterPath),
            ]);
            converterIdentity = `${realConverterPath}\n${converterStats.size}\n${converterStats.mtimeMs}`;
        }
        catch { }
    }
    return crypto_1.default
        .createHash('sha256')
        .update(`${params.protocolVersion}\n${params.sourceIdentity || realPath}\n${params.sourceSize ?? stats.size}\n${params.sourceMtimeMs ?? stats.mtimeMs}\n${digest}\n${converterIdentity}\n${params.converterVersion || 'unknown-version'}`)
        .digest('hex');
}
async function createLibreOfficeProfileDirectory(params) {
    if (params.platform === 'win32') {
        return promises_1.default.mkdtemp(path_1.default.join(params.tempDirectory || os_1.default.tmpdir(), 'raccoon-lo-profile-'));
    }
    const profileDirectory = path_1.default.join(params.outputDirectory, 'libreoffice-profile');
    await promises_1.default.mkdir(profileDirectory, { recursive: true });
    return profileDirectory;
}
async function findConvertedFile(directoryPath, sourcePath, outputExtension) {
    const normalizedExtension = outputExtension.startsWith('.')
        ? outputExtension.toLowerCase()
        : `.${outputExtension.toLowerCase()}`;
    const expectedPath = path_1.default.join(directoryPath, `${path_1.default.basename(sourcePath, path_1.default.extname(sourcePath))}${normalizedExtension}`);
    try {
        const stats = await promises_1.default.stat(expectedPath);
        if (stats.isFile() && stats.size > 0)
            return expectedPath;
    }
    catch { }
    const dirents = await promises_1.default.readdir(directoryPath, { withFileTypes: true });
    for (const dirent of dirents) {
        if (!dirent.isFile() || path_1.default.extname(dirent.name).toLowerCase() !== normalizedExtension) {
            continue;
        }
        const candidate = path_1.default.join(directoryPath, dirent.name);
        const stats = await promises_1.default.stat(candidate);
        if (stats.size > 0)
            return candidate;
    }
    return null;
}
function executeLibreOffice(executable, args, options) {
    return new Promise((resolve, reject) => {
        let settled = false;
        let terminationTimer;
        let terminationReason;
        let output = '';
        const child = (0, windowsProcessJob_1.spawnAppProcess)(executable, args, {
            detached: process.platform !== 'win32',
            windowsHide: true,
            env: options.env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const captureOutput = (chunk) => {
            if (output.length < 4 * 1024 * 1024)
                output += chunk.toString();
        };
        const cleanup = () => {
            if (timer)
                clearTimeout(timer);
            if (terminationTimer)
                clearTimeout(terminationTimer);
            options.signal?.removeEventListener('abort', handleAbort);
        };
        const rejectTermination = () => {
            reject(new LibreOfficeConversionError(terminationReason === 'timeout'
                ? 'LibreOffice conversion timed out'
                : 'LibreOffice conversion was cancelled', terminationReason || 'conversion_failed'));
        };
        const requestTermination = (reason) => {
            if (settled || terminationReason)
                return;
            terminationReason = reason;
            if (child.pid) {
                if (process.platform === 'win32') {
                    (0, child_process_1.execFile)('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: Math.floor(TERMINATION_GRACE_MS / 2) }, error => {
                        if (error && !settled)
                            child.kill('SIGKILL');
                    });
                }
                else {
                    try {
                        process.kill(-child.pid, 'SIGKILL');
                    }
                    catch {
                        child.kill('SIGKILL');
                    }
                }
            }
            terminationTimer = setTimeout(() => {
                if (settled)
                    return;
                child.kill('SIGKILL');
                settled = true;
                cleanup();
                rejectTermination();
            }, TERMINATION_GRACE_MS);
        };
        const handleAbort = () => requestTermination('cancelled');
        child.stdout?.on('data', captureOutput);
        child.stderr?.on('data', captureOutput);
        child.once('error', error => {
            if (settled)
                return;
            settled = true;
            cleanup();
            reject(new LibreOfficeConversionError(error.message, 'conversion_failed'));
        });
        child.once('close', code => {
            if (settled)
                return;
            settled = true;
            cleanup();
            if (terminationReason) {
                rejectTermination();
                return;
            }
            if (code === 0) {
                resolve();
                return;
            }
            const passwordRequired = /password|encrypted|encryption/i.test(output);
            reject(new LibreOfficeConversionError(`LibreOffice exited with code ${code}`, passwordRequired ? 'password_required' : 'conversion_failed'));
        });
        options.signal?.addEventListener('abort', handleAbort, { once: true });
        if (options.signal?.aborted)
            handleAbort();
        const timer = setTimeout(() => requestTermination('timeout'), options.timeoutMs);
    });
}
function escapeXml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
async function createLibreOfficeEnvironment(params) {
    const platform = params.platform ?? process.platform;
    const userDirectory = path_1.default.join(params.profileDirectory, 'user');
    const cacheDirectory = path_1.default.join(params.profileDirectory, '.cache');
    await promises_1.default.mkdir(userDirectory, { recursive: true });
    await promises_1.default.mkdir(path_1.default.join(cacheDirectory, 'fontconfig'), { recursive: true });
    await promises_1.default.writeFile(path_1.default.join(userDirectory, 'registrymodifications.xcu'), `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
  </item>
</oor:items>`);
    const environment = {
        NODE_ENV: process.env.NODE_ENV || 'production',
        HOME: params.profileDirectory,
        USERPROFILE: params.profileDirectory,
        XDG_CACHE_HOME: cacheDirectory,
    };
    if (platform === 'darwin') {
        const fontDirectories = ['/System/Library/Fonts', '/Library/Fonts'];
        if (params.originalHome) {
            fontDirectories.push(path_1.default.join(params.originalHome, 'Library', 'Fonts'));
        }
        const fontConfigPath = path_1.default.join(params.profileDirectory, 'fonts.conf');
        const directoryXml = fontDirectories
            .map(directory => `  <dir>${escapeXml(directory)}</dir>`)
            .join('\n');
        await promises_1.default.writeFile(fontConfigPath, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${directoryXml}
  <cachedir>${escapeXml(path_1.default.join(cacheDirectory, 'fontconfig'))}</cachedir>
  <alias><family>等线</family><prefer><family>Hiragino Sans GB</family></prefer></alias>
  <alias><family>微软雅黑</family><prefer><family>Hiragino Sans GB</family></prefer></alias>
  <alias><family>黑体</family><prefer><family>Hiragino Sans GB</family></prefer></alias>
  <alias><family>宋体</family><prefer><family>Songti SC</family></prefer></alias>
  <alias><family>仿宋</family><prefer><family>Songti SC</family></prefer></alias>
  <alias><family>楷体</family><prefer><family>Kaiti SC</family></prefer></alias>
</fontconfig>`);
        environment.FONTCONFIG_FILE = fontConfigPath;
    }
    return environment;
}
async function runLibreOfficeConversion(params) {
    await promises_1.default.mkdir(params.outputDirectory, { recursive: true });
    const stagingDirectory = await promises_1.default.mkdtemp(path_1.default.join(params.outputDirectory, '.tmp-'));
    const profileDirectory = await createLibreOfficeProfileDirectory({
        platform: process.platform,
        outputDirectory: stagingDirectory,
    });
    const finalPath = path_1.default.join(params.outputDirectory, params.finalFileName);
    try {
        const isolatedEnvironment = await createLibreOfficeEnvironment({
            profileDirectory,
            originalHome: process.env.HOME || os_1.default.homedir(),
        });
        try {
            await libreOfficeTaskQueue.run(() => executeLibreOffice(params.sofficePath, [
                `-env:UserInstallation=${(0, url_1.pathToFileURL)(profileDirectory).href}`,
                '--headless',
                '--norestore',
                '--nodefault',
                '--nolockcheck',
                '--nofirststartwizard',
                '--convert-to',
                params.outputFormat,
                '--outdir',
                stagingDirectory,
                params.sourcePath,
            ], {
                timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
                signal: params.signal,
                env: {
                    ...process.env,
                    ...isolatedEnvironment,
                },
            }), params.signal);
        }
        catch (error) {
            if (error instanceof officePreviewTaskQueue_1.OfficePreviewTaskError) {
                throw new LibreOfficeConversionError(error.message, error.code === 'cancelled' ? 'cancelled' : 'conversion_failed');
            }
            throw error;
        }
        const convertedPath = await findConvertedFile(stagingDirectory, params.sourcePath, params.outputFormat);
        if (!convertedPath) {
            throw new LibreOfficeConversionError(`LibreOffice did not produce a non-empty ${params.outputFormat} file`, 'conversion_failed');
        }
        await promises_1.default.rm(finalPath, { force: true });
        await promises_1.default.rename(convertedPath, finalPath);
        return finalPath;
    }
    finally {
        await promises_1.default.rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
        if (!isPathInsideOrEqual(stagingDirectory, profileDirectory)) {
            await promises_1.default.rm(profileDirectory, { recursive: true, force: true }).catch(() => undefined);
        }
    }
}
async function getDirectorySize(directoryPath) {
    let total = 0;
    let dirents;
    try {
        dirents = await promises_1.default.readdir(directoryPath, { withFileTypes: true });
    }
    catch {
        return 0;
    }
    for (const dirent of dirents) {
        const childPath = path_1.default.join(directoryPath, dirent.name);
        if (dirent.isDirectory())
            total += await getDirectorySize(childPath);
        else if (dirent.isFile())
            total += (await promises_1.default.stat(childPath)).size;
    }
    return total;
}
async function cleanupOfficePreviewCache(params) {
    const maxAgeMs = params.maxAgeMs ?? 7 * 24 * 60 * 60 * 1000;
    const maxBytes = params.maxBytes ?? 1024 * 1024 * 1024;
    await promises_1.default.mkdir(params.cacheDir, { recursive: true });
    const dirents = await promises_1.default.readdir(params.cacheDir, { withFileTypes: true });
    const protectedPaths = new Set([...(params.protectedPaths || [])].map(protectedPath => path_1.default.resolve(protectedPath)));
    const entries = [];
    for (const dirent of dirents) {
        if (!dirent.isDirectory())
            continue;
        const entryPath = path_1.default.join(params.cacheDir, dirent.name);
        const isProtected = protectedPaths.has(path_1.default.resolve(entryPath));
        const stats = await promises_1.default.stat(entryPath);
        if (dirent.name.startsWith('.tmp-')) {
            if (Date.now() - stats.mtimeMs > 24 * 60 * 60 * 1000) {
                await promises_1.default.rm(entryPath, { recursive: true, force: true });
            }
            continue;
        }
        if (!isProtected && Date.now() - stats.mtimeMs > maxAgeMs) {
            await promises_1.default.rm(entryPath, { recursive: true, force: true });
            continue;
        }
        entries.push({
            path: entryPath,
            mtimeMs: stats.mtimeMs,
            size: await getDirectorySize(entryPath),
            protected: isProtected,
        });
    }
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of entries.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
        if (total <= maxBytes)
            break;
        if (entry.protected)
            continue;
        await promises_1.default.rm(entry.path, { recursive: true, force: true });
        total -= entry.size;
    }
}
//# sourceMappingURL=libreOfficeRunner.js.map