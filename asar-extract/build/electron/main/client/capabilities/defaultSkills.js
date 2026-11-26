"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.installDefaultSkills = installDefaultSkills;
const skillHubManager_1 = require("../../skills/skillHubManager");
const skillManager_1 = require("../../skills/skillManager");
/** 登录后复用市场安装；保留已有同名技能、市场版本及用户禁用状态。 */
async function installDefaultSkills(skillIds, check) {
    check();
    const installed = await (0, skillManager_1.listSkills)({ includeDisabled: true, includeInternal: true });
    for (const skillId of new Set(skillIds)) {
        check();
        if (installed.some(skill => skill.ref === `hub:${skillId}`))
            continue;
        const detail = await (0, skillHubManager_1.getSkillHubSkillDetail)(skillId);
        check();
        if (installed.some(skill => skill.name === detail.slug))
            continue;
        try {
            const skill = await (0, skillHubManager_1.installSkillHubSkill)({
                skillId: detail.id,
                slug: detail.slug,
                publisherDisplayName: detail.publisherDisplayName,
                displayName: detail.name,
            }, fetch, undefined, check);
            installed.push(skill);
        }
        catch (error) {
            if (error instanceof Error && 'code' in error && error.code === 'SKILL_ALREADY_EXISTS')
                continue;
            throw error;
        }
        check();
    }
}
//# sourceMappingURL=defaultSkills.js.map