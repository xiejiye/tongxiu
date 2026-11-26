"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listBuiltinCatalogSkills = listBuiltinCatalogSkills;
const skillClientAuth_1 = require("./skillClientAuth");
const teamServiceBaseUrl_1 = require("../../../src/lib/teamServiceBaseUrl");
async function request(pathname, accept) {
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl)
        throw new Error('内置 Skill 服务未配置');
    const response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)((0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, pathname), {
        headers: { Accept: accept },
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok)
        throw new Error(`内置 Skill 请求失败（${response.status}）`);
    if (!(response.headers.get('content-type') || '').toLowerCase().includes(accept)) {
        throw new Error('内置 Skill 响应格式错误');
    }
    return response;
}
async function listBuiltinCatalogSkills() {
    const body = await (await request('/api/builtin/skills', 'application/json')).json();
    if (!Array.isArray(body.skills) ||
        body.skills.some((item) => !item ||
            typeof item.id !== 'string' ||
            typeof item.slug !== 'string' ||
            typeof item.name !== 'string'))
        throw new Error('内置 Skill 目录格式错误');
    return body.skills;
}
//# sourceMappingURL=builtinSkillClient.js.map