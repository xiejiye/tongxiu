"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchesTeamSkill = matchesTeamSkill;
function matchesTeamSkill(local, shared) {
    return (local.name === shared.skillName &&
        (local.ref || `skill:${local.name}`) === shared.sourceReference &&
        (!shared.sourceVersionId || local.versionId === shared.sourceVersionId) &&
        (!shared.sourceSha256 || local.packageSha256 === shared.sourceSha256));
}
//# sourceMappingURL=team-connections.js.map