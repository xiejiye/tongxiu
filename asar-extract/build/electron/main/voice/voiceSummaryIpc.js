"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerVoiceSummaryIpc = registerVoiceSummaryIpc;
const voiceSummary_1 = require("./voiceSummary");
function registerVoiceSummaryIpc(ipcMain, options = {}) {
    ipcMain.handle('voice-summary:summarize', async (_event, params = {}) => {
        if (!options.summarize) {
            return { ok: false, code: 'model_unavailable', error: '语音总结模型未配置' };
        }
        return (0, voiceSummary_1.summarizeVoiceSummaryWithModel)({
            text: params.text,
            timeoutMs: params.timeoutMs,
            language: params.language,
        }, options.summarize);
    });
}
//# sourceMappingURL=voiceSummaryIpc.js.map