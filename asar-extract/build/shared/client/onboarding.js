"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QUESTIONNAIRE_STYLES = exports.QUESTIONNAIRE_TASKS = exports.QUESTIONNAIRE_TOOLS = exports.QUESTIONNAIRE_INDUSTRIES = exports.QUESTIONNAIRE_PROFESSIONS = exports.initialQuestionnaireAnswers = void 0;
exports.normalizeQuestionnaireAnswers = normalizeQuestionnaireAnswers;
exports.initialQuestionnaireAnswers = {
    preferredName: '',
    assistantName: '',
    mbti: '',
    profession: '',
    industries: [],
    tools: [],
    tasks: [],
    docStyle: '',
    jargon: '',
    additionalContext: '',
};
exports.QUESTIONNAIRE_PROFESSIONS = [
    '销售 / 商务',
    '行政',
    'HR',
    '教师 / 培训',
    '管理层',
    '财务',
    '法务',
];
exports.QUESTIONNAIRE_INDUSTRIES = ['互联网', '制造', '教育', '金融', '医疗', '零售'];
exports.QUESTIONNAIRE_TOOLS = ['飞书', '企微', '钉钉', 'Excel', 'WPS', 'Notion'];
exports.QUESTIONNAIRE_TASKS = [
    '周报',
    '数据分析',
    '客户沟通',
    '会议纪要',
    '合同审查',
    '邮件起草',
];
exports.QUESTIONNAIRE_STYLES = ['数据驱动', '叙述驱动'];
function normalizeQuestionnaireAnswers(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('ONBOARDING_INVALID_ANSWERS');
    const input = value;
    const result = { ...exports.initialQuestionnaireAnswers };
    for (const key of [
        'preferredName',
        'assistantName',
        'mbti',
        'profession',
        'docStyle',
        'jargon',
        'additionalContext',
    ]) {
        const text = input[key] ?? '';
        if (typeof text !== 'string' ||
            text.length > (key === 'additionalContext' ? 6000 : key === 'jargon' ? 500 : 200))
            throw new Error('ONBOARDING_INVALID_ANSWERS');
        result[key] = text.trim();
    }
    for (const key of ['industries', 'tools', 'tasks']) {
        const items = input[key] ?? [];
        if (!Array.isArray(items) ||
            items.length > 100 ||
            items.some(item => typeof item !== 'string' || item.length > 200))
            throw new Error('ONBOARDING_INVALID_ANSWERS');
        result[key] = [...new Set(items.map((item) => item.trim()).filter(Boolean))];
    }
    return result;
}
//# sourceMappingURL=onboarding.js.map