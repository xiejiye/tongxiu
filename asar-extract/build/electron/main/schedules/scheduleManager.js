"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleManager = void 0;
exports.cacheRemoteUploadedFiles = cacheRemoteUploadedFiles;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = require("fs");
const path_1 = __importDefault(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const scheduleAuth_1 = require("./scheduleAuth");
const connector_status_1 = require("../../../shared/client/connector-status");
const boxAgentManager_1 = require("../agent/boxAgentManager");
const batchIds_1 = require("../conversation/batchIds");
const dataSourceManager_1 = require("../data-sources/dataSourceManager");
const safetyReview_1 = require("../security/safetyReview");
const MAX_SCHEDULE_TASKS = 10;
const MAX_RUNS_PER_TASK = 20;
const SCHEDULE_TASK_ID_RE = /^schedule-task-[0-9a-f-]{36}$/;
const SCHEDULE_RUN_ID_RE = /^schedule-run-[0-9a-f-]{36}$/;
const DATA_SOURCE_ID_RE = /^(?:local-directory|lark-link|dingtalk-link)-[0-9a-f-]{36}$/;
const POLL_INTERVAL_MS = 60_000;
// Keep one spare execution lane so a provider that keeps streaming thought
// without finishing cannot block every other scheduled task behind it.
const MAX_CONCURRENT_SCHEDULE_RUNS = 2;
const MIN_COMPENSATION_GAP_MS = POLL_INTERVAL_MS * 2;
const MAX_COMPENSATION_SCAN_MINUTES = 24 * 60;
const DEFAULT_EXECUTION_AGENT = 'local_agent';
const SCHEDULE_TASK_AGENT_TIMEOUT_MS = 60 * 60 * 1000;
const INTERRUPTED_RUN_ERROR = '应用已重启，任务执行已中断';
let scheduleDbPromise = null;
function getDbBasePath() {
    return process.env.ELECTRON_USER_DATA_PATH || 'data';
}
function getScheduleDb() {
    if (!scheduleDbPromise) {
        scheduleDbPromise = Promise.resolve(nedb_promises_1.default.create({
            filename: path_1.default.join(getDbBasePath(), 'schedule_tasks.db'),
            autoload: true,
        })).catch(error => {
            scheduleDbPromise = null;
            throw error;
        });
    }
    return scheduleDbPromise;
}
function generateTaskId() {
    return `schedule-task-${crypto_1.default.randomUUID()}`;
}
function generateRunId() {
    return `schedule-run-${crypto_1.default.randomUUID()}`;
}
function isAbsoluteLocalPath(filePath) {
    return path_1.default.isAbsolute(filePath);
}
function sanitizeFileName(name) {
    const normalized = path_1.default.basename(String(name || '').trim());
    return normalized || 'file';
}
function getTaskAssetsDir(taskId) {
    return path_1.default.join(getDbBasePath(), 'schedule-assets', taskId);
}
function getTaskUploadedFilesDir(taskId) {
    return path_1.default.join(getTaskAssetsDir(taskId), 'uploaded-files');
}
function getPendingUploadsDir() {
    return path_1.default.join(getDbBasePath(), 'schedule-assets', '_pending-uploads');
}
const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
async function removeDirectorySafely(targetPath) {
    try {
        await fs_1.promises.rm(targetPath, { recursive: true, force: true });
    }
    catch (error) {
        electron_log_1.default.warn('[scheduleManager] removeDirectorySafely failed', { targetPath, error });
    }
}
async function sweepPendingUploads() {
    const dir = getPendingUploadsDir();
    let entries = [];
    try {
        entries = await fs_1.promises.readdir(dir);
    }
    catch {
        return;
    }
    const now = Date.now();
    await Promise.all(entries.map(async (entry) => {
        const entryPath = path_1.default.join(dir, entry);
        try {
            const stat = await fs_1.promises.stat(entryPath);
            if (now - stat.mtimeMs > PENDING_UPLOAD_TTL_MS) {
                await removeDirectorySafely(entryPath);
            }
        }
        catch {
            // ignore
        }
    }));
}
async function cacheRemoteUploadedFiles(files) {
    const dir = path_1.default.join(getPendingUploadsDir(), crypto_1.default.randomUUID());
    await ensureDirectory(dir);
    const results = [];
    for (const file of files) {
        const safeName = sanitizeFileName(file.name);
        const targetPath = await ensureUniqueTargetPath(dir, safeName);
        const buffer = Buffer.isBuffer(file.bytes)
            ? file.bytes
            : Buffer.from(file.bytes);
        await fs_1.promises.writeFile(targetPath, buffer);
        const stat = await fs_1.promises.stat(targetPath);
        results.push({ name: safeName, path: targetPath, size: stat.size });
    }
    return results;
}
async function pathExists(targetPath) {
    try {
        await fs_1.promises.access(targetPath);
        return true;
    }
    catch (_error) {
        return false;
    }
}
async function ensureDirectory(targetPath) {
    await fs_1.promises.mkdir(targetPath, { recursive: true });
}
async function ensureUniqueTargetPath(directory, fileName) {
    const parsed = path_1.default.parse(fileName);
    let candidate = path_1.default.join(directory, fileName);
    let index = 1;
    while (await pathExists(candidate)) {
        candidate = path_1.default.join(directory, `${parsed.name}-${index}${parsed.ext}`);
        index += 1;
    }
    return candidate;
}
async function copyFileWithCloneFallback(sourcePath, targetPath) {
    try {
        await fs_1.promises.copyFile(sourcePath, targetPath, fs_1.constants.COPYFILE_FICLONE);
    }
    catch (error) {
        try {
            await fs_1.promises.copyFile(sourcePath, targetPath);
        }
        catch {
            throw error;
        }
    }
}
function matchCronField(value, expr, min, max) {
    if (expr === '*')
        return true;
    const parts = expr.split(',');
    for (const part of parts) {
        if (part.includes('/')) {
            const [rangeStr, stepStr] = part.split('/');
            const step = parseInt(stepStr || '', 10);
            if (!Number.isFinite(step) || step <= 0)
                continue;
            const [rangeMin, rangeMax] = rangeStr === '*'
                ? [min, max]
                : rangeStr?.includes('-')
                    ? rangeStr.split('-').map(Number)
                    : [parseInt(rangeStr || '', 10), max];
            for (let i = rangeMin; i <= rangeMax; i += step) {
                if (i === value)
                    return true;
            }
        }
        else if (part.includes('-')) {
            const [lo, hi] = part.split('-').map(Number);
            if (value >= lo && value <= hi)
                return true;
        }
        else if (parseInt(part, 10) === value) {
            return true;
        }
    }
    return false;
}
function matchesCron(cronExpr, date) {
    const parts = cronExpr.trim().split(/\s+/);
    if (parts.length !== 5)
        return false;
    const [minute, hour, day, month, weekday] = parts;
    return (matchCronField(date.getMinutes(), minute, 0, 59) &&
        matchCronField(date.getHours(), hour, 0, 23) &&
        matchCronField(date.getDate(), day, 1, 31) &&
        matchCronField(date.getMonth() + 1, month, 1, 12) &&
        matchCronField(date.getDay(), weekday, 0, 6));
}
function parseScheduleDate(value) {
    if (!value)
        return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
}
function startOfLocalDay(date) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    return start;
}
function floorToMinute(date) {
    const floored = new Date(date);
    floored.setSeconds(0, 0);
    return floored;
}
function addMinutes(date, minutes) {
    return new Date(date.getTime() + minutes * 60_000);
}
function isSameLocalDay(a, b) {
    return (a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate());
}
function isSameLocalMinute(a, b) {
    return isSameLocalDay(a, b) && a.getHours() === b.getHours() && a.getMinutes() === b.getMinutes();
}
function validateTaskInput(data) {
    if (!data.name?.trim()) {
        throw new Error('任务名称不能为空');
    }
    if (!data.prompt?.trim()) {
        throw new Error('任务指令不能为空');
    }
    if (data.triggerType === 'cron' && !data.cronExpr?.trim()) {
        throw new Error('请填写 cron 表达式');
    }
    if (data.triggerType === 'once' && !data.fireAt) {
        throw new Error('请填写触发时间');
    }
}
async function reviewTaskContent(name, prompt) {
    // 定时任务名称与提示词构成一条可重复执行的指令。
    await (0, safetyReview_1.reviewFields)([
        { name: 'name', value: name },
        { name: 'prompt', value: prompt },
    ], 'command');
}
function normalizeWorkspaceDir(workspaceDir) {
    const normalized = typeof workspaceDir === 'string' ? workspaceDir.trim() : '';
    if (!normalized) {
        return undefined;
    }
    if (!path_1.default.isAbsolute(normalized)) {
        throw new Error('任务工作区必须是绝对路径');
    }
    return path_1.default.resolve(normalized);
}
async function assertWorkspaceDirWritable(workspaceDir) {
    if (path_1.default.parse(workspaceDir).root === workspaceDir) {
        throw new Error(`请选择具体的任务工作区，不要选择磁盘根目录：${workspaceDir}`);
    }
    let stat;
    try {
        stat = await fs_1.promises.stat(workspaceDir);
    }
    catch {
        throw new Error(`任务工作区不存在：${workspaceDir}`);
    }
    if (!stat.isDirectory()) {
        throw new Error(`任务工作区不是文件夹：${workspaceDir}`);
    }
    const probePath = path_1.default.join(workspaceDir, `.schedule-write-test-${crypto_1.default.randomUUID()}`);
    try {
        await fs_1.promises.writeFile(probePath, '', { flag: 'wx' });
    }
    catch (error) {
        const code = error?.code || 'EACCES';
        throw new Error(`任务工作区不可写（${code}）：${workspaceDir}`);
    }
    finally {
        await fs_1.promises.rm(probePath, { force: true }).catch(() => undefined);
    }
}
function normalizeRelativePath(relativePath) {
    return relativePath.split('\\').join('/').trim();
}
function isRemoteLarkBinding(binding) {
    return binding?.type === 'remote_lark_document';
}
function isRemoteDingtalkBinding(binding) {
    return binding?.type === 'remote_dingtalk_document';
}
function isRemoteWecomBinding(binding) {
    return binding?.type === 'remote_wecom_document';
}
function normalizeRemoteLarkBinding(binding) {
    const relativePath = normalizeRelativePath(String(binding?.relativePath || ''));
    const title = String(binding?.title || path_1.default.posix.basename(relativePath) || '飞书文档').trim();
    const url = typeof binding?.url === 'string' ? binding.url.trim() : undefined;
    const token = typeof binding?.token === 'string' ? binding.token.trim() : undefined;
    const kind = binding?.kind === 'doc' ||
        binding?.kind === 'docx' ||
        binding?.kind === 'sheet' ||
        binding?.kind === 'bitable' ||
        binding?.kind === 'file'
        ? binding.kind
        : undefined;
    if (!relativePath || (!url && (!token || !kind))) {
        return null;
    }
    return {
        type: 'remote_lark_document',
        provider: 'lark',
        title,
        relativePath,
        url,
        token,
        kind,
        selectedAt: typeof binding?.selectedAt === 'string' && binding.selectedAt.trim()
            ? binding.selectedAt.trim()
            : new Date().toISOString(),
    };
}
function normalizeRemoteDingtalkBinding(binding) {
    const relativePath = normalizeRelativePath(String(binding?.relativePath || ''));
    const remoteId = String(binding?.remoteId || '').trim();
    const kind = binding?.kind === 'drive_file' || binding?.kind === 'sheet' || binding?.kind === 'doc'
        ? binding.kind
        : null;
    if (!relativePath || !remoteId || !kind)
        return null;
    return {
        type: 'remote_dingtalk_document',
        provider: 'dingtalk',
        title: String(binding?.title || path_1.default.posix.basename(relativePath) || '钉钉资源').trim(),
        relativePath,
        remoteId,
        containerId: typeof binding?.containerId === 'string'
            ? binding.containerId.trim() || undefined
            : undefined,
        kind,
        selectedAt: typeof binding?.selectedAt === 'string' && binding.selectedAt.trim()
            ? binding.selectedAt.trim()
            : new Date().toISOString(),
    };
}
function normalizeRemoteWecomBinding(binding) {
    const relativePath = normalizeRelativePath(String(binding?.relativePath || ''));
    const remoteId = String(binding?.remoteId || '').trim();
    const kind = binding?.kind === 'disk_file' ? 'disk_file' : binding?.kind === 'doc' ? 'doc' : null;
    if (!relativePath || !remoteId || !kind)
        return null;
    return {
        type: 'remote_wecom_document',
        provider: 'wecom',
        title: String(binding?.title || path_1.default.posix.basename(relativePath) || '企业微信资源').trim(),
        relativePath,
        remoteId,
        url: typeof binding?.url === 'string' ? binding.url.trim() || undefined : undefined,
        kind,
        selectedAt: typeof binding?.selectedAt === 'string' && binding.selectedAt.trim()
            ? binding.selectedAt.trim()
            : new Date().toISOString(),
    };
}
function normalizeSourceBindings(bindings) {
    if (!Array.isArray(bindings) || bindings.length === 0) {
        return [];
    }
    const grouped = new Map();
    const remoteBindings = new Map();
    for (const binding of bindings) {
        if (binding?.type === 'remote_lark_document') {
            const remote = normalizeRemoteLarkBinding(binding);
            if (remote && isRemoteLarkBinding(remote)) {
                const key = [remote.url, remote.token, remote.relativePath].filter(Boolean).join('|');
                remoteBindings.set(key, remote);
            }
            continue;
        }
        if (binding?.type === 'remote_dingtalk_document') {
            const remote = normalizeRemoteDingtalkBinding(binding);
            if (remote && isRemoteDingtalkBinding(remote)) {
                remoteBindings.set([remote.remoteId, remote.relativePath].join('|'), remote);
            }
            continue;
        }
        if (binding?.type === 'remote_wecom_document') {
            const remote = normalizeRemoteWecomBinding(binding);
            if (remote && isRemoteWecomBinding(remote)) {
                remoteBindings.set([remote.remoteId, remote.relativePath].join('|'), remote);
            }
            continue;
        }
        const sourceId = String(binding?.sourceId || '').trim();
        if (!DATA_SOURCE_ID_RE.test(sourceId)) {
            continue;
        }
        const relativePaths = Array.isArray(binding?.relativePaths)
            ? binding.relativePaths.map((relativePath) => normalizeRelativePath(String(relativePath || '')))
            : [];
        const usablePaths = relativePaths.filter(Boolean);
        if (usablePaths.length === 0) {
            continue;
        }
        let bucket = grouped.get(sourceId);
        if (!bucket) {
            bucket = new Set();
            grouped.set(sourceId, bucket);
        }
        usablePaths.forEach((relativePath) => bucket?.add(relativePath));
    }
    return [
        ...Array.from(grouped.entries()).map(([sourceId, relativePaths]) => ({
            type: 'local_file',
            sourceId,
            relativePaths: Array.from(relativePaths),
        })),
        ...Array.from(remoteBindings.values()),
    ];
}
function normalizeUploadedFiles(files) {
    if (!Array.isArray(files) || files.length === 0) {
        return [];
    }
    const deduped = new Map();
    for (const file of files) {
        const rawPath = String(file?.path || '').trim();
        if (!rawPath || !isAbsoluteLocalPath(rawPath)) {
            continue;
        }
        const name = sanitizeFileName(String(file?.name || path_1.default.basename(rawPath)));
        const size = typeof file?.size === 'number' && Number.isFinite(file.size) && file.size >= 0
            ? file.size
            : undefined;
        const record = {
            name,
            path: rawPath,
            size,
        };
        deduped.set(`${name}::${rawPath}`, record);
    }
    return Array.from(deduped.values());
}
function normalizeSkillNames(value) {
    if (!Array.isArray(value) || value.length === 0) {
        return [];
    }
    return Array.from(new Set(value.map(item => String(item || '').trim()).filter(Boolean))).slice(0, 12);
}
function normalizeTaskInput(data) {
    return {
        name: data.name.trim(),
        prompt: data.prompt.trim(),
        workspaceDir: normalizeWorkspaceDir(data.workspaceDir),
        executionAgent: data.executionAgent === 'remote_agent' ? 'remote_agent' : 'local_agent',
        skillNames: normalizeSkillNames(data.skillNames),
        connectorIds: (0, connector_status_1.normalizeConnectorIds)(data.connectorIds),
        sourceBindings: normalizeSourceBindings(data.sourceBindings),
        uploadedFiles: normalizeUploadedFiles(data.uploadedFiles),
        triggerType: data.triggerType,
        cronExpr: data.triggerType === 'cron' ? data.cronExpr?.trim() : undefined,
        fireAt: data.triggerType === 'once' ? data.fireAt : undefined,
    };
}
function normalizeTaskPatch(patch) {
    const next = {};
    if (typeof patch.name === 'string') {
        next.name = patch.name.trim();
    }
    if (typeof patch.prompt === 'string') {
        next.prompt = patch.prompt.trim();
    }
    if ('workspaceDir' in patch) {
        next.workspaceDir = normalizeWorkspaceDir(patch.workspaceDir);
    }
    if ('executionAgent' in patch) {
        next.executionAgent = patch.executionAgent === 'remote_agent' ? 'remote_agent' : 'local_agent';
    }
    if ('skillNames' in patch) {
        next.skillNames = normalizeSkillNames(patch.skillNames);
    }
    if ('connectorIds' in patch) {
        next.connectorIds = (0, connector_status_1.normalizeConnectorIds)(patch.connectorIds);
    }
    if ('sourceBindings' in patch) {
        next.sourceBindings = normalizeSourceBindings(patch.sourceBindings);
    }
    if ('uploadedFiles' in patch) {
        next.uploadedFiles = normalizeUploadedFiles(patch.uploadedFiles);
    }
    if (patch.triggerType) {
        next.triggerType = patch.triggerType;
    }
    if ('cronExpr' in patch) {
        next.cronExpr = patch.cronExpr?.trim();
    }
    if ('fireAt' in patch) {
        next.fireAt = patch.fireAt;
    }
    return next;
}
function isDue(task, now) {
    if (task.status !== 'active')
        return false;
    if (task.triggerType === 'manual')
        return false;
    if (task.triggerType === 'once') {
        const fireAt = parseScheduleDate(task.fireAt);
        if (!fireAt)
            return false;
        if (task.lastTriggeredAt)
            return false;
        return fireAt <= now && isSameLocalDay(fireAt, now);
    }
    if (task.triggerType === 'cron') {
        if (!task.cronExpr || !matchesCron(task.cronExpr, now))
            return false;
        const last = parseScheduleDate(task.lastTriggeredAt);
        if (last && isSameLocalMinute(last, now))
            return false;
        return true;
    }
    return false;
}
function latestMissedRunToday(task, previousCheckAt, now, options = {}) {
    if (task.status !== 'active' || task.triggerType === 'manual')
        return null;
    const todayStart = startOfLocalDay(now);
    const baseFromTime = Math.max(previousCheckAt.getTime(), todayStart.getTime());
    let fromExclusive = new Date(baseFromTime);
    let includeFromTime = options.includeFromTime && baseFromTime === todayStart.getTime();
    const lastTriggeredAt = parseScheduleDate(task.lastTriggeredAt);
    if (lastTriggeredAt && lastTriggeredAt > fromExclusive) {
        fromExclusive = lastTriggeredAt;
        includeFromTime = false;
    }
    if (fromExclusive >= now)
        return null;
    if (task.triggerType === 'once') {
        const fireAt = parseScheduleDate(task.fireAt);
        if (fireAt &&
            !task.lastTriggeredAt &&
            (fireAt > fromExclusive ||
                (includeFromTime && fireAt.getTime() === fromExclusive.getTime())) &&
            fireAt <= now &&
            isSameLocalDay(fireAt, now)) {
            return fireAt;
        }
        return null;
    }
    if (task.triggerType !== 'cron' || !task.cronExpr)
        return null;
    const scanEnd = floorToMinute(now);
    if (scanEnd <= fromExclusive)
        return null;
    let cursor = floorToMinute(fromExclusive);
    if (cursor < fromExclusive || (!includeFromTime && cursor <= fromExclusive)) {
        cursor = addMinutes(cursor, 1);
    }
    let latest = null;
    let scanned = 0;
    while (cursor < scanEnd && scanned < MAX_COMPENSATION_SCAN_MINUTES) {
        if (matchesCron(task.cronExpr, cursor)) {
            latest = new Date(cursor);
        }
        cursor = addMinutes(cursor, 1);
        scanned += 1;
    }
    return latest;
}
function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024)
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
function buildTaskPrompt(prompt, skillNames = [], materializedDataFiles = [], materializedUploadedFiles = [], missingDataFiles = [], remoteDocumentContexts = []) {
    const sections = [
        [
            '你正在执行一个已经创建并触发的定时任务。',
            '下方“用户任务”是本次触发要直接完成的内容，不是让你创建、修改或确认一个新的定时任务。',
            '不要调用 create_scheduled_task，不要追问执行时间、频率或推送时间；请直接产出本次任务结果。',
        ].join('\n'),
    ];
    const normalizedSkillNames = normalizeSkillNames(skillNames);
    if (normalizedSkillNames.length > 0) {
        sections.push([
            '本次定时任务指定了以下 Skills，开始正式处理前必须先调用 get_skill 加载它们：',
            normalizedSkillNames.map(name => `- ${name}`).join('\n'),
            '如果某个 Skill 不存在或不可用，请在最终结果里明确说明，并继续完成本次任务中仍可完成的部分。',
        ].join('\n'));
    }
    if (materializedUploadedFiles.length > 0) {
        const uploadedList = materializedUploadedFiles
            .slice(0, 8)
            .map(file => {
            const normalizedPath = file.workspaceRelativePath.split('\\').join('/');
            return `- ${normalizedPath}（${formatBytes(file.size)}，${new Date(file.modifiedAt).toLocaleString()}）`;
        })
            .join('\n');
        sections.push(`当前工作目录里已有以下随任务附带的文件：\n${uploadedList}\n如需分析这些文件，请直接读取当前工作目录中的对应文件。`);
    }
    if (materializedDataFiles.length > 0) {
        const filesBySource = materializedDataFiles.reduce((acc, file) => {
            if (!acc[file.sourceId]) {
                acc[file.sourceId] = [];
            }
            acc[file.sourceId]?.push(file);
            return acc;
        }, {});
        const sourceList = Object.values(filesBySource)
            .map(files => {
            const sourceName = files[0]?.sourceName || '未知数据源';
            const sampleLines = files
                .slice(0, 6)
                .map(file => {
                const normalizedPath = file.workspaceRelativePath.split('\\').join('/');
                return `  - ${normalizedPath}（${formatBytes(file.size)}，${new Date(file.modifiedAt).toLocaleString()}）`;
            })
                .join('\n');
            return [
                `- 数据源「${sourceName}」已同步到当前任务工作目录`,
                `  共 ${files.length} 个文件`,
                sampleLines ? `  文件清单：\n${sampleLines}` : '',
            ]
                .filter(Boolean)
                .join('\n');
        })
            .join('\n');
        sections.push(`当前工作目录里同步了以下来自数据源的文件：\n${sourceList}\n如需分析这些文件，请直接读取当前工作目录中的对应文件。`);
    }
    if (remoteDocumentContexts.length > 0) {
        const remoteSections = remoteDocumentContexts
            .map((doc, index) => [
            `<remote_context provider="${doc.provider || 'lark'}" index="${index + 1}" title="${doc.title.replace(/"/g, '&quot;')}" kind="${doc.kind}" fetched_at="${doc.fetchedAt}">`,
            `来源：${doc.relativePath}`,
            `链接：${doc.linkUrl}`,
            '<content>',
            doc.content,
            '</content>',
            '</remote_context>',
        ].join('\n'))
            .join('\n\n');
        sections.push(`以下是本次执行实时获取的远端文档全文上下文。历史记录过滤时可以按 remote_context 块整体处理：\n${remoteSections}`);
    }
    sections.push(`用户任务：${prompt}`);
    if (missingDataFiles.length > 0) {
        const missingList = missingDataFiles
            .slice(0, 16)
            .map(item => `- ${item.relativePath}`)
            .join('\n');
        sections.push(`注意：以下数据源文件在本次触发时已不可访问，已跳过：\n${missingList}`);
    }
    return sections.join('\n\n');
}
async function persistUploadedFilesForTask(taskId, files = []) {
    const normalizedFiles = normalizeUploadedFiles(files);
    if (normalizedFiles.length === 0) {
        return [];
    }
    const targetDir = getTaskUploadedFilesDir(taskId);
    await ensureDirectory(targetDir);
    const targetPrefix = `${targetDir}${path_1.default.sep}`;
    const persisted = [];
    for (const file of normalizedFiles) {
        const currentPath = file.path;
        const sourceExists = await pathExists(currentPath);
        if (!sourceExists) {
            throw new Error(`找不到已上传文件：${file.name}`);
        }
        let targetPath = currentPath;
        if (!currentPath.startsWith(targetPrefix)) {
            targetPath = await ensureUniqueTargetPath(targetDir, sanitizeFileName(file.name));
            await copyFileWithCloneFallback(currentPath, targetPath);
        }
        const stat = await fs_1.promises.stat(targetPath);
        persisted.push({
            name: sanitizeFileName(file.name),
            path: targetPath,
            size: stat.size,
        });
    }
    return persisted;
}
async function materializeUploadedFilesToWorkspace(params) {
    const uploadedFiles = normalizeUploadedFiles(params.uploadedFiles);
    if (uploadedFiles.length === 0) {
        return [];
    }
    await ensureDirectory(params.workspaceDir);
    const materialized = [];
    for (const file of uploadedFiles) {
        if (!(await pathExists(file.path))) {
            throw new Error(`找不到任务附带文件：${file.name}`);
        }
        const targetPath = await ensureUniqueTargetPath(params.workspaceDir, sanitizeFileName(file.name));
        await copyFileWithCloneFallback(file.path, targetPath);
        const stat = await fs_1.promises.stat(targetPath);
        materialized.push({
            name: sanitizeFileName(file.name),
            workspaceRelativePath: path_1.default.basename(targetPath),
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
        });
    }
    return materialized;
}
class ScheduleManager {
    timerId = null;
    started = false;
    tickInFlight = false;
    listeners = new Set();
    runningIds = new Set();
    queuedIds = new Set();
    runQueue = [];
    activeRunPromises = new Map();
    cancellationRequestedIds = new Set();
    deletingIds = new Set();
    conversationLinkQueues = new Map();
    lastCheckedAt = null;
    startGeneration = 0;
    connectorStatusProvider;
    setConnectorStatusProvider(provider) {
        this.connectorStatusProvider = provider;
    }
    async start() {
        const generation = ++this.startGeneration;
        await getScheduleDb();
        if (generation !== this.startGeneration)
            return;
        this.started = true;
        if (this.timerId)
            return;
        await this.reconcileInterruptedRuns();
        if (generation !== this.startGeneration)
            return;
        void sweepPendingUploads();
        await this.emitSnapshot();
        if (generation !== this.startGeneration)
            return;
        await this.tick('startup', {
            forceCompensation: true,
            compensateFromStartOfToday: true,
        });
        if (generation !== this.startGeneration)
            return;
        this.timerId = setInterval(() => {
            void this.tick('poll');
        }, POLL_INTERVAL_MS);
    }
    stop() {
        ++this.startGeneration;
        this.started = false;
        if (this.timerId) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
        this.runQueue = [];
        this.queuedIds.clear();
        this.runningIds.clear();
        this.deletingIds.clear();
    }
    /** Complete this host's active executions without deleting their task or run records. */
    async stopAndWait() {
        this.stop();
        const active = [...this.activeRunPromises.entries()];
        active.forEach(([id]) => this.cancellationRequestedIds.add(id));
        await Promise.allSettled(active.map(([id]) => boxAgentManager_1.boxAgentManager.cancelOneShotPrompt(`schedule:${id}`)));
        await Promise.allSettled(active.map(([, run]) => run));
        await Promise.allSettled([...this.conversationLinkQueues.values()]);
        this.stop();
    }
    async compensateMissedToday(reason = 'manual') {
        await this.tick(reason, {
            forceCompensation: true,
            compensateFromStartOfToday: true,
        });
    }
    onChange(listener) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
    async listTasks() {
        const db = await getScheduleDb();
        // 保留旧团队任务数据，但下线后不再将它们作为个人定时任务读取或执行。
        const tasks = await db.find({ teamBinding: { $exists: false } }).sort({ createdAt: -1 });
        return tasks.map(task => this.hydrateTask(task));
    }
    async createTask(input) {
        const db = await getScheduleDb();
        const currentCount = await db.count({ teamBinding: { $exists: false } });
        if (currentCount >= MAX_SCHEDULE_TASKS) {
            throw new Error(`最多只能同时存在 ${MAX_SCHEDULE_TASKS} 个定时任务，请先删除不需要的任务。`);
        }
        const normalized = normalizeTaskInput(input);
        validateTaskInput(normalized);
        await reviewTaskContent(normalized.name, normalized.prompt);
        if (normalized.workspaceDir) {
            await assertWorkspaceDirWritable(normalized.workspaceDir);
        }
        const now = new Date().toISOString();
        const taskId = generateTaskId();
        const uploadedFiles = await persistUploadedFilesForTask(taskId, normalized.uploadedFiles);
        const task = {
            id: taskId,
            name: normalized.name,
            prompt: normalized.prompt,
            workspaceDir: normalized.workspaceDir,
            executionAgent: normalized.executionAgent,
            skillNames: normalized.skillNames || [],
            connectorIds: normalized.connectorIds || [],
            sourceBindings: normalized.sourceBindings || [],
            uploadedFiles,
            triggerType: normalized.triggerType,
            cronExpr: normalized.cronExpr,
            fireAt: normalized.fireAt,
            status: 'active',
            createdAt: now,
            updatedAt: now,
            runs: [],
        };
        await db.insert(task);
        await this.emitSnapshot();
        return this.hydrateTask(task);
    }
    async updateTask(id, patch) {
        this.assertValidTaskId(id);
        const db = await getScheduleDb();
        const existing = await db.findOne({ id, teamBinding: { $exists: false } });
        if (!existing) {
            throw new Error('未找到对应的定时任务');
        }
        const normalizedPatch = normalizeTaskPatch(patch);
        const merged = normalizeTaskInput({
            name: normalizedPatch.name ?? existing.name,
            prompt: normalizedPatch.prompt ?? existing.prompt,
            workspaceDir: 'workspaceDir' in normalizedPatch ? normalizedPatch.workspaceDir : existing.workspaceDir,
            executionAgent: normalizedPatch.executionAgent ?? existing.executionAgent ?? DEFAULT_EXECUTION_AGENT,
            skillNames: normalizedPatch.skillNames ?? existing.skillNames ?? [],
            connectorIds: normalizedPatch.connectorIds ?? existing.connectorIds ?? [],
            sourceBindings: normalizedPatch.sourceBindings ?? existing.sourceBindings ?? [],
            uploadedFiles: normalizedPatch.uploadedFiles ?? existing.uploadedFiles ?? [],
            triggerType: normalizedPatch.triggerType ?? existing.triggerType,
            cronExpr: normalizedPatch.triggerType === 'cron'
                ? normalizedPatch.cronExpr
                : (normalizedPatch.cronExpr ?? existing.cronExpr),
            fireAt: normalizedPatch.triggerType === 'once'
                ? normalizedPatch.fireAt
                : (normalizedPatch.fireAt ?? existing.fireAt),
        });
        validateTaskInput(merged);
        await reviewTaskContent(merged.name, merged.prompt);
        if ('workspaceDir' in normalizedPatch && merged.workspaceDir) {
            await assertWorkspaceDirWritable(merged.workspaceDir);
        }
        const uploadedFiles = await persistUploadedFilesForTask(id, merged.uploadedFiles);
        const updated = {
            ...merged,
            uploadedFiles,
            updatedAt: new Date().toISOString(),
        };
        const shouldClearWorkspaceDir = 'workspaceDir' in normalizedPatch && !merged.workspaceDir;
        if (shouldClearWorkspaceDir) {
            delete updated.workspaceDir;
        }
        if (merged.triggerType !== 'cron') {
            updated.cronExpr = undefined;
        }
        if (merged.triggerType !== 'once') {
            updated.fireAt = undefined;
        }
        await db.update({ id }, {
            $set: updated,
            ...(shouldClearWorkspaceDir ? { $unset: { workspaceDir: true } } : {}),
        });
        const latest = await db.findOne({ id });
        await this.emitSnapshot();
        if (!latest) {
            throw new Error('更新任务失败');
        }
        return this.hydrateTask(latest);
    }
    async deleteTask(id) {
        await this.deleteTasks([id]);
        return { success: true };
    }
    async deleteTasks(ids) {
        const uniqueIds = (0, batchIds_1.normalizeBatchIds)(ids);
        uniqueIds.forEach(id => this.assertValidTaskId(id));
        if (uniqueIds.length === 0)
            return { success: true, deleted: 0 };
        const targetIds = new Set(uniqueIds);
        uniqueIds.forEach(id => {
            this.deletingIds.add(id);
            this.queuedIds.delete(id);
        });
        this.runQueue = this.runQueue.filter(task => !targetIds.has(task.id));
        try {
            const activeRuns = uniqueIds
                .map(id => ({ id, run: this.activeRunPromises.get(id) }))
                .filter((item) => Boolean(item.run));
            activeRuns.forEach(({ id }) => this.cancellationRequestedIds.add(id));
            await Promise.all(activeRuns.map(({ id }) => boxAgentManager_1.boxAgentManager.cancelOneShotPrompt(`schedule:${id}`)));
            await Promise.all(activeRuns.map(({ run }) => run));
            const db = await getScheduleDb();
            const deleted = await db.remove({ id: { $in: uniqueIds } }, { multi: true });
            uniqueIds.forEach(id => this.runningIds.delete(id));
            await Promise.all(uniqueIds.map(id => removeDirectorySafely(getTaskAssetsDir(id))));
            await this.emitSnapshot();
            return { success: true, deleted };
        }
        finally {
            uniqueIds.forEach(id => this.deletingIds.delete(id));
        }
    }
    async toggleTask(id) {
        this.assertValidTaskId(id);
        const db = await getScheduleDb();
        const existing = await db.findOne({ id, teamBinding: { $exists: false } });
        if (!existing) {
            throw new Error('未找到对应的定时任务');
        }
        const nextStatus = existing.status === 'active' ? 'paused' : 'active';
        await db.update({ id }, {
            $set: {
                status: nextStatus,
                updatedAt: new Date().toISOString(),
            },
        });
        const latest = await db.findOne({ id });
        await this.emitSnapshot();
        if (!latest) {
            throw new Error('切换任务状态失败');
        }
        return this.hydrateTask(latest);
    }
    async triggerNow(id) {
        this.assertValidTaskId(id);
        const task = await this.getTaskById(id);
        if (!task) {
            throw new Error('未找到对应的定时任务');
        }
        const started = this.enqueueRun(task);
        await this.emitSnapshot();
        return { success: started };
    }
    /** Stop one queued or active run while retaining its task and run history. */
    async cancelTask(id) {
        this.assertValidTaskId(id);
        const task = await this.getTaskById(id);
        if (!task) {
            throw new Error('未找到对应的定时任务');
        }
        if (this.deletingIds.has(id)) {
            return { success: false, cancelled: false };
        }
        if (this.queuedIds.delete(id)) {
            this.runQueue = this.runQueue.filter(queued => queued.id !== id);
            await this.emitSnapshot();
            return { success: true, cancelled: true };
        }
        const active = this.activeRunPromises.get(id);
        if (!active)
            return { success: false, cancelled: false };
        const activeRunId = task.runs.find(run => run.status === 'running')?.id;
        this.cancellationRequestedIds.add(id);
        let cancellationError;
        try {
            await boxAgentManager_1.boxAgentManager.cancelOneShotPrompt(`schedule:${id}`);
        }
        catch (error) {
            cancellationError = error;
        }
        if (cancellationError)
            throw cancellationError;
        // The Box cancellation call is only a request; wait for executeRun's
        // terminal persistence before reporting the client operation complete.
        await active;
        const latest = await this.getTaskById(id);
        const finalRun = activeRunId
            ? latest?.runs.find(run => run.id === activeRunId)
            : latest?.runs.find(run => run.status !== 'running');
        const cancelled = finalRun?.status === 'failed' && finalRun.error === '定时任务已取消';
        return { success: cancelled, cancelled };
    }
    async linkRunConversation(taskId, runId, conversationSessionId, expectedConversationSessionId) {
        this.assertValidTaskId(taskId);
        if (!SCHEDULE_RUN_ID_RE.test(runId)) {
            throw new Error('无效的定时任务运行 ID');
        }
        const normalizedSessionId = conversationSessionId.trim();
        if (!normalizedSessionId || normalizedSessionId.length > 128) {
            throw new Error('无效的对话 ID');
        }
        const normalizedExpectedSessionId = expectedConversationSessionId?.trim() || undefined;
        const queueKey = `${taskId}:${runId}`;
        const previous = this.conversationLinkQueues.get(queueKey);
        const operation = (previous ? previous.catch(() => undefined) : Promise.resolve(undefined)).then(async () => {
            const db = await getScheduleDb();
            const task = await db.findOne({ id: taskId, teamBinding: { $exists: false } });
            if (!task) {
                throw new Error('未找到对应的定时任务');
            }
            const runs = Array.isArray(task.runs) ? task.runs : [];
            const runIndex = runs.findIndex(run => run.id === runId);
            if (runIndex < 0) {
                throw new Error('未找到对应的定时任务运行记录');
            }
            const run = runs[runIndex];
            const currentSessionId = run.conversationSessionId?.trim() || undefined;
            if (currentSessionId === normalizedSessionId) {
                return run;
            }
            if (currentSessionId && currentSessionId !== normalizedExpectedSessionId) {
                return run;
            }
            if (!currentSessionId && normalizedExpectedSessionId) {
                throw new Error('定时任务对话关联已变化，请重试');
            }
            const updatedRun = {
                ...run,
                conversationSessionId: normalizedSessionId,
            };
            const updatedRuns = [...runs];
            updatedRuns[runIndex] = updatedRun;
            await db.update({ id: taskId }, {
                $set: {
                    runs: updatedRuns,
                    updatedAt: new Date().toISOString(),
                },
            });
            await this.emitSnapshot();
            return updatedRun;
        });
        this.conversationLinkQueues.set(queueKey, operation);
        try {
            return await operation;
        }
        finally {
            if (this.conversationLinkQueues.get(queueKey) === operation) {
                this.conversationLinkQueues.delete(queueKey);
            }
        }
    }
    assertValidTaskId(id) {
        if (!SCHEDULE_TASK_ID_RE.test(id)) {
            throw new Error('无效的定时任务 ID');
        }
    }
    async getTaskById(id) {
        const db = await getScheduleDb();
        const task = await db.findOne({ id, teamBinding: { $exists: false } });
        return task ? this.hydrateTask(task) : null;
    }
    async emitSnapshot() {
        const tasks = await this.listTasks();
        this.listeners.forEach(listener => {
            try {
                listener(tasks);
            }
            catch (error) {
                electron_log_1.default.warn('schedule listener failed', error);
            }
        });
    }
    hydrateTask(task) {
        return {
            ...task,
            queued: this.queuedIds.has(task.id),
            workspaceDir: normalizeWorkspaceDir(task.workspaceDir),
            executionAgent: task.executionAgent || DEFAULT_EXECUTION_AGENT,
            skillNames: normalizeSkillNames(task.skillNames),
            connectorIds: (0, connector_status_1.normalizeConnectorIds)(task.connectorIds),
            sourceBindings: normalizeSourceBindings(task.sourceBindings),
            uploadedFiles: normalizeUploadedFiles(task.uploadedFiles),
            // Old records without a recorded workspace have no trustworthy directory provenance.
            // In particular, the task's current workspace may have been edited since the run.
            runs: Array.isArray(task.runs) ? task.runs : [],
        };
    }
    async tick(reason, options = {}) {
        if (this.tickInFlight)
            return;
        this.tickInFlight = true;
        try {
            const now = new Date();
            const previousCheckAt = this.lastCheckedAt;
            const tasks = await this.listTasks();
            const startupCompensationFrom = !previousCheckAt && options.compensateFromStartOfToday ? startOfLocalDay(now) : null;
            const compensationFrom = previousCheckAt ?? startupCompensationFrom;
            const shouldCompensate = compensationFrom &&
                (options.forceCompensation ||
                    now.getTime() - compensationFrom.getTime() >= MIN_COMPENSATION_GAP_MS);
            for (const task of tasks) {
                if (this.runningIds.has(task.id) || this.queuedIds.has(task.id)) {
                    continue;
                }
                const dueAt = isDue(task, now)
                    ? now
                    : shouldCompensate
                        ? latestMissedRunToday(task, compensationFrom, now, {
                            includeFromTime: Boolean(startupCompensationFrom),
                        })
                        : null;
                if (!dueAt) {
                    continue;
                }
                const triggerReason = dueAt === now ? 'scheduled' : 'compensated';
                const db = await getScheduleDb();
                const triggeredAt = new Date();
                await db.update({ id: task.id }, {
                    $set: {
                        lastTriggeredAt: triggeredAt.toISOString(),
                        updatedAt: triggeredAt.toISOString(),
                    },
                });
                const latest = await db.findOne({ id: task.id });
                if (latest) {
                    electron_log_1.default.info('[scheduleManager] task queued', {
                        taskId: task.id,
                        reason,
                        triggerReason,
                        dueAt: dueAt.toISOString(),
                        triggeredAt: triggeredAt.toISOString(),
                    });
                    this.enqueueRun(latest);
                    await this.emitSnapshot();
                }
            }
        }
        finally {
            this.lastCheckedAt = new Date();
            this.tickInFlight = false;
        }
    }
    enqueueRun(task) {
        if ('teamBinding' in task ||
            this.deletingIds.has(task.id) ||
            this.runningIds.has(task.id) ||
            this.queuedIds.has(task.id)) {
            return false;
        }
        this.queuedIds.add(task.id);
        this.runQueue.push(this.hydrateTask(task));
        this.drainRunQueue();
        return true;
    }
    drainRunQueue() {
        if (!this.started)
            return;
        while (this.runningIds.size < MAX_CONCURRENT_SCHEDULE_RUNS && this.runQueue.length > 0) {
            const task = this.runQueue.shift();
            if (!task)
                break;
            this.queuedIds.delete(task.id);
            if (this.runningIds.has(task.id)) {
                continue;
            }
            const activeRun = this.startQueuedRun(task);
            this.activeRunPromises.set(task.id, activeRun);
            void activeRun
                .catch(error => {
                electron_log_1.default.warn('[scheduleManager] queued run failed before execution', {
                    taskId: task.id,
                    error,
                });
            })
                .finally(() => {
                if (this.activeRunPromises.get(task.id) === activeRun) {
                    this.activeRunPromises.delete(task.id);
                }
                this.drainRunQueue();
            });
        }
    }
    async startQueuedRun(task) {
        this.runningIds.add(task.id);
        const runId = generateRunId();
        const runAt = new Date().toISOString();
        const runningRun = {
            id: runId,
            runAt,
            status: 'running',
            output: '',
            prompt: task.prompt,
            sessionId: runId,
            workspaceDir: task.workspaceDir || path_1.default.join(getDbBasePath(), 'mnt', runId),
        };
        try {
            await this.appendRun(task.id, runningRun);
            await this.emitSnapshot();
            await this.executeRun(task, runId);
        }
        catch (error) {
            this.runningIds.delete(task.id);
            await this.emitSnapshot();
            throw error;
        }
    }
    async executeRun(task, runId) {
        const workspaceDir = task.workspaceDir || path_1.default.join(getDbBasePath(), 'mnt', runId);
        const sourceBindings = task.sourceBindings || [];
        const uploadedFiles = task.uploadedFiles || [];
        try {
            if (this.cancellationRequestedIds.has(task.id)) {
                throw new Error('定时任务已取消');
            }
            if (task.workspaceDir) {
                await assertWorkspaceDirWritable(workspaceDir);
            }
            let materializedUploadedFiles = [];
            if (uploadedFiles.length > 0) {
                materializedUploadedFiles = await materializeUploadedFilesToWorkspace({
                    workspaceDir,
                    uploadedFiles,
                });
            }
            let materializedDataFiles = [];
            const remoteDocumentContexts = [];
            const missingDataFiles = [];
            const localSourceBindings = sourceBindings.filter((binding) => !isRemoteLarkBinding(binding) &&
                !isRemoteDingtalkBinding(binding) &&
                !isRemoteWecomBinding(binding));
            const remoteLarkBindings = sourceBindings.filter(isRemoteLarkBinding);
            const remoteDingtalkBindings = sourceBindings.filter(isRemoteDingtalkBinding);
            const remoteWecomBindings = sourceBindings.filter(isRemoteWecomBinding);
            for (const binding of remoteLarkBindings) {
                const remoteSelection = {
                    sourceId: 'lark-catalog',
                    relativePath: binding.relativePath,
                    remoteUrl: binding.url,
                    remoteToken: binding.token,
                    remoteKind: binding.kind,
                    remoteProvider: 'lark',
                };
                remoteDocumentContexts.push({
                    ...(await (0, dataSourceManager_1.fetchLarkRemoteDocumentContext)(remoteSelection)),
                    provider: 'lark',
                });
            }
            for (const binding of remoteDingtalkBindings) {
                const remoteSelection = {
                    sourceId: 'dingtalk-catalog',
                    relativePath: binding.relativePath,
                    remoteId: binding.remoteId,
                    remoteContainerId: binding.containerId,
                    remoteKind: binding.kind,
                    remoteProvider: 'dingtalk',
                };
                if (binding.kind === 'doc') {
                    remoteDocumentContexts.push({
                        ...(await (0, dataSourceManager_1.fetchDingtalkRemoteDocumentContext)(remoteSelection)),
                        provider: 'dingtalk',
                    });
                }
                else {
                    const source = await (0, dataSourceManager_1.ensureDingtalkCatalogSourceFromSelection)(remoteSelection);
                    const { files, missing } = await (0, dataSourceManager_1.materializeDataSourceFilesToSessionWorkspace)({
                        sessionId: runId,
                        sourceId: source.id,
                        ...(task.workspaceDir ? { workspaceDir } : {}),
                        relativePaths: source.sampleFiles.map(file => file.relativePath),
                    });
                    materializedDataFiles = materializedDataFiles.concat(files);
                    missing.forEach(relativePath => missingDataFiles.push({ sourceId: source.id, relativePath }));
                }
            }
            for (const binding of remoteWecomBindings) {
                const remoteSelection = {
                    sourceId: 'wecom-catalog',
                    relativePath: binding.relativePath,
                    remoteUrl: binding.url,
                    remoteId: binding.remoteId,
                    remoteKind: binding.kind,
                    remoteProvider: 'wecom',
                };
                if (binding.kind === 'doc') {
                    remoteDocumentContexts.push({
                        ...(await (0, dataSourceManager_1.fetchWecomRemoteDocumentContext)(remoteSelection)),
                        provider: 'wecom',
                    });
                }
                else {
                    const source = await (0, dataSourceManager_1.ensureWecomCatalogSourceFromSelection)(remoteSelection);
                    const { files, missing } = await (0, dataSourceManager_1.materializeDataSourceFilesToSessionWorkspace)({
                        sessionId: runId,
                        sourceId: source.id,
                        ...(task.workspaceDir ? { workspaceDir } : {}),
                        relativePaths: source.sampleFiles.map(file => file.relativePath),
                    });
                    materializedDataFiles = materializedDataFiles.concat(files);
                    missing.forEach(relativePath => missingDataFiles.push({ sourceId: source.id, relativePath }));
                }
            }
            if (localSourceBindings.length > 0) {
                for (const binding of localSourceBindings) {
                    const { files, missing } = await (0, dataSourceManager_1.materializeDataSourceFilesToSessionWorkspace)({
                        sessionId: runId,
                        sourceId: binding.sourceId,
                        ...(task.workspaceDir ? { workspaceDir } : {}),
                        relativePaths: binding.relativePaths,
                    });
                    materializedDataFiles = materializedDataFiles.concat(files);
                    for (const relPath of missing) {
                        missingDataFiles.push({ sourceId: binding.sourceId, relativePath: relPath });
                    }
                }
                if (materializedDataFiles.length === 0) {
                    const missingHint = missingDataFiles.length
                        ? `以下文件在数据源中已不存在：${missingDataFiles
                            .map(item => item.relativePath)
                            .join('、')}`
                        : '';
                    throw new Error(['已绑定数据源文件，但未能同步到当前任务工作目录。', missingHint]
                        .filter(Boolean)
                        .join(' '));
                }
            }
            const taskPrompt = buildTaskPrompt(task.prompt, task.skillNames, materializedDataFiles, materializedUploadedFiles, missingDataFiles, remoteDocumentContexts);
            if (this.cancellationRequestedIds.has(task.id)) {
                throw new Error('定时任务已取消');
            }
            const text = await this.runTaskAgent(task, runId, taskPrompt, workspaceDir);
            if (this.cancellationRequestedIds.has(task.id)) {
                throw new Error('定时任务已取消');
            }
            await this.updateRun(task.id, runId, {
                status: 'success',
                output: text,
            });
        }
        catch (error) {
            await this.updateRun(task.id, runId, {
                status: 'failed',
                output: '',
                error: this.cancellationRequestedIds.has(task.id)
                    ? '定时任务已取消'
                    : error instanceof Error
                        ? error.message
                        : String(error),
            });
        }
        finally {
            this.cancellationRequestedIds.delete(task.id);
            this.runningIds.delete(task.id);
            await this.emitSnapshot();
        }
    }
    async runTaskAgent(task, runId, taskPrompt, workspaceDir) {
        const executionAgent = task.executionAgent || DEFAULT_EXECUTION_AGENT;
        if (executionAgent === 'remote_agent') {
            // NOTE: 接通 remote_agent 前必须修复 useChatSession 远程分支的 upload_file_id 注册：
            // createTemporaryFilesFromDataSourceFiles 返回 UUID 字符串 id，经 Number() 变 NaN，
            // 远端后台会静默丢掉这些数据源文件。见 Codex adversarial review 2026-04-24。
            throw new Error('远程定时任务执行暂未实现');
        }
        await (0, scheduleAuth_1.ensureScheduleBoxAgentAuthFresh)();
        const connectorIds = (0, connector_status_1.normalizeConnectorIds)(task.connectorIds);
        let connectorStatuses;
        try {
            connectorStatuses = await this.connectorStatusProvider?.(connectorIds);
        }
        catch {
            electron_log_1.default.warn('[schedule] connector status refresh unavailable', { taskId: task.id });
        }
        if (this.cancellationRequestedIds.has(task.id))
            throw new Error('定时任务已取消');
        const { text } = await boxAgentManager_1.boxAgentManager.runOneShotPrompt({
            prompt: taskPrompt,
            workspaceLabel: `schedule:${task.name}`,
            cancellationKey: `schedule:${task.id}`,
            timeoutMs: SCHEDULE_TASK_AGENT_TIMEOUT_MS,
            workspaceDir,
            _meta: {
                session_id: runId,
                permission_mode: 'full_access',
                selected_connector_ids: connectorIds,
                ...(connectorStatuses !== undefined
                    ? { connector_statuses: connectorStatuses }
                    : { connector_status_unavailable: true }),
            },
        });
        return text;
    }
    async appendRun(taskId, run) {
        const db = await getScheduleDb();
        const existing = await db.findOne({ id: taskId });
        if (!existing)
            return null;
        const runs = [run, ...(existing.runs || [])].slice(0, MAX_RUNS_PER_TASK);
        await db.update({ id: taskId }, {
            $set: {
                runs,
                updatedAt: new Date().toISOString(),
            },
        });
        return db.findOne({ id: taskId });
    }
    async updateRun(taskId, runId, patch) {
        const db = await getScheduleDb();
        const existing = await db.findOne({ id: taskId });
        if (!existing)
            return null;
        const runs = (existing.runs || []).map(run => (run.id === runId ? { ...run, ...patch } : run));
        await db.update({ id: taskId }, {
            $set: {
                runs,
                updatedAt: new Date().toISOString(),
            },
        });
        return db.findOne({ id: taskId });
    }
    async reconcileInterruptedRuns() {
        const db = await getScheduleDb();
        const tasks = await db.find({ teamBinding: { $exists: false } });
        let reconciled = 0;
        for (const task of tasks) {
            if (this.activeRunPromises.has(task.id))
                continue;
            let changed = false;
            const runs = (task.runs || []).map(run => {
                if (run.status !== 'running')
                    return run;
                changed = true;
                reconciled += 1;
                return {
                    ...run,
                    status: 'failed',
                    output: '',
                    error: INTERRUPTED_RUN_ERROR,
                };
            });
            if (!changed)
                continue;
            await db.update({ id: task.id }, {
                $set: {
                    runs,
                    updatedAt: new Date().toISOString(),
                },
            });
        }
        if (reconciled > 0) {
            electron_log_1.default.warn('[scheduleManager] reconciled interrupted runs after startup', { reconciled });
        }
    }
}
exports.scheduleManager = new ScheduleManager();
//# sourceMappingURL=scheduleManager.js.map