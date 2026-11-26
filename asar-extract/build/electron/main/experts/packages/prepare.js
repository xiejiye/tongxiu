"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareExpertDefinition = prepareExpertDefinition;
exports.beginExpertSession = beginExpertSession;
exports.prepareExpertPackage = prepareExpertPackage;
const runtime_1 = require("./runtime");
const skills_1 = require("./skills");
const store_1 = require("./store");
const teamServiceBaseUrl_1 = require("../../../../src/lib/teamServiceBaseUrl");
const plan_1 = require("../dependencies/plan");
async function persistPrepared(profileType, profile) {
    await (0, skills_1.preparePackageSkills)(profile);
    if (profile.packageSnapshot || profile.source === 'user')
        return profile;
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl)
        throw new Error('专家服务未配置');
    return (await (0, store_1.storeExpertPackage)(profileType, profile, baseUrl)).profile;
}
// 真正创建/恢复 Agent 会话时仍走此入口；页面 begin 的结果不能替代本次准备。
// 两次操作之间配置、revision 或技能状态可能变化，必须重新加载并复检依赖。
async function prepareExpertDefinition(profileType, id) {
    // 先获取服务端当前启用配置并补齐旧团身份；本地旧包永远不能绕过停用和登录检查。
    const profile = await (0, plan_1.loadResolvedProfile)(profileType, id);
    await (0, plan_1.prepareProfileDependencies)(id, profile);
    return persistPrepared(profileType, profile);
}
/** 点开始只做只读预检；实际会话准备由创建请求与能力写入门禁互斥保护。 */
async function beginExpertSession(profileType, id) {
    const profile = await (0, plan_1.loadResolvedProfile)(profileType, id);
    const plan = await (0, plan_1.planForProfile)(id, profile);
    if (!plan.ready)
        return { ready: false, plan };
    return { ready: true, profile };
}
/** 最终会话参数才应用临时降级；编辑和组团保持完整定义。 */
async function prepareExpertPackage(profileType, id) {
    return (0, runtime_1.runtimeExpertProfile)(await prepareExpertDefinition(profileType, id));
}
//# sourceMappingURL=prepare.js.map