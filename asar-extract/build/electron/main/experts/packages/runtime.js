"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runtimeExpertProfile = runtimeExpertProfile;
/** 仅为本次会话生成可选技能降级投影，不改写可编辑原定义。 */
const bindings_1 = require("./bindings");
const format_1 = require("./format");
/** 临时降级只进入本次运行参数，不能污染可编辑、可复制的专家定义。 */
function runtimeExpertProfile(profile) {
    function project(member, snapshot, agentId) {
        if (!snapshot)
            return member;
        const available = new Set(snapshot.skills.map(skill => skill.key));
        const bindings = member.skillBindings?.filter(binding => !(0, bindings_1.isPackageSkillBinding)(binding, snapshot) || !binding.key || available.has(binding.key));
        const missing = new Set(member.skillBindings
            ?.filter(binding => (0, bindings_1.isPackageSkillBinding)(binding, snapshot) && binding.key && !available.has(binding.key))
            .map(binding => binding.slug));
        const warnings = (0, format_1.packageWarnings)(snapshot, agentId);
        if (!missing.size && !warnings.length)
            return member;
        return {
            ...member,
            instructions: [...(member.instructions ?? []), ...warnings],
            defaultSkills: member.defaultSkills?.filter(slug => !missing.has(slug) || bindings?.some(binding => binding.slug === slug)),
            skillBindings: bindings,
        };
    }
    if ('leader' in profile) {
        const member = (item) => {
            const snapshot = item.packageSnapshot ?? profile.packageSnapshot;
            return project(item, snapshot, item.packageSnapshot?.manifest.entryAgent ?? item.id);
        };
        return { ...profile, leader: member(profile.leader), members: profile.members.map(member) };
    }
    return project(profile, profile.packageSnapshot, profile.packageSnapshot?.manifest.entryAgent ?? profile.id);
}
//# sourceMappingURL=runtime.js.map