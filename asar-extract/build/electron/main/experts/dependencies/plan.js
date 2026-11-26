"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.collectMarketSkillDependencies = collectMarketSkillDependencies;
exports.collectTeamDependencies = collectTeamDependencies;
exports.loadResolvedProfile = loadResolvedProfile;
exports.planForProfile = planForProfile;
exports.getDependencyPlan = getDependencyPlan;
exports.getCapabilityDependencyPlan = getCapabilityDependencyPlan;
exports.prepareProfileDependencies = prepareProfileDependencies;
exports.prepareDependencies = prepareDependencies;
exports.installDependencies = installDependencies;
exports.installCapabilityDependencies = installCapabilityDependencies;
const manager_1 = require("../manager");
const profiles_1 = require("../profiles");
const bindings_1 = require("./bindings");
const skillHubManager_1 = require("../../skills/skillHubManager");
const skillManager_1 = require("../../skills/skillManager");
const bindings_2 = require("../packages/bindings");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const defaultServices = {
    listLocalExperts: profiles_1.listUserExperts,
    getExpert: manager_1.getExpert,
    getExpertTeam: manager_1.getExpertTeam,
    listExperts: manager_1.listExperts,
    listExpertTeams: manager_1.listExpertTeams,
    listSkills: skillManager_1.listSkills,
    getSkillHubSkillDetail: skillHubManager_1.getSkillHubSkillDetail,
    ensureSkillHubSkillInstalled: skillHubManager_1.ensureSkillHubSkillInstalled,
    uninstallSkill: skillManager_1.uninstallSkill,
};
function mergeDependencies(groups) {
    const merged = new Map();
    for (const dependency of groups.flat()) {
        const previous = merged.get(dependency.skillId);
        merged.set(dependency.skillId, {
            ...dependency,
            required: Boolean(previous?.required || dependency.required),
        });
    }
    return Array.from(merged.values());
}
/** 市场安装身份以 skillBindings 为准；旧配置里的 dependencies 仍合并进去以免漏检。 */
function collectMarketSkillDependencies(items, snapshot) {
    return mergeDependencies([
        items.flatMap(item => (item?.skillBindings || []).flatMap((binding) => {
            const skillId = binding.skillId?.trim();
            if (binding.source !== 'MARKET' ||
                !skillId ||
                (0, bindings_2.isPackageSkillBinding)(binding, item?.packageSnapshot ?? snapshot))
                return [];
            return [{ kind: 'skillhub', required: true, skillId }];
        })),
    ]);
}
/** 专家团只汇总明确绑定的专家，不根据 Skill 名称猜测市场 ID。 */
function collectTeamDependencies(team, experts) {
    const members = [team.leader, ...team.members];
    const expertIds = new Set(members.map(member => member.sourceExpertId).filter((id) => Boolean(id)));
    const memberExperts = experts.filter(expert => expertIds.has(expert.id));
    return mergeDependencies([
        team.dependencies || [],
        ...memberExperts.map(expert => expert.dependencies || []),
        collectMarketSkillDependencies(members, team.packageSnapshot),
    ]);
}
async function resolveExpert(id, services) {
    const expert = services.getExpert
        ? await services.getExpert(id)
        : (await services.listExperts()).find(item => item.id === id);
    if (!expert)
        throw new Error(`专家 "${id}" 不存在`);
    return expert;
}
async function loadResolvedProfile(profileType, id, services = defaultServices) {
    if (profileType === 'expert')
        return resolveExpert(id, services);
    const team = services.getExpertTeam
        ? await services.getExpertTeam(id)
        : (await services.listExpertTeams()).find(item => item.id === id);
    if (!team)
        throw new Error(`专家团 "${id}" 不存在`);
    if (team.source !== 'user')
        return team;
    // 自建团保存成员快照；只从本地来源补旧绑定，不因官方目录升级重新读取远端正文。
    const localExperts = services.listLocalExperts
        ? await services.listLocalExperts()
        : await services.listExperts();
    return (0, bindings_1.resolveUserTeamSkillBindings)(team, async (expertId) => localExperts.find(expert => expert.id === expertId && expert.source === 'user'));
}
function dependenciesOf(profile) {
    if (!('leader' in profile)) {
        return mergeDependencies([
            profile.dependencies || [],
            collectMarketSkillDependencies([profile]),
        ]);
    }
    return mergeDependencies([
        profile.dependencies || [],
        collectMarketSkillDependencies([profile.leader, ...profile.members], profile.packageSnapshot),
    ]);
}
async function dependenciesFromProfile(profile, services) {
    if (!('leader' in profile) || profile.source === 'builtin')
        return dependenciesOf(profile);
    const experts = services.listLocalExperts
        ? await services.listLocalExperts()
        : await services.listExperts();
    return collectTeamDependencies(profile, experts);
}
async function planForProfile(profileId, profile, services = defaultServices) {
    const dependencies = await dependenciesFromProfile(profile, services);
    return resolveDependencyPlan(profileId, dependencies, dependencies.length
        ? await services.listSkills({ source: 'user', includeDisabled: true, includeInternal: true })
        : [], services);
}
function unavailableDependency(dependency, message) {
    return {
        dependency,
        displayName: '未知 Skill',
        state: 'unavailable',
        message,
    };
}
function resolveWithMarketDetail(dependency, detail, installedSkills) {
    const resolved = {
        dependency,
        slug: detail.slug,
        displayName: detail.name,
        publisherDisplayName: detail.publisherDisplayName,
    };
    const conflict = installedSkills.find(skill => skill.source === 'user' && skill.name === detail.slug);
    if (conflict) {
        return {
            ...resolved,
            state: 'conflict',
            installedName: conflict.name,
            message: `已存在同名但来源不同的 Skill：${detail.slug}，将替换为专家需要的版本`,
        };
    }
    return { ...resolved, state: 'missing' };
}
async function resolveDependency(dependency, installedSkills, services) {
    if (!UUID_RE.test(dependency.skillId)) {
        return unavailableDependency(dependency, '依赖尚未配置有效的 Skill 市场身份');
    }
    const expectedRef = `hub:${dependency.skillId}`;
    const exact = installedSkills.find(skill => skill.source === 'user' && skill.ref === expectedRef);
    if (exact) {
        return {
            dependency,
            slug: exact.name,
            displayName: exact.displayName || exact.name,
            publisherDisplayName: exact.author,
            state: exact.enabled === false ? 'disabled' : 'ready',
            installedName: exact.name,
        };
    }
    try {
        const detail = await services.getSkillHubSkillDetail(dependency.skillId);
        return resolveWithMarketDetail(dependency, detail, installedSkills);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return unavailableDependency(dependency, `无法获取 Skill 市场信息：${message}`);
    }
}
async function resolveDependencyPlan(sourceId, profileDependencies, installedSkills, services) {
    const dependencies = await Promise.all(profileDependencies
        .filter(dependency => dependency.required)
        .map(dependency => resolveDependency(dependency, installedSkills, services)));
    return {
        // 沿用专家计划的返回字段名；通用调用时 profileId 保存的是调用方传入的 sourceId。
        profileId: sourceId,
        // 市场依赖只由已启用且市场身份匹配的用户安装满足。
        ready: dependencies.every(item => item.state === 'ready'),
        dependencies,
    };
}
// 生成安装计划
async function getDependencyPlan(profileType, profileId, services = defaultServices) {
    const profile = await loadResolvedProfile(profileType, profileId, services);
    return planForProfile(profileId, profile, services);
}
/**
 * 通用 SkillHub 依赖入口。场景示例等业务只提供稳定市场 ID；专家/专家团仍需先在
 * 主进程读取可信配置，再把收集到的依赖交给同一个解析核心。
 */
async function getCapabilityDependencyPlan(sourceId, skillIds, services = defaultServices) {
    const dependencies = mergeDependencies([
        skillIds.map(skillId => ({ kind: 'skillhub', required: true, skillId })),
    ]);
    return resolveDependencyPlan(sourceId, dependencies, dependencies.length
        ? await services.listSkills({ source: 'user', includeDisabled: true, includeInternal: true })
        : [], services);
}
// 启动 Session 前复检
async function prepareProfileDependencies(profileId, profile, services = defaultServices) {
    const plan = await planForProfile(profileId, profile, services);
    if (plan.ready)
        return;
    const missing = plan.dependencies
        .filter(item => item.state !== 'ready')
        .map(item => item.displayName)
        .join('、');
    throw new Error(`专家依赖尚未就绪：${missing || '请先完成依赖安装'}`);
}
// 启动 Session 前复检
async function prepareDependencies(profileType, profileId, services = defaultServices) {
    const plan = await getDependencyPlan(profileType, profileId, services);
    if (plan.ready)
        return;
    const missing = plan.dependencies
        .filter(item => item.state !== 'ready')
        .map(item => item.displayName)
        .join('、');
    throw new Error(`专家依赖尚未就绪：${missing || '请先完成依赖安装'}`);
}
async function rollbackSkills(skills, services) {
    for (const skill of skills.reverse()) {
        await services.uninstallSkill(skill.name).catch(() => undefined);
    }
}
async function installPlanUnlocked(getPlan, services = defaultServices, onProgress) {
    // 在串行队列真正执行时才读取计划，避免排队期间其他入口安装后仍使用旧状态。
    // getPlan 也用于安装后复检，让专家配置与直接传 Skill ID 的入口共享整个流程。
    const plan = await getPlan();
    const blocked = plan.dependencies.find(item => item.state === 'unavailable');
    if (blocked)
        throw new Error(blocked.message || `依赖 ${blocked.dependency.skillId} 不可安装`);
    const added = [];
    // ready 的 Skill 不会再次下载，因此序号只统计这次实际待安装的依赖。
    const pending = plan.dependencies.filter(item => item.state !== 'ready');
    const report = (progress) => {
        try {
            onProgress?.(progress);
        }
        catch {
            // UI observer errors must not interrupt installation or rollback.
        }
    };
    try {
        for (const [index, item] of pending.entries()) {
            if (!item.slug || !item.publisherDisplayName) {
                throw new Error(`依赖 ${item.dependency.skillId} 信息不完整`);
            }
            const context = {
                skillName: item.displayName,
                skillIndex: index + 1,
                skillCount: pending.length,
            };
            // 底层下载器只知道当前包的阶段/字节；在此补上它在本批次中的序号和名称。
            report({ phase: 'checking', ...context });
            if (item.state === 'conflict') {
                await services.uninstallSkill(item.installedName || item.slug);
            }
            const install = {
                skillId: item.dependency.skillId,
                slug: item.slug,
                publisherDisplayName: item.publisherDisplayName,
                displayName: item.displayName,
            };
            const result = onProgress
                ? await services.ensureSkillHubSkillInstalled(install, progress => report({ ...progress, ...context }))
                : await services.ensureSkillHubSkillInstalled(install);
            if (result.status === 'installed')
                added.push(result.skill);
        }
    }
    catch (error) {
        // 仅回滚本批次新装的 Skill，不影响用户此前在「已安装」中的内容。
        await rollbackSkills(added, services);
        throw error;
    }
    // SkillLoader 会在下次列表/调用时重新扫描用户 Skill，纯市场安装不需要重启 Runtime。
    return getPlan();
}
// 专家可共享同一市场 Skill；串行批次可避免一个失败批次回滚另一个批次刚安装的 Skill。
let installTail = Promise.resolve();
function queueDependencyInstall(operation) {
    // Skill 可被多个能力入口共享；串行安装避免失败批次回滚其他入口刚安装的同一 Skill。
    const queued = installTail.catch(() => undefined).then(operation);
    installTail = queued.then(() => undefined, () => undefined);
    return queued;
}
async function installDependencies(profileType, profileId, services = defaultServices, onProgress) {
    return queueDependencyInstall(() => installPlanUnlocked(() => getDependencyPlan(profileType, profileId, services), services, onProgress));
}
async function installCapabilityDependencies(sourceId, skillIds, services = defaultServices, onProgress) {
    return queueDependencyInstall(() => installPlanUnlocked(() => getCapabilityDependencyPlan(sourceId, skillIds, services), services, onProgress));
}
//# sourceMappingURL=plan.js.map