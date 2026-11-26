"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = void 0;
exports.cleanupVoiceTranscriptWithModel = cleanupVoiceTranscriptWithModel;
const voiceTranscriptContent_1 = require("./voiceTranscriptContent");
const DEFAULT_TIMEOUT_MS = 5000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 8000;
function clampTimeoutMs(value) {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed))
        return DEFAULT_TIMEOUT_MS;
    return Math.min(Math.max(Math.floor(parsed), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
}
function timeoutAfter(timeoutMs) {
    return new Promise((_, reject) => {
        setTimeout(() => reject(new Error(`voice transcript cleanup timed out after ${timeoutMs}ms`)), timeoutMs);
    });
}
async function cleanupVoiceTranscriptWithModel(params, runner) {
    const text = String(params.text || '').trim();
    if (!text) {
        return { ok: false, code: 'empty_text', error: '语音文本为空' };
    }
    const timeoutMs = clampTimeoutMs(params.timeoutMs);
    try {
        const result = await Promise.race([
            runner({
                prompt: `请整理下面这段语音转写文本，直接输出整理后的文本：\n${text}`,
                systemPrompt: voiceTranscriptContent_1.SYSTEM_PROMPT,
                timeoutMs,
                workspaceLabel: 'voice-input',
                _meta: { purpose: 'voice_transcript_cleanup' },
            }),
            timeoutAfter(timeoutMs),
        ]);
        const cleaned = (0, voiceTranscriptContent_1.normalizeModelText)(result.text || '');
        if (!cleaned) {
            return { ok: false, code: 'empty_result', error: '模型未返回有效整理结果' };
        }
        return {
            ok: true,
            text: cleaned,
            durationMs: result.durationMs,
            usage: result.usage,
        };
    }
    catch (error) {
        return {
            ok: false,
            code: error?.code || 'model_cleanup_failed',
            error: error?.message || '语音文本模型整理失败',
        };
    }
}
exports.__test__ = {
    clampTimeoutMs,
    normalizeModelText: voiceTranscriptContent_1.normalizeModelText,
};
//# sourceMappingURL=voiceTranscriptCleanup.js.map