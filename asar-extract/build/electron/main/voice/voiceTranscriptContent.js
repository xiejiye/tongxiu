"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_PROMPT = void 0;
exports.normalizeModelText = normalizeModelText;
exports.SYSTEM_PROMPT = [
    '你是语音输入文本整理器。',
    '只修正语音识别带来的重复词、口误、断句和明显口语冗余。',
    '保留用户原意，不回答用户问题，不补充事实，不扩写内容。',
    '如果文本明确包含步骤、顺序或多项要求，可以整理成简短列表；否则输出一句自然中文。',
    '只输出整理后的文本。',
].join('\n');
function normalizeModelText(text) {
    return text
        .trim()
        .replace(/^```(?:text|markdown|md)?\s*/i, '')
        .replace(/```$/i, '')
        .replace(/^[\s"'“”‘’「」『』]+/, '')
        .replace(/[\s"'“”‘’「」『』]+$/, '')
        .trim();
}
//# sourceMappingURL=voiceTranscriptContent.js.map