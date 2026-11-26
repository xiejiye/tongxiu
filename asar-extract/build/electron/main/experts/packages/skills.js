"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveRuntimeBuiltin = resolveRuntimeBuiltin;
exports.skipInstall = skipInstall;
exports.preparePackageSkills = preparePackageSkills;
exports.prepareBuiltinSkill = prepareBuiltinSkill;
const bindings_1 = require("./bindings");
const builtinSkillClient_1 = require("../../skills/builtinSkillClient");
const skillManager_1 = require("../../skills/skillManager");
/**
 * 内置能力只以 runtime 清单判断，不使用清单外资源或用户安装目录。
 * 内置随客户端版本发布，既没有官方目录的安装身份标记，也不该按后台 ID 比对。
 */
function resolveRuntimeBuiltin(slug, installed) {
    const skill = installed.find(item => item.name === slug);
    if (!skill || skill.source !== 'builtin' || skill.ref?.startsWith('hub:'))
        return 'absent';
    return skill.enabled === false ? 'disabled' : 'ready';
}
function skipInstall(binding) {
    return binding.skillId == null && (binding.source === 'TOOL' || binding.source === null);
}
/** 只收集需要检查的内置能力；市场包交给依赖计划。 */
function collectBuiltinBindings(profile) {
    const profiles = 'leader' in profile ? [profile.leader, ...profile.members] : [profile];
    const bySlug = new Map();
    for (const item of profiles) {
        const bindings = item.skillBindings || [];
        if (profile.source === 'user' && !bindings.length)
            continue;
        for (const binding of bindings) {
            if (skipInstall(binding) ||
                (0, bindings_1.isPackageSkillBinding)(binding, item.packageSnapshot ?? profile.packageSnapshot))
                continue;
            // 内置身份只看 slug；只有市场包要求 skillId。
            if (binding.source !== 'BUILTIN' && !(binding.source === 'MARKET' && binding.skillId)) {
                if (profile.source === 'user')
                    continue;
                throw new Error(`Skill「${binding.slug}」缺少唯一的安装身份，请在后台重新选择该 Skill`);
            }
            const previous = bySlug.get(binding.slug);
            if (previous &&
                (previous.source !== binding.source ||
                    (binding.source === 'MARKET' && previous.skillId !== binding.skillId))) {
                throw new Error(`专家团的 Skill「${binding.slug}」绑定了不同来源，请在后台统一选择`);
            }
            bySlug.set(binding.slug, binding);
        }
    }
    return [...bySlug.values()].filter((binding) => binding.source === 'BUILTIN');
}
async function preparePackageSkills(profile) {
    // 与 Box-Agent 专家会话一致，允许显式使用被禁用的内置技能。
    await prepareSkillBindings(collectBuiltinBindings(profile), true);
}
/** 场景直接按 slug 查清单；旧缓存仅有 ID 时保留目录映射兼容。 */
async function prepareBuiltinSkill(input) {
    const slug = typeof input === 'string'
        ? (await (0, builtinSkillClient_1.listBuiltinCatalogSkills)()).find(item => item.id === input)?.slug
        : input.slug;
    if (!slug)
        throw new Error('内置 Skill 缺少 slug，请刷新示例配置');
    const prepared = await prepareSkillBindings([{ skillId: null, slug, source: 'BUILTIN' }]);
    return prepared.find(item => item.name === slug);
}
/**
 * 专家、专家团和场景示例共用的内置准备流程。runtime 已声明就直接使用，
 * 不查官方目录、不下载、不比对 skillId。
 */
async function prepareSkillBindings(bindings, allowDisabled = false) {
    if (!bindings.length)
        return [];
    // 内置里有相当一部分是 user_visible=false（ppt-fast、sn-ppt-*），
    // 不含内部项就查不到已随包的能力，会误判成缺失并尝试下载。
    const installed = await (0, skillManager_1.listSkills)({
        source: 'builtin',
        includeDisabled: true,
        includeInternal: true,
    });
    for (const binding of bindings) {
        const runtimeState = resolveRuntimeBuiltin(binding.slug, installed);
        if (runtimeState === 'ready' || (allowDisabled && runtimeState === 'disabled'))
            continue;
        if (runtimeState === 'disabled') {
            throw new Error(`请先在 Skill 页面启用「${binding.slug}」`);
        }
        // 清单未声明就报错，不扫描打包资源、不走后台下载或写入用户技能目录。
        throw new Error(`当前客户端未提供内置能力「${binding.slug}」，请更新客户端或检查专家配置`);
    }
    return installed;
}
//# sourceMappingURL=skills.js.map