"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.collectWecomPages = collectWecomPages;
exports.searchWecomDocuments = searchWecomDocuments;
exports.listWecomDiskFiles = listWecomDiskFiles;
exports.readWecomDocument = readWecomDocument;
exports.updateWecomDocument = updateWecomDocument;
exports.downloadWecomDiskFile = downloadWecomDiskFile;
const crypto_1 = __importDefault(require("crypto"));
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const cliRuntime_1 = require("./cliRuntime");
async function collectWecomPages(fetchPage, limit) {
    const items = [];
    const seenTokens = new Set();
    let pageToken;
    let failure;
    let successfulPages = 0;
    while (items.length < limit) {
        const result = await fetchPage(pageToken, Math.min(limit - items.length, 100));
        if (!result.ok) {
            failure = result;
            break;
        }
        successfulPages += 1;
        items.push(...result.data);
        const nextPageToken = result.nextPageToken?.trim();
        if (!result.hasMore || !nextPageToken || seenTokens.has(nextPageToken))
            break;
        seenTokens.add(nextPageToken);
        pageToken = nextPageToken;
    }
    return { items: items.slice(0, limit), failure, successfulPages };
}
const WECOM_PACKAGE = '@wecom/cli';
function parseJsonOutput(raw) {
    const value = raw.trim();
    if (!value)
        return null;
    try {
        return JSON.parse(value);
    }
    catch {
        const match = value.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (!match)
            return null;
        try {
            return JSON.parse(match[0]);
        }
        catch {
            return null;
        }
    }
}
function errorMessage(payload, fallback) {
    return String(payload?.error?.message ?? payload?.message ?? payload?.errmsg ?? payload?.error ?? fallback).trim();
}
function providerErrorCode(payload, message) {
    const rawCode = payload?.error?.code ?? payload?.errcode ?? payload?.error_code;
    const code = String(rawCode ?? '').trim();
    return code || message.match(/(?:[?&]e=|\b)(\d{5,})\b/)?.[1];
}
function wecomFailure(message, args, payload) {
    const code = providerErrorCode(payload, message);
    const errorKind = code === '850003' ||
        /not.?logged|not\s+authenticated|unauthenticated|login required|no token|(?:token|authorization)\s+(?:expired|invalid)|未登录|未认证|请先登录|登录已失效|凭证已失效/i.test(message)
        ? 'login_required'
        : code === '851008' ||
            /(?:partial\s+)?no authorization|unauthorized|forbidden|permission denied|无权限|未授权|权限不足|授权不足/i.test(message)
            ? 'permission_denied'
            : 'request_failed';
    electron_log_1.default.warn('[wecom-cli] request failed', {
        operation: args.slice(0, 3).join(' '),
        kind: errorKind,
        ...(code ? { code } : {}),
        error: message,
    });
    const publicMessage = errorKind === 'login_required'
        ? '企业微信数据源登录已失效，请重新扫码绑定。'
        : errorKind === 'permission_denied'
            ? '企业微信应用权限不足，部分内容可能无法访问，请联系管理员补充权限后重试。'
            : '企业微信请求失败，请稍后重试。';
    return {
        ok: false,
        needsAuth: errorKind === 'login_required',
        errorKind,
        message: publicMessage,
        ...(code ? { code } : {}),
    };
}
async function executeWecom(args, options = {}) {
    const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)('wecom-cli', WECOM_PACKAGE);
    if (!runtime)
        return {
            ok: false,
            needsAuth: false,
            errorKind: 'request_failed',
            message: '企业微信 CLI 未安装',
        };
    const result = await (0, cliRuntime_1.runCli)(runtime, args, {
        timeoutMs: options.timeoutMs ?? 30_000,
        cwd: options.cwd,
    });
    const payload = parseJsonOutput(result.stdout) ?? parseJsonOutput(result.stderr);
    if (result.code !== 0 || payload?.success === false || payload?.ok === false) {
        const message = errorMessage(payload, (result.stderr || result.stdout).trim() || '企业微信请求失败');
        return wecomFailure(message, args, payload);
    }
    if (!payload) {
        const message = (result.stderr || result.stdout).trim() || '企业微信返回不是 JSON';
        return wecomFailure(message, args);
    }
    const data = payload.data ?? payload.result ?? payload;
    return {
        ok: true,
        data,
        hasMore: data?.has_more === true || data?.hasMore === true,
        nextPageToken: data?.next_cursor ?? data?.nextCursor ?? data?.cursor,
    };
}
function rows(value, keys) {
    if (Array.isArray(value))
        return value;
    for (const key of keys) {
        if (Array.isArray(value?.[key]))
            return value[key];
    }
    return [];
}
function toDocItem(row) {
    const id = String(row?.docid ?? row?.doc_id ?? row?.id ?? '').trim();
    if (!id)
        return null;
    return {
        id,
        docId: id,
        name: String(row?.doc_name ?? row?.name ?? row?.title ?? '未命名文档').trim(),
        kind: 'doc',
        url: row?.url ?? row?.doc_url,
        fileType: String(row?.doc_type || 'doc')
            .trim()
            .toLowerCase(),
        modifiedAt: row?.modify_time ?? row?.modified_at,
    };
}
function toDiskItem(row) {
    const fileId = String(row?.id ?? row?.file_id ?? '').trim();
    const docId = String(row?.docid ?? row?.doc_id ?? '').trim();
    if (!docId && !fileId)
        return null;
    const type = String(row?.type ?? row?.file_type ?? '')
        .trim()
        .toLowerCase();
    const isDocument = ['word', 'doc', 'docx'].includes(type);
    if (!isDocument && type !== 'file')
        return null;
    const id = isDocument ? docId || fileId : fileId;
    if (!id)
        return null;
    return {
        id,
        docId: isDocument ? docId || id : undefined,
        fileId: fileId || undefined,
        name: String(row?.file_name ?? row?.name ?? row?.title ?? '未命名文件').trim(),
        kind: isDocument ? 'doc' : 'disk_file',
        url: row?.doc_url ?? row?.url,
        fileType: type || undefined,
        remotePath: String(row?.path || '').trim() || undefined,
        size: Number.isFinite(Number(row?.file_size)) ? Number(row.file_size) : undefined,
        modifiedAt: row?.update_time ?? row?.modify_time ?? row?.modified_at,
    };
}
async function searchWecomDocuments(params) {
    const query = params.query.trim();
    if (!query)
        return { ok: true, data: [] };
    const args = [
        'doc',
        'search',
        '--keywords',
        query,
        '--limit',
        String(Math.min(Math.max(params.limit || 50, 1), 100)),
        '--search-scope',
        'title_content',
        '--doc-types',
        'doc',
    ];
    if (params.pageToken)
        args.push('--cursor', params.pageToken);
    const result = await executeWecom(args);
    if (!result.ok)
        return result;
    return {
        ...result,
        data: rows(result.data, ['docs', 'items', 'list'])
            .map(toDocItem)
            .filter(Boolean),
    };
}
async function listWecomDiskFiles(params = {}) {
    const query = params.query?.trim() || '';
    const args = query
        ? [
            'disk',
            'files',
            'search',
            '--keywords',
            query,
            '--limit',
            String(Math.min(Math.max(params.limit || 50, 1), 100)),
        ]
        : ['disk', 'files', 'list', '--limit', String(Math.min(Math.max(params.limit || 50, 1), 100))];
    if (params.pageToken)
        args.push('--cursor', params.pageToken);
    const result = await executeWecom(args);
    if (!result.ok)
        return result;
    return {
        ...result,
        data: rows(result.data, ['files', 'items', 'list'])
            .map(toDiskItem)
            .filter(Boolean),
    };
}
async function readWecomDocument(docId) {
    const tempDir = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'office-raccoon-wecom-read-'));
    try {
        const result = await executeWecom(['doc', 'contents', 'get', '--docid', docId, '--content-type', 'markdown'], { timeoutMs: 60_000, cwd: tempDir });
        if (!result.ok)
            return result;
        let content = String(result.data?.content ?? result.data?.markdown ?? '').trim();
        const filePath = String(result.data?.file_path ?? '').trim();
        if (!content && filePath) {
            const resolved = path_1.default.isAbsolute(filePath) ? filePath : path_1.default.join(tempDir, filePath);
            content = (await promises_1.default.readFile(resolved, 'utf8')).trim();
        }
        if (!content) {
            return {
                ok: false,
                needsAuth: false,
                errorKind: 'request_failed',
                message: '企业微信文档没有可读取的内容',
            };
        }
        return {
            ok: true,
            data: {
                title: String(result.data?.name ?? result.data?.doc_name ?? '企业微信文档'),
                content,
                url: result.data?.url ?? result.data?.doc_url,
            },
        };
    }
    finally {
        await promises_1.default.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}
async function withMarkdownFile(markdown, operation) {
    const dir = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'office-raccoon-wecom-write-'));
    const filePath = path_1.default.join(dir, `${crypto_1.default.randomUUID()}.md`);
    try {
        await promises_1.default.writeFile(filePath, markdown, 'utf8');
        return await operation(filePath);
    }
    finally {
        await promises_1.default.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
}
async function updateWecomDocument(params) {
    if (params.mode === 'append') {
        const chunks = params.markdown.match(/[\s\S]{1,9000}/g) || [''];
        let last = { ok: true, data: {} };
        for (const chunk of chunks) {
            last = await executeWecom(['doc', 'contents', 'append', '--docid', params.docId, '--content', chunk], { timeoutMs: 60_000 });
            if (!last.ok)
                return last;
        }
        return { ok: true, data: { id: params.docId, url: last.data?.url } };
    }
    return withMarkdownFile(params.markdown, async (filePath) => {
        const result = await executeWecom([
            'doc',
            'contents',
            'overwrite',
            '--docid',
            params.docId,
            '--content-type',
            'markdown',
            '--file-path',
            filePath,
        ], { timeoutMs: 60_000 });
        if (!result.ok)
            return result;
        return { ok: true, data: { id: params.docId, url: result.data?.url } };
    });
}
async function downloadWecomDiskFile(params) {
    const tempDir = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'office-raccoon-wecom-download-'));
    try {
        const args = ['disk', 'files', 'download'];
        if (params.fileId)
            args.push('--file-id', params.fileId);
        else if (params.url)
            args.push('--url', params.url);
        else
            return {
                ok: false,
                needsAuth: false,
                errorKind: 'request_failed',
                message: '企业微信微盘文件缺少 ID 或 URL',
            };
        const result = await executeWecom(args, { timeoutMs: 120_000, cwd: tempDir });
        if (!result.ok)
            return result;
        const filePath = String(result.data?.file_path ?? '').trim();
        if (filePath) {
            const resolved = path_1.default.isAbsolute(filePath) ? filePath : path_1.default.join(tempDir, filePath);
            await promises_1.default.copyFile(resolved, params.outputPath);
        }
        else if (typeof result.data?.file_content === 'string') {
            await promises_1.default.writeFile(params.outputPath, Buffer.from(result.data.file_content, 'base64'));
        }
        else {
            return {
                ok: false,
                needsAuth: false,
                errorKind: 'request_failed',
                message: '企业微信微盘下载返回缺少文件内容',
            };
        }
        return { ok: true, data: { outputPath: params.outputPath } };
    }
    finally {
        await promises_1.default.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}
//# sourceMappingURL=wecomWorkspace.js.map