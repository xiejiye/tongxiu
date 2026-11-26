"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateClientCron = validateClientCron;
exports.clientScheduleFields = clientScheduleFields;
const connector_status_1 = require("../../../../shared/client/connector-status");
/** Bounds the supported five-field syntax before it reaches the original matcher. */
function validateClientCron(value) {
    if (typeof value !== 'string' || value.length > 256)
        throw new Error('cron 表达式无效');
    const fields = value.trim().split(/\s+/);
    const bounds = [
        [0, 59],
        [0, 23],
        [1, 31],
        [1, 12],
        [0, 6],
    ];
    if (fields.length !== 5)
        throw new Error('cron 需要五段：分 时 日 月 星期');
    fields.forEach((field, index) => {
        const [min, max] = bounds[index];
        for (const part of field.split(',')) {
            if (!/^(?:\*|\d{1,2}(?:-\d{1,2})?)(?:\/\d{1,2})?$/.test(part))
                throw new Error('cron 字段格式无效');
            const [range, step] = part.split('/');
            if (step !== undefined && (+step < 1 || +step > max - min + 1))
                throw new Error('cron 步长无效');
            if (range === '*')
                continue;
            const [start, end = start] = range.split('-').map(Number);
            if (start < min || end > max || start > end)
                throw new Error('cron 数值超出范围');
        }
    });
    return fields.join(' ');
}
function clientScheduleFields(value) {
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 200)
        throw new Error('任务名称不能为空且最多 200 字符');
    if (typeof value.prompt !== 'string' || !value.prompt.trim() || value.prompt.length > 100_000)
        throw new Error('任务指令不能为空或过长');
    if (!['manual', 'once', 'cron'].includes(String(value.triggerType)))
        throw new Error('触发方式无效');
    const triggerType = value.triggerType;
    let fireAt;
    if (triggerType === 'once') {
        if (typeof value.fireAt !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}T/.test(value.fireAt) ||
            !Number.isFinite(Date.parse(value.fireAt)))
            throw new Error('触发时间无效');
        fireAt = new Date(value.fireAt).toISOString();
    }
    if (!Array.isArray(value.skillNames) ||
        value.skillNames.length > 12 ||
        value.skillNames.some(item => typeof item !== 'string' || !item.trim() || item.length > 200))
        throw new Error('最多选择 12 个有效 Skill');
    return {
        name: value.name.trim(),
        prompt: value.prompt.trim(),
        triggerType,
        cronExpr: triggerType === 'cron' ? validateClientCron(value.cronExpr) : undefined,
        fireAt,
        skillNames: [...new Set(value.skillNames)],
        ...('connectorIds' in value ? { connectorIds: (0, connector_status_1.normalizeConnectorIds)(value.connectorIds) } : {}),
        executionAgent: 'local_agent',
    };
}
//# sourceMappingURL=scheduleInput.js.map