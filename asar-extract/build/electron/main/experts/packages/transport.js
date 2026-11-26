"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCatalogItem = getCatalogItem;
/** 专家包元数据和下载票据的鉴权请求；不向对象存储发送主站凭证。 */
const teamServiceBaseUrl_1 = require("../../../../src/lib/teamServiceBaseUrl");
const skillClientAuth_1 = require("../../skills/skillClientAuth");
const debug_1 = require("../debug");
async function getCatalogItem(pathname) {
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl)
        throw new Error('专家服务未配置');
    const url = (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, pathname);
    const started = Date.now();
    const response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
    });
    await (0, debug_1.traceResponse)(response, url, started);
    if (response.status === 404)
        throw Object.assign(new Error('该专家或专家团已停用或不存在，请刷新列表'), { status: 404 });
    if (!response.ok)
        // 409 的业务含义（下载冲突）由调用方按端点语义翻译，此处只保留 HTTP 状态。
        throw Object.assign(new Error(`专家配置请求失败（${response.status}）`), {
            status: response.status,
        });
    const body = await response.json();
    if (body.code !== 0 || !body.data || typeof body.data !== 'object') {
        throw new Error('专家配置响应格式错误');
    }
    return body.data;
}
//# sourceMappingURL=transport.js.map