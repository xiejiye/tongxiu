"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapCatalogExpert = mapCatalogExpert;
exports.mapCatalogTeam = mapCatalogTeam;
exports.listRemoteExperts = listRemoteExperts;
exports.listRemoteExpertTeams = listRemoteExpertTeams;
exports.getRemoteExpert = getRemoteExpert;
exports.getRemoteExpertTeam = getRemoteExpertTeam;
/** 官方目录只提供卡片元数据；使用/复制时再读取完整专家包。 */
const debug_1 = require("./debug");
const remote_1 = require("./packages/remote");
const transport_1 = require("./packages/transport");
const teamServiceBaseUrl_1 = require("../../../src/lib/teamServiceBaseUrl");
const skillClientAuth_1 = require("../skills/skillClientAuth");
function displayMetadata(item) {
    return {
        id: item.id,
        name: item.name,
        description: item.description || '',
        avatarUrl: item.avatarUrl ?? null,
        tags: item.tags || [],
        starterPrompt: item.starterPrompt || '',
        packageDigest: item.packageDigest,
        packageSize: item.packageSize,
        source: 'builtin',
        revision: `remote:${item.id}:${item.packageDigest ?? 'unprepared'}`,
    };
}
function mapCatalogExpert(expert) {
    // 人设和 Skill 名称属于卡片展示信息，执行正文仍在使用时从包中读取。
    return {
        ...displayMetadata(expert),
        role: expert.role || '',
        instructions: [],
        defaultSkills: expert.defaultSkills || [],
    };
}
function mapCatalogTeam(team) {
    return {
        ...displayMetadata(team),
        executionMode: team.executionMode,
        leader: team.leader ?? { id: '', name: '', role: '' },
        members: team.members ?? [],
        workflow: team.workflow ?? [],
        reviewRules: [],
    };
}
async function listCatalog(pathname) {
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl)
        throw new Error('专家服务未配置');
    const items = [];
    // 列表接口每页最多 50 条，不能只展示第一页。
    for (let page = 1; page <= 1000; page += 1) {
        const url = (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, pathname);
        url.searchParams.set('page', String(page));
        url.searchParams.set('pageSize', '50');
        const started = Date.now();
        const response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(url, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(30_000),
        });
        await (0, debug_1.traceResponse)(response, url, started);
        if (!response.ok)
            throw new Error(`专家列表请求失败（${response.status}）`);
        const body = await response.json();
        if (body.code !== 0 ||
            !Array.isArray(body.data?.items) ||
            !Number.isSafeInteger(body.data?.total) ||
            body.data.total < 0) {
            throw new Error('专家列表响应格式错误');
        }
        items.push(...body.data.items);
        if (items.length >= body.data.total)
            return items;
        if (body.data.items.length === 0)
            throw new Error('专家列表分页数据不完整');
    }
    throw new Error('专家列表超出接口分页范围');
}
async function listRemoteExperts() {
    return (await listCatalog('/client/v2/experts')).map(mapCatalogExpert);
}
async function listRemoteExpertTeams() {
    return (await listCatalog('/client/v2/expert-teams')).map(mapCatalogTeam);
}
async function getRemoteExpert(id) {
    const metadata = await (0, transport_1.getCatalogItem)(`/client/v2/experts/${encodeURIComponent(id)}`);
    return (await (0, remote_1.loadRemotePackage)('expert', mapCatalogExpert(metadata)));
}
async function getRemoteExpertTeam(id) {
    const metadata = await (0, transport_1.getCatalogItem)(`/client/v2/expert-teams/${encodeURIComponent(id)}`);
    return (await (0, remote_1.loadRemotePackage)('team', mapCatalogTeam(metadata)));
}
//# sourceMappingURL=catalog.js.map