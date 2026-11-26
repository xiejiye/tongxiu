"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildRemotePromptMeta = buildRemotePromptMeta;
function buildRemotePromptMeta() {
    // Remote channels cannot resume a draft plan yet. These flags only skip the
    // plan checkpoint; filesystem, shell, and other safety approvals stay intact.
    return {
        autoApprovePlan: true,
        auto_approve_plan: true,
        skipPlanApproval: true,
        skip_plan_approval: true,
    };
}
//# sourceMappingURL=remotePromptPolicy.js.map