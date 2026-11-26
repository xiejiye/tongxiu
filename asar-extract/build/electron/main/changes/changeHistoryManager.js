"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordChangeWrite = recordChangeWrite;
exports.selectCheckpointCleanupTargets = selectCheckpointCleanupTargets;
exports.resolveChangeTrackingRoot = resolveChangeTrackingRoot;
exports.sortChangeFilesForPreview = sortChangeFilesForPreview;
exports.hydrateArtifactRevisionHashes = hydrateArtifactRevisionHashes;
exports.beginTrackedOperation = beginTrackedOperation;
exports.getCheckpointCleanupSettings = getCheckpointCleanupSettings;
exports.updateCheckpointCleanupSettings = updateCheckpointCleanupSettings;
exports.getCheckpointStats = getCheckpointStats;
exports.cleanupCheckpoints = cleanupCheckpoints;
exports.finalizeTrackedOperation = finalizeTrackedOperation;
exports.listSessionOperations = listSessionOperations;
exports.findStoredArtifactRevision = findStoredArtifactRevision;
exports.listStoredArtifactRevisions = listStoredArtifactRevisions;
exports.updateStoredArtifactHostEditRevision = updateStoredArtifactHostEditRevision;
exports.resolveOperationFilePreview = resolveOperationFilePreview;
exports.getTaskChangeFiles = getTaskChangeFiles;
exports.getOperationDetail = getOperationDetail;
exports.readOperationFile = readOperationFile;
exports.getFileDiff = getFileDiff;
exports.restoreOperation = restoreOperation;
exports.restoreSingleFile = restoreSingleFile;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const mime_types_1 = __importDefault(require("mime-types"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const artifacts_1 = require("../../../shared/client/artifacts");
const localAgentArtifactRevision_1 = require("../artifacts/localAgentArtifactRevision");
const localAgentWorkspace_1 = require("../workspace/localAgentWorkspace");
const localAgentWorkspaceText_1 = require("../workspace/localAgentWorkspaceText");
class SnapshotBudgetExceededError extends Error {
    stats;
    constructor(stats) {
        super('change tracking snapshot budget exceeded');
        this.name = 'SnapshotBudgetExceededError';
        this.stats = stats;
    }
}
// Only a connected chain of this operation's receipts may explain a snapshot
// difference. A peer's intervening version breaks the chain even on the same path.
function confirmedFiles(doc) {
    if (doc.snapshotAvailable === false)
        return [];
    return doc.fileChanges.filter(file => {
        const before = normalizeSha256(file.hashBefore) || null;
        const after = normalizeSha256(file.hashAfter) || null;
        const reachable = new Set([before]);
        const writes = doc.writeEvidence?.filter(write => write.relativePath === file.relativePath) || [];
        let advanced = true;
        while (advanced) {
            advanced = false;
            for (const write of writes) {
                const source = write.beforeSha256 !== undefined ? write.beforeSha256 : write.created ? null : undefined;
                if (source !== undefined && reachable.has(source) && !reachable.has(write.sha256)) {
                    reachable.add(write.sha256);
                    advanced = true;
                }
            }
        }
        return before !== after && reachable.has(after);
    });
}
function legacyFiles(doc) {
    return doc.attributionVersion === undefined &&
        doc.writeEvidence === undefined &&
        doc.snapshotAvailable !== false
        ? doc.fileChanges
        : [];
}
// Legacy snapshots are available only to explicitly requested local history actions.
function historyFiles(doc) {
    return legacyFiles(doc).length ? legacyFiles(doc) : confirmedFiles(doc);
}
function taskChangeFiles(doc) {
    if (legacyFiles(doc).length)
        return legacyFiles(doc).map(file => ({
            ...file,
            attribution: 'legacy_snapshot',
            canDiff: doc.status !== 'pending' && file.diffMode === 'text',
            canRestore: doc.status !== 'pending' && !doc.restoredPaths?.includes(file.relativePath),
        }));
    const grouped = new Map();
    const receipts = [...(doc.writeEvidence || [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
    for (const receipt of receipts) {
        const list = grouped.get(receipt.relativePath) || [];
        list.push(receipt);
        grouped.set(receipt.relativePath, list);
    }
    const checkpoints = new Map(confirmedFiles(doc).map(file => [file.relativePath, file]));
    const files = [];
    for (const [relativePath, writes] of grouped) {
        const first = writes[0];
        const last = writes[writes.length - 1];
        const before = first.beforeSha256 ?? (first.created ? null : undefined);
        if (before !== undefined && before === last.sha256)
            continue;
        const changeType = last.sha256 === null ? 'deleted' : before === null ? 'added' : 'modified';
        const checkpoint = checkpoints.get(relativePath);
        const matches = checkpoint &&
            checkpoint.changeType === changeType &&
            (checkpoint.hashAfter || null) === last.sha256 &&
            (before === undefined || (checkpoint.hashBefore || null) === before);
        const diffMode = matches ? checkpoint.diffMode : determineDiffMode(relativePath);
        files.push({
            ...(matches ? checkpoint : {}),
            attribution: 'confirmed',
            relativePath,
            changeType,
            diffMode,
            canDiff: Boolean(matches && doc.status !== 'pending' && diffMode === 'text'),
            canRestore: Boolean(matches && doc.status !== 'pending' && !doc.restoredPaths?.includes(relativePath)),
        });
    }
    return files;
}
async function recordChangeWrite(params) {
    const sha256 = params.evidence.sha256 === null ? null : normalizeSha256(params.evidence.sha256);
    const beforeSha256 = params.evidence.beforeSha256 === null ? null : normalizeSha256(params.evidence.beforeSha256);
    if (sha256 === undefined ||
        typeof params.evidence.created !== 'boolean' ||
        (params.evidence.beforeSha256 !== undefined && beforeSha256 === undefined) ||
        (sha256 === null && !beforeSha256))
        return;
    const relativePath = normalizeOperationRelativePath(params.evidence.relativePath);
    if ((0, localAgentWorkspace_1.isLocalAgentChangeTrackingInternalPath)(relativePath) ||
        (0, artifacts_1.isArtifactProtocolMetadataPath)(relativePath))
        return;
    const db = await getChangeHistoryDb();
    await db.update({ _id: params.operationId, type: 'change_operation', sessionId: params.sessionId }, {
        $addToSet: {
            writeEvidence: {
                relativePath,
                sha256,
                created: params.evidence.created,
                ...(params.evidence.beforeSha256 !== undefined ? { beforeSha256 } : {}),
                ...(params.evidence.sequence !== undefined ? { sequence: params.evidence.sequence } : {}),
            },
        },
    });
}
async function updateOperationFields(doc) {
    // Never replace receipts written by a late event while finalize/restore awaited I/O.
    const { _id, writeEvidence: _writes, ...fields } = doc;
    const db = await getChangeHistoryDb();
    await db.update({ _id }, { $set: fields });
}
const TEXT_DIFF_EXTENSIONS = new Set([
    '.c',
    '.cc',
    '.cpp',
    '.css',
    '.csv',
    '.html',
    '.java',
    '.js',
    '.json',
    '.jsonl',
    '.jsx',
    '.md',
    '.mjs',
    '.py',
    '.rb',
    '.rs',
    '.sh',
    '.sql',
    '.svg',
    '.toml',
    '.ts',
    '.tsx',
    '.txt',
    '.xml',
    '.yaml',
    '.yml',
]);
const IGNORED_DIR_NAMES = new Set(['.git', '.next', '__pycache__', 'node_modules']);
const IGNORED_FILE_NAMES = new Set(['.ds_store', 'desktop.ini', 'thumbs.db']);
const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MAX_TEXT_DIFF_BYTES = MIB;
const MAX_CHECKPOINT_FILE_BYTES = 50 * MIB;
const DEFAULT_OPERATION_FILE_READ_BYTES = MIB;
const MAX_OPERATION_FILE_READ_BYTES = 50 * MIB;
const MAX_PREVIEW_HASH_CACHE_ENTRIES = 512;
const MAX_CONCURRENT_PREVIEW_HASHES = 4;
const DEFAULT_SNAPSHOT_LIMITS = {
    maxFiles: 2000,
    maxBytes: 512 * MIB,
};
const CHANGE_PREVIEW_EXTENSION_PRIORITY = [
    'html',
    'htm',
    'pdf',
    'pptx',
    'ppt',
    'docx',
    'doc',
    'xlsx',
    'xls',
    'csv',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'svg',
];
const DEFAULT_CHECKPOINT_CLEANUP_SETTINGS = {
    enabled: true,
    retentionDays: 7,
    maxCount: 200,
    maxBytes: 2 * GIB,
};
const CHECKPOINT_CLEANUP_SETTINGS_FILE = 'checkpoint-cleanup-settings.json';
let changeHistoryDbPromise = null;
const previewHashCache = new Map();
const pendingPreviewHashTasks = [];
let activePreviewHashTasks = 0;
function getDbBasePath() {
    if (process.env.ELECTRON_USER_DATA_PATH) {
        return process.env.ELECTRON_USER_DATA_PATH;
    }
    return 'data';
}
function getChangeHistoryDbPath() {
    return path_1.default.join(getDbBasePath(), 'change_history.db');
}
function getCheckpointBasePath() {
    return path_1.default.join(getDbBasePath(), 'change-checkpoints');
}
function getCheckpointCleanupSettingsPath() {
    return path_1.default.join(getDbBasePath(), CHECKPOINT_CLEANUP_SETTINGS_FILE);
}
function getChangeHistoryDb() {
    if (!changeHistoryDbPromise) {
        changeHistoryDbPromise = Promise.resolve(nedb_promises_1.default.create({
            filename: getChangeHistoryDbPath(),
            autoload: true,
        })).catch(error => {
            changeHistoryDbPromise = null;
            throw error;
        });
    }
    return changeHistoryDbPromise;
}
async function ensureDirectoryExists(dirPath) {
    await promises_1.default.mkdir(dirPath, { recursive: true });
}
function toPositiveInteger(value, fallback) {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    return Math.floor(parsed);
}
function normalizeCleanupSettings(value = {}) {
    return {
        enabled: value.enabled !== false,
        retentionDays: toPositiveInteger(value.retentionDays, DEFAULT_CHECKPOINT_CLEANUP_SETTINGS.retentionDays),
        maxCount: toPositiveInteger(value.maxCount, DEFAULT_CHECKPOINT_CLEANUP_SETTINGS.maxCount),
        maxBytes: toPositiveInteger(value.maxBytes, DEFAULT_CHECKPOINT_CLEANUP_SETTINGS.maxBytes),
    };
}
function normalizeSnapshotLimits(value = {}) {
    return {
        maxFiles: toPositiveInteger(value.maxFiles, DEFAULT_SNAPSHOT_LIMITS.maxFiles),
        maxBytes: toPositiveInteger(value.maxBytes, DEFAULT_SNAPSHOT_LIMITS.maxBytes),
    };
}
function isPathInside(parentDir, targetPath) {
    const resolvedParent = path_1.default.resolve(parentDir);
    const resolvedTarget = path_1.default.resolve(targetPath);
    return (resolvedTarget !== resolvedParent && resolvedTarget.startsWith(`${resolvedParent}${path_1.default.sep}`));
}
function isTrashCheckpointName(name) {
    return name.startsWith('.trash-');
}
async function pathExists(targetPath) {
    try {
        await promises_1.default.access(targetPath);
        return true;
    }
    catch {
        return false;
    }
}
async function getDirectorySize(dirPath) {
    let total = 0;
    let entries;
    try {
        entries = await promises_1.default.readdir(dirPath, { withFileTypes: true });
    }
    catch {
        return 0;
    }
    for (const entry of entries) {
        const childPath = path_1.default.join(dirPath, entry.name);
        try {
            if (entry.isDirectory()) {
                total += await getDirectorySize(childPath);
            }
            else if (entry.isFile() || entry.isSymbolicLink()) {
                const stat = await promises_1.default.lstat(childPath);
                total += stat.size;
            }
        }
        catch {
            // File may disappear while scanning; ignore and continue with the rest.
        }
    }
    return total;
}
async function removeTrashDirectories(checkpointRootDir = getCheckpointBasePath()) {
    if (!(await pathExists(checkpointRootDir))) {
        return;
    }
    let entries;
    try {
        entries = await promises_1.default.readdir(checkpointRootDir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const entry of entries) {
        if (!entry.isDirectory() || !isTrashCheckpointName(entry.name)) {
            continue;
        }
        const trashPath = path_1.default.join(checkpointRootDir, entry.name);
        if (!isPathInside(checkpointRootDir, trashPath)) {
            continue;
        }
        promises_1.default.rm(trashPath, { recursive: true, force: true }).catch(error => {
            console.warn('[change-history] failed to remove checkpoint trash directory', {
                trashPath,
                error: error instanceof Error ? error.message : String(error),
            });
        });
    }
}
async function readCheckpointDirectories() {
    const checkpointRootDir = getCheckpointBasePath();
    if (!(await pathExists(checkpointRootDir))) {
        return [];
    }
    const entries = await promises_1.default.readdir(checkpointRootDir, { withFileTypes: true });
    const dirs = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || isTrashCheckpointName(entry.name)) {
            continue;
        }
        const checkpointDir = path_1.default.join(checkpointRootDir, entry.name);
        if (!isPathInside(checkpointRootDir, checkpointDir)) {
            continue;
        }
        try {
            const stat = await promises_1.default.stat(checkpointDir);
            const bytes = await getDirectorySize(checkpointDir);
            dirs.push({
                name: entry.name,
                checkpointDir,
                mtimeMs: stat.mtimeMs,
                bytes,
            });
        }
        catch (error) {
            console.warn('[change-history] failed to stat checkpoint directory', {
                checkpointDir,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return dirs;
}
async function collectCheckpointCandidates() {
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation' });
    const docByCheckpointDir = new Map(docs.map(doc => [path_1.default.resolve(doc.checkpointDir), doc]));
    const dirs = await readCheckpointDirectories();
    return dirs.map(dir => {
        const doc = docByCheckpointDir.get(path_1.default.resolve(dir.checkpointDir));
        return {
            operationId: doc?._id || dir.name,
            sessionId: doc?.sessionId,
            checkpointDir: dir.checkpointDir,
            mtimeMs: dir.mtimeMs,
            bytes: dir.bytes,
        };
    });
}
function selectCheckpointCleanupTargets(candidates, activeSessionIds, limits) {
    const activeSessions = new Set(Array.from(activeSessionIds).filter(Boolean));
    const protectedCandidates = candidates.filter(candidate => candidate.sessionId && activeSessions.has(candidate.sessionId));
    const removableCandidates = candidates
        .filter(candidate => !candidate.sessionId || !activeSessions.has(candidate.sessionId))
        .sort((a, b) => a.mtimeMs - b.mtimeMs);
    const selected = new Map();
    const nowMs = limits.nowMs ?? Date.now();
    const cutoffMs = nowMs - limits.retentionDays * 24 * 60 * 60 * 1000;
    for (const candidate of removableCandidates) {
        if (candidate.mtimeMs <= cutoffMs) {
            selected.set(candidate.checkpointDir, candidate);
        }
    }
    let survivors = removableCandidates.filter(candidate => !selected.has(candidate.checkpointDir));
    const protectedBytes = protectedCandidates.reduce((sum, candidate) => sum + candidate.bytes, 0);
    if (survivors.length + protectedCandidates.length > limits.maxCount) {
        const overflow = survivors.length + protectedCandidates.length - limits.maxCount;
        for (const candidate of survivors.slice(0, overflow)) {
            selected.set(candidate.checkpointDir, candidate);
        }
        survivors = survivors.slice(overflow);
    }
    let survivorBytes = protectedBytes + survivors.reduce((sum, candidate) => sum + candidate.bytes, 0);
    for (const candidate of [...survivors]) {
        if (survivorBytes <= limits.maxBytes) {
            break;
        }
        selected.set(candidate.checkpointDir, candidate);
        survivorBytes -= candidate.bytes;
    }
    return Array.from(selected.values()).sort((a, b) => a.mtimeMs - b.mtimeMs);
}
async function hashFile(filePath) {
    return await new Promise((resolve, reject) => {
        const hash = crypto_1.default.createHash('sha256');
        const stream = fs_1.default.createReadStream(filePath);
        stream.on('data', chunk => {
            hash.update(chunk);
        });
        stream.on('end', () => {
            resolve(hash.digest('hex'));
        });
        stream.on('error', reject);
    });
}
function schedulePreviewHash(filePath) {
    return new Promise((resolve, reject) => {
        const run = () => {
            activePreviewHashTasks += 1;
            hashFile(filePath)
                .then(resolve, reject)
                .finally(() => {
                activePreviewHashTasks -= 1;
                pendingPreviewHashTasks.shift()?.();
            });
        };
        if (activePreviewHashTasks < MAX_CONCURRENT_PREVIEW_HASHES) {
            run();
        }
        else {
            pendingPreviewHashTasks.push(run);
        }
    });
}
function hashFileCached(filePath, stats) {
    const cacheKey = [path_1.default.resolve(filePath), stats.size, stats.mtimeMs, stats.ctimeMs].join('\u0000');
    const cached = previewHashCache.get(cacheKey);
    if (cached) {
        previewHashCache.delete(cacheKey);
        previewHashCache.set(cacheKey, cached);
        return cached;
    }
    const pending = schedulePreviewHash(filePath).catch(error => {
        previewHashCache.delete(cacheKey);
        throw error;
    });
    previewHashCache.set(cacheKey, pending);
    while (previewHashCache.size > MAX_PREVIEW_HASH_CACHE_ENTRIES) {
        const oldestKey = previewHashCache.keys().next().value;
        if (!oldestKey)
            break;
        previewHashCache.delete(oldestKey);
    }
    return pending;
}
async function collectWorkspaceSnapshot(workspaceDir, currentDir = workspaceDir, limits = DEFAULT_SNAPSHOT_LIMITS) {
    if (!(await pathExists(currentDir))) {
        return [];
    }
    const snapshots = [];
    const pendingDirs = [currentDir];
    let totalFiles = 0;
    let totalBytes = 0;
    while (pendingDirs.length > 0) {
        const dir = pendingDirs.pop();
        const entries = await promises_1.default.readdir(dir, { withFileTypes: true });
        const childDirs = [];
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            const lowerName = entry.name.toLowerCase();
            if (entry.isDirectory()) {
                const relativeDirectoryPath = path_1.default
                    .relative(workspaceDir, path_1.default.join(dir, entry.name))
                    .replace(/\\/g, '/');
                if (!IGNORED_DIR_NAMES.has(entry.name) &&
                    !(0, localAgentWorkspace_1.isLocalAgentChangeTrackingInternalPath)(relativeDirectoryPath)) {
                    childDirs.push(path_1.default.join(dir, entry.name));
                }
                continue;
            }
            if (!entry.isFile() || IGNORED_FILE_NAMES.has(lowerName)) {
                continue;
            }
            const absolutePath = path_1.default.join(dir, entry.name);
            const relativePath = path_1.default.relative(workspaceDir, absolutePath).split(path_1.default.sep).join('/');
            const stat = await promises_1.default.stat(absolutePath);
            totalFiles += 1;
            const excluded = stat.size > MAX_CHECKPOINT_FILE_BYTES;
            // Count every visited file, but reserve the byte budget for restorable content.
            if (!excluded)
                totalBytes += stat.size;
            if (totalFiles > limits.maxFiles || totalBytes > limits.maxBytes) {
                throw new SnapshotBudgetExceededError({
                    reason: totalFiles > limits.maxFiles ? 'file_count' : 'total_bytes',
                    totalFiles,
                    totalBytes,
                    maxFiles: limits.maxFiles,
                    maxBytes: limits.maxBytes,
                    relativePath,
                });
            }
            const hash = excluded ? '' : await hashFile(absolutePath);
            const mimeType = mime_types_1.default.lookup(absolutePath) || 'application/octet-stream';
            snapshots.push({
                relativePath,
                size: stat.size,
                modifiedAt: stat.mtime.toISOString(),
                hash,
                mimeType: String(mimeType),
                ...(excluded ? { excluded: 'file_size' } : {}),
            });
        }
        for (let index = childDirs.length - 1; index >= 0; index -= 1) {
            pendingDirs.push(childDirs[index]);
        }
    }
    return snapshots;
}
function resolveChangeTrackingRoot(workspaceDir, trackingRootDir) {
    // workspaceDir is either an explicit code project or an isolated session workspace.
    return trackingRootDir ? path_1.default.resolve(trackingRootDir) : path_1.default.resolve(workspaceDir);
}
function toSnapshotMap(files) {
    return new Map(files.map(file => [file.relativePath, file]));
}
function determineDiffMode(relativePath, sizeBefore, sizeAfter) {
    const ext = path_1.default.extname(relativePath).toLowerCase();
    const largestSize = Math.max(sizeBefore || 0, sizeAfter || 0);
    if (TEXT_DIFF_EXTENSIONS.has(ext)) {
        return largestSize > MAX_TEXT_DIFF_BYTES ? 'too_large' : 'text';
    }
    return 'binary';
}
function buildSummaryText(total, outcome) {
    if (total === 0) {
        return '未检测到文件变更';
    }
    if (outcome === 'done') {
        return `修改了 ${total} 个文件`;
    }
    return `执行中断前修改了 ${total} 个文件`;
}
function getPathExtension(relativePath) {
    const fileName = relativePath.split(/[\\/]/).pop() || relativePath;
    const match = /\.([^.]+)$/.exec(fileName);
    return match ? match[1].toLowerCase() : '';
}
function sortChangeFilesForPreview(files) {
    return files
        .map((file, index) => {
        const extension = getPathExtension(file.relativePath);
        const priority = CHANGE_PREVIEW_EXTENSION_PRIORITY.indexOf(extension);
        const isTemporary = /(^|[\\/])(tmp|temp|\.tmp)([\\/]|$)/i.test(file.relativePath);
        const reportHint = /(report|analysis|summary|报告|分析|结论|结果)/i.test(file.relativePath);
        return {
            file,
            index,
            priority: priority === -1 ? Number.MAX_SAFE_INTEGER : priority,
            isTemporary,
            reportHint,
        };
    })
        .sort((a, b) => {
        if (a.file.changeType !== b.file.changeType) {
            if (a.file.changeType === 'deleted')
                return 1;
            if (b.file.changeType === 'deleted')
                return -1;
        }
        if (a.priority !== b.priority) {
            return a.priority - b.priority;
        }
        if (a.isTemporary !== b.isTemporary) {
            return a.isTemporary ? 1 : -1;
        }
        if (a.reportHint !== b.reportHint) {
            return a.reportHint ? -1 : 1;
        }
        return a.index - b.index;
    })
        .map(candidate => candidate.file);
}
function hydrateArtifactRevisionHashes(revisions, snapshots) {
    if (!revisions?.length)
        return revisions;
    const hashByPath = new Map(snapshots.map(snapshot => [snapshot.relativePath.replace(/\\/g, '/'), snapshot.hash]));
    return revisions.map(revision => {
        const relativePath = revision.relativePath?.replace(/\\/g, '/');
        const snapshotHash = relativePath ? hashByPath.get(relativePath) : undefined;
        const hasCompleteRevisionHash = /^[a-f0-9]{64}$/i.test(revision.sha256?.trim() || '');
        return snapshotHash && !hasCompleteRevisionHash && !revision.hostEditRevision
            ? { ...revision, sha256: snapshotHash }
            : revision;
    });
}
async function writeJsonFile(filePath, data) {
    await ensureDirectoryExists(path_1.default.dirname(filePath));
    await promises_1.default.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}
async function copySnapshotFile(checkpointDir, bucket, workspaceDir, relativePath) {
    const sourcePath = path_1.default.join(workspaceDir, ...relativePath.split('/'));
    if (!(await pathExists(sourcePath))) {
        return false;
    }
    const stat = await promises_1.default.stat(sourcePath);
    if (stat.size > MAX_CHECKPOINT_FILE_BYTES) {
        return false;
    }
    const targetPath = path_1.default.join(checkpointDir, bucket, ...relativePath.split('/'));
    await ensureDirectoryExists(path_1.default.dirname(targetPath));
    await promises_1.default.copyFile(sourcePath, targetPath, fs_1.default.constants.COPYFILE_FICLONE);
    return true;
}
async function materializeBeforeSnapshot(checkpointDir, workspaceDir, manifest) {
    for (const file of manifest) {
        if (file.excluded)
            continue;
        if (!(await copySnapshotFile(checkpointDir, 'before', workspaceDir, file.relativePath))) {
            file.excluded = 'content_unavailable';
        }
    }
}
/**
 * 小范围 checkpoint 仍会先复制 before/；restore 真正需要的是 modified/deleted
 * 的 before 副本，added 走删除、unchanged 不可恢复。操作结束后删掉这些无用副本，
 * 避免每个 checkpoint 都背着一份完整快照导致 change-checkpoints 体积爆炸。
 */
async function pruneUnusedBeforeSnapshots(checkpointDir, keepRelativePaths) {
    const beforeRoot = path_1.default.join(checkpointDir, 'before');
    if (!(await pathExists(beforeRoot))) {
        return;
    }
    const walk = async (currentDir) => {
        let entries;
        try {
            entries = await promises_1.default.readdir(currentDir, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            const childPath = path_1.default.join(currentDir, entry.name);
            if (entry.isDirectory()) {
                await walk(childPath);
                continue;
            }
            if (!entry.isFile()) {
                continue;
            }
            const relativePath = path_1.default.relative(beforeRoot, childPath).split(path_1.default.sep).join('/');
            if (keepRelativePaths.has(relativePath)) {
                continue;
            }
            try {
                await promises_1.default.rm(childPath);
                await removeEmptyParentDirs(childPath, beforeRoot);
            }
            catch {
                // best-effort：删不掉的留着，不阻塞 finalize
            }
        }
    };
    await walk(beforeRoot);
}
async function removeEmptyParentDirs(targetPath, stopDir) {
    let currentDir = path_1.default.dirname(targetPath);
    const normalizedStopDir = path_1.default.resolve(stopDir);
    while (currentDir.startsWith(normalizedStopDir) && currentDir !== normalizedStopDir) {
        try {
            const entries = await promises_1.default.readdir(currentDir);
            if (entries.length > 0) {
                return;
            }
            await promises_1.default.rmdir(currentDir);
            currentDir = path_1.default.dirname(currentDir);
        }
        catch {
            return;
        }
    }
}
function buildChangeSetPayload(doc) {
    const files = taskChangeFiles(doc);
    const capabilities = new Map(files.map(file => [file.relativePath, file]));
    const filesPreview = sortChangeFilesForPreview(files)
        .slice(0, 6)
        .map(file => ({
        relativePath: file.relativePath,
        changeType: file.changeType,
        diffMode: file.diffMode,
        canDiff: capabilities.get(file.relativePath).canDiff,
        canRestore: capabilities.get(file.relativePath).canRestore,
    }));
    return {
        operationId: doc._id,
        sessionId: doc.sessionId,
        ...(doc.taskId ? { taskId: doc.taskId } : {}),
        ...(doc.artifactRevisions?.length
            ? {
                artifactRevisions: doc.artifactRevisions.map(revision => ({
                    artifactId: revision.artifactId,
                    artifactRevisionId: revision.artifactRevisionId,
                    taskId: revision.taskId,
                    relativePath: revision.relativePath,
                    sha256: revision.sha256,
                    editMode: revision.editMode,
                    hostEditRevision: revision.hostEditRevision,
                })),
            }
            : {}),
        summary: {
            added: files.filter(file => file.changeType === 'added').length,
            modified: files.filter(file => file.changeType === 'modified').length,
            deleted: files.filter(file => file.changeType === 'deleted').length,
        },
        filesPreview,
        attributionVersion: 1,
        unconfirmedCount: doc.fileChanges.filter(file => !capabilities.has(file.relativePath)).length,
        checkpointCreated: confirmedFiles(doc).length > 0,
        createdAt: doc.completedAt || doc.startedAt,
    };
}
function mapOperationSummary(doc) {
    const files = taskChangeFiles(doc);
    const paths = new Set(files.map(file => file.relativePath));
    return {
        operationId: doc._id,
        sessionId: doc.sessionId,
        taskId: doc.taskId,
        promptId: doc.promptId,
        attribution: legacyFiles(doc).length ? 'legacy_snapshot' : 'confirmed',
        workspaceDir: doc.workspaceDir,
        status: doc.status,
        summaryText: ['applied', 'noop'].includes(doc.status)
            ? buildSummaryText(files.length, 'done')
            : doc.summaryText,
        addedCount: files.filter(file => file.changeType === 'added').length,
        modifiedCount: files.filter(file => file.changeType === 'modified').length,
        deletedCount: files.filter(file => file.changeType === 'deleted').length,
        unconfirmedCount: doc.fileChanges.filter(file => !paths.has(file.relativePath)).length,
        startedAt: doc.startedAt,
        completedAt: doc.completedAt,
        revertedAt: doc.revertedAt,
        lastRestoreScope: doc.lastRestoreScope,
        lastRestoreAt: doc.lastRestoreAt,
        lastRestoreResult: doc.lastRestoreResult,
        lastRestoredFiles: doc.lastRestoredFiles,
        lastSkippedFiles: doc.lastSkippedFiles,
        lastConflictFiles: doc.lastConflictFiles,
        restoredPaths: doc.restoredPaths,
        conflictPaths: doc.conflictPaths,
    };
}
function buildOpenCandidatePaths(operation, fileChange) {
    const relativeSegments = normalizeOperationRelativePath(fileChange.relativePath).split('/');
    const candidates = [
        path_1.default.join(operation.workspaceDir, ...relativeSegments),
        path_1.default.join(operation.checkpointDir, 'after', ...relativeSegments),
    ];
    return [...new Set(candidates)];
}
function mergeUniquePaths(...groups) {
    return [...new Set(groups.flatMap(group => group || []))];
}
function normalizeOperationRelativePath(value) {
    const normalized = String(value || '')
        .trim()
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
    const segments = normalized.split('/');
    if (!normalized ||
        normalized === '.' ||
        path_1.default.posix.isAbsolute(normalized) ||
        /^[a-zA-Z]:\//.test(normalized) ||
        segments.some(segment => !segment || segment === '.' || segment === '..')) {
        throw new Error('文件路径无效');
    }
    return normalized;
}
function resolveOperationChildPath(rootDir, relativePath) {
    const normalized = normalizeOperationRelativePath(relativePath);
    const targetPath = path_1.default.resolve(rootDir, ...normalized.split('/'));
    if (!isPathInside(rootDir, targetPath)) {
        throw new Error('文件路径无效');
    }
    return targetPath;
}
function normalizeSha256(value) {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return /^[a-f0-9]{64}$/.test(normalized) ? normalized : undefined;
}
function findArtifactRevisionForFile(revisions, fileChange) {
    const relativePath = normalizeOperationRelativePath(fileChange.relativePath);
    const hashAfter = normalizeSha256(fileChange.hashAfter);
    if (!hashAfter)
        return undefined;
    const candidates = revisions || [];
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
        const revision = candidates[index];
        if (!revision.relativePath)
            continue;
        let revisionRelativePath;
        try {
            revisionRelativePath = normalizeOperationRelativePath(revision.relativePath);
        }
        catch {
            continue;
        }
        if (revisionRelativePath !== relativePath)
            continue;
        const baseSha256 = normalizeSha256(revision.sha256);
        const hostEditSha256 = normalizeSha256(revision.hostEditRevision?.sha256);
        if (baseSha256 === hashAfter || hostEditSha256 === hashAfter)
            return revision;
    }
    return undefined;
}
async function inspectOperationPreviewCandidate(params) {
    if (!isPathInside(params.rootDir, params.candidatePath))
        return null;
    try {
        const stats = await promises_1.default.lstat(params.candidatePath);
        if (!stats.isFile())
            return null;
        if (params.expectedBytes !== undefined && stats.size !== params.expectedBytes)
            return null;
        if (params.verifyHash) {
            const sha256 = normalizeSha256(await hashFileCached(params.candidatePath, stats));
            if (!sha256 || sha256 !== params.expectedSha256)
                return null;
        }
        return { sha256: params.expectedSha256, totalBytes: stats.size };
    }
    catch {
        return null;
    }
}
async function resolveOperationFilePreviewInternal(operation, fileChange, options) {
    if (fileChange.changeType === 'deleted') {
        return { previewSource: 'unavailable', reason: 'deleted' };
    }
    const expectedSha256 = normalizeSha256(fileChange.hashAfter);
    if (!expectedSha256) {
        return { previewSource: 'unavailable', reason: 'content_missing_or_mismatch' };
    }
    const checkpointRoot = path_1.default.join(operation.checkpointDir, 'after');
    const checkpointPath = resolveOperationChildPath(checkpointRoot, fileChange.relativePath);
    const resolveCheckpoint = async () => {
        if (!(await pathExists(operation.checkpointDir))) {
            return { previewSource: 'unavailable', reason: 'checkpoint_missing' };
        }
        const checkpoint = await inspectOperationPreviewCandidate({
            rootDir: checkpointRoot,
            candidatePath: checkpointPath,
            expectedSha256,
            expectedBytes: fileChange.sizeAfter,
            verifyHash: options.verifyCheckpointHash,
        });
        return checkpoint
            ? {
                previewSource: 'checkpoint',
                previewPath: checkpointPath,
                previewRoot: checkpointRoot,
                ...checkpoint,
            }
            : { previewSource: 'unavailable', reason: 'content_missing_or_mismatch' };
    };
    if (options.preferCheckpoint) {
        return resolveCheckpoint();
    }
    const workspacePath = resolveOperationChildPath(operation.workspaceDir, fileChange.relativePath);
    const current = await inspectOperationPreviewCandidate({
        rootDir: operation.workspaceDir,
        candidatePath: workspacePath,
        expectedSha256,
        expectedBytes: fileChange.sizeAfter,
        verifyHash: true,
    });
    if (current) {
        return {
            previewSource: 'current',
            previewPath: workspacePath,
            previewRoot: operation.workspaceDir,
            ...current,
        };
    }
    return resolveCheckpoint();
}
async function readOperationDocument(operationId) {
    const db = await getChangeHistoryDb();
    const doc = await db.findOne({ _id: operationId, type: 'change_operation' });
    if (!doc) {
        throw new Error('未找到对应的文件变更记录，历史快照可能已清理');
    }
    return doc;
}
async function readOperation(operationId) {
    const doc = await readOperationDocument(operationId);
    if (!(await pathExists(doc.checkpointDir))) {
        throw new Error('文件变更记录已清理');
    }
    return { ...doc, fileChanges: historyFiles(doc) };
}
async function restoreFileInternal(operation, fileChange) {
    const workspacePath = path_1.default.join(operation.workspaceDir, ...fileChange.relativePath.split('/'));
    const beforePath = path_1.default.join(operation.checkpointDir, 'before', ...fileChange.relativePath.split('/'));
    const afterPath = path_1.default.join(operation.checkpointDir, 'after', ...fileChange.relativePath.split('/'));
    const safePath = async (root, candidate) => {
        const realRoot = await promises_1.default.realpath(root);
        let parent = path_1.default.dirname(candidate);
        while (!(await pathExists(parent))) {
            const next = path_1.default.dirname(parent);
            if (next === parent)
                return false;
            parent = next;
        }
        const realParent = await promises_1.default.realpath(parent);
        if (realParent !== realRoot && !isPathInside(realRoot, realParent))
            return false;
        if (await pathExists(candidate))
            return (await promises_1.default.lstat(candidate)).isFile();
        return true;
    };
    if (!(await safePath(operation.workspaceDir, workspacePath)))
        return { restored: false, conflict: true };
    const currentExists = await pathExists(workspacePath);
    const afterExists = await pathExists(afterPath);
    const beforeExists = await pathExists(beforePath);
    if (fileChange.changeType === 'added') {
        if (!currentExists) {
            return { restored: false, conflict: false };
        }
        const currentHash = await hashFile(workspacePath);
        if (!fileChange.hashAfter || currentHash !== fileChange.hashAfter) {
            return { restored: false, conflict: true };
        }
        await promises_1.default.rm(workspacePath);
        await removeEmptyParentDirs(workspacePath, operation.workspaceDir);
        return { restored: true, conflict: false };
    }
    if (fileChange.hashAfter) {
        if (!currentExists) {
            return { restored: false, conflict: true };
        }
        const currentHash = await hashFile(workspacePath);
        if (currentHash !== fileChange.hashAfter) {
            return { restored: false, conflict: true };
        }
    }
    else if (currentExists || afterExists) {
        return { restored: false, conflict: true };
    }
    if (!beforeExists ||
        !fileChange.hashBefore ||
        !(await safePath(path_1.default.join(operation.checkpointDir, 'before'), beforePath)) ||
        (await hashFile(beforePath)) !== fileChange.hashBefore) {
        return { restored: false, conflict: true };
    }
    await ensureDirectoryExists(path_1.default.dirname(workspacePath));
    await promises_1.default.copyFile(beforePath, workspacePath);
    return { restored: true, conflict: false };
}
async function beginTrackedOperation(params) {
    await ensureDirectoryExists(getCheckpointBasePath());
    const startedAt = new Date().toISOString();
    const operationId = crypto_1.default.randomUUID();
    const checkpointDir = path_1.default.join(getCheckpointBasePath(), operationId);
    await ensureDirectoryExists(checkpointDir);
    const trackingRootDir = resolveChangeTrackingRoot(params.workspaceDir, params.trackingRootDir);
    const snapshotLimits = normalizeSnapshotLimits(params.snapshotLimits);
    let snapshotAvailable = true;
    let snapshotError;
    let excludedFileCount = 0;
    try {
        const beforeManifest = await collectWorkspaceSnapshot(params.workspaceDir, trackingRootDir, snapshotLimits);
        await materializeBeforeSnapshot(checkpointDir, params.workspaceDir, beforeManifest);
        await writeJsonFile(path_1.default.join(checkpointDir, 'manifest-before.json'), beforeManifest);
        const excludedFiles = beforeManifest.filter(file => file.excluded);
        excludedFileCount = excludedFiles.length;
        if (excludedFileCount) {
            console.info('[change-history] files excluded from checkpoint; task receipts remain enabled', {
                sessionId: params.sessionId,
                excludedFileCount,
                maxFileBytes: MAX_CHECKPOINT_FILE_BYTES,
                files: excludedFiles.slice(0, 10).map(file => ({
                    relativePath: file.relativePath,
                    reason: file.excluded,
                    size: file.size,
                })),
            });
        }
    }
    catch (error) {
        await promises_1.default.rm(checkpointDir, { recursive: true, force: true });
        // Keep a metadata-only checkpoint entry so existing retention cleanup owns it.
        await ensureDirectoryExists(checkpointDir);
        snapshotAvailable = false;
        snapshotError = error;
        console.warn('[change-history] checkpoint unavailable; task receipts remain enabled', {
            sessionId: params.sessionId,
            error: String(error),
        });
    }
    const doc = {
        _id: operationId,
        type: 'change_operation',
        attributionVersion: 1,
        writeEvidence: [],
        sessionId: params.sessionId,
        taskId: params.taskId,
        promptId: params.promptId,
        workspaceDir: params.workspaceDir,
        trackingRootDir,
        source: 'local_agent',
        status: 'pending',
        summaryText: '',
        addedCount: 0,
        modifiedCount: 0,
        deletedCount: 0,
        fileChanges: [],
        snapshotAvailable,
        checkpointDir,
        startedAt,
    };
    const db = await getChangeHistoryDb();
    await db.insert(doc);
    if (!snapshotAvailable) {
        const stats = snapshotError instanceof SnapshotBudgetExceededError ? snapshotError.stats : undefined;
        return {
            skipped: true,
            operationId,
            checkpointDir,
            startedAt,
            reason: stats ? 'snapshot_budget_exceeded' : 'snapshot_unavailable',
            ...(stats
                ? {
                    totalFiles: stats.totalFiles,
                    totalBytes: stats.totalBytes,
                    maxFiles: stats.maxFiles,
                    maxBytes: stats.maxBytes,
                    limitReason: stats.reason,
                    ...(stats.relativePath ? { relativePath: stats.relativePath } : {}),
                }
                : {}),
        };
    }
    return {
        skipped: false,
        operationId,
        checkpointDir,
        startedAt,
        excludedFileCount,
    };
}
async function getCheckpointCleanupSettings() {
    try {
        const raw = await promises_1.default.readFile(getCheckpointCleanupSettingsPath(), 'utf8');
        return normalizeCleanupSettings(JSON.parse(raw));
    }
    catch {
        return { ...DEFAULT_CHECKPOINT_CLEANUP_SETTINGS };
    }
}
async function updateCheckpointCleanupSettings(patch) {
    const current = await getCheckpointCleanupSettings();
    const next = normalizeCleanupSettings({
        ...current,
        ...patch,
    });
    await ensureDirectoryExists(getDbBasePath());
    await writeJsonFile(getCheckpointCleanupSettingsPath(), next);
    return next;
}
async function getCheckpointStats() {
    await removeTrashDirectories();
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation' });
    const docByCheckpointDir = new Map(docs.map(doc => [path_1.default.resolve(doc.checkpointDir), doc]));
    const dirs = await readCheckpointDirectories();
    const bySession = new Map();
    let totalBytes = 0;
    let oldestAt = null;
    for (const dir of dirs) {
        totalBytes += dir.bytes;
        const modifiedAt = new Date(dir.mtimeMs).toISOString();
        if (!oldestAt || modifiedAt < oldestAt) {
            oldestAt = modifiedAt;
        }
        const doc = docByCheckpointDir.get(path_1.default.resolve(dir.checkpointDir));
        const sessionId = doc?.sessionId || 'unknown';
        const existing = bySession.get(sessionId);
        if (!existing) {
            bySession.set(sessionId, {
                sessionId,
                summaryText: doc?.summaryText || undefined,
                count: 1,
                bytes: dir.bytes,
                latestAt: modifiedAt,
            });
            continue;
        }
        existing.count += 1;
        existing.bytes += dir.bytes;
        if (modifiedAt > existing.latestAt) {
            existing.latestAt = modifiedAt;
            existing.summaryText = doc?.summaryText || existing.summaryText;
        }
    }
    return {
        total: dirs.length,
        totalBytes,
        oldestAt,
        bySession: Array.from(bySession.values()).sort((a, b) => b.latestAt.localeCompare(a.latestAt)),
    };
}
async function moveCheckpointToTrash(checkpointRootDir, checkpointDir) {
    if (!isPathInside(checkpointRootDir, checkpointDir)) {
        throw new Error('checkpoint path is outside checkpoint root');
    }
    const trashRoot = path_1.default.join(checkpointRootDir, `.trash-${Date.now()}`);
    const trashPath = path_1.default.join(trashRoot, path_1.default.basename(checkpointDir));
    if (!isPathInside(checkpointRootDir, trashRoot) || !isPathInside(trashRoot, trashPath)) {
        throw new Error('trash path is outside checkpoint root');
    }
    await ensureDirectoryExists(trashRoot);
    await promises_1.default.rename(checkpointDir, trashPath);
    return trashPath;
}
async function removeOperationDocuments(operationIds) {
    const ids = operationIds.filter(Boolean);
    if (ids.length === 0) {
        return;
    }
    const db = await getChangeHistoryDb();
    // Keep the original operation identity even before its first receipt arrives.
    // Cleanup revokes snapshot capabilities; a late receipt must not disappear or
    // be rebound to a newer task. Session deletion still owns metadata deletion.
    await db.update({ _id: { $in: ids }, type: 'change_operation' }, { $set: { snapshotAvailable: false, fileChanges: [] } }, { multi: true });
}
async function cleanupCheckpoints(options = {}, activeSessionIds = []) {
    await ensureDirectoryExists(getCheckpointBasePath());
    await removeTrashDirectories();
    const keepActiveSessions = options.keepActiveSessions !== false;
    const activeSessions = keepActiveSessions
        ? new Set(Array.from(activeSessionIds).filter(Boolean))
        : new Set();
    const sessionIds = new Set((options.sessionIds || []).map(String).filter(Boolean));
    const candidates = await collectCheckpointCandidates();
    let targets;
    if (sessionIds.size > 0) {
        targets = candidates.filter(candidate => (candidate.sessionId ? sessionIds.has(candidate.sessionId) : sessionIds.has('unknown')) &&
            (!keepActiveSessions || !candidate.sessionId || !activeSessions.has(candidate.sessionId)));
    }
    else if (options.olderThanDays !== undefined) {
        const cutoffMs = Date.now() - Math.max(0, options.olderThanDays) * 24 * 60 * 60 * 1000;
        targets = candidates.filter(candidate => candidate.mtimeMs <= cutoffMs &&
            (!keepActiveSessions || !candidate.sessionId || !activeSessions.has(candidate.sessionId)));
    }
    else {
        const settings = await getCheckpointCleanupSettings();
        if (!settings.enabled) {
            return { removedCount: 0, freedBytes: 0 };
        }
        targets = selectCheckpointCleanupTargets(candidates, activeSessions, settings);
    }
    const checkpointRootDir = getCheckpointBasePath();
    let removedCount = 0;
    let freedBytes = 0;
    const removedOperationIds = [];
    for (const target of targets.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
        try {
            const trashPath = await moveCheckpointToTrash(checkpointRootDir, target.checkpointDir);
            removedCount += 1;
            freedBytes += target.bytes;
            if (target.operationId) {
                removedOperationIds.push(target.operationId);
            }
            promises_1.default.rm(trashPath, { recursive: true, force: true }).catch(error => {
                console.warn('[change-history] failed to remove trashed checkpoint', {
                    trashPath,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        }
        catch (error) {
            console.warn('[change-history] skipped checkpoint cleanup target', {
                checkpointDir: target.checkpointDir,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    await removeOperationDocuments(removedOperationIds);
    return { removedCount, freedBytes };
}
async function finalizeWithoutSnapshot(operation, outcome, errorMessage) {
    const nextDoc = {
        ...operation,
        snapshotAvailable: false,
        status: taskChangeFiles(operation).length
            ? 'applied'
            : outcome === 'done' || outcome === 'paused'
                ? 'noop'
                : 'failed',
        summaryText: buildSummaryText(taskChangeFiles(operation).length, outcome),
        completedAt: new Date().toISOString(),
        errorMessage,
    };
    await updateOperationFields(nextDoc);
    const saved = await readOperationDocument(operation._id);
    return {
        operation: mapOperationSummary(saved),
        fileChanges: [],
        changeSet: buildChangeSetPayload(saved),
    };
}
async function finalizeTrackedOperation(params) {
    const operation = await readOperationDocument(params.operationId);
    if (operation.snapshotAvailable === false) {
        return finalizeWithoutSnapshot(operation, params.outcome, params.errorMessage);
    }
    const beforeManifestPath = path_1.default.join(operation.checkpointDir, 'manifest-before.json');
    const trackingRootDir = operation.trackingRootDir || params.workspaceDir;
    let beforeManifest;
    let afterManifest;
    const fileChanges = [];
    try {
        beforeManifest = JSON.parse(await promises_1.default.readFile(beforeManifestPath, 'utf8'));
        afterManifest = await collectWorkspaceSnapshot(params.workspaceDir, trackingRootDir);
        const beforeMap = toSnapshotMap(beforeManifest);
        const afterMap = toSnapshotMap(afterManifest);
        const allPaths = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort((a, b) => a.localeCompare(b));
        for (const relativePath of allPaths) {
            if ((0, artifacts_1.isArtifactProtocolMetadataPath)(relativePath))
                continue;
            const before = beforeMap.get(relativePath);
            const after = afterMap.get(relativePath);
            // Keep exclusion metadata on both sides so crossing the size limit cannot
            // turn an existing file into an apparent addition/deletion or enable restore.
            if (before?.excluded || after?.excluded)
                continue;
            if (!before && !after) {
                continue;
            }
            if (!before && after) {
                if (!(await copySnapshotFile(operation.checkpointDir, 'after', params.workspaceDir, relativePath))) {
                    after.excluded = 'content_unavailable';
                    continue;
                }
                const diffMode = determineDiffMode(relativePath, undefined, after.size);
                fileChanges.push({
                    relativePath,
                    changeType: 'added',
                    diffMode,
                    mimeType: after.mimeType,
                    sizeAfter: after.size,
                    hashAfter: after.hash,
                });
                continue;
            }
            if (before && !after) {
                const diffMode = determineDiffMode(relativePath, before.size, undefined);
                fileChanges.push({
                    relativePath,
                    changeType: 'deleted',
                    diffMode,
                    mimeType: before.mimeType,
                    sizeBefore: before.size,
                    hashBefore: before.hash,
                });
                continue;
            }
            if (!before || !after || before.hash === after.hash) {
                continue;
            }
            const diffMode = determineDiffMode(relativePath, before.size, after.size);
            if (!(await copySnapshotFile(operation.checkpointDir, 'after', params.workspaceDir, relativePath))) {
                after.excluded = 'content_unavailable';
                continue;
            }
            fileChanges.push({
                relativePath,
                changeType: 'modified',
                diffMode,
                mimeType: after.mimeType || before.mimeType,
                sizeBefore: before.size,
                sizeAfter: after.size,
                hashBefore: before.hash,
                hashAfter: after.hash,
            });
        }
        await writeJsonFile(path_1.default.join(operation.checkpointDir, 'manifest-after.json'), afterManifest);
        // 只有 modified/deleted 的文件在 restore 时需要 before 副本，其余（unchanged）
        // 都是 beginTrackedOperation 全量复制留下的冗余，删掉以控制 checkpoint 体积。
        const beforeKeepPaths = new Set(fileChanges
            .filter(file => file.changeType === 'modified' || file.changeType === 'deleted')
            .map(file => file.relativePath));
        await pruneUnusedBeforeSnapshots(operation.checkpointDir, beforeKeepPaths);
    }
    catch (error) {
        console.warn('[change-history] finalize snapshot unavailable; preserving task receipts', {
            operationId: operation._id,
            error: String(error),
        });
        return finalizeWithoutSnapshot(operation, params.outcome, String(error));
    }
    const addedCount = fileChanges.filter(file => file.changeType === 'added').length;
    const modifiedCount = fileChanges.filter(file => file.changeType === 'modified').length;
    const deletedCount = fileChanges.filter(file => file.changeType === 'deleted').length;
    const totalChanged = fileChanges.length;
    const completedAt = new Date().toISOString();
    const artifactRevisions = hydrateArtifactRevisionHashes(params.artifactRevisions, afterManifest);
    const identifiedFileChanges = fileChanges.map(file => {
        if (file.changeType === 'deleted')
            return file;
        const revision = findArtifactRevisionForFile(artifactRevisions, file);
        return revision
            ? {
                ...file,
                artifactId: revision.artifactId,
                artifactRevisionId: revision.artifactRevisionId,
                taskId: revision.taskId || operation.taskId,
            }
            : file;
    });
    const nextDoc = {
        ...operation,
        workspaceDir: params.workspaceDir,
        status: totalChanged === 0
            ? params.outcome === 'done' || params.outcome === 'paused'
                ? 'noop'
                : 'failed'
            : 'applied',
        summaryText: buildSummaryText(totalChanged, params.outcome),
        addedCount,
        modifiedCount,
        deletedCount,
        fileChanges: identifiedFileChanges,
        artifactRevisions,
        completedAt,
        errorMessage: params.errorMessage,
    };
    await updateOperationFields(nextDoc);
    const saved = await readOperationDocument(operation._id);
    return {
        operation: mapOperationSummary(saved),
        fileChanges: confirmedFiles(saved),
        changeSet: buildChangeSetPayload(saved),
    };
}
async function listSessionOperations(sessionId) {
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation', sessionId }).sort({ startedAt: -1 });
    return docs.map(mapOperationSummary);
}
async function findStoredArtifactRevision(params) {
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation', sessionId: params.sessionId });
    for (const doc of docs) {
        const revision = doc.artifactRevisions?.find(item => item.taskId === params.taskId &&
            item.artifactId === params.artifactId &&
            item.artifactRevisionId === params.artifactRevisionId);
        if (revision) {
            return {
                ...revision,
                sessionId: doc.sessionId,
                workspaceDir: doc.workspaceDir,
            };
        }
    }
    return null;
}
async function listStoredArtifactRevisions(sessionId) {
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation', sessionId });
    return docs.flatMap(doc => (doc.artifactRevisions || []).map(revision => ({
        ...revision,
        sessionId: doc.sessionId,
        workspaceDir: doc.workspaceDir,
    })));
}
async function updateStoredArtifactHostEditRevision(params) {
    const db = await getChangeHistoryDb();
    const docs = await db.find({ type: 'change_operation', sessionId: params.sessionId });
    for (const doc of docs) {
        const revision = doc.artifactRevisions?.find(item => item.taskId === params.taskId &&
            item.artifactId === params.artifactId &&
            item.artifactRevisionId === params.artifactRevisionId);
        if (!revision)
            continue;
        const effectiveSha256 = normalizeSha256(revision.hostEditRevision?.sha256 || revision.sha256);
        for (const fileChange of doc.fileChanges) {
            if (fileChange.artifactRevisionId || !fileChange.hashAfter || !revision.relativePath)
                continue;
            let fileRelativePath;
            let revisionRelativePath;
            try {
                fileRelativePath = normalizeOperationRelativePath(fileChange.relativePath);
                revisionRelativePath = normalizeOperationRelativePath(revision.relativePath);
            }
            catch {
                continue;
            }
            if (fileRelativePath === revisionRelativePath &&
                normalizeSha256(fileChange.hashAfter) === effectiveSha256) {
                fileChange.artifactId = revision.artifactId;
                fileChange.artifactRevisionId = revision.artifactRevisionId;
                fileChange.taskId = revision.taskId || doc.taskId;
            }
        }
        revision.hostEditRevision = (0, localAgentArtifactRevision_1.createNextHostEditRevision)(revision.hostEditRevision, params.sha256);
        await updateOperationFields(doc);
        return true;
    }
    return false;
}
function findOperationFile(operation, requestedRelativePath) {
    const relativePath = normalizeOperationRelativePath(requestedRelativePath);
    const fileChange = operation.fileChanges.find(file => normalizeOperationRelativePath(file.relativePath) === relativePath);
    if (!fileChange) {
        throw new Error('未找到对应的文件变更');
    }
    return fileChange;
}
async function resolveOperationFilePreview(params) {
    const operation = await readOperationDocument(params.operationId);
    const fileChange = findOperationFile(operation, params.relativePath);
    return resolveOperationFilePreviewInternal(operation, fileChange, {
        verifyCheckpointHash: true,
        preferCheckpoint: params.preferCheckpoint === true,
    });
}
/** Receipt display does not grant checkpoint, preview, restore or sync authority. */
async function getTaskChangeFiles(operationId, sessionId) {
    const operation = await readOperationDocument(operationId);
    if (sessionId && operation.sessionId !== sessionId)
        throw new Error('变更记录归属发生变化');
    return Promise.all(taskChangeFiles(operation).map(async (file) => {
        let canDiff = file.canDiff;
        let canRestore = file.canRestore;
        const checkpointExists = await pathExists(operation.checkpointDir);
        if (!checkpointExists)
            canDiff = canRestore = false;
        if (canDiff || canRestore) {
            const inspect = async (bucket, sha256) => {
                if (!sha256)
                    return false;
                const rootDir = path_1.default.join(operation.checkpointDir, bucket);
                return Boolean(await inspectOperationPreviewCandidate({
                    rootDir,
                    candidatePath: resolveOperationChildPath(rootDir, file.relativePath),
                    expectedSha256: sha256,
                    verifyHash: true,
                }));
            };
            const before = file.changeType === 'added' || (await inspect('before', file.hashBefore));
            const after = file.changeType === 'deleted' || (await inspect('after', file.hashAfter));
            canDiff = canDiff && before && after;
            canRestore = canRestore && before;
            if (canRestore) {
                const currentPath = resolveOperationChildPath(operation.workspaceDir, file.relativePath);
                canRestore =
                    file.changeType === 'deleted'
                        ? !(await pathExists(currentPath))
                        : Boolean(file.hashAfter &&
                            (await inspectOperationPreviewCandidate({
                                rootDir: operation.workspaceDir,
                                candidatePath: currentPath,
                                expectedSha256: file.hashAfter,
                                verifyHash: true,
                            })));
            }
        }
        return {
            relativePath: file.relativePath,
            changeType: file.changeType,
            diffMode: file.diffMode,
            ...(file.sizeBefore !== undefined ? { sizeBefore: file.sizeBefore } : {}),
            ...(file.sizeAfter !== undefined ? { sizeAfter: file.sizeAfter } : {}),
            attribution: file.attribution,
            canDiff,
            canRestore,
        };
    }));
}
async function getOperationDetail(operationId, options = {}) {
    const operation = await readOperationDocument(operationId);
    const files = await Promise.all((options.includeUnconfirmed
        ? operation.fileChanges
        : options.includeLegacy
            ? historyFiles(operation)
            : confirmedFiles(operation)).map(async (file) => {
        // The history panel loads many operations in parallel. Checkpoint files were materialized
        // from hashAfter during finalize, so detail loading only validates their path/type/size.
        // readOperationFile and presentation preview re-hash the selected checkpoint before use.
        const preview = await resolveOperationFilePreviewInternal(operation, file, {
            verifyCheckpointHash: options.verifyPreviewHashes === true,
        });
        const revision = file.changeType === 'deleted'
            ? undefined
            : findArtifactRevisionForFile(operation.artifactRevisions, file);
        const artifactId = file.artifactId || revision?.artifactId;
        const artifactRevisionId = file.artifactRevisionId || revision?.artifactRevisionId;
        const taskId = file.taskId || revision?.taskId || operation.taskId;
        return {
            ...file,
            operationId: operation._id,
            ...(artifactId && artifactRevisionId
                ? {
                    artifactId,
                    artifactRevisionId,
                    taskId,
                }
                : {}),
            ...(file.hashAfter ? { sha256: file.hashAfter } : {}),
            previewSource: preview.previewSource,
            ...(preview.previewSource !== 'unavailable' ? { previewPath: preview.previewPath } : {}),
            openCandidatePaths: buildOpenCandidatePaths(operation, file),
        };
    }));
    return {
        operation: mapOperationSummary(operation),
        files,
    };
}
async function readOperationFile(params) {
    const operation = await readOperationDocument(params.operationId);
    const fileChange = findOperationFile(operation, params.relativePath);
    const preview = await resolveOperationFilePreviewInternal(operation, fileChange, {
        verifyCheckpointHash: true,
    });
    if (preview.previewSource === 'unavailable') {
        if (preview.reason === 'deleted') {
            throw new Error('该文件在本次操作中已删除，无法预览');
        }
        if (preview.reason === 'checkpoint_missing') {
            throw new Error('该历史文件快照已清理');
        }
        throw new Error('该历史文件版本不可用');
    }
    const requestedMaxBytes = Number(params.maxBytes);
    const maxBytes = Number.isFinite(requestedMaxBytes) && requestedMaxBytes > 0
        ? Math.min(Math.floor(requestedMaxBytes), MAX_OPERATION_FILE_READ_BYTES)
        : DEFAULT_OPERATION_FILE_READ_BYTES;
    const readBytes = Math.min(preview.totalBytes, maxBytes);
    const file = await promises_1.default.open(preview.previewPath, 'r');
    try {
        const buffer = Buffer.alloc(readBytes);
        const { bytesRead } = await file.read(buffer, 0, readBytes, 0);
        const contentBuffer = buffer.subarray(0, bytesRead);
        const truncated = preview.totalBytes > bytesRead;
        const decoded = (0, localAgentWorkspaceText_1.decodeLocalAgentWorkspaceText)(contentBuffer, { truncated });
        return {
            relativePath: normalizeOperationRelativePath(fileChange.relativePath),
            content: decoded.content,
            truncated,
            totalBytes: preview.totalBytes,
            sha256: preview.sha256,
            previewSource: preview.previewSource,
            encoding: decoded.encoding,
        };
    }
    finally {
        await file.close();
    }
}
async function getFileDiff(params) {
    const operation = await readOperation(params.operationId);
    const fileChange = operation.fileChanges.find(file => file.relativePath === params.relativePath);
    if (!fileChange) {
        throw new Error('未找到对应的文件变更');
    }
    if (fileChange.diffMode === 'text') {
        const beforePath = path_1.default.join(operation.checkpointDir, 'before', ...params.relativePath.split('/'));
        const afterPath = path_1.default.join(operation.checkpointDir, 'after', ...params.relativePath.split('/'));
        const beforeText = (await pathExists(beforePath))
            ? await promises_1.default.readFile(beforePath, 'utf8')
            : '';
        const afterText = (await pathExists(afterPath))
            ? await promises_1.default.readFile(afterPath, 'utf8')
            : '';
        return {
            kind: 'text',
            relativePath: params.relativePath,
            beforeText,
            afterText,
        };
    }
    return {
        kind: 'binary',
        relativePath: params.relativePath,
        message: fileChange.diffMode === 'too_large'
            ? '文件过大，暂不展示全文差异。'
            : '该文件类型暂不展示文本差异。',
        sizeBefore: fileChange.sizeBefore,
        sizeAfter: fileChange.sizeAfter,
    };
}
async function restoreOperation(operationId) {
    const operation = await readOperation(operationId);
    let restoredFiles = 0;
    let skippedFiles = 0;
    let conflictFiles = 0;
    const restoredPaths = [];
    const conflictPaths = [];
    for (const fileChange of operation.fileChanges) {
        const result = await restoreFileInternal(operation, fileChange);
        if (result.conflict) {
            conflictFiles += 1;
            conflictPaths.push(fileChange.relativePath);
            continue;
        }
        if (result.restored) {
            restoredFiles += 1;
            restoredPaths.push(fileChange.relativePath);
        }
        else {
            skippedFiles += 1;
        }
    }
    const restoredAt = new Date().toISOString();
    const lastRestoreResult = conflictFiles > 0
        ? restoredFiles > 0
            ? 'partial'
            : 'conflict'
        : restoredFiles > 0
            ? 'success'
            : 'noop';
    const nextDoc = {
        ...operation,
        status: conflictFiles === 0 && restoredFiles > 0 ? 'reverted' : operation.status,
        revertedAt: conflictFiles === 0 && restoredFiles > 0 ? restoredAt : operation.revertedAt,
        lastRestoreScope: 'operation',
        lastRestoreAt: restoredAt,
        lastRestoreResult,
        lastRestoredFiles: restoredFiles,
        lastSkippedFiles: skippedFiles,
        lastConflictFiles: conflictFiles,
        restoredPaths: conflictFiles === 0 && restoredFiles === operation.fileChanges.length
            ? operation.fileChanges.map(file => file.relativePath)
            : mergeUniquePaths(operation.restoredPaths, restoredPaths),
        conflictPaths: conflictFiles > 0 ? conflictPaths : [],
    };
    const db = await getChangeHistoryDb();
    const { _id: _id, fileChanges: _files, writeEvidence: _writes, ...restoreDoc } = nextDoc;
    await db.update({ _id: operation._id }, { $set: restoreDoc });
    return {
        restored: restoredFiles > 0 && conflictFiles === 0,
        restoredFiles,
        skippedFiles,
        conflictFiles,
        restoredAt,
    };
}
async function restoreSingleFile(params) {
    const operation = await readOperation(params.operationId);
    const fileChange = operation.fileChanges.find(file => file.relativePath === params.relativePath);
    if (!fileChange) {
        throw new Error('未找到对应的文件变更');
    }
    const result = await restoreFileInternal(operation, fileChange);
    const restoredAt = new Date().toISOString();
    const nextRestoredPaths = result.restored
        ? mergeUniquePaths(operation.restoredPaths, [params.relativePath])
        : operation.restoredPaths || [];
    const nextConflictPaths = result.conflict
        ? mergeUniquePaths(operation.conflictPaths, [params.relativePath])
        : (operation.conflictPaths || []).filter(item => item !== params.relativePath);
    const nextDoc = {
        ...operation,
        status: result.restored && operation.fileChanges.length === 1 ? 'reverted' : operation.status,
        revertedAt: result.restored && operation.fileChanges.length === 1 ? restoredAt : operation.revertedAt,
        lastRestoreScope: 'file',
        lastRestoreAt: restoredAt,
        lastRestoreResult: result.conflict ? 'conflict' : result.restored ? 'partial' : 'noop',
        lastRestoredFiles: result.restored ? 1 : 0,
        lastSkippedFiles: result.restored || result.conflict ? 0 : 1,
        lastConflictFiles: result.conflict ? 1 : 0,
        restoredPaths: nextRestoredPaths,
        conflictPaths: nextConflictPaths,
    };
    const db = await getChangeHistoryDb();
    const { _id: _id, fileChanges: _files, writeEvidence: _writes, ...restoreDoc } = nextDoc;
    await db.update({ _id: operation._id }, { $set: restoreDoc });
    return {
        restored: result.restored,
        conflict: result.conflict,
        restoredAt,
    };
}
//# sourceMappingURL=changeHistoryManager.js.map