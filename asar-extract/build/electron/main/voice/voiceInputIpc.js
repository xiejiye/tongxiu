"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerVoiceInputIpc = registerVoiceInputIpc;
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const voiceTranscriptCleanup_1 = require("./voiceTranscriptCleanup");
const volcAsrClient_1 = require("./volcAsrClient");
const VOICE_INPUT_CHANNELS = [
    'voice-input:check-availability',
    'voice-input:request-permission',
    'voice-input:start',
    'voice-input:send-audio',
    'voice-input:finish',
    'voice-input:stop',
    'voice-input:cleanup-transcript',
];
function toAudioBuffer(value) {
    if (!value)
        return Buffer.alloc(0);
    if (Buffer.isBuffer(value))
        return value;
    if (value instanceof ArrayBuffer)
        return Buffer.from(value);
    if (ArrayBuffer.isView(value)) {
        return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }
    return Buffer.alloc(0);
}
function getPcm16Stats(audio) {
    const sampleCount = Math.floor(audio.length / 2);
    if (sampleCount <= 0)
        return { peak: 0, rms: 0 };
    let peak = 0;
    let sumSquares = 0;
    for (let offset = 0; offset < sampleCount * 2; offset += 2) {
        const sample = audio.readInt16LE(offset);
        const abs = Math.abs(sample);
        if (abs > peak)
            peak = abs;
        sumSquares += sample * sample;
    }
    return {
        peak,
        rms: Math.round(Math.sqrt(sumSquares / sampleCount)),
    };
}
function sendEvent(owner, event) {
    if (owner.isDestroyed())
        return;
    owner.send('voice-input:event', event);
}
async function requestMicrophonePermission() {
    if (process.platform !== 'darwin') {
        return { ok: true, status: 'not-applicable' };
    }
    const before = electron_1.systemPreferences.getMediaAccessStatus('microphone');
    let granted = before === 'granted';
    if (!granted && before === 'not-determined') {
        granted = await electron_1.systemPreferences.askForMediaAccess('microphone');
    }
    const after = electron_1.systemPreferences.getMediaAccessStatus('microphone');
    electron_log_1.default.info('[voice-input] microphone permission', {
        before,
        after,
        granted,
    });
    if (granted || after === 'granted') {
        return { ok: true, status: after };
    }
    return {
        ok: false,
        status: after,
        error: '麦克风权限未开启，请在系统设置中允许商汤小浣熊使用麦克风后重试',
    };
}
function registerVoiceInputIpc(ipcMain, options = {}) {
    const sessions = new Map();
    const disposeSession = (sessionId) => {
        const session = sessions.get(sessionId);
        if (!session)
            return;
        sessions.delete(sessionId);
        session.owner.off('destroyed', session.ownerDestroyed);
        session.client.close();
    };
    const getOwnedSession = (event, sessionId) => {
        const session = sessions.get(sessionId);
        return session?.owner.id === event.sender.id ? session : undefined;
    };
    ipcMain.handle('voice-input:check-availability', async (event) => {
        options.assertSender?.(event);
        const config = (0, volcAsrClient_1.resolveVolcAsrConfig)();
        if (!config) {
            electron_log_1.default.warn('[voice-input] ASR config missing');
            return {
                ok: false,
                error: '语音识别未配置：请在 .env.electron.local 设置 VOLC_ASR_API_KEY，或设置 VOLC_ASR_APP_ID 与 VOLC_ASR_ACCESS_KEY。也兼容 VOLC_ASR_APPID 与 VOLC_ASR_AT。',
            };
        }
        return { ok: true };
    });
    ipcMain.handle('voice-input:request-permission', async (event) => {
        options.assertSender?.(event);
        return requestMicrophonePermission();
    });
    ipcMain.handle('voice-input:start', async (event, params = {}) => {
        options.assertSender?.(event);
        const config = (0, volcAsrClient_1.resolveVolcAsrConfig)();
        if (!config) {
            electron_log_1.default.warn('[voice-input] ASR config missing');
            return {
                ok: false,
                error: '语音识别未配置：请在 .env.electron.local 设置 VOLC_ASR_API_KEY，或设置 VOLC_ASR_APP_ID 与 VOLC_ASR_ACCESS_KEY。也兼容 VOLC_ASR_APPID 与 VOLC_ASR_AT。',
            };
        }
        const client = new volcAsrClient_1.VolcAsrClient(config);
        const sessionId = client.requestId;
        const owner = event.sender;
        const ownerDestroyed = () => disposeSession(sessionId);
        sessions.set(sessionId, {
            client,
            owner,
            audioBytes: 0,
            audioChunks: 0,
            audioPeak: 0,
            audioRmsMax: 0,
            transcriptCount: 0,
            ownerDestroyed,
        });
        electron_log_1.default.info('[voice-input] session starting', {
            sessionId,
            authKind: config.auth.kind,
            resourceId: config.resourceId,
            wsHost: (() => {
                try {
                    return new URL(config.wsUrl).host;
                }
                catch {
                    return 'invalid-url';
                }
            })(),
        });
        owner.once('destroyed', ownerDestroyed);
        client.on('event', (payload) => {
            const session = sessions.get(sessionId);
            if (payload.type === 'transcript') {
                if (session)
                    session.transcriptCount += 1;
                electron_log_1.default.info('[voice-input] transcript received', {
                    sessionId,
                    final: payload.final,
                    textLength: payload.text.length,
                    definite: payload.definite,
                });
            }
            else if (payload.type === 'status') {
                electron_log_1.default.info('[voice-input] status', {
                    sessionId,
                    status: payload.status,
                    logId: payload.logId,
                    code: payload.code,
                    reason: payload.reason,
                    audioBytes: session?.audioBytes ?? 0,
                    audioChunks: session?.audioChunks ?? 0,
                    audioPeak: session?.audioPeak ?? 0,
                    audioRmsMax: session?.audioRmsMax ?? 0,
                    transcriptCount: session?.transcriptCount ?? 0,
                });
            }
            else if (payload.type === 'error') {
                electron_log_1.default.warn('[voice-input] ASR event error', {
                    sessionId,
                    logId: payload.logId,
                    code: payload.code,
                    message: payload.message,
                });
            }
            sendEvent(owner, { ...payload, sessionId });
            if (payload.type === 'status' && payload.status === 'closed') {
                sessions.delete(sessionId);
                owner.off('destroyed', ownerDestroyed);
            }
        });
        try {
            await client.start({
                language: typeof params.language === 'string'
                    ? params.language
                    : undefined,
            });
            electron_log_1.default.info('[voice-input] session started', { sessionId });
            return { ok: true, sessionId, requestId: client.requestId };
        }
        catch (error) {
            electron_log_1.default.warn('[voice-input] session start failed', {
                sessionId,
                message: error?.message || String(error),
            });
            disposeSession(sessionId);
            return { ok: false, error: error?.message || '语音识别连接失败' };
        }
    });
    ipcMain.handle('voice-input:send-audio', async (event, params = {}) => {
        options.assertSender?.(event);
        const sessionId = String(params.sessionId || '').trim();
        const session = getOwnedSession(event, sessionId);
        if (!session)
            return { ok: false, error: '语音识别会话不存在' };
        try {
            const audio = toAudioBuffer(params.audio);
            const stats = getPcm16Stats(audio);
            session.audioBytes += audio.length;
            session.audioChunks += audio.length > 0 ? 1 : 0;
            session.audioPeak = Math.max(session.audioPeak, stats.peak);
            session.audioRmsMax = Math.max(session.audioRmsMax, stats.rms);
            if (session.audioChunks === 1) {
                electron_log_1.default.info('[voice-input] first audio chunk sent', {
                    sessionId,
                    bytes: audio.length,
                    peak: stats.peak,
                    rms: stats.rms,
                });
            }
            session.client.sendAudio(audio);
            return { ok: true };
        }
        catch (error) {
            electron_log_1.default.warn('[voice-input] send audio failed', {
                sessionId,
                message: error?.message || String(error),
            });
            return { ok: false, error: error?.message || '发送音频失败' };
        }
    });
    ipcMain.handle('voice-input:finish', async (event, params = {}) => {
        options.assertSender?.(event);
        const sessionId = String(params.sessionId || '').trim();
        const session = getOwnedSession(event, sessionId);
        if (!session)
            return { ok: false, error: '语音识别会话不存在' };
        try {
            const audio = toAudioBuffer(params.audio);
            const stats = getPcm16Stats(audio);
            session.audioBytes += audio.length;
            session.audioChunks += audio.length > 0 ? 1 : 0;
            session.audioPeak = Math.max(session.audioPeak, stats.peak);
            session.audioRmsMax = Math.max(session.audioRmsMax, stats.rms);
            electron_log_1.default.info('[voice-input] finish requested', {
                sessionId,
                finalBytes: audio.length,
                finalPeak: stats.peak,
                finalRms: stats.rms,
                audioBytes: session.audioBytes,
                audioChunks: session.audioChunks,
                audioPeak: session.audioPeak,
                audioRmsMax: session.audioRmsMax,
            });
            session.client.finish(audio);
            return { ok: true };
        }
        catch (error) {
            electron_log_1.default.warn('[voice-input] finish failed', {
                sessionId,
                message: error?.message || String(error),
            });
            return { ok: false, error: error?.message || '结束语音识别失败' };
        }
    });
    ipcMain.handle('voice-input:stop', async (event, params = {}) => {
        options.assertSender?.(event);
        const sessionId = String(params.sessionId || '').trim();
        if (!sessionId)
            return { ok: true };
        if (!getOwnedSession(event, sessionId)) {
            return { ok: false, error: '语音识别会话不存在' };
        }
        electron_log_1.default.info('[voice-input] stop requested', { sessionId });
        disposeSession(sessionId);
        return { ok: true };
    });
    ipcMain.handle('voice-input:cleanup-transcript', async (event, params = {}) => {
        options.assertSender?.(event);
        if (!options.cleanupTranscript) {
            return { ok: false, code: 'model_unavailable', error: '语音整理模型未配置' };
        }
        return (0, voiceTranscriptCleanup_1.cleanupVoiceTranscriptWithModel)({
            text: params.text,
            timeoutMs: params.timeoutMs,
        }, options.cleanupTranscript);
    });
    return () => {
        for (const sessionId of [...sessions.keys()])
            disposeSession(sessionId);
        for (const channel of VOICE_INPUT_CHANNELS)
            ipcMain.removeHandler(channel);
    };
}
//# sourceMappingURL=voiceInputIpc.js.map