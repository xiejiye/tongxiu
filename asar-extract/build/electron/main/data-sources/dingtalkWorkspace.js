"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchDingtalkDocuments = searchDingtalkDocuments;
exports.listDingtalkDocuments = listDingtalkDocuments;
exports.listDingtalkWikiSpaces = listDingtalkWikiSpaces;
exports.listDingtalkWikiNodes = listDingtalkWikiNodes;
exports.listDingtalkDrive = listDingtalkDrive;
exports.readDingtalkDocument = readDingtalkDocument;
exports.downloadDingtalkDriveFile = downloadDingtalkDriveFile;
exports.exportDingtalkSheet = exportDingtalkSheet;
exports.uploadDingtalkDriveMarkdown = uploadDingtalkDriveMarkdown;
exports.createDingtalkDocument = createDingtalkDocument;
exports.updateDingtalkDocument = updateDingtalkDocument;
exports.updateDingtalkDriveDocument = updateDingtalkDriveDocument;
const crypto_1 = __importDefault(require("crypto"));
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const cliRuntime_1 = require("./cliRuntime");
const connector_export_1 = require("../../../shared/client/connector-export");
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
const DWS_PACKAGE = 'dingtalk-workspace-cli';
// DWS 1.0.39 的 search_documents 服务端限制 pageSize 为 1–30；CLI help 未暴露此上限。
const DINGTALK_DOCUMENT_SEARCH_PAGE_SIZE_MAX = 30;
// 文档服务与 search_documents 使用同一 pageSize 参数；根目录按需显示，30 足够覆盖
// 常见首层，同时避免服务端对大 pageSize 的限制。
const DINGTALK_DOCUMENT_LIST_PAGE_SIZE = 30;
// list_files 的服务端 maxResults 限制为 50（CLI help 误标为 100）。
const DINGTALK_DRIVE_LIST_PAGE_SIZE_MAX = 50;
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
    return String(payload?.message ?? payload?.error?.message ?? payload?.error ?? payload?.hint ?? fallback).trim();
}
function isAuthError(message) {
    return /not.?logged|not\s+authenticated|unauthenticated|login required|unauthorized|no token|未登录|未认证|请先登录/i.test(message);
}
async function executeDws(args, timeoutMs = 30_000) {
    const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)('dws', DWS_PACKAGE);
    if (!runtime)
        return { ok: false, needsAuth: false, message: 'DingTalk Workspace CLI 未安装' };
    const result = await (0, cliRuntime_1.runCli)(runtime, [...args, '--format', 'json'], { timeoutMs });
    const payload = parseJsonOutput(result.stdout) ?? parseJsonOutput(result.stderr);
    if (result.code !== 0 || payload?.success === false || payload?.ok === false) {
        const message = errorMessage(payload, (result.stderr || result.stdout).trim() || '钉钉请求失败');
        return { ok: false, needsAuth: isAuthError(message), message };
    }
    if (!payload) {
        const message = (result.stderr || result.stdout).trim() || '钉钉返回不是 JSON';
        return { ok: false, needsAuth: isAuthError(message), message };
    }
    const data = payload.data ?? payload.result ?? payload;
    return {
        ok: true,
        data,
        hasMore: data?.hasMore === true ||
            data?.has_more === true ||
            data?.hasNext === true ||
            data?.has_next === true,
        nextPageToken: data?.nextPageToken ??
            data?.next_page_token ??
            data?.nextCursor ??
            data?.next_cursor ??
            data?.cursor,
    };
}
function asRows(value) {
    if (Array.isArray(value))
        return value;
    for (const key of [
        'items',
        'list',
        'nodes',
        'files',
        'documents',
        'records',
        'data',
        // DWS 的钉盘和知识库服务不使用统一的 items 字段。
        'dentryList',
        'dentries',
        'entries',
        'fileList',
        'spaceList',
        'wikiSpaceList',
        'wikiSpaces',
    ]) {
        if (Array.isArray(value?.[key]))
            return value[key];
    }
    return [];
}
function isDingtalkNativeDocument(value) {
    const candidates = [
        value?.dentryType,
        value?.fileType,
        value?.type,
        value?.nodeType,
        value?.contentType,
        value?.extension,
    ];
    return candidates.some(candidate => /(^|[^a-z])(alidoc|adoc)([^a-z]|$)/i.test(String(candidate)));
}
function resolveDingtalkDocumentNode(value) {
    const candidates = [
        value?.nodeId,
        value?.node_id,
        value?.docNodeId,
        value?.doc_node_id,
        value?.docUrl,
        value?.doc_url,
        value?.document?.nodeId,
        value?.document?.node_id,
        value?.document?.docUrl,
        value?.document?.url,
    ];
    return candidates.map(candidate => String(candidate || '').trim()).find(Boolean);
}
function toItem(row, fallbackKind) {
    const id = String(row?.nodeId ??
        row?.node_id ??
        row?.id ??
        row?.dentryUuid ??
        row?.fileId ??
        row?.dentryId ??
        row?.uuid ??
        row?.workspaceId ??
        row?.workspace_id ??
        row?.spaceId ??
        row?.space_id ??
        row?.wikiSpaceId ??
        '').trim();
    if (!id)
        return null;
    const type = String(row?.type ?? row?.nodeType ?? row?.fileType ?? row?.dentryType ?? row?.entryType ?? '').toLowerCase();
    const isFolder = /folder|directory|space|wiki/.test(type) ||
        row?.hasChildren === true ||
        row?.hasChild === true ||
        row?.isFolder === true ||
        row?.is_folder === true;
    const rawName = String(row?.name ??
        row?.title ??
        row?.nodeName ??
        row?.fileName ??
        row?.dentryName ??
        row?.spaceName ??
        row?.wikiSpaceName ??
        '未命名').trim() || '未命名';
    // drive list 为 ALIDOC 附上 .adoc 技术扩展名，而钉钉文档客户端展示的是文档标题。
    const name = type === 'alidoc' || String(row?.contentType).toLowerCase() === 'alidoc'
        ? rawName.replace(/\.adoc$/i, '')
        : rawName;
    return {
        id,
        name,
        kind: fallbackKind === 'doc' && String(row?.extension || '').toLowerCase() === 'axls'
            ? 'sheet'
            : fallbackKind,
        url: typeof row?.url === 'string'
            ? row.url
            : typeof row?.webUrl === 'string'
                ? row.webUrl
                : typeof row?.docUrl === 'string'
                    ? row.docUrl
                    : typeof row?.spaceUrl === 'string'
                        ? row.spaceUrl
                        : undefined,
        containerId: String(row?.spaceId ??
            row?.space_id ??
            row?.workspaceId ??
            row?.workspace_id ??
            row?.wikiSpaceId ??
            row?.wiki_space_id ??
            '').trim() || undefined,
        parentId: String(row?.parentId ?? row?.parent_id ?? row?.folderId ?? row?.folder_id ?? '').trim() ||
            undefined,
        hasChildren: isFolder,
        isNativeDocument: fallbackKind === 'drive_file' && isDingtalkNativeDocument(row),
        modifiedAt: typeof row?.modifiedAt === 'string'
            ? row.modifiedAt
            : (row?.updatedAt ?? row?.modifyTime ?? row?.updateTime),
        size: Number.isFinite(Number(row?.size ?? row?.fileSize))
            ? Number(row?.size ?? row?.fileSize)
            : undefined,
    };
}
async function resolveDocumentLink(item, row) {
    if (String(row?.extension || '').toLowerCase() !== 'dlink') {
        return { ok: true, data: item };
    }
    const result = await executeDws(['doc', 'info', '--node', item.id]);
    if (!result.ok)
        return result;
    const target = result.data?.linkSourceInfo;
    const resolved = toItem(target, 'doc');
    if (!resolved) {
        return {
            ok: false,
            needsAuth: false,
            message: `钉钉链接「${item.name}」缺少目标文档`,
        };
    }
    return { ok: true, data: { ...resolved, name: item.name } };
}
async function toDocumentItems(rows) {
    const items = [];
    for (const row of rows) {
        const item = toItem(row, 'doc');
        if (!item)
            continue;
        const resolved = await resolveDocumentLink(item, row);
        if (!resolved.ok)
            return resolved;
        items.push(resolved.data);
    }
    return { ok: true, data: items };
}
function toDriveSpace(row, defaultSpaceType) {
    const spaceId = String(row?.spaceId ?? row?.space_id ?? row?.id ?? '').trim();
    if (!spaceId)
        return null;
    const rawSpaceType = row?.spaceType ?? row?.space_type;
    const name = String(row?.spaceName ?? row?.space_name ?? row?.name ?? '').trim();
    return {
        id: spaceId,
        name: name || (defaultSpaceType === 'mySpace' ? '我的文件' : '团队文件空间'),
        spaceType: rawSpaceType === 'mySpace' ? 'mySpace' : defaultSpaceType,
        // DWS 把“全员文件夹”作为 orgSpace 返回；钉钉客户端把它作为「团队文件」的
        // 系统根，不会再显示为一个可见目录。
        isDefaultOrgSpace: row?.isDefault === true ||
            row?.is_default === true ||
            /^(全员文件夹|团队文件|all members(?:'|’)? files?|team files?)$/i.test(name),
    };
}
function toDriveSpaceItem(space) {
    return {
        // spaceId 是展开时 `drive list --space-id` 所需的容器标识，不是文件夹 ID。
        id: space.id,
        name: space.name,
        kind: 'drive_file',
        containerId: space.id,
        hasChildren: true,
        isContainer: true,
        spaceType: space.spaceType,
    };
}
async function searchDingtalkDocuments(params) {
    const args = ['doc', 'search'];
    if (params.query?.trim())
        args.push('--query', params.query.trim());
    args.push('--page-size', String(Math.min(Math.max(params.limit ?? DINGTALK_DOCUMENT_SEARCH_PAGE_SIZE_MAX, 1), DINGTALK_DOCUMENT_SEARCH_PAGE_SIZE_MAX)));
    const result = await executeDws(args);
    if (!result.ok)
        return result;
    const items = await toDocumentItems(asRows(result.data));
    if (!items.ok)
        return items;
    return {
        ...result,
        data: items.data,
    };
}
/**
 * 读取钉钉文档根目录或某个文件夹的一层内容。
 *
 * 这条目录与钉盘（drive）不同：钉钉客户端的「我的文档」使用 doc list 返回的
 * 文档节点与文件夹节点。只在用户展开目录时传 folder，避免
 * 首次进入第三方数据源递归扫描整个组织。
 */
async function listDingtalkDocuments(parentId, workspaceId, pageToken, pageSize = DINGTALK_DOCUMENT_LIST_PAGE_SIZE) {
    const args = ['doc', 'list', '--page-size', String(pageSize)];
    if (parentId)
        args.push('--folder', parentId);
    if (workspaceId)
        args.push('--workspace', workspaceId);
    if (pageToken)
        args.push('--page-token', pageToken);
    const result = await executeDws(args);
    if (!result.ok)
        return result;
    const items = await toDocumentItems(asRows(result.data));
    if (!items.ok)
        return items;
    return {
        ...result,
        data: items.data.map(item => !item.containerId && workspaceId ? { ...item, containerId: workspaceId } : item),
    };
}
async function listDingtalkWikiSpaces(pageToken) {
    // DWS 的 myWikiSpace 是钉钉客户端「我的文档」对应的个人工作区，已由 doc list
    // 在“我的文档”树中呈现；这里只读取组织知识库，避免同一批文档重复显示在两个根节点。
    const args = ['wiki', 'space', 'list', '--type', 'orgWikiSpace', '--limit', '50'];
    if (pageToken)
        args.push('--cursor', pageToken);
    const result = await executeDws(args);
    if (!result.ok)
        return result;
    const items = new Map();
    for (const row of asRows(result.data)) {
        const item = toItem(row, 'doc');
        if (item)
            items.set(item.id, { ...item, hasChildren: true, isContainer: true });
    }
    return { ...result, data: [...items.values()] };
}
async function listDingtalkWikiNodes(spaceId, parentId, pageToken) {
    // v1.0.39 没有 `wiki node list`；知识库节点通过 doc list 的 workspace 参数读取。
    return listDingtalkDocuments(parentId, spaceId, pageToken);
}
async function listDingtalkDrive(parentId, spaceId, pageToken) {
    const listOneSpace = async (targetSpaceId, targetParentId = parentId, targetPageToken = pageToken) => {
        const args = ['drive', 'list', '--limit', String(DINGTALK_DRIVE_LIST_PAGE_SIZE_MAX)];
        if (targetParentId)
            args.push('--folder', targetParentId);
        if (targetSpaceId)
            args.push('--space-id', targetSpaceId);
        if (targetPageToken)
            args.push('--cursor', targetPageToken);
        const result = await executeDws(args);
        if (!result.ok)
            return result;
        return {
            ...result,
            data: asRows(result.data)
                .map(row => {
                const item = toItem(row, 'drive_file');
                return item && !item.containerId && targetSpaceId
                    ? { ...item, containerId: targetSpaceId }
                    : item;
            })
                .filter(Boolean),
        };
    };
    if (spaceId || parentId)
        return listOneSpace(spaceId);
    // drive list-spaces 返回可展开的钉盘空间。“全员文件夹”是钉钉「团队文件」的
    // 系统根，客户端不会将它作为一个可见文件夹；其余组织空间（如 hello、fold1）
    // 才是「团队文件」下应该展示的一级目录。
    const orgSpaces = await executeDws([
        'drive',
        'list-spaces',
        '--space-type',
        'orgSpace',
        '--limit',
        '50',
    ]);
    const spaces = new Map();
    if (orgSpaces.ok) {
        for (const row of asRows(orgSpaces.data)) {
            const item = toDriveSpace(row, 'orgSpace');
            if (item)
                spaces.set(item.id, item);
        }
    }
    if (spaces.size === 0) {
        const fallback = await listOneSpace();
        return fallback;
    }
    const orgDriveSpaces = [...spaces.values()].filter(space => space.spaceType === 'orgSpace');
    // 绝不能在根层读取并扁平化 orgSpace：那会把 `fold1/无标题文档` 错显示为
    // `团队文件/无标题文档`。根层只给出真实可见的一级目录，由用户展开后再读取子级。
    const visibleOrgSpaces = orgDriveSpaces.filter(space => !space.isDefaultOrgSpace);
    if (visibleOrgSpaces.length > 0) {
        return { ok: true, data: visibleOrgSpaces.map(toDriveSpaceItem) };
    }
    // 极少数旧组织只返回系统团队根，没有可见的子空间。保留根作为可展开的降级入口，
    // 但不要在首次打开时请求它，避免将 CLI 的空结果误写成“团队文件为空”。
    return { ok: true, data: orgDriveSpaces.map(toDriveSpaceItem) };
}
async function readDingtalkDocument(node) {
    const result = await executeDws(['doc', 'read', '--node', node, '--content-format', 'markdown'], 60_000);
    if (!result.ok)
        return result;
    const data = result.data;
    const content = String(data?.content ?? data?.markdown ?? data?.text ?? '').trim();
    if (!content)
        return { ok: false, needsAuth: false, message: '钉钉文档没有可读取的 Markdown 内容' };
    return {
        ok: true,
        data: {
            title: String(data?.title ?? data?.name ?? '钉钉文档'),
            content,
            url: data?.url ?? data?.webUrl ?? data?.docUrl,
        },
    };
}
async function downloadDingtalkDriveFile(params) {
    const args = ['drive', 'download', '--node', params.node, '--output', params.outputPath];
    if (params.spaceId)
        args.push('--space-id', params.spaceId);
    const result = await executeDws(args, 60_000);
    if (!result.ok)
        return result;
    return { ok: true, data: { outputPath: params.outputPath } };
}
async function exportDingtalkSheet(params) {
    const result = await executeDws(['sheet', 'export', '--node', params.node, '--output', params.outputPath], 300_000);
    if (!result.ok)
        return result;
    return { ok: true, data: { outputPath: params.outputPath } };
}
async function withMarkdownFile(markdown, operation) {
    const dir = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'office-raccoon-dws-'));
    const filePath = path_1.default.join(dir, `${crypto_1.default.randomUUID()}.md`);
    try {
        await promises_1.default.writeFile(filePath, markdown, 'utf8');
        return await operation(filePath);
    }
    finally {
        await promises_1.default.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
}
function toDingtalkDriveMarkdownFilename(title) {
    const base = String(title || (0, connector_export_1.connectorExportTitle)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language))
        // eslint-disable-next-line no-control-regex
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\.+$/g, '');
    return `${base || 'export'}.md`;
}
async function uploadDingtalkDriveMarkdown(params) {
    const fileName = toDingtalkDriveMarkdownFilename(params.title);
    return withMarkdownFile(params.markdown, async (filePath) => {
        const args = [
            'drive',
            'upload',
            '--file',
            filePath,
            '--file-name',
            fileName,
            '--space-id',
            params.spaceId,
        ];
        if (params.folderId)
            args.push('--folder', params.folderId);
        const result = await executeDws(args, 60_000);
        if (!result.ok)
            return result;
        const data = result.data;
        const id = String(data?.dentryUuid ?? data?.dentryId ?? data?.fileId ?? data?.id ?? data?.nodeId ?? '').trim();
        if (!id)
            return { ok: false, needsAuth: false, message: '钉盘上传返回缺少文件 ID' };
        return {
            ok: true,
            data: {
                id,
                name: String(data?.name ?? data?.fileName ?? fileName).trim() || fileName,
                url: data?.url ?? data?.webUrl ?? data?.previewUrl ?? data?.fileUrl,
            },
        };
    });
}
async function createDingtalkDocument(params) {
    return withMarkdownFile(params.markdown, async (filePath) => {
        const args = ['doc', 'create', '--name', params.title, '--content-file', filePath];
        if (params.folderId)
            args.push('--folder', params.folderId);
        if (params.workspaceId)
            args.push('--workspace', params.workspaceId);
        const result = await executeDws(args, 60_000);
        if (!result.ok)
            return result;
        const data = result.data;
        const id = String(data?.nodeId ?? data?.node_id ?? data?.id ?? '').trim();
        if (!id)
            return { ok: false, needsAuth: false, message: '钉钉创建文档返回缺少 node ID' };
        return { ok: true, data: { id, url: data?.url ?? data?.webUrl ?? data?.docUrl } };
    });
}
async function updateDingtalkDocument(params) {
    return withMarkdownFile(params.markdown, async (filePath) => {
        const result = await executeDws(['doc', 'update', '--node', params.node, '--content-file', filePath, '--mode', params.mode], 60_000);
        if (!result.ok)
            return result;
        const data = result.data;
        return {
            ok: true,
            data: {
                id: String(data?.nodeId ?? data?.node_id ?? data?.id ?? params.node),
                url: data?.url ?? data?.webUrl ?? data?.docUrl,
            },
        };
    });
}
/**
 * 钉盘中的 `.adoc` 本质仍是钉钉在线文档。先通过 drive info 确认类型并取回真实
 * nodeId/docUrl，再交给 doc update；普通附件绝不能走这条路径。
 */
async function updateDingtalkDriveDocument(params) {
    const args = ['drive', 'info', '--node', params.fileId];
    if (params.spaceId)
        args.push('--space-id', params.spaceId);
    const info = await executeDws(args);
    if (!info.ok)
        return info;
    const node = resolveDingtalkDocumentNode(info.data);
    if (!isDingtalkNativeDocument(info.data) && !node) {
        return {
            ok: false,
            needsAuth: false,
            message: '该钉盘文件不是可追加或覆盖的钉钉在线文档。',
        };
    }
    // 对 ALIDOC，DWS 支持直接使用 dentryUuid；优先使用 drive info 回传的 nodeId/docUrl。
    return updateDingtalkDocument({
        node: node || params.fileId,
        markdown: params.markdown,
        mode: params.mode,
    });
}
//# sourceMappingURL=dingtalkWorkspace.js.map