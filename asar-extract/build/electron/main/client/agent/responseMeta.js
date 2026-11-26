"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyClientPlanPolicy = applyClientPlanPolicy;
exports.projectClientResponseMeta = projectClientResponseMeta;
function record(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('交互回复无效');
    return value;
}
/** Trusted host preference, applied after the renderer metadata allowlist.
 * It only governs Plan confirmation, never filesystem/tool permissions.
 */
function applyClientPlanPolicy(meta, autoSkip) {
    const auto = autoSkip === true && meta.requirePlanApproval !== true && meta.require_plan_approval !== true;
    return {
        ...meta,
        autoApprovePlan: auto,
        auto_approve_plan: auto,
        skipPlanApproval: auto,
        skip_plan_approval: auto,
        ...(meta.forcePlanStart === true || meta.force_plan_start === true
            ? { requirePlanApproval: !auto, require_plan_approval: !auto }
            : {}),
    };
}
function text(value, required = false, limit = 2_000) {
    if (value === undefined && !required)
        return undefined;
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
        throw new Error('交互回复字段无效');
    return value;
}
/** Office response wire shape only. No paths, credentials or permission policy. */
function projectClientResponseMeta(input, taskId) {
    const result = {};
    if (input.force_plan_start === true || input.forcePlanStart === true) {
        result.forcePlanStart = result.force_plan_start = true;
    }
    if (input.require_plan_approval === true || input.requirePlanApproval === true) {
        result.requirePlanApproval = result.require_plan_approval = true;
        result.autoApprovePlan = result.auto_approve_plan = false;
        result.skipPlanApproval = result.skip_plan_approval = false;
    }
    const decision = input.user_decision !== undefined ? input.user_decision : input.userDecision;
    if (decision !== undefined) {
        const data = record(decision);
        if (data.trigger !== 'user' && data.trigger !== 'timeout')
            throw new Error('决策回复来源无效');
        if (data.request_type !== undefined &&
            data.request_type !== 'decision' &&
            data.request_type !== 'input')
            throw new Error('决策类型无效');
        if (data.missing_fields !== undefined &&
            (!Array.isArray(data.missing_fields) || data.missing_fields.length > 50))
            throw new Error('补充信息字段无效');
        const fields = data.missing_fields;
        const reply = {
            task_id: taskId,
            request_id: text(data.request_id, true),
            tool_call_id: text(data.tool_call_id, true),
            decision_kind: text(data.decision_kind, true),
            request_type: data.request_type,
            selected_option_id: text(data.selected_option_id),
            selected_option_label: text(data.selected_option_label),
            custom_text: text(data.custom_text, false, 200_000),
            missing_fields: fields?.map(value => text(value, true)),
            trigger: data.trigger,
        };
        if (!reply.selected_option_id && !reply.custom_text?.trim())
            throw new Error('决策回复不能为空');
        result.userDecision = reply;
        result.user_decision = { ...reply };
    }
    const approval = input.plan_approval !== undefined ? input.plan_approval : input.planApproval;
    if (approval !== undefined) {
        const data = record(approval);
        if (data.decision !== 'approved' || (data.source !== 'button' && data.source !== 'text'))
            throw new Error('计划确认无效');
        const requestId = text(data.request_id ?? data.requestId), planId = text(data.plan_id ?? data.planId);
        const reply = {
            decision: 'approved',
            source: data.source,
            ...(requestId ? { request_id: requestId, requestId } : {}),
            ...(planId ? { plan_id: planId, planId } : {}),
        };
        result.planApproval = reply;
        result.plan_approval = { ...reply };
    }
    return result;
}
//# sourceMappingURL=responseMeta.js.map