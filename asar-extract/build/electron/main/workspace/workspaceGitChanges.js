"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapWithConcurrency = mapWithConcurrency;
exports.resolveWorkspaceGitCommand = resolveWorkspaceGitCommand;
exports.listWorkspaceGitChanges = listWorkspaceGitChanges;
exports.getWorkspaceGitFileDiff = getWorkspaceGitFileDiff;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const MAX_GIT_OUTPUT_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_DIFF_BYTES = 1024 * 1024;
const MAX_CONCURRENT_FILE_READS = 8;
const GIT_TIMEOUT_MS = 10_000;
function toBuffer(value) {
    if (Buffer.isBuffer(value))
        return value;
    return Buffer.from(value || '');
}
function runGit(args, options) {
    return new Promise((resolve, reject) => {
        (0, node_child_process_1.execFile)(options.gitCommand, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args], {
            cwd: options.cwd,
            encoding: 'buffer',
            env: {
                ...process.env,
                GIT_OPTIONAL_LOCKS: '0',
                GIT_TERMINAL_PROMPT: '0',
                LC_ALL: 'C',
            },
            maxBuffer: options.maxBuffer ?? MAX_GIT_OUTPUT_BYTES,
            timeout: GIT_TIMEOUT_MS,
            windowsHide: true,
        }, (error, stdout, stderr) => {
            if (error) {
                const next = error;
                next.stdout = toBuffer(stdout);
                next.stderr = toBuffer(stderr);
                reject(next);
                return;
            }
            resolve({ stdout: toBuffer(stdout), stderr: toBuffer(stderr) });
        });
    });
}
async function tryGit(args, options) {
    try {
        return await runGit(args, options);
    }
    catch {
        return undefined;
    }
}
function normalizeRelativePath(value) {
    const normalized = value.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normalized || node_path_1.default.posix.isAbsolute(normalized) || normalized.split('/').includes('..')) {
        throw new Error('Invalid git change path');
    }
    return normalized;
}
function normalizeGitOutputPath(value, prefix) {
    const normalized = normalizeRelativePath(value);
    const normalizedPrefix = prefix.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (!normalizedPrefix)
        return normalized;
    if (normalized === normalizedPrefix)
        return node_path_1.default.posix.basename(normalized);
    if (normalized.startsWith(`${normalizedPrefix}/`)) {
        return normalizeRelativePath(normalized.slice(normalizedPrefix.length + 1));
    }
    return normalized;
}
function isPathInsideOrEqual(parent, child) {
    const relative = node_path_1.default.relative(parent, child);
    return (relative === '' || (!!relative && !relative.startsWith('..') && !node_path_1.default.isAbsolute(relative)));
}
function splitNul(value) {
    return value.toString('utf8').split('\0').filter(Boolean);
}
function parseNameStatus(value, prefix) {
    const parts = splitNul(value);
    const result = new Map();
    for (let index = 0; index < parts.length; index += 2) {
        const code = parts[index];
        const file = parts[index + 1];
        if (!code || !file)
            continue;
        result.set(normalizeGitOutputPath(file, prefix), code.startsWith('A') ? 'added' : code.startsWith('D') ? 'deleted' : 'modified');
    }
    return result;
}
function parseNumstat(value, prefix) {
    const result = new Map();
    splitNul(value).forEach(entry => {
        const first = entry.indexOf('\t');
        const second = entry.indexOf('\t', first + 1);
        if (first < 0 || second < 0)
            return;
        const additionsText = entry.slice(0, first);
        const deletionsText = entry.slice(first + 1, second);
        const file = entry.slice(second + 1);
        if (!file)
            return;
        const binary = additionsText === '-' || deletionsText === '-';
        const additions = binary ? 0 : Number.parseInt(additionsText || '0', 10);
        const deletions = binary ? 0 : Number.parseInt(deletionsText || '0', 10);
        result.set(normalizeGitOutputPath(file, prefix), {
            additions: Number.isFinite(additions) ? additions : 0,
            deletions: Number.isFinite(deletions) ? deletions : 0,
            binary,
        });
    });
    return result;
}
function parseUntracked(value, prefix) {
    return splitNul(value).flatMap(entry => {
        if (!entry.startsWith('?? '))
            return [];
        return [normalizeGitOutputPath(entry.slice(3), prefix)];
    });
}
function countLines(value) {
    if (value.length === 0)
        return 0;
    let lines = 1;
    for (const byte of value) {
        if (byte === 10)
            lines += 1;
    }
    return value[value.length - 1] === 10 ? lines - 1 : lines;
}
function bufferLooksBinary(value) {
    return value.subarray(0, Math.min(value.length, 8_000)).includes(0);
}
async function mapWithConcurrency(items, concurrency, mapper) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const workerCount = Math.min(items.length, Math.max(1, Math.floor(concurrency)));
    await Promise.all(Array.from({ length: workerCount }, async () => {
        while (nextIndex < items.length) {
            const index = nextIndex;
            nextIndex += 1;
            results[index] = await mapper(items[index], index);
        }
    }));
    return results;
}
async function currentFileInfo(rootDir, relativePath) {
    const targetPath = node_path_1.default.resolve(rootDir, ...relativePath.split('/'));
    if (!isPathInsideOrEqual(rootDir, targetPath))
        throw new Error('Git change path is outside root');
    try {
        const expectedPath = node_path_1.default.resolve(await promises_1.default.realpath(rootDir), ...relativePath.split('/'));
        const assertUnlinkedPath = async () => {
            if ((await promises_1.default.realpath(targetPath)) !== expectedPath)
                throw new Error('Git change path is linked outside root');
        };
        await assertUnlinkedPath();
        const stats = await promises_1.default.lstat(targetPath);
        if (!stats.isFile())
            return { size: stats.size, binary: true };
        if (stats.size > MAX_TEXT_DIFF_BYTES)
            return { size: stats.size, tooLarge: true };
        const handle = await promises_1.default.open(targetPath, node_fs_1.default.constants.O_RDONLY | (node_fs_1.default.constants.O_NOFOLLOW ?? 0));
        try {
            const opened = await handle.stat();
            if (!opened.isFile() ||
                opened.nlink !== 1 ||
                opened.dev !== stats.dev ||
                opened.ino !== stats.ino ||
                opened.size !== stats.size)
                throw new Error('Git change path changed');
            const value = await handle.readFile();
            const after = await handle.stat();
            const current = await promises_1.default.lstat(targetPath);
            await assertUnlinkedPath();
            if (after.size !== stats.size ||
                after.mtimeMs !== stats.mtimeMs ||
                current.dev !== stats.dev ||
                current.ino !== stats.ino ||
                !current.isFile())
                throw new Error('Git change path changed');
            return { size: stats.size, binary: bufferLooksBinary(value), value };
        }
        finally {
            await handle.close();
        }
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        throw error;
    }
}
async function gitContext(options) {
    let inside;
    try {
        inside = await runGit(['rev-parse', '--is-inside-work-tree'], options);
    }
    catch (error) {
        if (isGitUnavailable(error))
            throw error;
        const stderr = toBuffer(error.stderr).toString('utf8');
        if (stderr.includes('not a git repository'))
            return undefined;
        throw error;
    }
    if (inside?.stdout.toString('utf8').trim() !== 'true')
        return undefined;
    const [head, prefix] = await Promise.all([
        tryGit(['rev-parse', '--verify', 'HEAD'], options),
        runGit(['rev-parse', '--show-prefix'], options),
    ]);
    return {
        hasHead: !!head,
        prefix: prefix.stdout.toString('utf8').trim().replace(/\\/g, '/'),
    };
}
function isGitUnavailable(error) {
    return error?.code === 'ENOENT';
}
function resolveWorkspaceGitCommand(params) {
    if ((params.platform ?? process.platform) !== 'win32')
        return 'git';
    const runtimeDir = params.runtimeDir?.trim();
    if (runtimeDir) {
        const candidates = [
            node_path_1.default.join(runtimeDir, 'runtime', 'PortableGit', 'cmd', 'git.exe'),
            node_path_1.default.join(runtimeDir, 'runtime', 'PortableGit', 'bin', 'git.exe'),
        ];
        const bundled = candidates.find(candidate => node_fs_1.default.existsSync(candidate));
        if (bundled)
            return bundled;
    }
    return 'git.exe';
}
async function listWorkspaceGitChanges(params) {
    const rootDir = node_path_1.default.resolve(params.rootDir);
    const options = { cwd: rootDir, gitCommand: params.gitCommand || 'git' };
    try {
        const context = await gitContext(options);
        if (!context) {
            return { available: false, reason: 'not_git_repository', files: [] };
        }
        const [nameStatus, numstat, status] = context.hasHead
            ? await Promise.all([
                runGit(['diff', '--no-ext-diff', '--no-renames', '--name-status', '-z', 'HEAD', '--', '.'], options),
                runGit(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', 'HEAD', '--', '.'], options),
                runGit(['status', '--porcelain=v1', '--untracked-files=all', '--no-renames', '-z', '--', '.'], options),
            ])
            : [
                { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) },
                { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) },
                await runGit(['status', '--porcelain=v1', '--untracked-files=all', '--no-renames', '-z', '--', '.'], options),
            ];
        const changes = context.hasHead
            ? parseNameStatus(nameStatus.stdout, context.prefix)
            : new Map();
        const stats = context.hasHead ? parseNumstat(numstat.stdout, context.prefix) : new Map();
        const untracked = parseUntracked(status.stdout, context.prefix);
        untracked.forEach(file => {
            if (!changes.has(file))
                changes.set(file, 'added');
        });
        if (!context.hasHead) {
            splitNul(status.stdout).forEach(entry => {
                const file = entry.slice(3);
                if (file)
                    changes.set(normalizeGitOutputPath(file, context.prefix), 'added');
            });
        }
        const files = await mapWithConcurrency([...changes.entries()].sort(([a], [b]) => a.localeCompare(b)), MAX_CONCURRENT_FILE_READS, async ([relativePath, changeType]) => {
            const stat = stats.get(relativePath);
            const current = changeType === 'deleted' ? undefined : await currentFileInfo(rootDir, relativePath);
            const diffMode = stat?.binary || current?.binary ? 'binary' : current?.tooLarge ? 'too_large' : 'text';
            return {
                relativePath,
                changeType,
                diffMode,
                additions: stat?.additions ?? (current?.value ? countLines(current.value) : 0),
                deletions: stat?.deletions ?? 0,
                sizeAfter: current?.size,
            };
        });
        return { available: true, files };
    }
    catch (error) {
        return {
            available: false,
            reason: isGitUnavailable(error) ? 'git_unavailable' : 'failed',
            message: error instanceof Error ? error.message : String(error),
            files: [],
        };
    }
}
async function getWorkspaceGitFileDiff(params) {
    const rootDir = node_path_1.default.resolve(params.rootDir);
    const relativePath = normalizeRelativePath(params.relativePath);
    const gitCommand = params.gitCommand || 'git';
    const options = { cwd: rootDir, gitCommand };
    const context = await gitContext(options);
    if (!context)
        throw new Error('当前工作区不是 Git 仓库');
    const pathspec = `./${relativePath}`;
    const [nameStatus, numstat, status] = context.hasHead
        ? await Promise.all([
            runGit(['diff', '--no-ext-diff', '--no-renames', '--name-status', '-z', 'HEAD', '--', pathspec], options),
            runGit(['diff', '--no-ext-diff', '--no-renames', '--numstat', '-z', 'HEAD', '--', pathspec], options),
            runGit([
                'status',
                '--porcelain=v1',
                '--untracked-files=all',
                '--no-renames',
                '-z',
                '--',
                pathspec,
            ], options),
        ])
        : [
            { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) },
            { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) },
            await runGit([
                'status',
                '--porcelain=v1',
                '--untracked-files=all',
                '--no-renames',
                '-z',
                '--',
                pathspec,
            ], options),
        ];
    const trackedChange = context.hasHead
        ? parseNameStatus(nameStatus.stdout, context.prefix).get(relativePath)
        : undefined;
    const isUntracked = parseUntracked(status.stdout, context.prefix).includes(relativePath);
    const hasNoHeadChange = !context.hasHead &&
        splitNul(status.stdout).some(entry => {
            const file = entry.slice(3);
            return file && normalizeGitOutputPath(file, context.prefix) === relativePath;
        });
    const changeType = trackedChange || (isUntracked || hasNoHeadChange ? 'added' : undefined);
    if (!changeType)
        throw new Error('未找到对应的 Git 变更');
    const stat = context.hasHead
        ? parseNumstat(numstat.stdout, context.prefix).get(relativePath)
        : undefined;
    const current = changeType === 'deleted' ? undefined : await currentFileInfo(rootDir, relativePath);
    const diffMode = stat?.binary || current?.binary ? 'binary' : current?.tooLarge ? 'too_large' : 'text';
    if (diffMode !== 'text') {
        return {
            kind: 'binary',
            relativePath,
            message: diffMode === 'too_large' ? '文件过大，暂不展示全文差异。' : '该文件类型暂不展示文本差异。',
            sizeAfter: current?.size,
        };
    }
    const headPath = `HEAD:${context.prefix}${relativePath}`;
    const beforeSizeResult = context.hasHead && changeType !== 'added'
        ? await runGit(['cat-file', '-s', headPath], options)
        : undefined;
    const beforeSize = beforeSizeResult
        ? Number.parseInt(beforeSizeResult.stdout.toString('utf8').trim(), 10)
        : 0;
    if (beforeSize > MAX_TEXT_DIFF_BYTES) {
        return {
            kind: 'binary',
            relativePath,
            message: '文件过大，暂不展示全文差异。',
            sizeBefore: beforeSize,
            sizeAfter: current?.size,
        };
    }
    const before = beforeSizeResult
        ? await runGit(['show', headPath], {
            ...options,
            maxBuffer: MAX_TEXT_DIFF_BYTES + 1,
        })
        : undefined;
    if (before && bufferLooksBinary(before.stdout)) {
        return {
            kind: 'binary',
            relativePath,
            message: '该文件类型暂不展示文本差异。',
            sizeBefore: beforeSize,
            sizeAfter: current?.size,
        };
    }
    if (current?.tooLarge || current?.binary || (!current?.value && changeType !== 'deleted')) {
        return {
            kind: 'binary',
            relativePath,
            message: current?.tooLarge ? '文件过大，暂不展示全文差异。' : '该文件类型暂不展示文本差异。',
            sizeBefore: beforeSize || undefined,
            sizeAfter: current?.size,
        };
    }
    return {
        kind: 'text',
        relativePath,
        beforeText: before?.stdout.toString('utf8') ?? '',
        afterText: current?.value?.toString('utf8') ?? '',
    };
}
//# sourceMappingURL=workspaceGitChanges.js.map