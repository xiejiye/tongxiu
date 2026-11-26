"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareScenarioCapabilities = prepareScenarioCapabilities;
const plan_1 = require("../../experts/dependencies/plan");
const manager_1 = require("../../experts/manager");
const skills_1 = require("../../experts/packages/skills");
const skillManager_1 = require("../../skills/skillManager");
const capabilityService_1 = require("../capabilities/capabilityService");
/** The example comes from the native cache; renderer input never selects arbitrary dependency IDs. */
async function prepareScenarioCapabilities(example, install, check, onProgress) {
    const result = {
        ready: true,
        plans: [],
        skills: [],
        selection: null,
    };
    for (const item of example.capabilities || []) {
        check();
        // 工具由 Agent 运行时提供，不是 Skill 市场依赖，也不需要插入 Skill 胶囊。
        if (item.kind === 'tool')
            continue;
        if (item.kind === 'skill' && item.source === 'BUILTIN') {
            // `null` means the backend failed to resolve the binding. Only an omitted slug may use the
            // legacy ID lookup, matching client-v2 rather than silently accepting a broken binding.
            if (item.slug === null)
                throw new Error('Scenario builtin skill identity is unavailable');
            const skill = await (0, skills_1.prepareBuiltinSkill)(item.slug ? { slug: item.slug } : item.id);
            result.skills.push((0, capabilityService_1.clientSkill)(skill));
            continue;
        }
        let plan = item.kind === 'skill'
            ? await (0, plan_1.getCapabilityDependencyPlan)(example.id, [item.id])
            : await (0, plan_1.getDependencyPlan)(item.kind === 'expert' ? 'expert' : 'team', item.id);
        if (install && !plan.ready) {
            plan =
                item.kind === 'skill'
                    ? onProgress
                        ? await (0, plan_1.installCapabilityDependencies)(example.id, [item.id], undefined, onProgress)
                        : await (0, plan_1.installCapabilityDependencies)(example.id, [item.id])
                    : onProgress
                        ? await (0, plan_1.installDependencies)(item.kind === 'expert' ? 'expert' : 'team', item.id, undefined, onProgress)
                        : await (0, plan_1.installDependencies)(item.kind === 'expert' ? 'expert' : 'team', item.id);
            onProgress?.({ phase: 'preparing' });
            check();
            if (!plan.ready) {
                result.plans.push(plan);
                result.ready = false;
                return result;
            }
            // Installing a conflicting market package may replace a dependency that passed earlier.
            // Recheck the complete example before exposing capabilities or moving to the next prompt.
            return prepareScenarioCapabilities(example, false, check);
        }
        check();
        result.plans.push(plan);
        result.ready &&= plan.ready;
        // The dependency dialog installs one capability at a time, as client-v2 does. Returning the
        // first pending plan keeps what the dialog shows aligned with what its action installs.
        if (!plan.ready)
            return result;
        if (item.kind === 'skill') {
            const installed = await (0, skillManager_1.listSkills)({ source: 'user', includeDisabled: true });
            const skill = installed.find(value => value.ref === `hub:${item.id}` && value.enabled);
            if (!skill)
                throw new Error('Scenario market skill identity is unavailable');
            result.skills.push((0, capabilityService_1.clientSkill)(skill));
        }
        else {
            if (result.selection)
                throw new Error('A scenario cannot select multiple expert profiles');
            const profiles = await (item.kind === 'expert' ? (0, manager_1.listExperts)() : (0, manager_1.listExpertTeams)());
            if (!profiles.some(value => value.id === item.id))
                throw new Error('EXPERT_UNAVAILABLE');
            result.selection = item.kind === 'expert' ? { expertId: item.id } : { expertTeamId: item.id };
        }
    }
    check();
    return result;
}
//# sourceMappingURL=prepare-capabilities.js.map