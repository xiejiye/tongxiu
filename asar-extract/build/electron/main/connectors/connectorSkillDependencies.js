"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureConnectorSkillReady = ensureConnectorSkillReady;
const connectorRegistry_1 = require("./connectorRegistry");
const plan_1 = require("../experts/dependencies/plan");
const skillHubManager_1 = require("../skills/skillHubManager");
/** Market identity is supplied by SkillHub, never guessed from a directory name. */
async function ensureConnectorSkillReady(connectorId) {
    const required = (0, connectorRegistry_1.getConnectorDefinition)(connectorId).requiredSkill;
    const sourceId = `connector:${connectorId}`;
    if (!required)
        return;
    const plan = await (0, plan_1.getCapabilityDependencyPlan)(sourceId, [required.skillId]);
    if (plan.ready)
        return;
    const dependency = plan.dependencies[0];
    // A connector toggle must not silently replace an unrelated user Skill with the same name.
    if (!dependency ||
        !['missing', 'disabled'].includes(dependency.state) ||
        !dependency.slug ||
        !dependency.publisherDisplayName)
        throw new Error('CONNECTOR_SKILL_REQUIRED');
    await (0, skillHubManager_1.ensureSkillHubSkillInstalled)({
        skillId: required.skillId,
        slug: dependency.slug,
        publisherDisplayName: dependency.publisherDisplayName,
        displayName: dependency.displayName,
    });
    if (!(await (0, plan_1.getCapabilityDependencyPlan)(sourceId, [required.skillId])).ready)
        throw new Error('CONNECTOR_SKILL_REQUIRED');
}
//# sourceMappingURL=connectorSkillDependencies.js.map