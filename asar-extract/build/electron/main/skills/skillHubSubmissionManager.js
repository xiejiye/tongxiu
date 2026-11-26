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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SKILL_HUB_SUBMISSION_LIMITS = void 0;
exports.parseSkillSubmissionFrontmatter = parseSkillSubmissionFrontmatter;
exports.preflightSkillHubSubmission = preflightSkillHubSubmission;
exports.submitSkillHubSkill = submitSkillHubSkill;
exports.listMySkillHubSkills = listMySkillHubSkills;
exports.getMySkillHubSkillDetail = getMySkillHubSkillDetail;
exports.listMySkillHubVersions = listMySkillHubVersions;
exports.suspendMySkillHubSkill = suspendMySkillHubSkill;
exports.activateMySkillHubSkill = activateMySkillHubSkill;
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const jszip_1 = __importDefault(require("jszip"));
const yaml_1 = require("yaml");
const teamServiceBaseUrl_1 = require("../../../src/lib/teamServiceBaseUrl");
const skillClientAuth_1 = require("./skillClientAuth");
const SUBMISSION_PATH = '/app/skill-submissions/skills';
const MAX_ZIP_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;
const MAX_FILE_COUNT = 20_000;
const MAX_ICON_BYTES = 1024 * 1024;
const READ_REQUEST_TIMEOUT_MS = 15_000;
const WRITE_REQUEST_TIMEOUT_MS = 60_000;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPERATION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DEFAULT_SUBMISSION_ICON_FILE_NAME = 'skillhub-default.png';
const DEFAULT_SUBMISSION_ICON_BYTES = Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL5SAAAAABJRU5ErkJggg==', 'base64'));
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const SENSITIVE_DIRECTORY_NAMES = new Set([
    '.git',
    '.svn',
    '.hg',
    'node_modules',
    '__pycache__',
    '.venv',
    'venv',
]);
function isSensitiveDirectoryName(name) {
    return SENSITIVE_DIRECTORY_NAMES.has(name.toLowerCase());
}
function requireTeamServiceUrl() {
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl)
        throw new Error('SkillHub 服务未配置');
    return baseUrl;
}
function normalizedRelativePath(rawPath) {
    if (!rawPath ||
        rawPath.includes('\0') ||
        rawPath.includes('\\') ||
        rawPath.startsWith('/') ||
        /^[a-zA-Z]:/.test(rawPath)) {
        throw new Error(`技能包包含非法路径：${rawPath || '(empty)'}`);
    }
    const segments = rawPath.split('/').filter(Boolean);
    if (segments.length === 0 || segments.some(segment => segment === '.' || segment === '..')) {
        throw new Error(`技能包包含非法路径：${rawPath}`);
    }
    return segments.join('/');
}
function assertNotInExcludedDirectory(relativePath) {
    const segments = relativePath.split('/');
    if (segments.slice(0, -1).some(isSensitiveDirectoryName)) {
        throw new Error(`技能包包含不支持的目录：${relativePath}`);
    }
}
function assertFileSize(sizeBytes, relativePath) {
    if (sizeBytes > MAX_FILE_BYTES) {
        throw new Error(`技能包单个文件超过 100MB：${relativePath}`);
    }
}
function assertTotalSize(sizeBytes) {
    if (sizeBytes > MAX_UNCOMPRESSED_BYTES) {
        throw new Error('技能包解压后总大小超过 500MB');
    }
}
function assertPackageLimits(files) {
    if (files.length === 0 || files.length > MAX_FILE_COUNT) {
        throw new Error(`技能包文件数量必须为 1-${MAX_FILE_COUNT} 个`);
    }
    let totalBytes = 0;
    for (const file of files) {
        assertFileSize(file.content.byteLength, file.relativePath);
        totalBytes += file.content.byteLength;
        assertTotalSize(totalBytes);
    }
}
function parseFrontmatterDocument(source) {
    let value;
    try {
        const document = (0, yaml_1.parseDocument)(source, {
            prettyErrors: false,
            uniqueKeys: true,
        });
        if (document.errors.length > 0)
            throw document.errors[0];
        value = document.toJS({ maxAliasCount: 20 });
    }
    catch {
        throw new Error('SKILL.md YAML frontmatter 格式无效');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('SKILL.md YAML frontmatter 必须是对象');
    }
    return value;
}
function readFrontmatterString(metadata, field, fallback) {
    if (!(field in metadata))
        return fallback;
    const value = metadata[field];
    if (typeof value !== 'string') {
        throw new Error(`SKILL.md frontmatter ${field} 必须是字符串`);
    }
    return value.trim();
}
function parseSkillSubmissionFrontmatter(content) {
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match)
        throw new Error('SKILL.md 缺少有效的 YAML frontmatter');
    const metadata = parseFrontmatterDocument(match[1]);
    const name = readFrontmatterString(metadata, 'name', '');
    if (!name || !SLUG_RE.test(name) || name.length > 64) {
        throw new Error('SKILL.md frontmatter name 必须是合法的小写 slug');
    }
    const version = readFrontmatterString(metadata, 'version', '1.0.0');
    if (!VERSION_RE.test(version))
        throw new Error('SKILL.md frontmatter version 必须为 x.y.z');
    return {
        name,
        displayName: readFrontmatterString(metadata, 'displayName', name),
        description: readFrontmatterString(metadata, 'description', ''),
        version,
    };
}
async function collectDirectoryFiles(rootPath) {
    const sourceStat = await fs.lstat(rootPath);
    if (sourceStat.isSymbolicLink())
        throw new Error('选择的 Skill 文件夹不能是符号链接');
    const root = await fs.realpath(rootPath);
    const rootStat = await fs.stat(root);
    if (!rootStat.isDirectory())
        throw new Error('选择的路径不是文件夹');
    const files = [];
    const normalizedPaths = new Set();
    let declaredTotalBytes = 0;
    async function walk(directory, relativeDirectory) {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        for (const entry of entries) {
            const relativePath = normalizedRelativePath(relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name);
            if (entry.isDirectory() && isSensitiveDirectoryName(entry.name)) {
                continue;
            }
            const identity = relativePath.toLowerCase();
            if (normalizedPaths.has(identity))
                throw new Error(`技能包包含重复路径：${relativePath}`);
            normalizedPaths.add(identity);
            assertNotInExcludedDirectory(relativePath);
            const absolutePath = path.join(directory, entry.name);
            const stat = await fs.lstat(absolutePath);
            if (stat.isSymbolicLink())
                throw new Error(`技能包包含符号链接：${relativePath}`);
            if (stat.isDirectory()) {
                await walk(absolutePath, relativePath);
                continue;
            }
            if (!stat.isFile())
                throw new Error(`技能包包含不支持的文件类型：${relativePath}`);
            if (files.length >= MAX_FILE_COUNT) {
                throw new Error(`技能包文件超过 ${MAX_FILE_COUNT} 个`);
            }
            assertFileSize(stat.size, relativePath);
            declaredTotalBytes += stat.size;
            assertTotalSize(declaredTotalBytes);
            files.push({ relativePath, content: await fs.readFile(absolutePath) });
        }
    }
    await walk(root, '');
    return files;
}
async function collectSingleSkillFile(sourcePath) {
    if (path.basename(sourcePath) !== 'SKILL.md') {
        throw new Error('单文件上传只支持根目录 SKILL.md');
    }
    const stat = await fs.lstat(sourcePath);
    if (stat.isSymbolicLink())
        throw new Error('SKILL.md 不能是符号链接');
    if (!stat.isFile())
        throw new Error('选择的路径不是有效的 SKILL.md 文件');
    assertFileSize(stat.size, 'SKILL.md');
    return [{ relativePath: 'SKILL.md', content: await fs.readFile(sourcePath) }];
}
async function createZipBuffer(files) {
    const zip = new jszip_1.default();
    for (const file of files)
        zip.file(file.relativePath, file.content);
    return zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
    });
}
function unwrapSingleRootDirectory(files) {
    if (files.some(file => file.relativePath === 'SKILL.md'))
        return files;
    const rootDirectories = new Set(files.map(file => {
        const separatorIndex = file.relativePath.indexOf('/');
        return separatorIndex > 0 ? file.relativePath.slice(0, separatorIndex) : '';
    }));
    if (rootDirectories.size !== 1 || rootDirectories.has(''))
        return files;
    const [rootDirectory] = rootDirectories;
    const prefix = `${rootDirectory}/`;
    if (!files.some(file => file.relativePath === `${prefix}SKILL.md`))
        return files;
    return files.map(file => ({
        ...file,
        relativePath: file.relativePath.slice(prefix.length),
    }));
}
function validateZipEntryType(entry) {
    const rawMode = entry.unixPermissions;
    if (rawMode === null || rawMode === undefined)
        return;
    const mode = typeof rawMode === 'string' ? Number.parseInt(rawMode, 8) : rawMode;
    const fileType = mode & 0o170000;
    if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
        throw new Error(`技能包包含符号链接或特殊文件：${entry.name}`);
    }
}
async function readZipFiles(buffer) {
    if (buffer.byteLength > MAX_ZIP_BYTES)
        throw new Error('ZIP 文件超过 100MB');
    let zip;
    try {
        zip = await jszip_1.default.loadAsync(buffer, { createFolders: false });
    }
    catch {
        throw new Error('ZIP 文件损坏或格式无效');
    }
    const entries = Object.values(zip.files).filter(entry => !entry.dir);
    if (entries.length > MAX_FILE_COUNT)
        throw new Error(`技能包文件超过 ${MAX_FILE_COUNT} 个`);
    const normalizedPaths = new Set();
    const preparedEntries = [];
    let declaredTotalBytes = 0;
    for (const entry of entries) {
        validateZipEntryType(entry);
        const relativePath = normalizedRelativePath(entry.unsafeOriginalName || entry.name);
        assertNotInExcludedDirectory(relativePath);
        const identity = relativePath.toLowerCase();
        if (normalizedPaths.has(identity))
            throw new Error(`技能包包含重复路径：${relativePath}`);
        normalizedPaths.add(identity);
        const declaredSize = Number(entry._data
            ?.uncompressedSize || 0);
        assertFileSize(declaredSize, relativePath);
        declaredTotalBytes += declaredSize;
        assertTotalSize(declaredTotalBytes);
        preparedEntries.push({ entry, relativePath });
    }
    const files = [];
    let extractedTotalBytes = 0;
    for (const { entry, relativePath } of preparedEntries) {
        const content = await entry.async('nodebuffer');
        assertFileSize(content.byteLength, relativePath);
        extractedTotalBytes += content.byteLength;
        assertTotalSize(extractedTotalBytes);
        files.push({ relativePath, content });
    }
    return files;
}
async function preparePackage(source) {
    const sourcePath = String(source.sourcePath || '').trim();
    if (!sourcePath || !path.isAbsolute(sourcePath))
        throw new Error('技能文件路径无效');
    let files;
    let buffer;
    if (source.sourceType === 'directory') {
        files = await collectDirectoryFiles(sourcePath);
        assertPackageLimits(files);
        buffer = await createZipBuffer(files);
    }
    else if (source.sourceType === 'zip') {
        const stat = await fs.lstat(sourcePath);
        if (stat.isSymbolicLink())
            throw new Error('ZIP 文件不能是符号链接');
        if (!stat.isFile())
            throw new Error('选择的路径不是有效的 ZIP 文件');
        if (stat.size > MAX_ZIP_BYTES)
            throw new Error('ZIP 文件超过 100MB');
        buffer = await fs.readFile(sourcePath);
        const zipFiles = await readZipFiles(buffer);
        files = unwrapSingleRootDirectory(zipFiles);
        if (files !== zipFiles)
            buffer = await createZipBuffer(files);
        assertPackageLimits(files);
    }
    else if (source.sourceType === 'file') {
        files = await collectSingleSkillFile(sourcePath);
        assertPackageLimits(files);
        buffer = await createZipBuffer(files);
    }
    else {
        throw new Error('技能文件来源无效');
    }
    if (buffer.byteLength > MAX_ZIP_BYTES)
        throw new Error('压缩后的技能包超过 100MB');
    const skillMd = files.find(file => file.relativePath === 'SKILL.md');
    if (!skillMd)
        throw new Error('技能包根目录缺少 SKILL.md');
    let skillMdContent;
    try {
        skillMdContent = UTF8_DECODER.decode(skillMd.content);
    }
    catch {
        throw new Error('SKILL.md 不是有效的 UTF-8 文本');
    }
    return { buffer, files, skillMdContent };
}
async function preflightSkillHubSubmission(source) {
    const prepared = await preparePackage(source);
    const metadata = parseSkillSubmissionFrontmatter(prepared.skillMdContent);
    const files = prepared.files
        .map(file => ({ path: file.relativePath, sizeBytes: file.content.byteLength }))
        .sort((left, right) => left.path.localeCompare(right.path, 'en'));
    return {
        sourceName: path.basename(source.sourcePath),
        slug: metadata.name,
        displayName: metadata.displayName,
        description: metadata.description,
        version: metadata.version,
        fileCount: prepared.files.length,
        totalSizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
        zipSizeBytes: prepared.buffer.byteLength,
        files,
    };
}
function validateIcon(fileName, bytes) {
    const buffer = Buffer.from(bytes);
    if (buffer.length === 0 || buffer.length > MAX_ICON_BYTES) {
        throw new Error('图标大小必须在 1MB 以内');
    }
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith('.png') && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        return { buffer, contentType: 'image/png' };
    }
    if ((lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer.at(-2) === 0xff &&
        buffer.at(-1) === 0xd9) {
        return { buffer, contentType: 'image/jpeg' };
    }
    throw new Error('图标仅支持有效的 PNG、JPG 或 JPEG 文件');
}
function validateSubmitInput(input) {
    if (!input || typeof input !== 'object' || !input.source || !input.metadata) {
        throw new Error('投稿参数无效');
    }
    if (!OPERATION_ID_RE.test(input.operationId))
        throw new Error('投稿操作标识无效');
    if (!SLUG_RE.test(input.metadata.slug) || input.metadata.slug.length > 64) {
        throw new Error('slug 仅允许小写字母、数字和连字符，最长 64 个字符');
    }
    if (!input.metadata.displayName.trim() || input.metadata.displayName.trim().length > 64) {
        throw new Error('显示名称长度必须为 1-64 个字符');
    }
    if (!input.metadata.authorName.trim() || input.metadata.authorName.trim().length > 64) {
        throw new Error('作者名称长度必须为 1-64 个字符');
    }
    if (!input.metadata.category.trim() || input.metadata.category.trim().length > 64) {
        throw new Error('请选择分类');
    }
    if (!VERSION_RE.test(input.metadata.version))
        throw new Error('版本号必须为 x.y.z');
    if (input.metadata.description.length > 8000)
        throw new Error('描述不能超过 8000 个字符');
    if (input.metadata.changelog.length > 1000)
        throw new Error('变更说明不能超过 1000 个字符');
}
function parseSubmitResult(value) {
    if (!value || typeof value !== 'object')
        throw new Error('SkillHub 投稿响应无效');
    const result = value;
    if (typeof result.submissionNo !== 'string' ||
        typeof result.status !== 'string' ||
        typeof result.submittedAt !== 'number' ||
        typeof result.estimatedReviewHours !== 'number') {
        throw new Error('SkillHub 投稿响应无效');
    }
    return {
        submissionNo: result.submissionNo,
        status: result.status,
        submittedAt: result.submittedAt,
        estimatedReviewHours: result.estimatedReviewHours,
    };
}
function parseOwnedSkill(value) {
    if (!value || typeof value !== 'object')
        throw new Error('我发布的 SkillHub 响应无效');
    const skill = value;
    if (typeof skill.id !== 'string' ||
        typeof skill.slug !== 'string' ||
        (skill.displayName !== null && typeof skill.displayName !== 'string') ||
        (skill.category !== null && typeof skill.category !== 'string') ||
        typeof skill.marketStatus !== 'string' ||
        (skill.reviewStatus !== undefined &&
            skill.reviewStatus !== null &&
            skill.reviewStatus !== 'REJECTED') ||
        (skill.currentVersion !== null && typeof skill.currentVersion !== 'string') ||
        typeof skill.updatedAt !== 'number') {
        throw new Error('我发布的 SkillHub 响应无效');
    }
    const allowedMarketActions = parseAllowedMarketActions(skill);
    const marketRestriction = parseMarketRestriction(skill);
    return {
        id: skill.id,
        slug: skill.slug,
        name: skill.displayName || skill.slug,
        description: '',
        category: skill.category || '',
        marketStatus: skill.marketStatus,
        reviewStatus: skill.reviewStatus === 'REJECTED' ? 'REJECTED' : null,
        allowedMarketActions,
        marketRestriction,
        currentVersion: skill.currentVersion,
        downloadCount: typeof skill.downloadCount === 'number' ? skill.downloadCount : 0,
        updatedAt: skill.updatedAt,
    };
}
function parseAllowedMarketActions(skill) {
    if (skill.allowedMarketActions === undefined) {
        if (skill.marketStatus === 'ACTIVE' && typeof skill.currentVersion === 'string') {
            return ['suspend'];
        }
        if (skill.marketStatus === 'SUSPENDED' && typeof skill.currentVersion === 'string') {
            return ['activate'];
        }
        return [];
    }
    if (!Array.isArray(skill.allowedMarketActions) ||
        skill.allowedMarketActions.some(action => action !== 'suspend' && action !== 'activate')) {
        throw new Error('我发布的 SkillHub 响应无效');
    }
    return Array.from(new Set(skill.allowedMarketActions));
}
function parseMarketRestriction(skill) {
    if (skill.marketRestriction === undefined) {
        return skill.marketStatus === 'SUSPENDED' && skill.currentVersion === null
            ? 'PLATFORM_WITHDRAWN'
            : null;
    }
    if (skill.marketRestriction !== null && skill.marketRestriction !== 'PLATFORM_WITHDRAWN') {
        throw new Error('我发布的 SkillHub 响应无效');
    }
    return skill.marketRestriction;
}
function parseOwnedSkillDetail(value) {
    const skill = parseOwnedSkill(value);
    const detail = value;
    if (detail.description !== null && typeof detail.description !== 'string') {
        throw new Error('SkillHub 详情响应无效');
    }
    return { ...skill, description: detail.description || '' };
}
function parseOwnedVersion(value) {
    if (!value || typeof value !== 'object')
        throw new Error('SkillHub 版本响应无效');
    const version = value;
    if (typeof version.id !== 'string' ||
        typeof version.version !== 'string' ||
        typeof version.status !== 'string' ||
        (version.rejectReason !== undefined &&
            version.rejectReason !== null &&
            typeof version.rejectReason !== 'string') ||
        (version.riskLevel !== null && typeof version.riskLevel !== 'string') ||
        (version.submittedAt !== null && typeof version.submittedAt !== 'number') ||
        typeof version.updatedAt !== 'number') {
        throw new Error('SkillHub 版本响应无效');
    }
    return {
        id: version.id,
        version: version.version,
        status: version.status,
        rejectReason: typeof version.rejectReason === 'string' ? version.rejectReason : null,
        riskLevel: version.riskLevel,
        downloadCount: typeof version.downloadCount === 'number' ? version.downloadCount : 0,
        submittedAt: version.submittedAt,
        updatedAt: version.updatedAt,
    };
}
function parseOwnedVersionPage(value) {
    if (!value || typeof value !== 'object')
        throw new Error('SkillHub 版本响应无效');
    const result = value;
    if (!Array.isArray(result.versions) ||
        !Number.isInteger(result.total) ||
        !Number.isInteger(result.page) ||
        !Number.isInteger(result.pageSize)) {
        throw new Error('SkillHub 版本响应无效');
    }
    return {
        items: result.versions.map(parseOwnedVersion),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
    };
}
function parseOwnedSkillPage(value) {
    if (!value || typeof value !== 'object')
        throw new Error('我发布的 SkillHub 响应无效');
    const result = value;
    if (!Array.isArray(result.skills) ||
        !Number.isInteger(result.total) ||
        !Number.isInteger(result.page) ||
        !Number.isInteger(result.pageSize)) {
        throw new Error('我发布的 SkillHub 响应无效');
    }
    return {
        items: result.skills.map(parseOwnedSkill),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
    };
}
async function parseErrorResponse(response) {
    if (response.status === 401)
        return '登录状态已失效，请重新登录后投稿';
    try {
        const body = (await response.json());
        const error = body.error;
        if (error &&
            typeof error === 'object' &&
            typeof error.message === 'string') {
            return error.message;
        }
    }
    catch {
        // Ignore non-JSON error bodies.
    }
    return `SkillHub 投稿失败（HTTP ${response.status}）`;
}
async function submitSkillHubSkill(input, fetchImpl = fetch) {
    validateSubmitInput(input);
    const prepared = await preparePackage(input.source);
    const packageMetadata = parseSkillSubmissionFrontmatter(prepared.skillMdContent);
    if (packageMetadata.name !== input.metadata.slug) {
        throw new Error(`slug 必须与 SKILL.md name 一致：${packageMetadata.name}`);
    }
    const icon = validateIcon(DEFAULT_SUBMISSION_ICON_FILE_NAME, DEFAULT_SUBMISSION_ICON_BYTES);
    const baseUrl = requireTeamServiceUrl();
    const target = (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, SUBMISSION_PATH);
    const metadata = {
        slug: input.metadata.slug,
        displayName: input.metadata.displayName.trim(),
        authorName: input.metadata.authorName.trim(),
        description: input.metadata.description.trim() || undefined,
        category: input.metadata.category.trim(),
        version: input.metadata.version,
        changelog: input.metadata.changelog.trim() || undefined,
    };
    const formData = new FormData();
    formData.append('metadata', JSON.stringify(metadata));
    formData.append('zip', new Blob([new Uint8Array(prepared.buffer)], { type: 'application/zip' }), `${metadata.slug}.zip`);
    formData.append('icon', new Blob([new Uint8Array(icon.buffer)], { type: icon.contentType }), DEFAULT_SUBMISSION_ICON_FILE_NAME);
    let response;
    try {
        response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(target, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Idempotency-Key': `skillhub-submit-${input.operationId}`,
            },
            body: formData,
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(WRITE_REQUEST_TIMEOUT_MS),
        }, fetchImpl);
    }
    catch (error) {
        if ((0, skillClientAuth_1.isSkillLoginRequiredError)(error))
            throw error;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            throw new Error('SkillHub 投稿请求超时，请重试');
        }
        throw new Error('SkillHub 投稿服务暂时不可用');
    }
    if (!response.ok)
        throw new Error(await parseErrorResponse(response));
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
        throw new Error('SkillHub 投稿返回了不支持的数据格式');
    }
    return parseSubmitResult(await response.json());
}
async function listMySkillHubSkills(input = {}, fetchImpl = fetch) {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    if (!Number.isInteger(page) || page < 1 || page > 1000) {
        throw new Error('页码无效');
    }
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
        throw new Error('每页数量无效');
    }
    const baseUrl = requireTeamServiceUrl();
    const target = (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, SUBMISSION_PATH);
    target.searchParams.set('page', String(page));
    target.searchParams.set('pageSize', String(pageSize));
    let response;
    try {
        response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(target, {
            method: 'GET',
            headers: {
                Accept: 'application/json',
            },
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(READ_REQUEST_TIMEOUT_MS),
        }, fetchImpl);
    }
    catch (error) {
        if ((0, skillClientAuth_1.isSkillLoginRequiredError)(error))
            throw error;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            throw new Error('我发布的 SkillHub 请求超时，请重试');
        }
        throw new Error('SkillHub 投稿服务暂时不可用');
    }
    if (!response.ok) {
        if (response.status === 401)
            throw new Error('登录状态已失效，请重新登录后查看');
        throw new Error(await parseErrorResponse(response));
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
        throw new Error('我发布的 SkillHub 返回了不支持的数据格式');
    }
    return parseOwnedSkillPage(await response.json());
}
function ownedSkillTarget(skillId, suffix = '') {
    if (!UUID_RE.test(skillId))
        throw new Error('Skill 标识无效');
    const baseUrl = requireTeamServiceUrl();
    const expectedPath = `${SUBMISSION_PATH}/${skillId}${suffix}`;
    return (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, expectedPath);
}
async function fetchOwnedJson(target, fetchImpl) {
    let response;
    try {
        response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(target, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(READ_REQUEST_TIMEOUT_MS),
        }, fetchImpl);
    }
    catch (error) {
        if ((0, skillClientAuth_1.isSkillLoginRequiredError)(error))
            throw error;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            throw new Error('SkillHub 管理请求超时，请重试');
        }
        throw new Error('SkillHub 投稿服务暂时不可用');
    }
    if (!response.ok) {
        if (response.status === 401)
            throw new Error('登录状态已失效，请重新登录后查看');
        throw new Error(await parseErrorResponse(response));
    }
    if (!(response.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
        throw new Error('SkillHub 管理返回了不支持的数据格式');
    }
    return response.json();
}
async function getMySkillHubSkillDetail(skillId, fetchImpl = fetch) {
    return parseOwnedSkillDetail(await fetchOwnedJson(ownedSkillTarget(skillId), fetchImpl));
}
async function listMySkillHubVersions(input, fetchImpl = fetch) {
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    if (!Number.isInteger(page) || page < 1 || page > 1000)
        throw new Error('页码无效');
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
        throw new Error('每页数量无效');
    }
    const target = ownedSkillTarget(input.skillId, '/versions');
    target.searchParams.set('page', String(page));
    target.searchParams.set('pageSize', String(pageSize));
    return parseOwnedVersionPage(await fetchOwnedJson(target, fetchImpl));
}
const PLATFORM_WITHDRAWN_MESSAGE = '该 Skill 已由平台下架，修复后请重新上传。';
async function parseMarketActionError(response) {
    if (response.status === 401) {
        return { code: 'AUTHENTICATION_REQUIRED', message: '登录状态已失效，请重新登录后重试' };
    }
    try {
        const body = (await response.json());
        const error = body.error;
        if (error && typeof error === 'object') {
            const record = error;
            const code = typeof record.code === 'string' ? record.code : null;
            if (code === 'SKILL_PLATFORM_WITHDRAWN') {
                return { code, message: PLATFORM_WITHDRAWN_MESSAGE };
            }
            if (typeof record.message === 'string')
                return { code, message: record.message };
        }
    }
    catch {
        // Ignore non-JSON error bodies.
    }
    return { code: null, message: `SkillHub 操作失败（HTTP ${response.status}）` };
}
async function setMySkillHubMarketStatus(input, fetchImpl = fetch) {
    const actionLabel = input.action === 'suspend' ? '下架' : '上架';
    if (!OPERATION_ID_RE.test(input.operationId)) {
        return { ok: false, code: 'VALIDATION_ERROR', message: `${actionLabel}操作标识无效` };
    }
    const target = ownedSkillTarget(input.skillId, '/market-status');
    let response;
    try {
        response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(target, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'Idempotency-Key': `skillhub-market-status-${input.operationId}`,
            },
            body: JSON.stringify({ action: input.action }),
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(WRITE_REQUEST_TIMEOUT_MS),
        }, fetchImpl);
    }
    catch (error) {
        if ((0, skillClientAuth_1.isSkillLoginRequiredError)(error))
            throw error;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            return {
                ok: false,
                code: 'REQUEST_TIMEOUT',
                message: `SkillHub ${actionLabel}请求超时，请重试`,
            };
        }
        return { ok: false, code: 'SERVICE_UNAVAILABLE', message: 'SkillHub 服务暂时不可用' };
    }
    if (!response.ok) {
        const error = await parseMarketActionError(response);
        return { ok: false, ...error };
    }
    return { ok: true };
}
async function suspendMySkillHubSkill(input, fetchImpl = fetch) {
    return setMySkillHubMarketStatus({ ...input, action: 'suspend' }, fetchImpl);
}
async function activateMySkillHubSkill(input, fetchImpl = fetch) {
    return setMySkillHubMarketStatus({ ...input, action: 'activate' }, fetchImpl);
}
exports.SKILL_HUB_SUBMISSION_LIMITS = {
    maxFiles: MAX_FILE_COUNT,
    maxZipBytes: MAX_ZIP_BYTES,
    maxFileBytes: MAX_FILE_BYTES,
    maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
    maxIconBytes: MAX_ICON_BYTES,
};
//# sourceMappingURL=skillHubSubmissionManager.js.map