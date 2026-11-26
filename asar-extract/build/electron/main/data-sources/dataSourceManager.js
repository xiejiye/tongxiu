"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearLarkDataSourceState = clearLarkDataSourceState;
exports.clearDingtalkDataSourceState = clearDingtalkDataSourceState;
exports.clearWecomDataSourceState = clearWecomDataSourceState;
exports.searchLarkCatalogFiles = searchLarkCatalogFiles;
exports.toDingtalkCatalogSearchableFile = toDingtalkCatalogSearchableFile;
exports.searchDingtalkCatalogFiles = searchDingtalkCatalogFiles;
exports.searchWecomCatalogFiles = searchWecomCatalogFiles;
exports.listLocalDirectorySources = listLocalDirectorySources;
exports.listDataSources = listDataSources;
exports.waitForLocalDirectoryScans = waitForLocalDirectoryScans;
exports.createLocalDirectorySource = createLocalDirectorySource;
exports.createObsidianVaultSource = createObsidianVaultSource;
exports.syncLocalDirectorySourcesFromAllowedDirectories = syncLocalDirectorySourcesFromAllowedDirectories;
exports.fetchLarkRemoteDocumentContext = fetchLarkRemoteDocumentContext;
exports.fetchDingtalkRemoteDocumentContext = fetchDingtalkRemoteDocumentContext;
exports.ensureDingtalkCatalogSourceFromSelection = ensureDingtalkCatalogSourceFromSelection;
exports.fetchWecomRemoteDocumentContext = fetchWecomRemoteDocumentContext;
exports.ensureWecomCatalogSourceFromSelection = ensureWecomCatalogSourceFromSelection;
exports.parseDingtalkDocumentLink = parseDingtalkDocumentLink;
exports.createDingtalkLinkSource = createDingtalkLinkSource;
exports.fetchObsidianDocumentContext = fetchObsidianDocumentContext;
exports.createLarkLinkSource = createLarkLinkSource;
exports.rescanLocalDirectorySource = rescanLocalDirectorySource;
exports.rescanDataSource = rescanDataSource;
exports.removeLocalDirectorySource = removeLocalDirectorySource;
exports.removeDataSource = removeDataSource;
exports.listLocalDirectoryTree = listLocalDirectoryTree;
exports.listLocalDirectorySourceFiles = listLocalDirectorySourceFiles;
exports.listDataSourceFiles = listDataSourceFiles;
exports.searchDataSourceFiles = searchDataSourceFiles;
exports.listLocalPermissionDirectories = listLocalPermissionDirectories;
exports.materializeLocalDirectorySourceFilesToSessionWorkspace = materializeLocalDirectorySourceFilesToSessionWorkspace;
exports.ensureLarkCatalogSourceFromSelection = ensureLarkCatalogSourceFromSelection;
exports.materializeDataSourceFilesToSessionWorkspace = materializeDataSourceFilesToSessionWorkspace;
exports.createTemporaryFilesFromDataSourceFiles = createTemporaryFilesFromDataSourceFiles;
exports.writebackLarkLinkSource = writebackLarkLinkSource;
exports.writebackDingtalkLinkSource = writebackDingtalkLinkSource;
exports.createDingtalkDocumentFromDataSource = createDingtalkDocumentFromDataSource;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = require("fs");
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const exceljs_1 = __importDefault(require("exceljs"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const cliManager_1 = require("./cliManager");
const cliRuntime_1 = require("./cliRuntime");
const dingtalkWorkspace_1 = require("./dingtalkWorkspace");
const remoteDataSourceSelection_1 = require("./remoteDataSourceSelection");
const wecomWorkspace_1 = require("./wecomWorkspace");
const localFileAccess_1 = require("../workspace/localFileAccess");
const mdImageWalker_1 = require("../workspace/mdImageWalker");
let dataSourcesDbPromise = null;
let dataSourcesDbBasePath = null;
const MAX_SAMPLE_FILES = 5;
const MAX_DIRECTORY_TREE_ENTRIES = 500;
// 扫描上限：超过后软截断（记录 isTruncated），不再 throw
const MAX_SCAN_FILE_COUNT = 50_000;
const MAX_SCAN_TOTAL_SIZE = 2 * 1024 * 1024 * 1024; // 2 GB
const MAX_SCAN_DEPTH = 30;
// 物化上限：超过后截断并在返回结果中标记，不再 throw
const MAX_MATERIALIZE_FILE_COUNT = 500;
const MAX_MATERIALIZE_TOTAL_SIZE = 500 * 1024 * 1024; // 500 MB
const MAX_INCLUDED_FILE_SIZE = 256 * 1024 * 1024; // 单文件最大 256 MB
// stat 并发度：避免同时打开过多文件描述符
const STAT_CONCURRENCY = 64;
const LOCAL_DIRECTORY_SOURCE_ID_RE = /^local-directory-[0-9a-f-]{36}$/;
const OBSIDIAN_VAULT_SOURCE_ID_RE = /^obsidian-vault-[0-9a-f-]{36}$/;
const LARK_LINK_SOURCE_ID_RE = /^lark-link-[0-9a-f-]{36}$/;
const DINGTALK_LINK_SOURCE_ID_RE = /^dingtalk-link-[0-9a-f-]{36}$/;
const WECOM_LINK_SOURCE_ID_RE = /^wecom-link-[0-9a-f-]{36}$/;
const LARK_CATALOG_SOURCE_ID = 'lark-catalog';
const DINGTALK_CATALOG_SOURCE_ID = 'dingtalk-catalog';
const WECOM_CATALOG_SOURCE_ID = 'wecom-catalog';
const WECOM_CATALOG_CACHE_VERSION = 3;
const LARK_CATALOG_MAX_DRIVE_FOLDERS = 200;
const LARK_CATALOG_MAX_WIKI_SPACES = 20;
const LARK_CATALOG_MAX_WIKI_FOLDERS = 200;
const IGNORED_MODEL_FILE_EXTENSIONS = new Set([
    '.ckpt',
    '.gguf',
    '.onnx',
    '.pb',
    '.pt',
    '.pth',
    '.safetensors',
    '.tflite',
]);
const ANALYZABLE_SOURCE_FILE_EXTENSIONS = new Set([
    '.txt',
    '.md',
    '.markdown',
    '.json',
    '.jsonl',
    '.xml',
    '.yaml',
    '.yml',
    '.sql',
    '.log',
    '.csv',
    '.tsv',
    '.xls',
    '.xlsx',
    '.doc',
    '.docx',
    '.pdf',
    '.ppt',
    '.pptx',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.bmp',
    '.gif',
]);
const BLOCKED_DIRECTORY_NAMES = new Set([
    'applications',
    'library',
    'system',
    'volumes',
    'windows',
    'program files',
    'program files (x86)',
    'programdata',
    '$recycle.bin',
    'recovery',
    'boot',
    'efi',
    'proc',
    'sys',
    'run',
    'var',
    'bin',
    'sbin',
    'usr',
    'lib',
    'lib64',
    'opt',
    'snap',
    'lost+found',
]);
const BLOCKED_DIRECTORY_PATH_SEGMENTS = new Set([
    'node_modules',
    '__pycache__',
    'dist',
    'build',
    '.next',
    '.git',
]);
const SYSTEM_FILE_BASENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
let cachedLarkCliIdentity = null;
function getDbBasePath() {
    if (process.env.ELECTRON_USER_DATA_PATH) {
        return process.env.ELECTRON_USER_DATA_PATH;
    }
    return 'data';
}
function initDataSourcesDatabase() {
    const dbBasePath = getDbBasePath();
    if (dataSourcesDbBasePath !== dbBasePath) {
        dataSourcesDbPromise = null;
        dataSourcesDbBasePath = dbBasePath;
    }
    if (!dataSourcesDbPromise) {
        dataSourcesDbPromise = promises_1.default
            .mkdir(dbBasePath, { recursive: true })
            .then(() => nedb_promises_1.default.create({
            filename: path_1.default.join(dbBasePath, 'data_sources.db'),
            autoload: true,
        }))
            .catch(error => {
            dataSourcesDbPromise = null;
            throw error;
        });
    }
    return dataSourcesDbPromise;
}
function getDataSourcesDb() {
    return initDataSourcesDatabase();
}
function getDataSourceCacheBasePath() {
    return path_1.default.join(getDbBasePath(), 'data-source-cache');
}
function getSessionDataSourcesWorkspaceRoot(sessionId, workspaceDir) {
    const trimmedWorkspaceDir = typeof workspaceDir === 'string' ? workspaceDir.trim() : '';
    if (trimmedWorkspaceDir && path_1.default.isAbsolute(trimmedWorkspaceDir)) {
        return path_1.default.join(path_1.default.resolve(trimmedWorkspaceDir), '.office-raccoon', 'data-sources');
    }
    return path_1.default.join(getDbBasePath(), 'mnt', sessionId, 'data-sources');
}
function getDataSourcesWorkspaceRelativePath(sourceDirName, safeRelativePath, workspaceDir) {
    const trimmedWorkspaceDir = typeof workspaceDir === 'string' ? workspaceDir.trim() : '';
    const prefix = trimmedWorkspaceDir && path_1.default.isAbsolute(trimmedWorkspaceDir)
        ? ['.office-raccoon', 'data-sources']
        : ['data-sources'];
    return path_1.default.posix.join(...prefix, sourceDirName, safeRelativePath);
}
async function resolveDirectoryPath(rootPath) {
    const normalized = path_1.default.resolve(rootPath);
    try {
        return await promises_1.default.realpath(normalized);
    }
    catch {
        return normalized;
    }
}
async function ensureDirectory(rootPath) {
    const stat = await promises_1.default.stat(rootPath);
    if (!stat.isDirectory()) {
        throw new Error('选择的路径不是文件夹');
    }
}
function normalizePathSegmentsForPolicy(targetPath) {
    const resolved = path_1.default.resolve(targetPath);
    const parsed = path_1.default.parse(resolved);
    return path_1.default
        .relative(parsed.root, resolved)
        .split(path_1.default.sep)
        .filter(Boolean)
        .map(segment => segment.toLowerCase());
}
function isBlockedDirectoryName(name) {
    const lower = name.toLowerCase();
    return (name.startsWith('.') ||
        BLOCKED_DIRECTORY_NAMES.has(lower) ||
        BLOCKED_DIRECTORY_PATH_SEGMENTS.has(lower));
}
function isBlockedDirectoryPath(targetPath) {
    const segments = normalizePathSegmentsForPolicy(targetPath);
    if (segments.length === 0)
        return true;
    return segments.some(segment => isBlockedDirectoryName(segment));
}
function shouldSkipDirectoryEntry(entryName, absolutePath) {
    return isBlockedDirectoryName(entryName) || isBlockedDirectoryPath(absolutePath);
}
function isAnalyzableSourceFile(relativePath) {
    const basename = path_1.default.basename(relativePath).toLowerCase();
    if (SYSTEM_FILE_BASENAMES.has(basename))
        return false;
    const extension = path_1.default.extname(relativePath).toLowerCase();
    return ANALYZABLE_SOURCE_FILE_EXTENSIONS.has(extension);
}
function assertSelectableDirectoryPath(rootPath) {
    const resolved = path_1.default.resolve(rootPath);
    const parsed = path_1.default.parse(resolved);
    const homeDir = path_1.default.resolve(process.env.HOME || os_1.default.homedir());
    if (resolved === parsed.root) {
        throw new Error('请选择具体目录，不要选择磁盘根目录。');
    }
    if (resolved === homeDir) {
        return;
    }
    if (isBlockedDirectoryPath(resolved)) {
        throw new Error('系统目录、应用目录和开发依赖目录不能作为本地数据源。');
    }
}
function shouldSkipPermissionDirectoryDataSourceSync(rootPath) {
    const resolved = path_1.default.resolve(rootPath);
    const parsed = path_1.default.parse(resolved);
    const homeDir = path_1.default.resolve(process.env.HOME || os_1.default.homedir());
    return resolved !== parsed.root && resolved !== homeDir && isBlockedDirectoryPath(resolved);
}
function isManagedSessionWorkspaceRoot(rootPath) {
    return path_1.default.resolve(rootPath) === path_1.default.resolve(getDbBasePath(), 'mnt');
}
function assertValidDirectoryBackedSourceId(id) {
    if (!LOCAL_DIRECTORY_SOURCE_ID_RE.test(id) && !OBSIDIAN_VAULT_SOURCE_ID_RE.test(id)) {
        throw new Error('无效的数据源 ID');
    }
}
function assertValidDataSourceId(id) {
    if (id !== LARK_CATALOG_SOURCE_ID &&
        id !== DINGTALK_CATALOG_SOURCE_ID &&
        id !== WECOM_CATALOG_SOURCE_ID &&
        !LOCAL_DIRECTORY_SOURCE_ID_RE.test(id) &&
        !OBSIDIAN_VAULT_SOURCE_ID_RE.test(id) &&
        !LARK_LINK_SOURCE_ID_RE.test(id) &&
        !DINGTALK_LINK_SOURCE_ID_RE.test(id) &&
        !WECOM_LINK_SOURCE_ID_RE.test(id)) {
        throw new Error('无效的数据源 ID');
    }
}
function isDirectoryBackedSource(source) {
    return source?.type === 'local_directory' || source?.type === 'obsidian_vault';
}
async function ensureDirectoryExists(dirPath) {
    await promises_1.default.mkdir(dirPath, { recursive: true });
}
async function copyFileWithCloneFallback(sourcePath, targetPath) {
    try {
        await promises_1.default.copyFile(sourcePath, targetPath, fs_1.constants.COPYFILE_FICLONE);
    }
    catch (error) {
        try {
            await promises_1.default.copyFile(sourcePath, targetPath);
        }
        catch {
            throw error;
        }
    }
}
function normalizeRelativeFilePath(relativePath) {
    const normalized = relativePath.split('\\').join('/').trim();
    if (!normalized) {
        throw new Error('文件路径不能为空');
    }
    if (normalized.includes('\u0000')) {
        throw new Error('文件路径非法');
    }
    if (path_1.default.posix.isAbsolute(normalized) || normalized.startsWith('~/')) {
        throw new Error('文件路径非法');
    }
    const safePath = path_1.default.posix.normalize(normalized).replace(/^(\.\/)+/, '');
    if (!safePath || safePath === '.' || safePath === '..' || safePath.startsWith('../')) {
        throw new Error('文件路径非法');
    }
    return safePath;
}
function resolveSourceFilePath(rootPath, relativePath) {
    const safeRelativePath = normalizeRelativeFilePath(relativePath);
    const absolutePath = path_1.default.resolve(rootPath, safeRelativePath);
    const relativeFromRoot = path_1.default.relative(rootPath, absolutePath);
    if (!relativeFromRoot ||
        relativeFromRoot === '..' ||
        relativeFromRoot.startsWith(`..${path_1.default.sep}`) ||
        path_1.default.isAbsolute(relativeFromRoot)) {
        throw new Error('文件路径越界');
    }
    return {
        absolutePath,
        safeRelativePath,
    };
}
function shouldIgnoreSourceFile(relativePath, size) {
    const extension = path_1.default.extname(relativePath).toLowerCase();
    if (IGNORED_MODEL_FILE_EXTENSIONS.has(extension)) {
        return true;
    }
    return !isAnalyzableSourceFile(relativePath) || size > MAX_INCLUDED_FILE_SIZE;
}
function getSampleFilePriority(relativePath) {
    const basename = path_1.default.basename(relativePath).toLowerCase();
    const extension = path_1.default.extname(relativePath).toLowerCase();
    if (SYSTEM_FILE_BASENAMES.has(basename)) {
        return 100;
    }
    if (extension === '.xlsx' || extension === '.xls') {
        return 0;
    }
    if (extension === '.csv' || extension === '.tsv') {
        return 1;
    }
    if (extension === '.txt' ||
        extension === '.md' ||
        extension === '.markdown' ||
        extension === '.json' ||
        extension === '.jsonl' ||
        extension === '.xml' ||
        extension === '.yaml' ||
        extension === '.yml' ||
        extension === '.sql' ||
        extension === '.log') {
        return 2;
    }
    if (extension === '.pdf') {
        return 3;
    }
    if (extension === '.doc' || extension === '.docx') {
        return 4;
    }
    if (extension === '.ppt' || extension === '.pptx') {
        return 5;
    }
    return 50;
}
function sortSampleFiles(a, b) {
    const priorityDiff = getSampleFilePriority(a.relativePath) - getSampleFilePriority(b.relativePath);
    if (priorityDiff !== 0) {
        return priorityDiff;
    }
    return b.modifiedAt.localeCompare(a.modifiedAt);
}
function maybeAddSampleFile(sampleFiles, file) {
    sampleFiles.push(file);
    sampleFiles.sort(sortSampleFiles);
    if (sampleFiles.length > MAX_SAMPLE_FILES) {
        sampleFiles.length = MAX_SAMPLE_FILES;
    }
}
function trimSampleFiles(source) {
    return {
        ...source,
        sampleFiles: source.sampleFiles.slice(0, MAX_SAMPLE_FILES),
    };
}
function toSearchableDataSourceFile(source, file) {
    const normalizedRelativePath = file.relativePath.split('\\').join('/');
    const parentPath = path_1.default.posix.dirname(normalizedRelativePath);
    const normalizedParentPath = parentPath === '.' ? '' : parentPath;
    const fileName = path_1.default.posix.basename(normalizedRelativePath);
    const sourceRootPath = isDirectoryBackedSource(source) ? source.rootPath : source.linkUrl;
    return {
        ...file,
        relativePath: normalizedRelativePath,
        sourceId: source.id,
        sourceName: source.name,
        sourceRootPath,
        sourceType: source.type,
        displayPath: source.type === 'lark_link'
            ? `${source.name}/${normalizedRelativePath}`
            : normalizedRelativePath,
        parentPath: normalizedParentPath,
        fileName,
    };
}
function normalizeSearchValue(value) {
    return String(value || '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[/_\-—–.,，。:：;；|｜()[\]{}<>《》【】「」『』“”‘’`~!！?？@#$%^&*+=、\\]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
function compactSearchValue(value) {
    return normalizeSearchValue(value).replace(/\s+/g, '');
}
function matchesSearchableFile(file, keyword) {
    const normalizedKeyword = normalizeSearchValue(keyword);
    if (!normalizedKeyword)
        return true;
    const values = [
        file.fileName,
        file.parentPath,
        file.relativePath,
        file.displayPath,
        file.sourceName,
        file.searchText || '',
    ];
    const haystack = normalizeSearchValue(values.join(' '));
    const compactHaystack = compactSearchValue(haystack);
    const compactKeyword = compactSearchValue(normalizedKeyword);
    if (compactKeyword && compactHaystack.includes(compactKeyword))
        return true;
    const tokens = normalizedKeyword.split(' ').filter(Boolean);
    return tokens.length > 0 && tokens.every(token => haystack.includes(token));
}
function mapLarkDriveTypeToKind(type) {
    const normalized = String(type || '').toLowerCase();
    if (normalized === 'doc' ||
        normalized === 'docx' ||
        normalized === 'sheet' ||
        normalized === 'bitable' ||
        normalized === 'file') {
        return normalized;
    }
    return null;
}
function normalizeLarkRemotePath(relativePath) {
    return relativePath
        .split('/')
        .map(segment => sanitizeFilename(segment) || '未命名')
        .join('/');
}
function toLarkCatalogSearchableFile(params) {
    const relativePath = normalizeLarkRemotePath(params.relativePath);
    const fileName = sanitizeFilename(params.title) || path_1.default.posix.basename(relativePath) || '未命名';
    return {
        relativePath,
        size: 0,
        modifiedAt: new Date(0).toISOString(),
        sourceId: LARK_CATALOG_SOURCE_ID,
        sourceName: '飞书',
        sourceRootPath: params.url || 'lark://catalog',
        sourceType: 'lark_link',
        displayPath: relativePath,
        parentPath: params.parentPath,
        fileName,
        remoteUrl: params.url,
        remoteToken: params.token,
        remoteKind: params.kind,
        remoteProvider: 'lark',
        searchText: params.searchText,
    };
}
function mapLarkSearchDocTypeToKind(docType) {
    const normalized = String(docType || '').toLowerCase();
    if (normalized.includes('docx'))
        return 'docx';
    if (normalized === 'doc' || normalized.includes('docs'))
        return 'doc';
    if (normalized.includes('sheet'))
        return 'sheet';
    if (normalized.includes('bitable') || normalized.includes('base'))
        return 'bitable';
    if (normalized.includes('file'))
        return 'file';
    return null;
}
function makeLarkCatalogDedupeKey(file) {
    return [file.remoteUrl, file.remoteToken, file.relativePath].filter(Boolean).join('|');
}
function addLarkCatalogFile(files, file) {
    const key = makeLarkCatalogDedupeKey(file);
    if (!key || files.some(existing => makeLarkCatalogDedupeKey(existing) === key))
        return;
    files.push(file);
}
function normalizeCatalogCacheFile(file) {
    return {
        relativePath: file.relativePath,
        size: Number(file.size || 0),
        modifiedAt: file.modifiedAt || new Date(0).toISOString(),
        sourceId: LARK_CATALOG_SOURCE_ID,
        sourceName: file.sourceName || '飞书',
        sourceRootPath: file.sourceRootPath || file.remoteUrl || 'lark://catalog',
        sourceType: 'lark_link',
        displayPath: file.displayPath || file.relativePath,
        parentPath: file.parentPath || path_1.default.posix.dirname(file.relativePath),
        fileName: file.fileName || path_1.default.posix.basename(file.relativePath),
        remoteUrl: file.remoteUrl,
        remoteToken: file.remoteToken,
        remoteKind: file.remoteKind,
        remoteProvider: 'lark',
        searchText: file.searchText,
    };
}
async function readLarkCatalogCacheFiles({ query = '', limit = 200, } = {}) {
    const db = await getDataSourcesDb();
    const cache = (await db.findOne({ id: 'lark-catalog-cache' }));
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const files = Array.isArray(cache?.files) ? cache.files.map(normalizeCatalogCacheFile) : [];
    return files.filter(file => matchesSearchableFile(file, keyword)).slice(0, maxResults);
}
async function writeLarkCatalogCacheFiles(files) {
    const db = await getDataSourcesDb();
    const deduped = [];
    for (const file of files) {
        addLarkCatalogFile(deduped, normalizeCatalogCacheFile(file));
    }
    await db.update({ id: 'lark-catalog-cache' }, {
        id: 'lark-catalog-cache',
        type: 'lark_catalog_cache',
        files: deduped,
        updatedAt: new Date().toISOString(),
    }, { upsert: true });
}
async function clearLarkDataSourceState() {
    const db = await getDataSourcesDb();
    const sources = (await db.find({ type: 'lark_link' }));
    await Promise.all(sources.map(source => promises_1.default.rm(source.cacheDir, { recursive: true, force: true })));
    await db.remove({ type: 'lark_link' }, { multi: true });
    await db.remove({ id: 'lark-catalog-cache' }, {});
    cachedLarkCliIdentity = null;
    return { success: true, removed: sources.length };
}
/** 清理当前 DWS profile 对应的远端索引与按需下载缓存，不影响本机目录数据源。 */
async function clearDingtalkDataSourceState() {
    const db = await getDataSourcesDb();
    const sources = (await db.find({ type: 'dingtalk_link' }));
    await Promise.all(sources.map(source => promises_1.default.rm(source.cacheDir, { recursive: true, force: true })));
    await db.remove({ type: 'dingtalk_link' }, { multi: true });
    await db.remove({ id: 'dingtalk-catalog-cache' }, {});
    return { success: true, removed: sources.length };
}
/** 清理当前企业微信账号对应的目录索引与按需下载缓存。 */
async function clearWecomDataSourceState() {
    const db = await getDataSourcesDb();
    const sources = (await db.find({ type: 'wecom_link' }));
    await Promise.all(sources.map(source => promises_1.default.rm(source.cacheDir, { recursive: true, force: true })));
    await db.remove({ type: 'wecom_link' }, { multi: true });
    await db.remove({ id: 'wecom-catalog-cache' }, {});
    return { success: true, removed: sources.length };
}
function toCachedLarkSourceSearchableFiles(source) {
    return (source.sampleFiles || []).map(file => toLarkCatalogSearchableFile({
        relativePath: path_1.default.posix.join(source.name, file.relativePath),
        title: path_1.default.posix.basename(file.relativePath) || source.name,
        parentPath: source.name,
        url: source.linkUrl,
        token: source.larkDocToken,
        kind: source.linkKind,
        searchText: [source.name, file.relativePath].join(' '),
    }));
}
async function searchCachedLarkLinkSourceFiles({ query = '', limit = 200, } = {}) {
    const catalogFiles = await readLarkCatalogCacheFiles({ query, limit });
    if (catalogFiles.length >= limit)
        return catalogFiles;
    const db = await getDataSourcesDb();
    const sources = (await db.find({ type: 'lark_link', status: 'ready' }).sort({
        updatedAt: -1,
    }));
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const files = [...catalogFiles];
    for (const source of sources) {
        for (const file of toCachedLarkSourceSearchableFiles(source)) {
            if (!matchesSearchableFile(file, keyword))
                continue;
            addLarkCatalogFile(files, file);
            if (files.length >= maxResults)
                return files;
        }
    }
    return files;
}
function getLarkRequiredScope(result) {
    return result.ok || !result.needsAuth ? null : result.requiredScope;
}
function mergeLarkRequiredScope(current, next) {
    if (!next)
        return current;
    if (!current)
        return next;
    const scopes = current
        .split(/[\s,]+/)
        .concat(next.split(/[\s,]+/))
        .map(scope => scope.trim())
        .filter(Boolean);
    return Array.from(new Set(scopes)).join(' ');
}
async function collectLarkDocsSearchCatalogFiles({ files, query, maxResults, personalWikiSpaceId, failures, }) {
    const keyword = query.trim();
    if (!keyword || files.length >= maxResults)
        return null;
    const requiredScope = null;
    let pageToken;
    const maxPages = Math.ceil(Math.min(maxResults, 100) / 20);
    for (let page = 0; page < maxPages && files.length < maxResults; page += 1) {
        const result = await (0, cliManager_1.searchLarkDocs)({ query: keyword, pageToken, pageSize: 20 });
        if (!result.ok) {
            failures.value = true;
            return getLarkRequiredScope(result);
        }
        failures.succeeded = true;
        for (const item of result.items) {
            const kind = mapLarkSearchDocTypeToKind(item.docType);
            if (!kind)
                continue;
            const isWiki = String(item.entityType || '').toUpperCase() === 'WIKI';
            const title = sanitizeFilename(item.title || '未命名') || '未命名';
            const isPersonalWiki = Boolean(personalWikiSpaceId && item.spaceId && item.spaceId === personalWikiSpaceId);
            const parentPath = isPersonalWiki
                ? '知识库/我的文档库'
                : isWiki
                    ? '知识库/搜索结果'
                    : '云空间/搜索结果';
            addLarkCatalogFile(files, toLarkCatalogSearchableFile({
                relativePath: path_1.default.posix.join(parentPath, title),
                title,
                parentPath,
                url: item.url,
                token: item.token,
                kind,
                searchText: item.summary,
            }));
        }
        if (!result.hasMore || !result.nextPageToken)
            break;
        pageToken = result.nextPageToken;
    }
    return requiredScope;
}
async function collectLarkDriveCatalogFiles({ files, folderToken, parentPath, visitedFolders, maxResults, failures, }) {
    if (files.length >= maxResults || visitedFolders.size >= LARK_CATALOG_MAX_DRIVE_FOLDERS) {
        return null;
    }
    let pageToken;
    do {
        const result = await (0, cliManager_1.listLarkFolders)({ folderToken, pageToken, pageSize: 50 });
        if (!result.ok) {
            failures.value = true;
            return getLarkRequiredScope(result);
        }
        failures.succeeded = true;
        for (const item of result.items) {
            const itemName = sanitizeFilename(item.name || '未命名') || '未命名';
            const itemPath = parentPath ? path_1.default.posix.join(parentPath, itemName) : itemName;
            const itemType = String(item.type || '').toLowerCase();
            if (itemType === 'folder') {
                if (!visitedFolders.has(item.token)) {
                    visitedFolders.add(item.token);
                    const requiredScope = await collectLarkDriveCatalogFiles({
                        files,
                        folderToken: item.token,
                        parentPath: itemPath,
                        visitedFolders,
                        maxResults,
                        failures,
                    });
                    if (requiredScope)
                        return requiredScope;
                }
            }
            else {
                const kind = mapLarkDriveTypeToKind(item.type);
                if (kind) {
                    addLarkCatalogFile(files, toLarkCatalogSearchableFile({
                        relativePath: itemPath,
                        title: itemName,
                        parentPath,
                        url: item.url,
                        token: item.token,
                        kind,
                    }));
                }
            }
            if (files.length >= maxResults || visitedFolders.size >= LARK_CATALOG_MAX_DRIVE_FOLDERS) {
                return null;
            }
        }
        pageToken = result.hasMore ? result.nextPageToken : undefined;
    } while (pageToken && files.length < maxResults);
    return null;
}
async function collectLarkWikiCatalogFiles({ files, space, parentNodeToken, parentPath, visitedFolders, maxResults, failures, }) {
    if (files.length >= maxResults || visitedFolders.size >= LARK_CATALOG_MAX_WIKI_FOLDERS) {
        return null;
    }
    let pageToken;
    do {
        const result = await (0, cliManager_1.listLarkWikiNodes)({
            spaceId: space.spaceId,
            parentNodeToken,
            pageToken,
            pageSize: 50,
        });
        if (!result.ok) {
            failures.value = true;
            return getLarkRequiredScope(result);
        }
        failures.succeeded = true;
        for (const node of result.items) {
            const title = sanitizeFilename(node.title || '未命名') || '未命名';
            const nodePath = path_1.default.posix.join(parentPath, title);
            const kind = mapWikiObjTypeToLarkLinkKind(node.objType || '');
            if (kind) {
                addLarkCatalogFile(files, toLarkCatalogSearchableFile({
                    relativePath: nodePath,
                    title,
                    parentPath,
                    token: node.nodeToken,
                    kind,
                }));
            }
            if (node.hasChild && visitedFolders.size < LARK_CATALOG_MAX_WIKI_FOLDERS) {
                visitedFolders.add(node.nodeToken);
                const requiredScope = await collectLarkWikiCatalogFiles({
                    files,
                    space,
                    parentNodeToken: node.nodeToken,
                    parentPath: nodePath,
                    visitedFolders,
                    maxResults,
                    failures,
                });
                if (requiredScope)
                    return requiredScope;
            }
            if (files.length >= maxResults || visitedFolders.size >= LARK_CATALOG_MAX_WIKI_FOLDERS) {
                return null;
            }
        }
        pageToken = result.hasMore ? result.nextPageToken : undefined;
    } while (pageToken && files.length < maxResults);
    return null;
}
async function collectLarkPersonalWikiCatalogFiles({ files, spaceId, maxResults, failures, }) {
    if (!spaceId || files.length >= maxResults)
        return null;
    return collectLarkWikiCatalogFiles({
        files,
        space: { spaceId, name: '我的文档库' },
        parentPath: '知识库/我的文档库',
        visitedFolders: new Set(),
        maxResults,
        failures,
    });
}
async function searchLarkCatalogFiles({ query = '', limit = 200, personalWikiSpaceId, useCache = false, cacheOnly = false, } = {}) {
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const cachedFiles = useCache
        ? await searchCachedLarkLinkSourceFiles({ query, limit: maxResults })
        : [];
    if (cacheOnly || (useCache && cachedFiles.length >= maxResults)) {
        return { files: cachedFiles.slice(0, maxResults), total: cachedFiles.length };
    }
    const collectLimit = maxResults;
    const files = [...cachedFiles];
    const failures = { value: false, succeeded: false };
    let requiredScope = await collectLarkDocsSearchCatalogFiles({
        files,
        query,
        maxResults: collectLimit,
        personalWikiSpaceId,
        failures,
    });
    if (!keyword) {
        requiredScope = mergeLarkRequiredScope(requiredScope, await collectLarkPersonalWikiCatalogFiles({
            files,
            spaceId: personalWikiSpaceId,
            maxResults: collectLimit,
            failures,
        }));
        requiredScope = mergeLarkRequiredScope(requiredScope, await collectLarkDriveCatalogFiles({
            files,
            parentPath: '云空间',
            visitedFolders: new Set(['root']),
            maxResults: collectLimit,
            failures,
        }));
        if (files.length < collectLimit) {
            const spaces = await (0, cliManager_1.listLarkWikiSpaces)({ pageSize: LARK_CATALOG_MAX_WIKI_SPACES });
            if (spaces.ok) {
                failures.succeeded = true;
                for (const space of spaces.items) {
                    requiredScope = mergeLarkRequiredScope(requiredScope, await collectLarkWikiCatalogFiles({
                        files,
                        space,
                        parentPath: path_1.default.posix.join('知识库', sanitizeFilename(space.name || '未命名') || '未命名'),
                        visitedFolders: new Set(),
                        maxResults: collectLimit,
                        failures,
                    }));
                    if (requiredScope || files.length >= collectLimit)
                        break;
                }
            }
            else {
                failures.value = true;
                requiredScope = mergeLarkRequiredScope(requiredScope, getLarkRequiredScope(spaces));
            }
        }
    }
    if (!keyword && failures.succeeded)
        await writeLarkCatalogCacheFiles(files);
    const matched = files.filter(file => matchesSearchableFile(file, keyword)).slice(0, maxResults);
    return requiredScope
        ? {
            files: matched,
            total: matched.length,
            needsAuth: true,
            hadSuccessfulRequest: failures.succeeded,
            requiredScope,
            message: `飞书目录需要补充授权：${requiredScope}`,
        }
        : failures.value
            ? {
                files: matched,
                total: matched.length,
                hadSuccessfulRequest: failures.succeeded,
                partial: true,
                message: 'LARK_CATALOG_INCOMPLETE',
            }
            : { files: matched, total: matched.length, hadSuccessfulRequest: failures.succeeded };
}
function toDingtalkCatalogSearchableFile(params) {
    const relativePath = normalizeLarkRemotePath(params.relativePath);
    return {
        relativePath,
        size: params.size || 0,
        modifiedAt: params.modifiedAt || new Date(0).toISOString(),
        sourceId: DINGTALK_CATALOG_SOURCE_ID,
        sourceName: '钉钉',
        sourceRootPath: params.url || 'dingtalk://catalog',
        sourceType: 'dingtalk_link',
        displayPath: relativePath,
        parentPath: params.parentPath,
        fileName: sanitizeFilename(params.title) || path_1.default.posix.basename(relativePath) || '未命名',
        remoteUrl: params.url,
        remoteKind: params.kind,
        remoteProvider: 'dingtalk',
        remoteId: params.id,
        remoteContainerId: params.containerId,
        searchText: `${params.title} ${params.relativePath}`,
        isDirectory: params.isDirectory,
    };
}
function normalizeDingtalkCatalogCacheFile(file) {
    return {
        ...file,
        sourceId: DINGTALK_CATALOG_SOURCE_ID,
        sourceName: '钉钉',
        sourceRootPath: file.sourceRootPath || file.remoteUrl || 'dingtalk://catalog',
        sourceType: 'dingtalk_link',
        displayPath: file.displayPath || file.relativePath,
        parentPath: file.parentPath || path_1.default.posix.dirname(file.relativePath),
        fileName: file.fileName || path_1.default.posix.basename(file.relativePath),
        remoteProvider: 'dingtalk',
        remoteKind: file.remoteKind === 'drive_file' || file.remoteKind === 'sheet' ? file.remoteKind : 'doc',
    };
}
function dingtalkCatalogKey(file) {
    // 同一资源可能同时来自旧缓存与 dws doc search，二者的展示路径可能不同。
    // 钉钉 provider 内以 remoteId 为资源的稳定标识，不能把 relativePath 纳入去重键。
    const remoteId = String(file.remoteId || '').trim();
    if (remoteId)
        return `dingtalk:${remoteId}`;
    return [file.remoteUrl, file.relativePath].filter(Boolean).join('|');
}
async function readDingtalkCatalogCacheFiles(query = '', limit = 200) {
    const db = await getDataSourcesDb();
    const cache = (await db.findOne({
        id: 'dingtalk-catalog-cache',
    }));
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const deduped = new Map();
    for (const file of Array.isArray(cache?.files) ? cache.files : []) {
        // 旧版 renderer 曾因 IPC 白名单漏掉 dingtalk_link 而把全局本机搜索结果
        // 显示在钉钉 Tab。缓存只接受带远端资源 ID 的 DWS 项，避免旧缓存污染继续出现。
        if (file?.remoteProvider !== 'dingtalk' || !String(file?.remoteId || '').trim())
            continue;
        const normalized = normalizeDingtalkCatalogCacheFile(file);
        const key = dingtalkCatalogKey(normalized);
        if (key)
            deduped.set(key, normalized);
    }
    return [...deduped.values()]
        .filter(file => matchesSearchableFile(file, keyword))
        .slice(0, maxResults);
}
async function writeDingtalkCatalogCacheFiles(files) {
    const deduped = new Map();
    for (const file of files) {
        const normalized = normalizeDingtalkCatalogCacheFile(file);
        const key = dingtalkCatalogKey(normalized);
        if (key)
            deduped.set(key, normalized);
    }
    const db = await getDataSourcesDb();
    await db.update({ id: 'dingtalk-catalog-cache' }, {
        id: 'dingtalk-catalog-cache',
        type: 'dingtalk_catalog_cache',
        files: [...deduped.values()],
        updatedAt: new Date().toISOString(),
    }, { upsert: true });
}
/** DWS 没有飞书式增量 scope，认证失效与权限错误由 adapter 直接映射。 */
async function searchDingtalkCatalogFiles({ query = '', limit = 200, useCache = false, cacheOnly = false, } = {}) {
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const hasQuery = Boolean(query.trim());
    // DWS 文档搜索是实时权威结果。缓存只服务于无关键词的目录浏览；若把两者合并，
    // 则同一文档可能因缓存路径与实时路径不同而重复显示。
    const cached = useCache && !hasQuery ? await readDingtalkCatalogCacheFiles(query, maxResults) : [];
    if (cacheOnly)
        return { files: cached, total: cached.length };
    const files = [];
    const partialErrors = [];
    let needsAuth = false;
    let truncated = false;
    let successfulRequests = 0;
    const add = (file) => {
        if (!files.some(existing => dingtalkCatalogKey(existing) === dingtalkCatalogKey(file)))
            files.push(file);
    };
    if (hasQuery) {
        const docs = await (0, dingtalkWorkspace_1.searchDingtalkDocuments)({ query, limit: maxResults });
        if (!docs.ok && docs.needsAuth)
            return { files: [], total: 0, needsAuth: true, message: docs.message };
        if (!docs.ok)
            partialErrors.push(docs.message);
        else {
            successfulRequests += 1;
            truncated = docs.hasMore === true;
            for (const item of docs.data) {
                add(toDingtalkCatalogSearchableFile({
                    relativePath: `搜索结果/${item.name}`,
                    title: item.name,
                    parentPath: '搜索结果',
                    id: item.id,
                    kind: item.kind,
                    url: item.url,
                    containerId: item.containerId,
                    modifiedAt: item.modifiedAt,
                }));
            }
        }
    }
    else {
        let scanned = 0;
        const readPages = async (fetch) => {
            const items = [];
            let pageToken;
            do {
                const result = await fetch(pageToken);
                if (!result.ok) {
                    partialErrors.push(result.message);
                    needsAuth ||= result.needsAuth;
                    break;
                }
                successfulRequests += 1;
                items.push(...result.data);
                scanned += result.data.length;
                pageToken = result.hasMore ? result.nextPageToken : undefined;
            } while (pageToken && scanned < 2_000 && files.length < maxResults);
            if (pageToken)
                truncated = true;
            return items;
        };
        const visited = new Set();
        const visit = async (items, parentPath, children) => {
            for (const item of items) {
                if (files.length >= maxResults || scanned >= 2_000) {
                    truncated = true;
                    break;
                }
                const itemPath = `${parentPath}/${sanitizeFilename(item.name) || '未命名'}`;
                if (item.hasChildren) {
                    const key = `${item.containerId || ''}:${item.id}`;
                    if (visited.has(key))
                        continue;
                    visited.add(key);
                    add(toDingtalkCatalogSearchableFile({
                        relativePath: itemPath,
                        title: item.name,
                        parentPath,
                        id: item.id,
                        kind: item.kind,
                        url: item.url,
                        containerId: item.containerId,
                        isDirectory: true,
                    }));
                    await visit(await readPages(token => children(item, token)), itemPath, children);
                }
                else {
                    add(toDingtalkCatalogSearchableFile({
                        relativePath: itemPath,
                        title: item.name,
                        parentPath,
                        id: item.id,
                        kind: item.kind,
                        url: item.url,
                        containerId: item.containerId,
                        size: item.size,
                        modifiedAt: item.modifiedAt,
                    }));
                }
            }
        };
        await visit(await readPages(token => (0, dingtalkWorkspace_1.listDingtalkDocuments)(undefined, undefined, token)), '我的文档', (item, token) => (0, dingtalkWorkspace_1.listDingtalkDocuments)(item.id, item.containerId, token));
        const spaces = await readPages(token => (0, dingtalkWorkspace_1.listDingtalkWikiSpaces)(token));
        for (const space of spaces) {
            if (files.length >= maxResults)
                break;
            await visit(await readPages(token => (0, dingtalkWorkspace_1.listDingtalkWikiNodes)(space.id, undefined, token)), `知识库/${sanitizeFilename(space.name) || '未命名'}`, (item, token) => (0, dingtalkWorkspace_1.listDingtalkWikiNodes)(space.id, item.id, token));
        }
        const drive = await (0, dingtalkWorkspace_1.listDingtalkDrive)();
        if (!drive.ok) {
            partialErrors.push(drive.message);
            needsAuth ||= drive.needsAuth;
        }
        else {
            successfulRequests += 1;
            await visit(drive.data, '团队文件', (item, token) => (0, dingtalkWorkspace_1.listDingtalkDrive)(item.isContainer ? undefined : item.id, item.containerId, token));
        }
    }
    if (!hasQuery && successfulRequests > 0)
        await writeDingtalkCatalogCacheFiles(files);
    const keyword = query.trim().toLowerCase();
    const matched = (successfulRequests > 0 ? files : cached)
        .filter(file => matchesSearchableFile(file, keyword))
        .slice(0, maxResults);
    return {
        files: matched,
        total: matched.length,
        hadSuccessfulRequest: successfulRequests > 0,
        needsAuth: needsAuth || undefined,
        partial: truncated || partialErrors.length > 0 || undefined,
        message: partialErrors.find(Boolean),
    };
}
function toWecomCatalogSearchableFile(params) {
    const fileName = sanitizeFilename(params.title) || '未命名';
    const remoteSegments = String(params.remotePath || '')
        .split(/[\\/]+/)
        .map(segment => sanitizeFilename(segment))
        .filter(Boolean);
    if (remoteSegments.length > 0 &&
        remoteSegments[remoteSegments.length - 1].toLowerCase() !== fileName.toLowerCase()) {
        remoteSegments.push(fileName);
    }
    const isDiskItem = Boolean(params.fileId || params.remotePath);
    const parentPath = isDiskItem ? '微盘' : '文档';
    const rawRelativePath = `${parentPath}/${isDiskItem && remoteSegments.length > 0 ? remoteSegments.join('/') : fileName}`;
    const relativePath = normalizeLarkRemotePath(`${rawRelativePath}${params.kind === 'doc' && !/\.md$/i.test(rawRelativePath) ? '.md' : ''}`);
    return {
        relativePath,
        size: params.size || 0,
        modifiedAt: params.modifiedAt || new Date(0).toISOString(),
        sourceId: WECOM_CATALOG_SOURCE_ID,
        sourceName: '企业微信',
        sourceRootPath: params.url || 'wecom://catalog',
        sourceType: 'wecom_link',
        displayPath: relativePath,
        parentPath,
        fileName: path_1.default.posix.basename(relativePath),
        remoteUrl: params.url,
        remoteKind: params.kind,
        remoteProvider: 'wecom',
        remoteId: params.kind === 'disk_file' ? params.fileId || params.id : params.id,
        searchText: `${params.title} ${relativePath}`,
    };
}
function wecomCatalogKey(file) {
    return String(file.remoteId || file.remoteUrl || file.relativePath).trim();
}
function dedupeWecomCatalogFiles(files) {
    const deduped = new Map();
    for (const file of files) {
        if (file?.remoteProvider !== 'wecom')
            continue;
        const key = wecomCatalogKey(file);
        if (key)
            deduped.set(key, file);
    }
    return [...deduped.values()];
}
async function readWecomCatalogCacheSegments() {
    const db = await getDataSourcesDb();
    const cache = (await db.findOne({
        id: 'wecom-catalog-cache',
    }));
    if (cache?.version === 2) {
        const legacyFiles = dedupeWecomCatalogFiles(Array.isArray(cache.files) ? cache.files : []);
        return {
            documents: legacyFiles.filter(file => file.remoteKind === 'doc'),
            disk: legacyFiles.filter(file => file.remoteKind === 'disk_file'),
        };
    }
    if (cache?.version !== WECOM_CATALOG_CACHE_VERSION)
        return { documents: [], disk: [] };
    return {
        documents: dedupeWecomCatalogFiles(Array.isArray(cache.documents) ? cache.documents : []),
        disk: dedupeWecomCatalogFiles(Array.isArray(cache.disk) ? cache.disk : []),
    };
}
function filterWecomCatalogCacheFiles(cache, query = '', limit = 200) {
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    return [...cache.documents, ...cache.disk]
        .filter(file => matchesSearchableFile(file, keyword))
        .slice(0, maxResults);
}
async function writeWecomCatalogCacheSegments(cache) {
    const db = await getDataSourcesDb();
    await db.update({ id: 'wecom-catalog-cache' }, {
        id: 'wecom-catalog-cache',
        type: 'wecom_catalog_cache',
        version: WECOM_CATALOG_CACHE_VERSION,
        documents: dedupeWecomCatalogFiles(cache.documents),
        disk: dedupeWecomCatalogFiles(cache.disk),
        updatedAt: new Date().toISOString(),
    }, { upsert: true });
}
async function searchWecomCatalogFiles({ query = '', limit = 200, useCache = false, cacheOnly = false, } = {}) {
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const storedCache = await readWecomCatalogCacheSegments();
    const cached = useCache ? filterWecomCatalogCacheFiles(storedCache, query, maxResults) : [];
    if (cacheOnly)
        return { files: cached, total: cached.length };
    const queryText = query.trim();
    const [docs, disk] = await Promise.all([
        queryText
            ? (0, wecomWorkspace_1.collectWecomPages)((pageToken, pageLimit) => (0, wecomWorkspace_1.searchWecomDocuments)({ query: queryText, limit: pageLimit, pageToken }), maxResults)
            : Promise.resolve(null),
        (0, wecomWorkspace_1.collectWecomPages)((pageToken, pageLimit) => (0, wecomWorkspace_1.listWecomDiskFiles)({ query: queryText, limit: pageLimit, pageToken }), maxResults),
    ]);
    const issues = [
        ...(docs?.failure
            ? [
                {
                    provider: 'wecom',
                    capability: 'doc_search',
                    kind: docs.failure.errorKind,
                    message: docs.failure.message,
                    ...(docs.failure.code ? { code: docs.failure.code } : {}),
                },
            ]
            : []),
        ...(disk.failure
            ? [
                {
                    provider: 'wecom',
                    capability: queryText ? 'disk_search' : 'disk_list',
                    kind: disk.failure.errorKind,
                    message: disk.failure.message,
                    ...(disk.failure.code ? { code: disk.failure.code } : {}),
                },
            ]
            : []),
    ];
    const files = new Map(cached.map(file => [wecomCatalogKey(file), file]));
    const toCatalogFile = (item) => toWecomCatalogSearchableFile({
        title: item.name,
        id: item.docId || item.id,
        kind: item.kind,
        url: item.url,
        fileId: item.fileId,
        size: item.size,
        modifiedAt: item.modifiedAt,
        remotePath: item.remotePath,
    });
    const documentFiles = docs?.items.map(toCatalogFile) || [];
    const diskFiles = disk.items.map(toCatalogFile);
    for (const file of [...documentFiles, ...diskFiles]) {
        files.set(wecomCatalogKey(file), file);
    }
    const values = [...files.values()]
        .filter(file => matchesSearchableFile(file, queryText.toLowerCase()))
        .slice(0, maxResults);
    const nextCache = {
        documents: storedCache.documents,
        disk: storedCache.disk,
    };
    let cacheChanged = false;
    if (docs?.successfulPages) {
        nextCache.documents = dedupeWecomCatalogFiles([...storedCache.documents, ...documentFiles]);
        cacheChanged = true;
    }
    if (disk.successfulPages) {
        nextCache.disk = queryText
            ? dedupeWecomCatalogFiles([...storedCache.disk, ...diskFiles])
            : dedupeWecomCatalogFiles(diskFiles);
        cacheChanged = true;
    }
    if (cacheChanged)
        await writeWecomCatalogCacheSegments(nextCache);
    const messages = [...new Set(issues.map(issue => issue.message))];
    return {
        files: values,
        total: values.length,
        hadSuccessfulRequest: Boolean(docs?.successfulPages || disk.successfulPages),
        ...(issues.length > 0
            ? {
                partial: true,
                issues,
                message: messages.join('；'),
            }
            : {}),
        ...(issues.some(issue => issue.kind === 'login_required') ? { needsAuth: true } : {}),
    };
}
function toSafeDirectoryName(source) {
    const normalizedName = source.name
        // eslint-disable-next-line no-control-regex
        .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
    return `${source.id}-${normalizedName || 'source'}`;
}
function buildLarkCacheDir(sourceId) {
    return path_1.default.join(getDataSourceCacheBasePath(), sourceId);
}
function sanitizeFilename(name) {
    return (name
        // eslint-disable-next-line no-control-regex
        .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120));
}
function inferSourceNameFromFiles(files, fallback) {
    const firstFile = files[0];
    if (!firstFile) {
        return fallback;
    }
    const basename = path_1.default
        .basename(firstFile.relativePath, path_1.default.extname(firstFile.relativePath))
        .trim();
    return basename || fallback;
}
function makePlainTextFromCachedFiles(cacheDir, files) {
    return files
        .slice()
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-CN'))
        .map(file => {
        const relativePath = normalizeRelativeFilePath(file.relativePath);
        return promises_1.default
            .readFile(path_1.default.join(cacheDir, ...relativePath.split('/')), 'utf8')
            .then(content => `--- FILE: ${relativePath} ---\n${content.trimEnd()}`);
    });
}
// 飞书表格 / 多维表格只能导出为 xlsx 二进制，直接 readFile('utf8') 会得到乱码。
// 用 exceljs 把每个非空 sheet 渲染成 TSV 文本，供注入聊天上下文。
const MAX_XLSX_ROWS_PER_SHEET = 2000;
function formatXlsxCellValue(value) {
    if (value === null || value === undefined)
        return '';
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'object') {
        const cell = value;
        if (Array.isArray(cell.richText)) {
            return cell.richText.map(part => part.text ?? '').join('');
        }
        if (typeof cell.text === 'string')
            return cell.text;
        if (cell.result !== undefined && cell.result !== null) {
            return formatXlsxCellValue(cell.result);
        }
        if (typeof cell.hyperlink === 'string')
            return cell.hyperlink;
        if (typeof cell.formula === 'string')
            return `=${cell.formula}`;
        return '';
    }
    return String(value);
}
async function makePlainTextFromXlsxFile(cacheDir, relativePath) {
    const normalizedRelativePath = normalizeRelativeFilePath(relativePath);
    const absolutePath = path_1.default.join(cacheDir, ...normalizedRelativePath.split('/'));
    const workbook = new exceljs_1.default.Workbook();
    await workbook.xlsx.readFile(absolutePath);
    const sheetSections = [];
    workbook.eachSheet(worksheet => {
        const rows = [];
        let truncated = false;
        worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowNumber > MAX_XLSX_ROWS_PER_SHEET) {
                truncated = true;
                return;
            }
            const values = Array.isArray(row.values) ? row.values.slice(1) : [];
            const cells = values.map(value => formatXlsxCellValue(value));
            while (cells.length > 0 && cells[cells.length - 1] === '') {
                cells.pop();
            }
            if (cells.some(cell => cell !== '')) {
                rows.push(cells.join('\t'));
            }
        });
        if (rows.length === 0)
            return;
        if (truncated) {
            rows.push(`…（已截断，仅展示前 ${MAX_XLSX_ROWS_PER_SHEET} 行）`);
        }
        sheetSections.push(`## Sheet: ${worksheet.name}\n${rows.join('\n')}`);
    });
    if (sheetSections.length === 0)
        return '';
    return `--- FILE: ${normalizedRelativePath} ---\n${sheetSections.join('\n\n')}`;
}
function parseLarkLink(rawUrl) {
    let url;
    try {
        url = new URL(rawUrl.trim());
    }
    catch {
        throw new Error('请输入有效的飞书链接');
    }
    const hostname = url.hostname.toLowerCase();
    if (!hostname.endsWith('.feishu.cn') &&
        !hostname.endsWith('.larksuite.com') &&
        hostname !== 'feishu.cn' &&
        hostname !== 'larksuite.com') {
        throw new Error('当前仅支持飞书/Lark 文档链接');
    }
    const pathname = url.pathname;
    const patterns = [
        { entryKind: 'direct', kind: 'doc', regex: /\/docs\/([^/?#]+)/i },
        { entryKind: 'direct', kind: 'docx', regex: /\/docx\/([^/?#]+)/i },
        { entryKind: 'direct', kind: 'sheet', regex: /\/sheets\/([^/?#]+)/i },
        { entryKind: 'direct', kind: 'bitable', regex: /\/base\/([^/?#]+)/i },
        { entryKind: 'wiki', regex: /\/wiki\/([^/?#]+)/i },
    ];
    for (const pattern of patterns) {
        const match = pathname.match(pattern.regex);
        if (match?.[1]) {
            if (pattern.entryKind === 'wiki') {
                return {
                    normalizedUrl: url.toString(),
                    entryKind: 'wiki',
                    token: match[1],
                };
            }
            return {
                normalizedUrl: url.toString(),
                entryKind: 'direct',
                linkKind: pattern.kind,
                token: match[1],
            };
        }
    }
    throw new Error('当前支持飞书文档、DocX、电子表格、多维表格，以及从文档库复制的知识库链接');
}
function getLarkLinkKindLabel(kind) {
    switch (kind) {
        case 'doc':
            return '飞书文档';
        case 'docx':
            return '飞书 DocX';
        case 'sheet':
            return '飞书表格';
        case 'bitable':
            return '飞书多维表格';
        case 'file':
            return '飞书文件';
        default:
            return '飞书链接';
    }
}
function mapWikiObjTypeToLarkLinkKind(objType) {
    const normalized = String(objType || '').toLowerCase();
    switch (normalized) {
        case 'doc':
        case 'docx':
        case 'sheet':
        case 'bitable':
        case 'file':
            return normalized;
        default:
            return null;
    }
}
async function resolveLarkRuntime() {
    const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)('lark-cli', '@larksuite/cli');
    if (!runtime)
        throw new Error('lark-cli 未安装');
    return runtime;
}
async function runLarkCli(args, options) {
    const runtime = await resolveLarkRuntime();
    const result = await (0, cliRuntime_1.runCli)(runtime, args, {
        cwd: options?.cwd,
        timeoutMs: 120000,
    });
    if (result.code !== 0) {
        const output = [result.stderr, result.stdout].filter(Boolean).join('\n').trim();
        throw new Error(output || `飞书 CLI 调用失败（退出码 ${result.code}）`);
    }
    return { stdout: result.stdout, stderr: result.stderr };
}
async function runLarkCliJson(args, options) {
    const { stdout } = await runLarkCli(args, options);
    try {
        return JSON.parse(stdout);
    }
    catch {
        throw new Error('飞书 CLI 返回了无法解析的 JSON 结果');
    }
}
async function resolveLarkCliIdentity() {
    if (cachedLarkCliIdentity) {
        return cachedLarkCliIdentity;
    }
    cachedLarkCliIdentity = 'user';
    return cachedLarkCliIdentity;
}
async function ensureCleanDirectory(dirPath) {
    await promises_1.default.rm(dirPath, { recursive: true, force: true });
    await promises_1.default.mkdir(dirPath, { recursive: true });
}
async function resolveWikiLink(link) {
    const identity = await resolveLarkCliIdentity();
    const response = await runLarkCliJson([
        'api',
        'GET',
        '/open-apis/wiki/v2/spaces/get_node',
        '--params',
        JSON.stringify({ token: link.token }),
        '--as',
        identity,
    ], undefined);
    const node = response?.data?.node;
    const objType = typeof node?.obj_type === 'string' ? node.obj_type : '';
    const objToken = typeof node?.obj_token === 'string' ? node.obj_token : '';
    const title = typeof node?.title === 'string' ? node.title.trim() : '';
    if (!objType || !objToken) {
        throw new Error('飞书知识库链接解析成功，但没有拿到可导入的文档对象');
    }
    const linkKind = mapWikiObjTypeToLarkLinkKind(objType);
    if (!linkKind) {
        throw new Error(`当前暂不支持导入该知识库对象类型：${objType}`);
    }
    return {
        normalizedUrl: link.normalizedUrl,
        linkKind,
        token: objToken,
        title,
        identity,
    };
}
async function importLarkLinkToCache({ sourceId, linkUrl }) {
    const parsedLink = parseLarkLink(linkUrl);
    const cacheDir = buildLarkCacheDir(sourceId);
    await ensureCleanDirectory(cacheDir);
    const resolvedLink = parsedLink.entryKind === 'wiki'
        ? await resolveWikiLink(parsedLink)
        : {
            normalizedUrl: parsedLink.normalizedUrl,
            linkKind: parsedLink.linkKind,
            token: parsedLink.token,
            title: '',
            identity: await resolveLarkCliIdentity(),
        };
    const { normalizedUrl, linkKind, token, title, identity } = resolvedLink;
    if (linkKind === 'doc') {
        await runLarkCli([
            'drive',
            '+export',
            '--as',
            identity,
            '--token',
            token,
            '--doc-type',
            'doc',
            '--file-extension',
            'markdown',
            '--output-dir',
            '.',
            '--overwrite',
        ], { cwd: cacheDir });
    }
    else if (linkKind === 'docx') {
        await runLarkCli([
            'drive',
            '+export',
            '--as',
            identity,
            '--token',
            token,
            '--doc-type',
            'docx',
            '--file-extension',
            'markdown',
            '--output-dir',
            '.',
            '--overwrite',
        ], { cwd: cacheDir });
    }
    else if (linkKind === 'sheet' || linkKind === 'bitable') {
        await runLarkCli([
            'drive',
            '+export',
            '--as',
            identity,
            '--token',
            token,
            '--doc-type',
            linkKind,
            '--file-extension',
            'xlsx',
            '--output-dir',
            '.',
            '--overwrite',
        ], { cwd: cacheDir });
    }
    else {
        const baseName = sanitizeFilename(title || `飞书文件-${token}`);
        const downloadPath = path_1.default.extname(baseName) ? baseName : `${baseName}.bin`;
        await runLarkCli([
            'drive',
            '+download',
            '--as',
            identity,
            '--file-token',
            token,
            '--output',
            downloadPath,
            '--overwrite',
        ], { cwd: cacheDir });
    }
    if (linkKind === 'doc' || linkKind === 'docx') {
        const mdFiles = await (0, mdImageWalker_1.findMarkdownFiles)(cacheDir);
        for (const mdFile of mdFiles) {
            try {
                const report = await (0, mdImageWalker_1.downloadRemoteImagesInMarkdown)(mdFile);
                if (report.failed > 0) {
                    console.warn(`[lark-import] ${mdFile}: ${report.downloaded}/${report.totalReferences} 图片落盘成功，${report.failed} 失败`);
                }
            }
            catch (err) {
                console.warn('[lark-import] image download failed for', mdFile, err instanceof Error ? err.message : err);
            }
        }
    }
    const result = await walkDirectory(cacheDir, { includeFiles: true, managedCache: true });
    if (!result.files.length) {
        throw new Error('飞书链接已导入，但没有生成可用文件');
    }
    return {
        linkKind,
        normalizedUrl,
        cacheDir,
        fileCount: result.fileCount,
        totalSize: result.totalSize,
        sampleFiles: result.sampleFiles,
        files: result.files,
        larkDocToken: token,
        name: sanitizeFilename(title || inferSourceNameFromFiles(result.files, getLarkLinkKindLabel(linkKind))),
    };
}
async function walkDirectory(rootPath, options) {
    await ensureDirectory(rootPath);
    if (options?.managedCache) {
        const cacheRoot = await (0, localFileAccess_1.resolveWorkspaceEntry)(path_1.default.resolve(getDataSourceCacheBasePath()), path_1.default.resolve(rootPath));
        if (cacheRoot.path !== path_1.default.resolve(rootPath) ||
            cacheRoot.root !== path_1.default.resolve(getDataSourceCacheBasePath()) ||
            !cacheRoot.stat.isDirectory())
            throw new Error('数据源目录已变化，请重新选择');
    }
    const timeBudgetMs = options?.timeBudgetMs ?? 30_000;
    const deadline = Date.now() + timeBudgetMs;
    const stack = [
        { currentPath: rootPath, depth: 0 },
    ];
    let fileCount = 0;
    let totalSize = 0;
    let isTruncated = false;
    const sampleFiles = [];
    const files = [];
    // 并发 stat 的简单信号量
    let inFlight = 0;
    const statQueue = [];
    function acquireStat() {
        if (inFlight < STAT_CONCURRENCY) {
            inFlight++;
            return Promise.resolve();
        }
        return new Promise(resolve => statQueue.push(resolve));
    }
    function releaseStat() {
        inFlight--;
        const next = statQueue.shift();
        if (next) {
            inFlight++;
            next();
        }
    }
    while (stack.length > 0) {
        const current = stack.pop();
        if (!current) {
            continue;
        }
        // 超时软截断：避免大目录长时间阻塞主进程
        if (Date.now() > deadline) {
            isTruncated = true;
            break;
        }
        // 超深度软截断：跳过而不是 throw
        if (current.depth > MAX_SCAN_DEPTH) {
            isTruncated = true;
            continue;
        }
        let entries;
        try {
            entries = await promises_1.default.readdir(current.currentPath, { withFileTypes: true, encoding: 'utf8' });
        }
        catch {
            // 目录不可读时跳过（权限问题等）
            continue;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
        // 收集本层的文件 entries，并发 stat
        const fileEntries = [];
        for (const entry of entries) {
            const absolutePath = path_1.default.join(current.currentPath, entry.name);
            if (entry.isSymbolicLink()) {
                continue;
            }
            if (entry.isDirectory()) {
                // Cache ancestors belong to the native profile; filter only entries beneath that root.
                if (options?.managedCache
                    ? isBlockedDirectoryName(entry.name)
                    : shouldSkipDirectoryEntry(entry.name, absolutePath)) {
                    continue;
                }
                stack.push({
                    currentPath: absolutePath,
                    depth: current.depth + 1,
                });
                continue;
            }
            if (!entry.isFile()) {
                continue;
            }
            fileEntries.push({ absolutePath, name: entry.name });
        }
        // 并发 stat 本层所有文件
        const prevFileCount = fileCount;
        await Promise.all(fileEntries.map(async ({ absolutePath }) => {
            await acquireStat();
            let stat;
            try {
                stat = await promises_1.default.stat(absolutePath);
            }
            catch {
                return;
            }
            finally {
                releaseStat();
            }
            const relativePath = path_1.default.relative(rootPath, absolutePath);
            if (shouldIgnoreSourceFile(relativePath, stat.size)) {
                return;
            }
            // 超过软上限时标记截断并跳过
            if (fileCount >= MAX_SCAN_FILE_COUNT || totalSize + stat.size > MAX_SCAN_TOTAL_SIZE) {
                isTruncated = true;
                return;
            }
            fileCount += 1;
            totalSize += stat.size;
            maybeAddSampleFile(sampleFiles, {
                relativePath,
                size: stat.size,
                modifiedAt: stat.mtime.toISOString(),
            });
            if (options?.includeFiles) {
                files.push({
                    relativePath,
                    size: stat.size,
                    modifiedAt: stat.mtime.toISOString(),
                });
            }
        }));
        // 每扫完一批目录（文件数有增量）时触发进度回调
        const batchSize = options?.progressBatchSize ?? 500;
        if (options?.onProgress &&
            fileCount - prevFileCount > 0 &&
            fileCount % batchSize < fileEntries.length) {
            options.onProgress({ fileCount, totalSize, sampleFiles: [...sampleFiles] });
        }
    }
    return {
        fileCount,
        totalSize,
        sampleFiles,
        files,
        isTruncated,
    };
}
async function scanDirectory(rootPath) {
    try {
        const result = await walkDirectory(rootPath);
        return {
            status: 'ready',
            fileCount: result.fileCount,
            totalSize: result.totalSize,
            sampleFiles: result.sampleFiles,
            lastSyncedAt: new Date().toISOString(),
            lastError: null,
            isTruncated: result.isTruncated,
        };
    }
    catch (error) {
        return {
            status: 'error',
            fileCount: 0,
            totalSize: 0,
            sampleFiles: [],
            lastSyncedAt: new Date().toISOString(),
            lastError: error instanceof Error ? error.message : String(error),
        };
    }
}
async function listLocalDirectorySources() {
    const db = await getDataSourcesDb();
    const sources = (await db.find({ type: 'local_directory' }).sort({
        updatedAt: -1,
    }));
    return sources.map(trimSampleFiles);
}
async function listDataSources() {
    const db = await getDataSourcesDb();
    const sources = (await db
        .find({
        type: {
            $in: ['local_directory', 'lark_link', 'dingtalk_link', 'wecom_link', 'obsidian_vault'],
        },
    })
        .sort({
        updatedAt: -1,
    }));
    return sources.map(trimSampleFiles);
}
// 正在后台扫描的任务集合，用于避免同一目录重复扫描
const activeScanJobs = new Set();
const activeScanWaits = new Map();
async function waitForLocalDirectoryScans() {
    await Promise.allSettled([...activeScanWaits.values()]);
}
async function runBackgroundScan(id, rootPath) {
    if (activeScanJobs.has(id))
        return;
    activeScanJobs.add(id);
    let finishScan;
    activeScanWaits.set(id, new Promise(resolve => {
        finishScan = resolve;
    }));
    try {
        const db = await getDataSourcesDb();
        const onProgress = async (partial) => {
            await db.update({ id }, {
                $set: {
                    fileCount: partial.fileCount,
                    totalSize: partial.totalSize,
                    sampleFiles: partial.sampleFiles,
                    updatedAt: new Date().toISOString(),
                },
            });
        };
        const result = await walkDirectory(rootPath, { onProgress, progressBatchSize: 500 });
        await db.update({ id }, {
            $set: {
                status: 'ready',
                fileCount: result.fileCount,
                totalSize: result.totalSize,
                sampleFiles: result.sampleFiles,
                isTruncated: result.isTruncated || false,
                lastSyncedAt: new Date().toISOString(),
                lastError: null,
                updatedAt: new Date().toISOString(),
            },
        });
    }
    catch (error) {
        const db = await getDataSourcesDb();
        await db.update({ id }, {
            $set: {
                status: 'error',
                lastError: error instanceof Error ? error.message : String(error),
                updatedAt: new Date().toISOString(),
            },
        });
    }
    finally {
        activeScanJobs.delete(id);
        activeScanWaits.delete(id);
        finishScan();
    }
}
async function createLocalDirectorySource(rootPath, options = {}) {
    const db = await getDataSourcesDb();
    const resolvedPath = await resolveDirectoryPath(rootPath);
    if (!options.allowBroadDirectory) {
        assertSelectableDirectoryPath(resolvedPath);
    }
    const existing = (await db.findOne({
        type: 'local_directory',
        rootPath: resolvedPath,
    }));
    if (existing) {
        if (options.rescanExisting === false) {
            return { source: trimSampleFiles(existing), alreadyExists: true };
        }
        // 已存在则触发后台重扫，立即返回当前记录
        void runBackgroundScan(existing.id, resolvedPath);
        return { source: trimSampleFiles(existing), alreadyExists: true };
    }
    const now = new Date().toISOString();
    const id = `local-directory-${crypto_1.default.randomUUID()}`;
    const document = {
        id,
        type: 'local_directory',
        name: path_1.default.basename(resolvedPath) || resolvedPath,
        rootPath: resolvedPath,
        status: 'scanning',
        fileCount: 0,
        totalSize: 0,
        sampleFiles: [],
        lastSyncedAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
    };
    await db.insert(document);
    // 后台异步扫描，不阻塞返回
    void runBackgroundScan(id, resolvedPath);
    return {
        source: trimSampleFiles(document),
        alreadyExists: false,
    };
}
async function assertObsidianVaultPath(rootPath) {
    await ensureDirectory(rootPath);
    const obsidianConfigPath = path_1.default.join(rootPath, '.obsidian');
    try {
        const stat = await promises_1.default.stat(obsidianConfigPath);
        if (!stat.isDirectory()) {
            throw new Error('请选择 Obsidian Vault 根目录（需包含 .obsidian 文件夹）。');
        }
    }
    catch {
        throw new Error('请选择 Obsidian Vault 根目录（需包含 .obsidian 文件夹）。');
    }
}
async function createObsidianVaultSource(rootPath) {
    const db = await getDataSourcesDb();
    const resolvedPath = await resolveDirectoryPath(rootPath);
    assertSelectableDirectoryPath(resolvedPath);
    await assertObsidianVaultPath(resolvedPath);
    const existingSources = ((await db
        .find({
        type: 'obsidian_vault',
    })
        .sort({ updatedAt: -1 })) || []);
    const existing = existingSources.find(source => path_1.default.resolve(source.rootPath) === resolvedPath);
    if (existing) {
        void runBackgroundScan(existing.id, resolvedPath);
        return { source: trimSampleFiles(existing), alreadyExists: true };
    }
    if (existingSources.length > 0) {
        throw new Error('当前仅支持接入一个 Obsidian Vault，请先解绑后再添加。');
    }
    const duplicate = (await db.findOne({
        type: 'obsidian_vault',
        rootPath: resolvedPath,
    }));
    if (duplicate) {
        void runBackgroundScan(duplicate.id, resolvedPath);
        return { source: trimSampleFiles(duplicate), alreadyExists: true };
    }
    const now = new Date().toISOString();
    const id = `obsidian-vault-${crypto_1.default.randomUUID()}`;
    const document = {
        id,
        type: 'obsidian_vault',
        name: path_1.default.basename(resolvedPath) || 'Obsidian Vault',
        rootPath: resolvedPath,
        status: 'scanning',
        fileCount: 0,
        totalSize: 0,
        sampleFiles: [],
        lastSyncedAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
    };
    await db.insert(document);
    void runBackgroundScan(id, resolvedPath);
    return {
        source: trimSampleFiles(document),
        alreadyExists: false,
    };
}
async function syncLocalDirectorySourcesFromAllowedDirectories(rootPaths) {
    const results = [];
    const db = await getDataSourcesDb();
    const allowedRootPaths = new Set(rootPaths.map(rootPath => path_1.default.resolve(rootPath)));
    for (const rootPath of rootPaths) {
        try {
            const resolvedPath = await resolveDirectoryPath(rootPath);
            const isManagedWorkspaceRoot = isManagedSessionWorkspaceRoot(resolvedPath);
            if (isManagedWorkspaceRoot) {
                await ensureDirectoryExists(resolvedPath);
            }
            else if (shouldSkipPermissionDirectoryDataSourceSync(resolvedPath)) {
                results.push({ rootPath });
                continue;
            }
            if (!isManagedWorkspaceRoot) {
                assertSelectableDirectoryPath(resolvedPath);
            }
            const { source } = await createLocalDirectorySource(resolvedPath, {
                allowBroadDirectory: true,
                rescanExisting: false,
            });
            results.push({ rootPath, source: source });
        }
        catch (error) {
            results.push({
                rootPath,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    const existingLocalSources = (await db.find({
        type: 'local_directory',
    }));
    await Promise.all(existingLocalSources
        .filter(source => {
        const resolvedRootPath = path_1.default.resolve(source.rootPath);
        return (!allowedRootPaths.has(resolvedRootPath) ||
            (!isManagedSessionWorkspaceRoot(resolvedRootPath) &&
                isBlockedDirectoryPath(resolvedRootPath)));
    })
        .map(source => db.remove({ id: source.id }, {})));
    return results;
}
async function fetchLarkRemoteDocumentContext(selection) {
    if (selection.remoteProvider !== 'lark') {
        throw new Error('当前仅支持飞书远端文档');
    }
    const normalizedRelativePath = normalizeRelativeFilePath(selection.relativePath);
    const title = path_1.default.posix.basename(normalizedRelativePath).replace(/\.(md|txt)$/i, '') || '飞书文档';
    const linkUrl = buildLarkLinkUrlFromSelection(selection);
    const id = `lark-link-${crypto_1.default.randomUUID()}`;
    const imported = await importLarkLinkToCache({ sourceId: id, linkUrl });
    const textFiles = imported.files.filter(file => /\.(md|markdown|txt|csv|tsv|json|xml|ya?ml)$/i.test(file.relativePath));
    // 表格/多维表格导出为 xlsx，需要单独转成文本（见 makePlainTextFromXlsxFile）。
    const xlsxFiles = imported.files.filter(file => /\.xlsx?$/i.test(file.relativePath));
    if (textFiles.length === 0 && xlsxFiles.length === 0) {
        throw new Error(`飞书文档「${title}」已获取，但未生成可注入上下文的文本内容`);
    }
    const parts = await Promise.all([
        ...makePlainTextFromCachedFiles(imported.cacheDir, textFiles),
        ...xlsxFiles.map(file => makePlainTextFromXlsxFile(imported.cacheDir, file.relativePath)),
    ]);
    const content = parts
        .map(part => part.trim())
        .filter(Boolean)
        .join('\n\n')
        .trim();
    if (!content) {
        throw new Error(`飞书文档「${title}」内容为空`);
    }
    await promises_1.default.rm(imported.cacheDir, { recursive: true, force: true }).catch(() => { });
    return {
        title: imported.name || title,
        relativePath: normalizedRelativePath,
        linkUrl: imported.normalizedUrl,
        kind: imported.linkKind,
        token: selection.remoteToken,
        content,
        fetchedAt: new Date().toISOString(),
    };
}
function dingtalkNodeFromSelection(selection) {
    const node = String(selection.remoteId || selection.remoteUrl || '').trim();
    if (!node)
        throw new Error('钉钉目录项缺少远端资源 ID');
    return node;
}
function dingtalkUrlFromSelection(selection) {
    return (selection.remoteUrl?.trim() ||
        `dingtalk://node/${encodeURIComponent(dingtalkNodeFromSelection(selection))}`);
}
async function fetchDingtalkRemoteDocumentContext(selection) {
    if (selection.remoteProvider !== 'dingtalk')
        throw new Error('当前仅支持钉钉远端文档');
    if (selection.remoteKind === 'drive_file' || selection.remoteKind === 'sheet') {
        throw new Error('钉钉文件需要物化到会话工作区，不能直接作为文档上下文注入');
    }
    const node = dingtalkNodeFromSelection(selection);
    const result = await (0, dingtalkWorkspace_1.readDingtalkDocument)(node);
    if (!result.ok)
        throw new Error(result.message);
    const relativePath = normalizeRelativeFilePath(selection.relativePath);
    return {
        title: result.data.title || path_1.default.posix.basename(relativePath) || '钉钉文档',
        relativePath,
        linkUrl: result.data.url || dingtalkUrlFromSelection(selection),
        kind: 'doc',
        remoteId: node,
        content: result.data.content,
        fetchedAt: new Date().toISOString(),
    };
}
async function writeDingtalkSelectionToCache(params) {
    const { sourceId, selection } = params;
    const cacheDir = params.cacheDir || path_1.default.join(getDataSourceCacheBasePath(), sourceId);
    await promises_1.default.rm(cacheDir, { recursive: true, force: true });
    await ensureDirectoryExists(cacheDir);
    const relativePath = normalizeRelativeFilePath(selection.relativePath);
    const targetPath = path_1.default.join(cacheDir, ...relativePath.split('/'));
    await ensureDirectoryExists(path_1.default.dirname(targetPath));
    if (selection.remoteKind === 'sheet') {
        const result = await (0, dingtalkWorkspace_1.exportDingtalkSheet)({
            node: dingtalkNodeFromSelection(selection),
            outputPath: targetPath.endsWith('.xlsx') ? targetPath : `${targetPath}.xlsx`,
        });
        if (!result.ok)
            throw new Error(result.message);
    }
    else if (selection.remoteKind === 'drive_file') {
        const result = await (0, dingtalkWorkspace_1.downloadDingtalkDriveFile)({
            node: dingtalkNodeFromSelection(selection),
            outputPath: targetPath,
            spaceId: selection.remoteContainerId,
        });
        if (!result.ok)
            throw new Error(result.message);
    }
    else {
        const context = await fetchDingtalkRemoteDocumentContext(selection);
        await promises_1.default.writeFile(targetPath.endsWith('.md') ? targetPath : `${targetPath}.md`, context.content, 'utf8');
    }
    const result = await walkDirectory(cacheDir, { includeFiles: true, managedCache: true });
    return { cacheDir, ...result };
}
async function ensureDingtalkCatalogSourceFromSelection(selection) {
    if (selection.remoteProvider !== 'dingtalk')
        throw new Error('钉钉目录项 provider 不匹配');
    const db = await getDataSourcesDb();
    const remoteId = dingtalkNodeFromSelection(selection);
    const existing = (await db.findOne({
        type: 'dingtalk_link',
        remoteId,
    }));
    if (existing)
        return existing;
    const id = `dingtalk-link-${crypto_1.default.randomUUID()}`;
    const cache = await writeDingtalkSelectionToCache({ sourceId: id, selection });
    const now = new Date().toISOString();
    const document = {
        id,
        type: 'dingtalk_link',
        name: path_1.default.posix.basename(normalizeRelativeFilePath(selection.relativePath)) || '钉钉文档',
        linkUrl: dingtalkUrlFromSelection(selection),
        linkKind: selection.remoteKind === 'drive_file' || selection.remoteKind === 'sheet'
            ? selection.remoteKind
            : 'doc',
        remoteId,
        containerId: selection.remoteContainerId,
        cacheDir: cache.cacheDir,
        status: 'ready',
        fileCount: cache.fileCount,
        totalSize: cache.totalSize,
        sampleFiles: cache.sampleFiles,
        lastSyncedAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
    };
    await db.insert(document);
    return document;
}
function wecomRemoteIdFromSelection(selection) {
    const id = String(selection.remoteId || selection.remoteUrl || '').trim();
    if (!id)
        throw new Error('企业微信目录项缺少远端资源 ID');
    return id;
}
function wecomUrlFromSelection(selection) {
    return (selection.remoteUrl?.trim() ||
        `wecom://${selection.remoteKind === 'disk_file' ? 'disk' : 'doc'}/${encodeURIComponent(wecomRemoteIdFromSelection(selection))}`);
}
async function fetchWecomRemoteDocumentContext(selection) {
    if (selection.remoteProvider !== 'wecom')
        throw new Error('当前仅支持企业微信远端文档');
    if (selection.remoteKind === 'disk_file') {
        throw new Error('企业微信微盘附件需要物化到会话工作区，不能直接作为文档上下文注入');
    }
    const remoteId = wecomRemoteIdFromSelection(selection);
    const result = await (0, wecomWorkspace_1.readWecomDocument)(remoteId);
    if (!result.ok)
        throw new Error(result.message);
    const relativePath = normalizeRelativeFilePath(selection.relativePath);
    return {
        title: result.data.title || path_1.default.posix.basename(relativePath) || '企业微信文档',
        relativePath,
        linkUrl: result.data.url || wecomUrlFromSelection(selection),
        kind: 'doc',
        remoteId,
        content: result.data.content,
        fetchedAt: new Date().toISOString(),
    };
}
async function writeWecomSelectionToCache(params) {
    const { sourceId, selection } = params;
    const cacheDir = params.cacheDir || path_1.default.join(getDataSourceCacheBasePath(), sourceId);
    await promises_1.default.rm(cacheDir, { recursive: true, force: true });
    await ensureDirectoryExists(cacheDir);
    const relativePath = normalizeRelativeFilePath(selection.relativePath);
    let targetPath = path_1.default.join(cacheDir, ...relativePath.split('/'));
    if (selection.remoteKind === 'disk_file') {
        await ensureDirectoryExists(path_1.default.dirname(targetPath));
        const result = await (0, wecomWorkspace_1.downloadWecomDiskFile)({
            fileId: wecomRemoteIdFromSelection(selection),
            url: selection.remoteUrl,
            outputPath: targetPath,
        });
        if (!result.ok)
            throw new Error(result.message);
    }
    else {
        if (!targetPath.endsWith('.md'))
            targetPath = `${targetPath}.md`;
        await ensureDirectoryExists(path_1.default.dirname(targetPath));
        const context = await fetchWecomRemoteDocumentContext(selection);
        await promises_1.default.writeFile(targetPath, context.content, 'utf8');
    }
    const result = await walkDirectory(cacheDir, { includeFiles: true, managedCache: true });
    return { cacheDir, ...result };
}
async function ensureWecomCatalogSourceFromSelection(selection) {
    if (selection.remoteProvider !== 'wecom')
        throw new Error('企业微信目录项 provider 不匹配');
    const db = await getDataSourcesDb();
    const remoteId = wecomRemoteIdFromSelection(selection);
    const existing = (await db.findOne({
        type: 'wecom_link',
        remoteId,
    }));
    if (existing)
        return existing;
    const id = `wecom-link-${crypto_1.default.randomUUID()}`;
    const cache = await writeWecomSelectionToCache({ sourceId: id, selection });
    const now = new Date().toISOString();
    const document = {
        id,
        type: 'wecom_link',
        name: path_1.default.posix.basename(normalizeRelativeFilePath(selection.relativePath)) || '企业微信文档',
        linkUrl: wecomUrlFromSelection(selection),
        linkKind: selection.remoteKind === 'disk_file' ? 'disk_file' : 'doc',
        remoteId,
        cacheDir: cache.cacheDir,
        status: 'ready',
        fileCount: cache.fileCount,
        totalSize: cache.totalSize,
        sampleFiles: cache.sampleFiles,
        lastSyncedAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
    };
    await db.insert(document);
    return document;
}
function parseDingtalkDocumentLink(linkUrl) {
    const normalizedUrl = String(linkUrl || '').trim();
    let parsed;
    try {
        parsed = new URL(normalizedUrl);
    }
    catch {
        throw new Error('请输入有效的钉钉文档链接');
    }
    if (parsed.protocol !== 'https:' || !/(?:^|\.)dingtalk\.com$/i.test(parsed.hostname)) {
        throw new Error('仅支持 dingtalk.com 域名下的钉钉文档链接');
    }
    const hasDentryKey = parsed.searchParams.has('dentryKey');
    const nodeFromPath = hasDentryKey
        ? undefined
        : (parsed.pathname.match(/\/i\/nodes\/([^/?#]+)/i)?.[1] ??
            parsed.pathname.match(/(?:\/document|\/doc)\/(?:edit\/|preview\/)?([^/?#]+)/i)?.[1]);
    const nodeFromQuery = parsed.searchParams.get('nodeId') ??
        parsed.searchParams.get('node_id') ??
        parsed.searchParams.get('id');
    // 钉钉 `/document/edit?dentryKey=...` 不是裸 nodeId；DWS 要求把完整 URL 原样传给
    // `doc read`，不能把 dentryKey 当成 node 参数。
    const remoteId = decodeURIComponent(nodeFromPath || nodeFromQuery || (hasDentryKey ? normalizedUrl : '')).trim();
    if (!remoteId) {
        throw new Error('无法从钉钉链接中解析文档节点 ID；请粘贴钉钉文档的完整链接');
    }
    return { normalizedUrl, remoteId };
}
async function createDingtalkLinkSource(linkUrl) {
    const { normalizedUrl, remoteId } = parseDingtalkDocumentLink(linkUrl);
    const name = '钉钉文档';
    const selection = {
        sourceId: DINGTALK_CATALOG_SOURCE_ID,
        relativePath: `${name}.md`,
        remoteUrl: normalizedUrl,
        remoteId,
        remoteKind: 'doc',
        remoteProvider: 'dingtalk',
    };
    const existing = await (await getDataSourcesDb()).findOne({ type: 'dingtalk_link', remoteId });
    if (existing)
        return { source: await rescanDataSource(existing.id), alreadyExists: true };
    return {
        source: trimSampleFiles(await ensureDingtalkCatalogSourceFromSelection(selection)),
        alreadyExists: false,
    };
}
async function fetchObsidianDocumentContext({ sourceId, relativePath, allowedSourceId, }) {
    assertValidDataSourceId(sourceId);
    const normalizedAllowedSourceId = String(allowedSourceId || '').trim();
    if (normalizedAllowedSourceId && sourceId !== normalizedAllowedSourceId) {
        throw new Error('当前 Obsidian Vault 与本地 Agent 写回配置不一致，请重新绑定后再试。');
    }
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!source || source.type !== 'obsidian_vault') {
        throw new Error('该数据源不是 Obsidian Vault，无法读取上下文。');
    }
    const { absolutePath, safeRelativePath } = resolveSourceFilePath(source.rootPath, relativePath);
    if (path_1.default.extname(safeRelativePath).toLowerCase() !== '.md') {
        throw new Error('Obsidian 引用上下文当前仅支持 .md Markdown 笔记。');
    }
    let stat;
    try {
        stat = await promises_1.default.stat(absolutePath);
    }
    catch {
        throw new Error(`Obsidian 笔记不存在：${safeRelativePath}`);
    }
    if (!stat.isFile()) {
        throw new Error(`Obsidian 引用目标不是文件：${safeRelativePath}`);
    }
    const content = await promises_1.default.readFile(absolutePath, 'utf8');
    const title = path_1.default.posix.basename(safeRelativePath) || safeRelativePath;
    return {
        sourceId: source.id,
        sourceName: source.name,
        title,
        relativePath: safeRelativePath,
        content,
        fetchedAt: new Date().toISOString(),
    };
}
async function createLarkLinkSource(linkUrl) {
    const db = await getDataSourcesDb();
    const { normalizedUrl } = parseLarkLink(linkUrl);
    const existing = await db.findOne({
        type: 'lark_link',
        linkUrl: normalizedUrl,
    });
    if (existing && existing.type === 'lark_link') {
        const source = await rescanDataSource(existing.id);
        return {
            source,
            alreadyExists: true,
        };
    }
    const id = `lark-link-${crypto_1.default.randomUUID()}`;
    const imported = await importLarkLinkToCache({
        sourceId: id,
        linkUrl: normalizedUrl,
    });
    const now = new Date().toISOString();
    const document = {
        id,
        type: 'lark_link',
        name: imported.name,
        linkUrl: imported.normalizedUrl,
        linkKind: imported.linkKind,
        cacheDir: imported.cacheDir,
        status: 'ready',
        fileCount: imported.fileCount,
        totalSize: imported.totalSize,
        sampleFiles: imported.sampleFiles,
        lastSyncedAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
        larkDocToken: imported.larkDocToken,
        mediaCache: {},
    };
    await db.insert(document);
    return {
        source: trimSampleFiles(document),
        alreadyExists: false,
    };
}
async function rescanLocalDirectorySource(id) {
    assertValidDirectoryBackedSourceId(id);
    const db = await getDataSourcesDb();
    const existing = (await db.findOne({ id }));
    if (!isDirectoryBackedSource(existing)) {
        throw new Error('未找到对应的数据源');
    }
    if (existing.type === 'obsidian_vault') {
        await assertObsidianVaultPath(existing.rootPath);
    }
    // 立即将状态置为 scanning 并返回，后台异步扫描
    await db.update({ id }, { $set: { status: 'scanning', updatedAt: new Date().toISOString() } });
    void runBackgroundScan(id, existing.rootPath);
    const latest = (await db.findOne({ id }));
    if (!isDirectoryBackedSource(latest)) {
        throw new Error('刷新数据源后读取失败');
    }
    return trimSampleFiles(latest);
}
async function rescanDataSource(id) {
    assertValidDataSourceId(id);
    const db = await getDataSourcesDb();
    const existing = (await db.findOne({ id }));
    if (!existing) {
        throw new Error('未找到对应的数据源');
    }
    if (isDirectoryBackedSource(existing)) {
        return rescanLocalDirectorySource(id);
    }
    if (existing.type === 'dingtalk_link') {
        const dingtalk = existing;
        const cache = await writeDingtalkSelectionToCache({
            sourceId: dingtalk.id,
            cacheDir: dingtalk.cacheDir,
            selection: {
                sourceId: dingtalk.id,
                relativePath: dingtalk.sampleFiles?.[0]?.relativePath || `${dingtalk.name}.md`,
                remoteUrl: dingtalk.linkUrl,
                remoteId: dingtalk.remoteId,
                remoteKind: dingtalk.linkKind,
                remoteProvider: 'dingtalk',
                remoteContainerId: dingtalk.containerId,
            },
        });
        const updated = {
            status: 'ready',
            fileCount: cache.fileCount,
            totalSize: cache.totalSize,
            sampleFiles: cache.sampleFiles,
            lastSyncedAt: new Date().toISOString(),
            lastError: null,
            updatedAt: new Date().toISOString(),
        };
        await db.update({ id }, { $set: updated });
        return trimSampleFiles((await db.findOne({ id })));
    }
    if (existing.type === 'wecom_link') {
        const wecom = existing;
        const cache = await writeWecomSelectionToCache({
            sourceId: wecom.id,
            cacheDir: wecom.cacheDir,
            selection: {
                sourceId: wecom.id,
                relativePath: wecom.sampleFiles?.[0]?.relativePath || `${wecom.name}.md`,
                remoteUrl: wecom.linkUrl,
                remoteId: wecom.remoteId,
                remoteKind: wecom.linkKind,
                remoteProvider: 'wecom',
            },
        });
        await db.update({ id }, {
            $set: {
                status: 'ready',
                fileCount: cache.fileCount,
                totalSize: cache.totalSize,
                sampleFiles: cache.sampleFiles,
                lastSyncedAt: new Date().toISOString(),
                lastError: null,
                updatedAt: new Date().toISOString(),
            },
        });
        return trimSampleFiles((await db.findOne({ id })));
    }
    const larkSource = existing;
    const imported = await importLarkLinkToCache({
        sourceId: larkSource.id,
        linkUrl: larkSource.linkUrl,
    });
    const updated = {
        name: imported.name,
        linkKind: imported.linkKind,
        cacheDir: imported.cacheDir,
        status: 'ready',
        fileCount: imported.fileCount,
        totalSize: imported.totalSize,
        sampleFiles: imported.sampleFiles,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
        updatedAt: new Date().toISOString(),
        larkDocToken: imported.larkDocToken,
    };
    await db.update({ id }, { $set: updated });
    const latest = (await db.findOne({ id }));
    if (!latest) {
        throw new Error('刷新数据源后读取失败');
    }
    return trimSampleFiles(latest);
}
async function removeLocalDirectorySource(id) {
    assertValidDirectoryBackedSourceId(id);
    const db = await getDataSourcesDb();
    await db.remove({ id }, {});
    return { success: true };
}
async function removeDataSource(id) {
    assertValidDataSourceId(id);
    const db = await getDataSourcesDb();
    const existing = (await db.findOne({ id }));
    if (existing?.type === 'lark_link' ||
        existing?.type === 'dingtalk_link' ||
        existing?.type === 'wecom_link') {
        await promises_1.default.rm(existing.cacheDir, {
            recursive: true,
            force: true,
        });
    }
    await db.remove({ id }, {});
    return { success: true };
}
async function hasVisibleDirectoryChildren(absolutePath) {
    try {
        const entries = await promises_1.default.readdir(absolutePath, { withFileTypes: true, encoding: 'utf8' });
        return entries.some(entry => {
            if (!entry.isDirectory())
                return false;
            const childPath = path_1.default.join(absolutePath, entry.name);
            return !shouldSkipDirectoryEntry(entry.name, childPath);
        });
    }
    catch {
        return false;
    }
}
async function listLocalDirectoryTree({ sourceId, relativePath = '', }) {
    assertValidDirectoryBackedSourceId(sourceId);
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!isDirectoryBackedSource(source)) {
        throw new Error('目录数据源不存在');
    }
    const safeRelativePath = relativePath ? normalizeRelativeFilePath(relativePath) : '';
    const targetPath = safeRelativePath
        ? resolveSourceFilePath(source.rootPath, safeRelativePath).absolutePath
        : source.rootPath;
    const entries = await promises_1.default.readdir(targetPath, { withFileTypes: true, encoding: 'utf8' });
    const result = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
        if (result.length >= MAX_DIRECTORY_TREE_ENTRIES)
            break;
        if (entry.isSymbolicLink())
            continue;
        const absolutePath = path_1.default.join(targetPath, entry.name);
        const childRelativePath = safeRelativePath
            ? path_1.default.join(safeRelativePath, entry.name)
            : entry.name;
        if (entry.isDirectory()) {
            if (shouldSkipDirectoryEntry(entry.name, absolutePath))
                continue;
            let stat = null;
            try {
                stat = await promises_1.default.stat(absolutePath);
            }
            catch { }
            result.push({
                name: entry.name,
                relativePath: childRelativePath.split(path_1.default.sep).join('/'),
                kind: 'directory',
                size: 0,
                modifiedAt: stat?.mtime.toISOString() || null,
                hasChildren: await hasVisibleDirectoryChildren(absolutePath),
            });
            continue;
        }
        if (!entry.isFile())
            continue;
        let stat;
        try {
            stat = await promises_1.default.stat(absolutePath);
        }
        catch {
            continue;
        }
        if (shouldIgnoreSourceFile(childRelativePath, stat.size))
            continue;
        result.push({
            name: entry.name,
            relativePath: childRelativePath.split(path_1.default.sep).join('/'),
            kind: 'file',
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
        });
    }
    result.sort((a, b) => {
        if (a.kind !== b.kind)
            return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN');
    });
    return { entries: result };
}
async function listLocalDirectorySourceFiles(sourceId) {
    assertValidDirectoryBackedSourceId(sourceId);
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!isDirectoryBackedSource(source)) {
        throw new Error('未找到对应的数据源');
    }
    if (source.status !== 'ready') {
        throw new Error(`数据源“${source.name}”当前不可用，请先重新扫描。`);
    }
    const result = await walkDirectory(source.rootPath, { includeFiles: true });
    return {
        source,
        files: result.files,
        isTruncated: result.isTruncated,
    };
}
async function listDataSourceFiles(sourceId) {
    assertValidDataSourceId(sourceId);
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!source) {
        throw new Error('未找到对应的数据源');
    }
    if (isDirectoryBackedSource(source)) {
        return listLocalDirectorySourceFiles(sourceId);
    }
    const larkSource = source;
    if (source.status !== 'ready') {
        throw new Error(`数据源“${source.name}”当前不可用，请先重新同步。`);
    }
    await ensureDirectoryExists(larkSource.cacheDir);
    const result = await walkDirectory(larkSource.cacheDir, {
        includeFiles: true,
        managedCache: true,
    });
    return {
        source,
        files: result.files,
    };
}
async function searchDataSourceFiles({ query = '', sourceType, limit = 200, personalWikiSpaceId, useCache = false, cacheOnly = false, sourceIds, signal, } = {}) {
    if (signal?.aborted)
        throw new Error('数据源查询已取消');
    if (sourceType === 'lark_link') {
        return searchLarkCatalogFiles({ query, limit, personalWikiSpaceId, useCache, cacheOnly });
    }
    if (sourceType === 'dingtalk_link') {
        return searchDingtalkCatalogFiles({ query, limit, useCache, cacheOnly });
    }
    if (sourceType === 'wecom_link') {
        return searchWecomCatalogFiles({ query, limit, useCache, cacheOnly });
    }
    const db = await getDataSourcesDb();
    const sources = (await db.find({}).sort({ updatedAt: -1 }));
    const keyword = query.trim().toLowerCase();
    const maxResults = Math.min(Math.max(Math.floor(limit) || 200, 1), 500);
    const files = [];
    let partial = false;
    for (const source of sources) {
        if (signal?.aborted)
            break;
        if (sourceIds && !sourceIds.includes(source.id))
            continue;
        if (source.status !== 'ready')
            continue;
        if (sourceType && source.type !== sourceType)
            continue;
        if (source.type === 'lark_link' ||
            source.type === 'dingtalk_link' ||
            source.type === 'wecom_link')
            continue;
        try {
            const result = await walkDirectory(source.rootPath, { includeFiles: true });
            if (signal?.aborted)
                break;
            partial ||= result.isTruncated;
            for (const file of result.files) {
                const searchableFile = toSearchableDataSourceFile(source, file);
                if (!matchesSearchableFile(searchableFile, keyword))
                    continue;
                files.push(searchableFile);
                if (files.length >= maxResults) {
                    return { files, total: files.length, partial: true };
                }
            }
        }
        catch {
            // Ignore stale or inaccessible sources in global search; source status remains visible on management page.
            partial = true;
        }
    }
    if (signal?.aborted)
        throw new Error('数据源查询已取消');
    return { files, total: files.length, ...(partial ? { partial: true } : {}) };
}
async function listLocalPermissionDirectories(rootPaths) {
    const db = await getDataSourcesDb();
    const sources = (await db
        .find({ type: 'local_directory' })
        .sort({ updatedAt: -1 }));
    const sourceByRootPath = new Map(sources
        .filter((source) => source.type === 'local_directory')
        .map(source => [path_1.default.resolve(source.rootPath), trimSampleFiles(source)]));
    return rootPaths.map(rootPath => {
        const resolvedPath = path_1.default.resolve(rootPath);
        return {
            rootPath: resolvedPath,
            source: sourceByRootPath.get(resolvedPath) || null,
        };
    });
}
async function materializeLocalDirectorySourceFilesToSessionWorkspace({ sourceId, sessionId, workspaceDir, relativePaths, }) {
    assertValidDirectoryBackedSourceId(sourceId);
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!isDirectoryBackedSource(source)) {
        throw new Error('未找到对应的数据源');
    }
    if (source.status !== 'ready') {
        throw new Error(`数据源”${source.name}”当前不可用，请先重新扫描。`);
    }
    const sourceRoot = await (0, localFileAccess_1.resolveWorkspaceEntry)(source.rootPath, '');
    if (sourceRoot.root !== path_1.default.resolve(source.rootPath))
        throw new Error('数据源目录已变化，请重新选择');
    // 定时任务执行前同步刷新一次索引，捕获两次执行间隙的文件变动；失败则沿用旧索引继续执行
    try {
        const scanResult = await scanDirectory(source.rootPath);
        await db.update({ id: sourceId }, {
            $set: {
                status: scanResult.status,
                fileCount: scanResult.fileCount,
                totalSize: scanResult.totalSize,
                sampleFiles: scanResult.sampleFiles,
                lastSyncedAt: scanResult.lastSyncedAt,
                lastError: scanResult.lastError ?? null,
                updatedAt: new Date().toISOString(),
            },
        });
    }
    catch {
        // ignore — fall back to existing index
    }
    const workspaceRoot = getSessionDataSourcesWorkspaceRoot(sessionId, workspaceDir);
    const authorizedWorkspace = workspaceDir ? path_1.default.resolve(workspaceDir) : getDbBasePath();
    await (0, localFileAccess_1.assertWorkspaceWritePath)(authorizedWorkspace, workspaceRoot, 'directory');
    await ensureDirectoryExists(workspaceRoot);
    await ensureDirectory(source.rootPath);
    const normalizedRelativePaths = Array.from(new Set(relativePaths.map(relativePath => normalizeRelativeFilePath(relativePath))));
    if (!normalizedRelativePaths.length) {
        return { files: [], missing: [] };
    }
    // 超量软截断：只取前 MAX_MATERIALIZE_FILE_COUNT 个，其余记入 missing
    const truncatedPaths = normalizedRelativePaths.slice(0, MAX_MATERIALIZE_FILE_COUNT);
    const sourceDirName = toSafeDirectoryName(source);
    const targetRoot = path_1.default.join(workspaceRoot, sourceDirName);
    await (0, localFileAccess_1.assertWorkspaceWritePath)(authorizedWorkspace, targetRoot, 'directory');
    await ensureDirectoryExists(targetRoot);
    let totalSize = 0;
    const materializedFiles = [];
    const missing = [
        // 被截断的路径直接记为 missing
        ...normalizedRelativePaths.slice(MAX_MATERIALIZE_FILE_COUNT),
    ];
    for (const relativePath of truncatedPaths) {
        const { absolutePath, safeRelativePath } = resolveSourceFilePath(source.rootPath, relativePath);
        let stat;
        try {
            const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(source.rootPath, absolutePath);
            if (entry.path !== absolutePath || !entry.stat.isFile() || entry.stat.nlink !== 1) {
                throw new Error('数据源文件已变化或不在所选目录内');
            }
            stat = entry.stat;
        }
        catch {
            missing.push(safeRelativePath);
            continue;
        }
        if (!stat.isFile()) {
            missing.push(safeRelativePath);
            continue;
        }
        // 超过总大小上限时跳过剩余文件，记入 missing
        if (totalSize + stat.size > MAX_MATERIALIZE_TOTAL_SIZE) {
            missing.push(safeRelativePath);
            continue;
        }
        totalSize += stat.size;
        const workspaceRelativePath = getDataSourcesWorkspaceRelativePath(sourceDirName, safeRelativePath, workspaceDir);
        const targetPath = path_1.default.join(workspaceRoot, sourceDirName, ...safeRelativePath.split('/'));
        await (0, localFileAccess_1.assertWorkspaceWritePath)(authorizedWorkspace, targetPath, 'file');
        await ensureDirectoryExists(path_1.default.dirname(targetPath));
        await (0, localFileAccess_1.assertWorkspaceWritePath)(authorizedWorkspace, targetPath, 'file');
        await copyFileWithCloneFallback(absolutePath, targetPath);
        materializedFiles.push({
            sourceId: source.id,
            sourceName: source.name,
            sourceRootPath: source.rootPath,
            relativePath: safeRelativePath,
            workspaceRelativePath,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
        });
    }
    return { files: materializedFiles, missing };
}
function buildLarkLinkUrlFromSelection(selection) {
    if (selection.remoteUrl?.trim())
        return selection.remoteUrl.trim();
    const token = selection.remoteToken?.trim();
    const kind = selection.remoteKind;
    if (!token || !kind) {
        throw new Error('飞书目录项缺少远端 token，无法按需获取正文');
    }
    if (selection.relativePath.startsWith('知识库/'))
        return `https://open.feishu.cn/wiki/${token}`;
    if (kind === 'doc')
        return `https://open.feishu.cn/docs/${token}`;
    if (kind === 'docx')
        return `https://open.feishu.cn/docx/${token}`;
    if (kind === 'sheet')
        return `https://open.feishu.cn/sheets/${token}`;
    if (kind === 'bitable')
        return `https://open.feishu.cn/base/${token}`;
    return selection.remoteUrl?.trim() || `lark-file://${token}`;
}
async function ensureLarkCatalogSourceFromSelection(selection) {
    const normalizedRelativePath = normalizeRelativeFilePath(selection.relativePath);
    const title = path_1.default.posix.basename(normalizedRelativePath).replace(/\.(md|txt)$/i, '') || '飞书文档';
    const db = await getDataSourcesDb();
    const linkUrl = buildLarkLinkUrlFromSelection(selection);
    const existing = (await db.findOne({
        type: 'lark_link',
        linkUrl,
    }));
    if (existing)
        return existing;
    const id = `lark-link-${crypto_1.default.randomUUID()}`;
    const imported = await importLarkLinkToCache({ sourceId: id, linkUrl });
    const now = new Date().toISOString();
    const document = {
        id,
        type: 'lark_link',
        name: imported.name || title,
        linkUrl,
        linkKind: imported.linkKind,
        cacheDir: imported.cacheDir,
        status: 'ready',
        fileCount: imported.fileCount,
        totalSize: imported.totalSize,
        sampleFiles: imported.sampleFiles,
        lastSyncedAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
        larkDocToken: imported.larkDocToken,
        mediaCache: {},
    };
    await db.insert(document);
    return document;
}
async function materializeDataSourceFilesToSessionWorkspace({ sourceId, sessionId, workspaceDir, relativePaths, remoteSelections = [], }) {
    assertValidDataSourceId(sourceId);
    if (sourceId === LARK_CATALOG_SOURCE_ID) {
        const materializedFiles = [];
        const missing = [];
        for (const relativePath of relativePaths) {
            const remoteSelection = remoteSelections.find(item => item.relativePath === relativePath) || {
                sourceId,
                relativePath,
            };
            const source = await ensureLarkCatalogSourceFromSelection(remoteSelection);
            const materialized = await materializeDataSourceFilesToSessionWorkspace({
                sourceId: source.id,
                sessionId,
                workspaceDir,
                relativePaths: source.sampleFiles.map(file => file.relativePath),
            });
            materializedFiles.push(...materialized.files);
            missing.push(...materialized.missing);
        }
        return { files: materializedFiles, missing };
    }
    if (sourceId === DINGTALK_CATALOG_SOURCE_ID) {
        const materializedFiles = [];
        const missing = [];
        for (const relativePath of relativePaths) {
            const selection = remoteSelections.find(item => item.relativePath === relativePath);
            if (!selection || selection.remoteProvider !== 'dingtalk') {
                missing.push(relativePath);
                continue;
            }
            const source = await ensureDingtalkCatalogSourceFromSelection(selection);
            const materialized = await materializeDataSourceFilesToSessionWorkspace({
                sourceId: source.id,
                sessionId,
                workspaceDir,
                relativePaths: source.sampleFiles.map(file => file.relativePath),
            });
            materializedFiles.push(...materialized.files);
            missing.push(...materialized.missing);
        }
        return { files: materializedFiles, missing };
    }
    if (sourceId === WECOM_CATALOG_SOURCE_ID) {
        const materializedFiles = [];
        const missing = [];
        const selectedWecomItems = (0, remoteDataSourceSelection_1.selectWecomRemoteSelections)(relativePaths, remoteSelections);
        const selections = selectedWecomItems.length
            ? selectedWecomItems
            : relativePaths.map(relativePath => remoteSelections.find(item => item.relativePath === relativePath));
        for (const selection of selections) {
            if (!selection || selection.remoteProvider !== 'wecom') {
                if (selection?.relativePath)
                    missing.push(selection.relativePath);
                continue;
            }
            const source = await ensureWecomCatalogSourceFromSelection(selection);
            const materialized = await materializeDataSourceFilesToSessionWorkspace({
                sourceId: source.id,
                sessionId,
                workspaceDir,
                relativePaths: source.sampleFiles.map(file => file.relativePath),
            });
            materializedFiles.push(...materialized.files);
            missing.push(...materialized.missing);
        }
        return { files: materializedFiles, missing };
    }
    const db = await getDataSourcesDb();
    let source = (await db.findOne({ id: sourceId }));
    if (!source) {
        throw new Error('未找到对应的数据源');
    }
    // 对远程链接类型数据源（飞书、企微等）尝试刷新，失败不影响后续
    // TODO: 抽取为 REMOTE_SOURCE_TYPES 常量，避免 hardcode
    if (source.type === 'lark_link' ||
        source.type === 'dingtalk_link' ||
        source.type === 'wecom_link') {
        try {
            await rescanDataSource(sourceId);
            source = (await db.findOne({ id: sourceId }));
        }
        catch {
            // 刷新失败，继续使用缓存内容
        }
    }
    if (isDirectoryBackedSource(source)) {
        return materializeLocalDirectorySourceFilesToSessionWorkspace({
            sourceId,
            sessionId,
            workspaceDir,
            relativePaths,
        });
    }
    const remoteSource = source;
    if (source.status !== 'ready') {
        throw new Error(`数据源“${source.name}”当前不可用，请先重新同步。`);
    }
    const workspaceRoot = getSessionDataSourcesWorkspaceRoot(sessionId, workspaceDir);
    await ensureDirectoryExists(workspaceRoot);
    await ensureDirectoryExists(remoteSource.cacheDir);
    const normalizedRelativePaths = Array.from(new Set(relativePaths.map(relativePath => normalizeRelativeFilePath(relativePath))));
    if (!normalizedRelativePaths.length) {
        return { files: [], missing: [] };
    }
    if (normalizedRelativePaths.length > MAX_MATERIALIZE_FILE_COUNT) {
        throw new Error(`单次最多支持同步 ${MAX_MATERIALIZE_FILE_COUNT} 个文件，请减少选择数量后再试。`);
    }
    const sourceDirName = toSafeDirectoryName(source);
    const targetRoot = path_1.default.join(workspaceRoot, sourceDirName);
    await ensureDirectoryExists(targetRoot);
    let totalSize = 0;
    const materializedFiles = [];
    const missing = [];
    for (const relativePath of normalizedRelativePaths) {
        const { absolutePath, safeRelativePath } = resolveSourceFilePath(remoteSource.cacheDir, relativePath);
        let stat;
        try {
            stat = await promises_1.default.stat(absolutePath);
        }
        catch {
            missing.push(safeRelativePath);
            continue;
        }
        if (!stat.isFile()) {
            missing.push(safeRelativePath);
            continue;
        }
        totalSize += stat.size;
        if (totalSize > MAX_MATERIALIZE_TOTAL_SIZE) {
            const maxSizeInMb = Math.ceil(MAX_MATERIALIZE_TOTAL_SIZE / (1024 * 1024));
            throw new Error(`当前最多支持同步约 ${maxSizeInMb} MB 的文件，请减少选择范围后再试。`);
        }
        const workspaceRelativePath = getDataSourcesWorkspaceRelativePath(sourceDirName, safeRelativePath, workspaceDir);
        const targetPath = path_1.default.join(workspaceRoot, sourceDirName, ...safeRelativePath.split('/'));
        await ensureDirectoryExists(path_1.default.dirname(targetPath));
        await copyFileWithCloneFallback(absolutePath, targetPath);
        materializedFiles.push({
            sourceId: source.id,
            sourceName: source.name,
            sourceRootPath: remoteSource.linkUrl,
            relativePath: safeRelativePath,
            workspaceRelativePath,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
        });
    }
    return { files: materializedFiles, missing };
}
async function createTemporaryFilesFromDataSourceFiles({ batchId, files, }) {
    const normalizedBatchId = String(batchId || '').trim();
    if (!normalizedBatchId) {
        throw new Error('缺少 batchId');
    }
    const db = await getDataSourcesDb();
    const workspaceRoot = path_1.default.join(getDbBasePath(), 'mnt');
    await ensureDirectoryExists(workspaceRoot);
    const createdFiles = [];
    for (const group of files) {
        const sourceId = String(group?.sourceId || '').trim();
        if (!sourceId)
            continue;
        let source = (await db.findOne({ id: sourceId }));
        let inputRelativePaths = group.relativePaths;
        if (!source &&
            (sourceId === LARK_CATALOG_SOURCE_ID ||
                sourceId === DINGTALK_CATALOG_SOURCE_ID ||
                sourceId === WECOM_CATALOG_SOURCE_ID)) {
            const createdSources = [];
            const groupSelections = sourceId === WECOM_CATALOG_SOURCE_ID
                ? (0, remoteDataSourceSelection_1.selectWecomRemoteSelections)(group.relativePaths, group.remoteSelections || [])
                : [];
            const selections = groupSelections.length
                ? groupSelections
                : (group.relativePaths || []).map(relativePath => group.remoteSelections?.find(item => item.relativePath === relativePath) || {
                    sourceId,
                    relativePath,
                });
            for (const remoteSelection of selections) {
                if (sourceId === DINGTALK_CATALOG_SOURCE_ID) {
                    createdSources.push(await ensureDingtalkCatalogSourceFromSelection(remoteSelection));
                }
                else if (sourceId === WECOM_CATALOG_SOURCE_ID) {
                    createdSources.push(await ensureWecomCatalogSourceFromSelection(remoteSelection));
                }
                else {
                    createdSources.push(await ensureLarkCatalogSourceFromSelection(remoteSelection));
                }
            }
            if (createdSources.length === 1) {
                source = createdSources[0];
                inputRelativePaths = source.sampleFiles.map(file => file.relativePath);
            }
            else if (createdSources.length > 1) {
                for (const createdSource of createdSources) {
                    const created = await createTemporaryFilesFromDataSourceFiles({
                        batchId: normalizedBatchId,
                        files: [
                            {
                                sourceId: createdSource.id,
                                relativePaths: createdSource.sampleFiles.map(file => file.relativePath),
                            },
                        ],
                    });
                    createdFiles.push(...created);
                }
                continue;
            }
        }
        if (!source) {
            throw new Error('未找到对应的数据源');
        }
        const sourceRootPath = isDirectoryBackedSource(source)
            ? source.rootPath
            : source.cacheDir;
        const normalizedRelativePaths = Array.from(new Set((Array.isArray(inputRelativePaths) ? inputRelativePaths : [])
            .map(relativePath => normalizeRelativeFilePath(relativePath))
            .filter(Boolean)));
        for (const relativePath of normalizedRelativePaths) {
            const { absolutePath, safeRelativePath } = resolveSourceFilePath(sourceRootPath, relativePath);
            const stat = await promises_1.default.stat(absolutePath);
            if (!stat.isFile()) {
                continue;
            }
            const fileId = crypto_1.default.randomUUID();
            const originalName = path_1.default.basename(safeRelativePath);
            const targetFileName = `${fileId}-${originalName}`;
            const targetPath = path_1.default.join(workspaceRoot, targetFileName);
            await copyFileWithCloneFallback(absolutePath, targetPath);
            const now = new Date().toISOString();
            const fileRecord = {
                id: fileId,
                file_name: originalName,
                name: originalName,
                description: '',
                status: 'UPLOADED',
                created_at: now,
                updated_at: now,
                session_id: '',
                batch_id: normalizedBatchId,
                file_path: targetPath,
                file_size: stat.size,
                preview_url: targetPath,
            };
            createdFiles.push(fileRecord);
        }
    }
    return createdFiles;
}
/**
 * 把本地编辑过的 markdown 写回到原飞书文档。
 *
 * 限制（Step 4 MVP）：当前仅处理文本，本地图片引用（`images/xxx.png`）会原样
 * 提交给飞书；飞书侧会显示为断图。上层 UI 需在写回前提醒用户，或在后续迭代中
 * 接入 mediaCache + docs +media-insert / drive/v1/medias/upload_all。
 */
async function writebackLarkLinkSource(params) {
    const { sourceId, markdown, mode, newTitle } = params;
    assertValidDataSourceId(sourceId);
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: sourceId }));
    if (!source || source.type !== 'lark_link') {
        throw new Error('该数据源不是飞书链接，无法写回');
    }
    const larkSource = source;
    if (larkSource.linkKind !== 'doc' && larkSource.linkKind !== 'docx') {
        throw new Error('仅支持写回飞书文档或 DocX 类型');
    }
    if (!larkSource.larkDocToken) {
        throw new Error('未找到原飞书文档 token（可尝试重新同步该数据源）');
    }
    const localImages = (0, mdImageWalker_1.collectLocalImages)(markdown, larkSource.cacheDir);
    const skippedLocalImages = Array.from(new Set(localImages.map(ref => ref.relativePath)));
    const result = await (0, cliManager_1.writebackLarkDoc)({
        docToken: larkSource.larkDocToken,
        markdown,
        mode,
        newTitle,
    });
    await db.update({ id: sourceId }, { $set: { lastSyncedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } });
    return {
        docId: result.docId,
        url: result.url || larkSource.linkUrl,
        skippedLocalImages,
    };
}
async function writebackDingtalkLinkSource(params) {
    const db = await getDataSourcesDb();
    const source = (await db.findOne({ id: params.sourceId }));
    if (!source || source.type !== 'dingtalk_link')
        throw new Error('该数据源不是钉钉链接，无法写回');
    if (source.linkKind !== 'doc')
        throw new Error('当前仅支持写回钉钉文档');
    const result = await (0, dingtalkWorkspace_1.updateDingtalkDocument)({
        node: source.remoteId,
        markdown: params.markdown,
        mode: params.mode,
    });
    if (!result.ok)
        throw new Error(result.message);
    const skippedLocalImages = Array.from(new Set((0, mdImageWalker_1.collectLocalImages)(params.markdown, source.cacheDir).map(ref => ref.relativePath)));
    await db.update({ id: source.id }, { $set: { lastSyncedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } });
    return { docId: result.data.id, url: result.data.url || source.linkUrl, skippedLocalImages };
}
async function createDingtalkDocumentFromDataSource(params) {
    const result = await (0, dingtalkWorkspace_1.createDingtalkDocument)(params);
    if (!result.ok)
        throw new Error(result.message);
    return { docId: result.data.id, url: result.data.url || '' };
}
//# sourceMappingURL=dataSourceManager.js.map