"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_PROMPT = void 0;
exports.normalizeSourceText = normalizeSourceText;
exports.normalizeVoiceSummaryLanguage = normalizeVoiceSummaryLanguage;
exports.normalizeSummaryText = normalizeSummaryText;
exports.getVoiceSummaryStyleGuidance = getVoiceSummaryStyleGuidance;
exports.buildPrompt = buildPrompt;
const MAX_SOURCE_LENGTH = 6000;
exports.SYSTEM_PROMPT = [
    '你是任务完成状态的语音播报摘要器。',
    '只基于用户提供的最终结论文本生成摘要，不补充事实，不复述过程。',
    '摘要语言必须跟随正文主要语言。判断时忽略代码、链接和少量外语术语、品牌名，不根据界面语言翻译有明确主要语言的正文。',
    '正文包含多种语言且没有明确主要语言，或内容太少无法判断时，使用请求指定的界面语言。',
    '摘要必须适合直接朗读，自然口语化。中文和日文不超过100个字符，其他语言不超过60个单词及400个字符。',
    '根据文本复杂度选择表达：简单回复只说自然一句话；复杂任务才概括完成情况、关键产物和明确风险。',
    '不要套固定模板，不要硬说“暂无明显风险”。只有原文明确提到风险、限制、失败或未完成项时才提醒。',
    '只输出一个JSON对象，格式为 {"summary":"摘要正文","language":"摘要正文的BCP 47语言标签"}。language必须与摘要实际使用的语言一致，例如zh-CN、en-US、ja-JP。',
    'summary不要包含 Markdown、标题、列表或代码块。不要在JSON之外输出任何内容。',
].join('\n');
function normalizeSourceText(text) {
    return text
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]+/g, ' ')
        .trim()
        .slice(0, MAX_SOURCE_LENGTH);
}
function normalizeVoiceSummaryLanguage(value) {
    if (typeof value !== 'string' ||
        value.length > 35 ||
        !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value))
        return undefined;
    try {
        return Intl.getCanonicalLocales(value)[0];
    }
    catch {
        return undefined;
    }
}
function truncateSummary(text, language) {
    const isCjk = /^(?:zh|ja)(?:-|$)/i.test(language);
    const MAX_SUMMARY_LENGTH = isCjk ? 100 : 400;
    if (!isCjk)
        text = text.split(/\s+/).slice(0, 60).join(' ');
    if (text.length <= MAX_SUMMARY_LENGTH)
        return text;
    const candidate = text.slice(0, MAX_SUMMARY_LENGTH);
    const punctuationIndex = Math.max(candidate.lastIndexOf('。'), candidate.lastIndexOf('！'), candidate.lastIndexOf('？'), candidate.lastIndexOf(';'), candidate.lastIndexOf('；'), candidate.lastIndexOf('.'), candidate.lastIndexOf('!'), candidate.lastIndexOf('?'));
    if (punctuationIndex >= 40)
        return candidate.slice(0, punctuationIndex + 1).trim();
    const ending = isCjk ? '。' : '.';
    const clipped = candidate
        .replace(/[，,、；;：:。！？!?\s]+$/g, '')
        .slice(0, MAX_SUMMARY_LENGTH - 1);
    const wordBoundary = clipped.lastIndexOf(' ');
    return `${!isCjk && wordBoundary > 0 ? clipped.slice(0, wordBoundary) : clipped}${ending}`;
}
function normalizeSummaryText(text, language = 'zh-CN') {
    const normalized = text
        .trim()
        .replace(/^```(?:text|markdown|md)?\s*/i, '')
        .replace(/```$/i, '')
        .replace(/^[\s"'“”‘’「」『』#*-]+/, '')
        .replace(/[\s"'“”‘’「」『』]+$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    return truncateSummary(normalized, language);
}
function getVoiceSummaryStyleGuidance(sourceText) {
    const lineCount = sourceText.split('\n').filter(line => line.trim()).length;
    const hasList = /(^|\n)\s*(?:[-*+]|\d+[.、])\s+/.test(sourceText);
    const hasArtifact = /(?:报告|文档|文件|产物|附件|图表|表格|output|artifact|\.md|\.html|\.xlsx|\.docx|\.pptx|\.pdf)/i.test(sourceText);
    const hasRisk = /(?:风险|限制|注意|失败|未完成|无法|缺少|仍需|建议复核|待确认)/.test(sourceText);
    const looksComplex = sourceText.length > 180 || lineCount >= 3 || hasList || hasArtifact;
    if (!looksComplex && !hasRisk) {
        return [
            '这段文本像简单回复。',
            '请输出一句简短自然的播报，只概括用户最需要知道的结论。',
            '不要出现“已完成情况”“关键产物”“风险”“暂无明显风险”等模板化说法。',
        ].join('\n');
    }
    return [
        '这段文本像任务结果摘要。',
        '请优先说明完成了什么，以及是否产生报告、文件、图表等关键产物。',
        '只有原文明确提到风险、限制、失败、未完成或待确认时，才用一句话提醒；否则不要提风险。',
        '整体保持一到两句自然口语，避免“完成情况：”“风险点：”这类标题式表达。',
    ].join('\n');
}
function buildPrompt(sourceText, language = 'zh-CN') {
    return [
        '请将下面这段任务最终结论压缩成适合语音播报的摘要。',
        '',
        `界面语言（仅在正文主要语言无法确定时使用）：${language}`,
        '',
        '播报策略：',
        getVoiceSummaryStyleGuidance(sourceText),
        '',
        '要求：',
        '- 摘要跟随正文主要语言；多语言占比接近、没有明确主要语言时才使用界面语言。',
        '- 中文和日文100个字符以内；其他语言60个单词及400个字符以内。',
        '- 简单回复不要强行扩写，复杂结果不要漏掉关键产物。',
        '- 只在原文明确有风险、限制、失败或未完成项时提醒；没有就不要提风险。',
        '- 不要使用固定模板句式，例如“已完成情况、关键产物、风险点”。',
        '- 不要复述执行过程，不要输出 Markdown。',
        '- 返回包含summary和language的JSON对象；language是摘要实际使用的语言标签。',
        '',
        '最终结论文本：',
        sourceText,
    ].join('\n');
}
//# sourceMappingURL=voiceSummaryContent.js.map