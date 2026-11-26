"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveUserTeamSkillBindings = resolveUserTeamSkillBindings;
const crypto_1 = require("crypto");
const skills_1 = require("../packages/skills");
/** 只恢复旧团缺失的安装身份，不刷新用户定制角色、技能列表或已有绑定。 */
async function resolveUserTeamSkillBindings(team, getExpert) {
    const sources = new Map();
    async function resolveMember(member) {
        const names = member.defaultSkills || [];
        const existing = member.skillBindings || [];
        // 已有的 TOOL 或空身份不能重新匹配成同名 Skill。
        // 已有的不完整或重复身份由安装检查报错，不在这里覆盖修复。
        const missing = names.filter(slug => !existing.some(item => item.slug === slug));
        if (!missing.length || !member.sourceExpertId)
            return member;
        let source = sources.get(member.sourceExpertId);
        if (!source) {
            try {
                source = await getExpert(member.sourceExpertId);
            }
            catch (error) {
                throw new Error(`无法补齐成员「${member.name}」的 Skill 绑定，请重新选择该专家：${error instanceof Error ? error.message : String(error)}`);
            }
            if (!source)
                return member;
            sources.set(member.sourceExpertId, source);
        }
        const restored = [];
        for (const slug of missing) {
            const matches = (source.skillBindings || []).filter(item => item.slug === slug);
            const binding = matches[0];
            const validSkill = binding?.source === 'BUILTIN' || (binding?.source === 'MARKET' && Boolean(binding.skillId));
            if (matches.length !== 1 || !binding || (!(0, skills_1.skipInstall)(binding) && !validSkill)) {
                // 纯本地成员允许只声明本地技能名；官方成员不能跳过缺失身份。
                if (source.source === 'user' && !matches.length)
                    continue;
                throw new Error(`成员「${member.name}」的 Skill「${slug}」无法确定安装身份，请重新选择该专家`);
            }
            // 恢复明确的 Skill 身份，以及 TOOL / 双 null 名称引用。
            restored.push({ ...binding });
        }
        if (!restored.length)
            return member;
        const restoredBySlug = new Map(restored.map(item => [item.slug, item]));
        return {
            ...member,
            skillBindings: [...existing.filter(item => !restoredBySlug.has(item.slug)), ...restored].sort((a, b) => names.indexOf(a.slug) - names.indexOf(b.slug)),
        };
    }
    const leader = await resolveMember(team.leader);
    const members = [];
    for (const member of team.members)
        members.push(await resolveMember(member));
    if (leader === team.leader && members.every((member, index) => member === team.members[index]))
        return team;
    // 补齐身份后会话不能复用旧的执行配置；不写回用户文件，避免覆盖同时发生的编辑。
    const revision = (0, crypto_1.createHash)('sha256')
        .update(JSON.stringify({
        revision: team.revision,
        bindings: [leader, ...members].map(member => member.skillBindings),
    }))
        .digest('hex')
        .slice(0, 16);
    return { ...team, leader, members, revision: `resolved:${revision}` };
}
//# sourceMappingURL=bindings.js.map