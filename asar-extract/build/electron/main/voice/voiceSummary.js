"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = void 0;
exports.summarizeVoiceSummaryWithModel = summarizeVoiceSummaryWithModel;
const voiceSummaryContent_1 = require("./voiceSummaryContent");
const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 1500;
const MAX_TIMEOUT_MS = 60_000;
function clampTimeoutMs(value) {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed))
        return DEFAULT_TIMEOUT_MS;
    return Math.min(Math.max(Math.floor(parsed), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
}
function timeoutAfter(timeoutMs) {
    return new Promise((_, reject) => {
        setTimeout(() => reject(new Error(`voice summary timed out after ${timeoutMs}ms`)), timeoutMs);
    });
}
async function summarizeVoiceSummaryWithModel(params, runner) {
    const text = (0, voiceSummaryContent_1.normalizeSourceText)(String(params.text || ''));
    if (!text) {
        return { ok: false, code: 'empty_text', error: '语音总结文本为空' };
    }
    const timeoutMs = clampTimeoutMs(params.timeoutMs);
    try {
        const result = await Promise.race([
            runner({
                prompt: (0, voiceSummaryContent_1.buildPrompt)(text, (0, voiceSummaryContent_1.normalizeVoiceSummaryLanguage)(params.language) || 'zh-CN'),
                systemPrompt: voiceSummaryContent_1.SYSTEM_PROMPT,
                timeoutMs,
                workspaceLabel: 'voice-summary',
                _meta: { purpose: 'voice_summary' },
            }),
            timeoutAfter(timeoutMs),
        ]);
        const content = JSON.parse((result.text || '')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/```$/i, '')
            .trim());
        const language = (0, voiceSummaryContent_1.normalizeVoiceSummaryLanguage)(content?.language);
        const summary = typeof content?.summary === 'string' && language
            ? (0, voiceSummaryContent_1.normalizeSummaryText)(content.summary, language)
            : '';
        if (!summary || !language) {
            return { ok: false, code: 'empty_result', error: '模型未返回有效语音总结' };
        }
        return {
            ok: true,
            summary,
            language,
            durationMs: result.durationMs,
            usage: result.usage,
        };
    }
    catch (error) {
        return {
            ok: false,
            code: error?.code || 'voice_summary_failed',
            error: error?.message || '语音总结生成失败',
        };
    }
}
exports.__test__ = {
    clampTimeoutMs,
    normalizeSourceText: voiceSummaryContent_1.normalizeSourceText,
    normalizeSummaryText: voiceSummaryContent_1.normalizeSummaryText,
    getVoiceSummaryStyleGuidance: voiceSummaryContent_1.getVoiceSummaryStyleGuidance,
    buildPrompt: voiceSummaryContent_1.buildPrompt,
};
//# sourceMappingURL=voiceSummary.js.map