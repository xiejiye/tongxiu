"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerConnectorExport = registerConnectorExport;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const connector_export_1 = require("../../../../shared/client/connector-export");
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const cliManager_1 = require("../../data-sources/cliManager");
const dataSourceManager_1 = require("../../data-sources/dataSourceManager");
const dingtalkWorkspace_1 = require("../../data-sources/dingtalkWorkspace");
const obsidianCliManager_1 = require("../../data-sources/obsidianCliManager");
const wecomWorkspace_1 = require("../../data-sources/wecomWorkspace");
const providers = new Set(['lark', 'wecom', 'dingtalk', 'obsidian']);
const larkExportScopes = new Set([
    'space:document:retrieve',
    'docx:document:create',
    'docx:document:write_only',
    'docs:document.media:upload',
    'wiki:node:read',
    'wiki:node:create',
    'wiki:wiki:readonly',
]);
const string = (value, max = 256) => typeof value === 'string' && value.length <= max ? value.trim() : '';
const canCreateIn = (target) => target.kind === 'folder' &&
    !(target.area === 'lark-wiki' && !target.spaceId) &&
    !(target.area === 'dingtalk-drive' && !target.spaceId);
/** The renderer only receives opaque keys for targets it actually browsed. */
function registerConnectorExport(handle) {
    const targets = new Map();
    const issue = (target, hasChildren, labelKey) => {
        if (targets.size >= 2000)
            targets.delete(targets.keys().next().value);
        const key = (0, node_crypto_1.randomUUID)();
        targets.set(key, target);
        return {
            key,
            name: target.name,
            labelKey,
            kind: target.kind,
            canCreate: canCreateIn(target),
            canAppend: target.kind === 'document' && target.appendable !== false,
            hasChildren,
        };
    };
    const get = (key, provider) => {
        const target = targets.get(string(key, 64));
        if (!target || target.provider !== provider)
            throw new Error('导出目标已失效，请重新选择');
        return target;
    };
    handle('desktop-client:list-connector-export-targets', async (payload, check) => {
        const provider = payload.provider;
        if (!providers.has(provider))
            throw new Error('不支持的导出渠道');
        const parentKey = string(payload.parentKey, 64);
        const parent = parentKey ? get(parentKey, provider) : undefined;
        if (parent && parent.kind !== 'folder')
            throw new Error('只能浏览文件夹');
        const pageToken = string(payload.pageToken, 512) || undefined;
        const page = { items: [] };
        if (provider === 'lark') {
            if (!parent) {
                page.items = [
                    issue({ provider, kind: 'folder', name: '我的空间', id: '', area: 'lark-drive' }, true, 'mySpace'),
                    issue({ provider, kind: 'folder', name: '知识库', id: '', area: 'lark-wiki' }, true, 'wiki'),
                ];
            }
            else if (parent.area === 'lark-drive') {
                const result = await (0, cliManager_1.listLarkFolders)({
                    folderToken: parent.id || undefined,
                    pageToken,
                    allowedScopes: larkExportScopes,
                });
                if (!result.ok)
                    throw new Error(result.needsAuth
                        ? `EXPORT_LARK_SCOPE_REQUIRED|${result.requiredScope}|${result.message}`
                        : result.message);
                page.items = result.items
                    .filter(item => item.token && (item.type === 'folder' || item.type === 'docx' || item.type === 'doc'))
                    .map(item => issue({
                    provider,
                    kind: item.type === 'folder' ? 'folder' : 'document',
                    name: item.name,
                    id: item.token,
                    area: 'lark-drive',
                }, item.type === 'folder'));
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
            else if (!parent.spaceId) {
                const result = await (0, cliManager_1.listLarkWikiSpaces)({ pageToken, allowedScopes: larkExportScopes });
                if (!result.ok)
                    throw new Error(result.needsAuth
                        ? `EXPORT_LARK_SCOPE_REQUIRED|${result.requiredScope}|${result.message}`
                        : result.message);
                const personalSpaceId = string(payload.personalWikiSpaceId, 128);
                const personal = !pageToken && /^[A-Za-z0-9_-]{8,128}$/.test(personalSpaceId)
                    ? [
                        issue({
                            provider,
                            kind: 'folder',
                            name: '我的文档库',
                            id: personalSpaceId,
                            area: 'lark-wiki',
                            spaceId: personalSpaceId,
                            isSpace: true,
                        }, true, 'personalWiki'),
                    ]
                    : [];
                page.items = [
                    ...personal,
                    ...result.items
                        .filter(item => item.spaceId)
                        .map(item => issue({
                        provider,
                        kind: 'folder',
                        name: item.name,
                        id: item.spaceId,
                        area: 'lark-wiki',
                        spaceId: item.spaceId,
                        isSpace: true,
                    }, true)),
                ];
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
            else {
                const result = await (0, cliManager_1.listLarkWikiNodes)({
                    spaceId: parent.spaceId,
                    parentNodeToken: parent.isSpace ? undefined : parent.id,
                    pageToken,
                    allowedScopes: larkExportScopes,
                });
                if (!result.ok)
                    throw new Error(result.needsAuth
                        ? `EXPORT_LARK_SCOPE_REQUIRED|${result.requiredScope}|${result.message}`
                        : result.message);
                page.items = result.items
                    .filter(item => item.nodeToken &&
                    (item.hasChild || item.objType === 'docx' || item.objType === 'doc'))
                    .map(item => issue({
                    provider,
                    kind: item.hasChild ? 'folder' : 'document',
                    name: item.title,
                    id: item.nodeToken,
                    area: 'lark-wiki',
                    spaceId: parent.spaceId,
                }, item.hasChild));
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
        }
        else if (provider === 'wecom') {
            if (!parent) {
                page.items = [
                    issue({ provider, kind: 'folder', name: '企业微信文档', id: '', area: 'wecom' }, true, 'wecomDocs'),
                ];
            }
            else {
                const result = await (0, wecomWorkspace_1.listWecomDiskFiles)({ pageToken, limit: 50 });
                if (!result.ok)
                    throw new Error(result.message);
                page.items = result.data
                    .filter(item => item.kind === 'doc' && item.docId && item.fileType === 'word')
                    .map(item => issue({ provider, kind: 'document', name: item.name, id: item.docId, area: 'wecom' }, false));
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
        }
        else if (provider === 'dingtalk') {
            if (!parent) {
                page.items = [
                    issue({ provider, kind: 'folder', name: '我的文档', id: '', area: 'dingtalk-doc' }, true, 'myDocs'),
                    issue({ provider, kind: 'folder', name: '钉盘', id: '', area: 'dingtalk-drive' }, true, 'dingDrive'),
                    issue({ provider, kind: 'folder', name: '知识库', id: '', area: 'dingtalk-wiki' }, true, 'wiki'),
                ];
            }
            else if (parent.area === 'dingtalk-wiki' && !parent.spaceId) {
                const result = await (0, dingtalkWorkspace_1.listDingtalkWikiSpaces)(pageToken);
                if (!result.ok)
                    throw new Error(result.message);
                page.items = result.data.map(item => issue({
                    provider,
                    kind: 'folder',
                    name: item.name,
                    id: item.id,
                    area: 'dingtalk-wiki',
                    spaceId: item.id,
                    isSpace: true,
                }, true));
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
            else {
                const result = parent.area === 'dingtalk-drive'
                    ? await (0, dingtalkWorkspace_1.listDingtalkDrive)(parent.isSpace ? undefined : parent.id || undefined, parent.spaceId, pageToken)
                    : parent.area === 'dingtalk-wiki'
                        ? await (0, dingtalkWorkspace_1.listDingtalkWikiNodes)(parent.spaceId, parent.isSpace ? undefined : parent.id, pageToken)
                        : await (0, dingtalkWorkspace_1.listDingtalkDocuments)(parent.id || undefined, undefined, pageToken);
                if (!result.ok)
                    throw new Error(result.message);
                page.items = result.data
                    .filter(item => item.id)
                    .map(item => {
                    const folder = item.hasChildren || item.isContainer;
                    return issue({
                        provider,
                        kind: folder ? 'folder' : 'document',
                        name: item.name,
                        id: item.id,
                        area: parent.area,
                        spaceId: item.spaceType ? item.id : item.containerId || parent.spaceId,
                        isSpace: Boolean(item.spaceType),
                        appendable: parent.area !== 'dingtalk-drive' || item.isNativeDocument === true,
                    }, Boolean(folder));
                });
                page.nextPageToken = result.hasMore ? result.nextPageToken : undefined;
            }
        }
        else if (!parent) {
            const vault = (await (0, dataSourceManager_1.listDataSources)()).find(source => source.type === 'obsidian_vault');
            page.items = [
                issue({
                    provider,
                    kind: 'folder',
                    name: 'Obsidian Vault',
                    id: '',
                    area: 'obsidian',
                    vaultId: vault?.id,
                }, true, 'obsidianVault'),
            ];
        }
        else {
            if (parent.vaultId === undefined)
                throw new Error('请先在设置或第三方数据页添加 Obsidian Vault。');
            const result = await (0, dataSourceManager_1.listLocalDirectoryTree)({
                sourceId: parent.vaultId,
                relativePath: parent.id,
            });
            page.items = result.entries
                .filter(entry => entry.kind === 'directory' || entry.name.toLowerCase().endsWith('.md'))
                .map(entry => issue({
                provider,
                kind: entry.kind === 'directory' ? 'folder' : 'document',
                name: entry.name,
                id: entry.relativePath,
                area: 'obsidian',
                vaultId: parent.vaultId,
            }, entry.kind === 'directory'));
        }
        check();
        return page;
    });
    handle('desktop-client:resolve-lark-export-link', async (payload, check) => {
        const url = string(payload.url, 1024);
        if (!url)
            throw new Error('请粘贴飞书文件夹或知识库链接');
        if (payload.personalWiki === true) {
            const match = url.match(/\/wiki\/(?!space\/)([A-Za-z0-9_-]+)/) || url.match(/^([A-Za-z0-9_-]{15,})$/);
            if (!match)
                throw new Error('无法识别（需 /wiki/NODE_TOKEN 格式）');
            const info = await (0, cliManager_1.getLarkWikiNodeInfo)({ token: match[1], allowedScopes: larkExportScopes });
            if (!info.ok)
                throw new Error(info.message || '采集失败');
            check();
            return {
                target: issue({
                    provider: 'lark',
                    kind: 'folder',
                    name: '我的文档库',
                    id: info.spaceId,
                    area: 'lark-wiki',
                    spaceId: info.spaceId,
                    isSpace: true,
                }, true, 'personalWiki'),
                spaceId: info.spaceId,
            };
        }
        const space = url.match(/\/wiki\/space\/([A-Za-z0-9_-]+)/);
        const node = url.match(/\/wiki\/(?!space\/)([A-Za-z0-9_-]+)/);
        const folder = url.match(/\/drive\/folder\/([A-Za-z0-9_-]+)/) || url.match(/folder\/([A-Za-z0-9_-]+)/);
        const bare = !space && !node && !folder ? url.match(/^([A-Za-z0-9_-]{15,})$/) : null;
        if (space)
            return {
                target: issue({
                    provider: 'lark',
                    kind: 'folder',
                    name: `Wiki (${space[1].slice(0, 6)}…)`,
                    id: space[1],
                    area: 'lark-wiki',
                    spaceId: space[1],
                    isSpace: true,
                }, true),
                spaceId: space[1],
            };
        if (node) {
            const info = await (0, cliManager_1.getLarkWikiNodeInfo)({ token: node[1], allowedScopes: larkExportScopes });
            if (!info.ok)
                throw new Error(info.needsAuth
                    ? `EXPORT_LARK_SCOPE_REQUIRED|${info.requiredScope}|${info.message}`
                    : info.message);
            check();
            return {
                target: issue({
                    provider: 'lark',
                    kind: info.hasChild ? 'folder' : 'document',
                    name: info.title || `Wiki (${node[1].slice(0, 6)}…)`,
                    id: node[1],
                    area: 'lark-wiki',
                    spaceId: info.spaceId,
                }, info.hasChild),
                spaceId: info.spaceId,
            };
        }
        const token = folder?.[1] || bare?.[1];
        if (token)
            return {
                target: issue({
                    provider: 'lark',
                    kind: 'folder',
                    name: `目录 (${token.slice(0, 6)}…)`,
                    id: token,
                    area: 'lark-drive',
                }, true),
            };
        throw new Error('无法识别飞书链接类型');
    });
    handle('desktop-client:authorize-lark-export', async (payload, check) => {
        const scope = string(payload.scope, 256);
        const scopes = scope.split(/[\s,]+/).filter(Boolean);
        if (!scopes.length || scopes.some(item => !larkExportScopes.has(item)))
            throw new Error('无效的飞书授权范围');
        const result = await (0, cliManager_1.extendLarkAuth)(scopes.join(' '));
        check();
        return { ready: result.state === 'ready' };
    });
    handle('desktop-client:write-connector-export', async (payload, check) => {
        const provider = payload.provider;
        if (!providers.has(provider))
            throw new Error('不支持的导出渠道');
        const target = get(payload.targetKey, provider);
        const mode = payload.mode;
        if (mode !== 'create' && mode !== 'append')
            throw new Error('无效的导出方式');
        if (mode === 'create'
            ? !canCreateIn(target)
            : target.kind !== 'document' || target.appendable === false)
            throw new Error('导出目标类型不匹配');
        const title = string(payload.title, 200).slice(0, 60);
        const markdown = typeof payload.markdown === 'string' && payload.markdown.length <= 10_000_000
            ? payload.markdown
            : '';
        if (!title || !markdown.trim())
            throw new Error('导出标题或内容为空');
        check();
        if (provider === 'lark') {
            const result = mode === 'create'
                ? await (0, cliManager_1.exportLarkDoc)({
                    title,
                    markdown,
                    ...(target.area === 'lark-wiki'
                        ? target.isSpace
                            ? { wikiSpace: target.spaceId }
                            : { wikiNode: target.id }
                        : { folderToken: target.id || undefined }),
                })
                : await (0, cliManager_1.writebackLarkDoc)({ docToken: target.id, markdown, mode: 'append' });
            return { name: mode === 'create' ? title : target.name, url: result.url };
        }
        if (provider === 'wecom') {
            const result = mode === 'create'
                ? await (0, cliManager_1.createWecomDoc)({ title, markdown })
                : await (0, wecomWorkspace_1.updateWecomDocument)({ docId: target.id, markdown, mode: 'append' });
            if ('ok' in result && !result.ok)
                throw new Error(result.message);
            return {
                name: mode === 'create' ? title : target.name,
                url: 'data' in result ? result.data.url : result.url,
            };
        }
        if (provider === 'dingtalk') {
            const result = mode === 'append'
                ? target.area === 'dingtalk-drive'
                    ? await (0, dingtalkWorkspace_1.updateDingtalkDriveDocument)({
                        fileId: target.id,
                        spaceId: target.spaceId,
                        markdown,
                        mode: 'append',
                    })
                    : await (0, dingtalkWorkspace_1.updateDingtalkDocument)({ node: target.id, markdown, mode: 'append' })
                : target.area === 'dingtalk-drive'
                    ? await (0, dingtalkWorkspace_1.uploadDingtalkDriveMarkdown)({
                        title,
                        markdown,
                        folderId: target.isSpace ? undefined : target.id || undefined,
                        spaceId: target.spaceId,
                    })
                    : await (0, dingtalkWorkspace_1.createDingtalkDocument)({
                        title,
                        markdown,
                        folderId: target.isSpace ? undefined : target.id || undefined,
                        workspaceId: target.spaceId,
                    });
            if (!result.ok)
                throw new Error(result.message);
            return { name: mode === 'create' ? title : target.name, url: result.data.url };
        }
        const source = (await (0, dataSourceManager_1.listDataSources)()).find(source => source.type === 'obsidian_vault' && source.id === target.vaultId);
        if (!source || source.type !== 'obsidian_vault')
            throw new Error('Obsidian 笔记库已断开');
        let notePath = target.id;
        if (mode === 'create') {
            const baseName = (title || (0, connector_export_1.connectorExportTitle)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language))
                .replace(/[\\/:*?"<>|]/g, ' ')
                .replace(/\p{Cc}/gu, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80) || 'export';
            const existing = await (0, dataSourceManager_1.listLocalDirectoryTree)({
                sourceId: source.id,
                relativePath: target.id,
            });
            const names = new Set(existing.entries.map(entry => entry.name.toLowerCase()));
            const available = Array.from({ length: 100 }, (_, index) => `${baseName}${index ? ` ${index + 1}` : ''}.md`).find(fileName => !names.has(fileName.toLowerCase()));
            if (!available)
                throw new Error('无法生成未占用的 Obsidian 笔记名');
            notePath = node_path_1.default.posix.join(target.id, available);
        }
        const result = await (0, obsidianCliManager_1.writeObsidianCliNote)({
            vaultRootPath: source.rootPath,
            relativePath: notePath,
            markdown,
            mode,
            allowLaunch: payload.allowLaunch === true,
            openAfter: true,
        });
        if (!result.ok) {
            if (result.needsLaunchPermission)
                throw new Error('OBSIDIAN_LAUNCH_PERMISSION_REQUIRED');
            throw new Error(result.message);
        }
        await (0, dataSourceManager_1.rescanLocalDirectorySource)(source.id).catch(() => undefined);
        return { name: mode === 'create' ? title : target.name, openFailed: !result.openOk };
    });
}
//# sourceMappingURL=registerConnectorExport.js.map