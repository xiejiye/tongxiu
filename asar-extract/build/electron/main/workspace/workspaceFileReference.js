"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.filterExistingWorkspaceFiles = filterExistingWorkspaceFiles;
exports.resolveWorkspaceFileReference = resolveWorkspaceFileReference;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const localAgentWorkspace_1 = require("./localAgentWorkspace");
const IGNORED_DIRECTORY_NAMES = new Set([
    '.git',
    '.next',
    '__pycache__',
    'build',
    'coverage',
    'dist',
    'node_modules',
    'out',
    'target',
]);
const MAX_SCANNED_ENTRIES = 50_000;
const MAX_MATCHES = 50;
function isPathInsideOrEqual(parent, child) {
    const relative = node_path_1.default.relative(parent, child);
    return (relative === '' || (!!relative && !relative.startsWith('..') && !node_path_1.default.isAbsolute(relative)));
}
function decodePathSafely(value) {
    try {
        return decodeURIComponent(value);
    }
    catch {
        return value;
    }
}
function normalizeReferencePath(value) {
    let normalized = decodePathSafely(String(value || '').trim());
    normalized = normalized.replace(/^(?:local-file|file):\/\//i, '');
    normalized = normalized.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    return normalized;
}
function toComparablePath(value, caseInsensitive) {
    const normalized = value.replace(/\\/g, '/').replace(/^\/+/, '');
    return caseInsensitive ? normalized.toLowerCase() : normalized;
}
function toCaseFoldedPathSegment(value) {
    return value.normalize('NFC').toLowerCase();
}
async function resolveActualRelativePath(rootDir, relativePath, caseInsensitive) {
    const actualSegments = [];
    let currentDirectory = rootDir;
    for (const requestedSegment of relativePath.split(/[\\/]+/).filter(Boolean)) {
        let entryNames;
        try {
            entryNames = await promises_1.default.readdir(currentDirectory);
        }
        catch {
            return null;
        }
        const exactMatch = entryNames.find(entryName => entryName === requestedSegment);
        const caseInsensitiveMatches = caseInsensitive
            ? entryNames.filter(entryName => toCaseFoldedPathSegment(entryName) === toCaseFoldedPathSegment(requestedSegment))
            : [];
        const actualSegment = exactMatch || (caseInsensitiveMatches.length === 1 ? caseInsensitiveMatches[0] : null);
        if (!actualSegment)
            return null;
        actualSegments.push(actualSegment);
        currentDirectory = node_path_1.default.join(currentDirectory, actualSegment);
    }
    return actualSegments.join('/');
}
async function resolveExactFile(rootDir, relativePath, caseInsensitive) {
    const actualRelativePath = await resolveActualRelativePath(rootDir, relativePath, caseInsensitive);
    if (!actualRelativePath)
        return null;
    const absolutePath = node_path_1.default.resolve(rootDir, actualRelativePath);
    if (!isPathInsideOrEqual(rootDir, absolutePath))
        return null;
    try {
        const [realRootDir, realFilePath, stats] = await Promise.all([
            promises_1.default.realpath(rootDir),
            promises_1.default.realpath(absolutePath),
            promises_1.default.stat(absolutePath),
        ]);
        if (!stats.isFile() || !isPathInsideOrEqual(realRootDir, realFilePath))
            return null;
        return actualRelativePath;
    }
    catch {
        return null;
    }
}
async function filterExistingWorkspaceFiles(params) {
    const rootDir = node_path_1.default.resolve(params.rootDir);
    const platform = params.platform || process.platform;
    const caseInsensitive = platform === 'darwin' || platform === 'win32';
    const seen = new Set();
    const candidatePaths = params.relativePaths.map(normalizeReferencePath).filter(relativePath => {
        if (!relativePath || node_path_1.default.isAbsolute(relativePath) || relativePath.split('/').includes('..')) {
            return false;
        }
        const comparablePath = toComparablePath(relativePath, caseInsensitive);
        if (seen.has(comparablePath))
            return false;
        seen.add(comparablePath);
        return true;
    });
    const resolvedPaths = await Promise.all(candidatePaths.map(relativePath => resolveExactFile(rootDir, relativePath, caseInsensitive)));
    return resolvedPaths.filter((relativePath) => Boolean(relativePath));
}
function getExactCandidates(rootDir, referencePath, caseInsensitive) {
    const candidates = [referencePath];
    const rootName = node_path_1.default.basename(rootDir);
    const comparableReference = toComparablePath(referencePath, caseInsensitive);
    const comparableRootName = toComparablePath(rootName, caseInsensitive);
    if (comparableReference.startsWith(`${comparableRootName}/`)) {
        candidates.push(referencePath.slice(rootName.length + 1));
    }
    return [...new Set(candidates.filter(Boolean))];
}
async function resolveWorkspaceFileReference(params) {
    const rootDir = node_path_1.default.resolve(params.rootDir);
    const rawReferencePath = normalizeReferencePath(params.referencePath);
    if (!rawReferencePath)
        return { status: 'not_found', candidates: [] };
    const platform = params.platform || process.platform;
    const caseInsensitive = platform === 'darwin' || platform === 'win32';
    let referencePath = rawReferencePath;
    if (node_path_1.default.isAbsolute(referencePath)) {
        const absolutePath = node_path_1.default.resolve(referencePath);
        if (!isPathInsideOrEqual(rootDir, absolutePath)) {
            return { status: 'not_found', candidates: [] };
        }
        referencePath = node_path_1.default.relative(rootDir, absolutePath).replace(/\\/g, '/');
    }
    if (referencePath.split('/').includes('..')) {
        return { status: 'not_found', candidates: [] };
    }
    const exactCandidates = getExactCandidates(rootDir, referencePath, caseInsensitive);
    const scanBareReferenceMatches = params.scanBareReferenceMatches === true && !referencePath.includes('/');
    for (const candidate of exactCandidates) {
        if ((0, localAgentWorkspace_1.isLocalAgentInternalPath)(candidate))
            continue;
        const exactMatch = await resolveExactFile(rootDir, candidate, caseInsensitive);
        if (exactMatch && !scanBareReferenceMatches) {
            return { status: 'resolved', relativePath: exactMatch, candidates: [exactMatch] };
        }
    }
    const comparableReferences = exactCandidates.map(candidate => toComparablePath(candidate, caseInsensitive));
    const referenceHasDirectory = comparableReferences.some(candidate => candidate.includes('/'));
    const referenceFileName = node_path_1.default.posix.basename(comparableReferences[0] || '');
    const matches = [];
    const pendingDirectories = [rootDir];
    const maxScannedEntries = Math.max(1, params.maxScannedEntries || MAX_SCANNED_ENTRIES);
    let scannedEntries = 0;
    let scanTruncated = false;
    while (pendingDirectories.length > 0 &&
        scannedEntries < maxScannedEntries &&
        matches.length < MAX_MATCHES) {
        const directory = pendingDirectories.shift();
        if (!directory)
            break;
        let entries;
        try {
            entries = await promises_1.default.readdir(directory, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            if (scannedEntries >= maxScannedEntries) {
                scanTruncated = true;
                break;
            }
            scannedEntries += 1;
            if (entry.isSymbolicLink())
                continue;
            const absolutePath = node_path_1.default.join(directory, entry.name);
            const relativePath = node_path_1.default.relative(rootDir, absolutePath).replace(/\\/g, '/');
            if (entry.isDirectory()) {
                if (!IGNORED_DIRECTORY_NAMES.has(entry.name) && !(0, localAgentWorkspace_1.isLocalAgentInternalPath)(relativePath)) {
                    pendingDirectories.push(absolutePath);
                }
                continue;
            }
            if (!entry.isFile())
                continue;
            const comparablePath = toComparablePath(relativePath, caseInsensitive);
            const matched = referenceHasDirectory
                ? comparableReferences.some(candidate => comparablePath === candidate || comparablePath.endsWith(`/${candidate}`))
                : node_path_1.default.posix.basename(comparablePath) === referenceFileName;
            if (matched)
                matches.push(relativePath);
            if (matches.length >= MAX_MATCHES)
                break;
        }
    }
    if (pendingDirectories.length > 0 && scannedEntries >= maxScannedEntries) {
        scanTruncated = true;
    }
    matches.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    if (scanTruncated) {
        return { status: 'ambiguous', candidates: matches };
    }
    if (matches.length === 1) {
        return { status: 'resolved', relativePath: matches[0], candidates: matches };
    }
    if (matches.length > 1) {
        return { status: 'ambiguous', candidates: matches };
    }
    return { status: 'not_found', candidates: [] };
}
//# sourceMappingURL=workspaceFileReference.js.map