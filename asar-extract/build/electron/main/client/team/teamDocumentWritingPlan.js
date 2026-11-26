"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDocumentWritingWorkflow = isDocumentWritingWorkflow;
exports.requiresDocumentReview = requiresDocumentReview;
exports.createDocumentPlanPreview = createDocumentPlanPreview;
function isDocumentWritingWorkflow(value) {
    if (!value || typeof value !== 'object')
        return false;
    const workflow = value;
    return (['direct', 'guided', 'sectioned'].includes(workflow.writing) &&
        ['none', 'once'].includes(workflow.review));
}
// 合同、正式研究与学术写作保留有针对性的独立检查；不把普通通知/局部润色默认升级。
function requiresDocumentReview(plan, needsGuidance) {
    return (plan.workflow.review === 'once' ||
        (needsGuidance && ['legal', 'research', 'academic'].includes(plan.skill)));
}
/** 增量解码最后一个 content 字符串；已解码正文不反复扫描，JSON 协议不进入预览。 */
function createDocumentPlanPreview(isEdit = false) {
    let pending = '', started = false, finished = false;
    return (chunk) => {
        if (finished)
            return '';
        pending += chunk;
        if (!started) {
            const match = /(?:^|[,{])\s*"content"\s*:\s*"/.exec(pending);
            if (!match)
                return '';
            const start = match.index + match[0].length;
            let metadata;
            try {
                metadata = JSON.parse(pending.slice(0, start - 1) + '""}');
            }
            catch {
                finished = true;
                return '';
            }
            if (!isDocumentWritingWorkflow(metadata.workflow) ||
                metadata.workflow.writing !== 'direct' ||
                metadata.questions?.length ||
                (!isEdit && ['legal', 'research', 'academic'].includes(metadata.skill))) {
                finished = true;
                return '';
            }
            pending = pending.slice(start);
            started = true;
        }
        let end = 0;
        while (end < pending.length) {
            if (pending[end] === '"') {
                finished = true;
                break;
            }
            if (pending[end] === '\\') {
                const size = pending[end + 1] === 'u' ? 6 : 2;
                if (end + size > pending.length)
                    break;
                end += size;
            }
            else
                end++;
        }
        try {
            const delta = JSON.parse('"' + pending.slice(0, end) + '"');
            pending = pending.slice(end);
            return delta;
        }
        catch {
            finished = true;
            return '';
        }
    };
}
//# sourceMappingURL=teamDocumentWritingPlan.js.map