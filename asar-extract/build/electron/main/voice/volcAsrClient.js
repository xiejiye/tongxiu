"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.VolcAsrClient = void 0;
exports.resolveVolcAsrConfig = resolveVolcAsrConfig;
const node_events_1 = require("node:events");
const node_crypto_1 = require("node:crypto");
const ws_1 = __importDefault(require("ws"));
const electron_log_1 = __importDefault(require("electron-log"));
const volcAsrProtocol_1 = require("./volcAsrProtocol");
const DEFAULT_WS_URL = 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async';
// const DEFAULT_WS_URL = 'wss://code-test.xiaohuanxiong.com/api/web/speech/v2/speech-to-text';
const DEFAULT_RESOURCE_ID = 'volc.seedasr.sauc.duration';
function getVolcAsrLogId(headers) {
    const headerKey = Object.keys(headers).find(key => key.toLowerCase() === 'x-tt-logid');
    if (!headerKey)
        return undefined;
    const rawValue = headers[headerKey];
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    return values.find(value => typeof value === 'string' && value.trim())?.trim();
}
function resolveVolcAsrConfig(env = process.env) {
    const wsUrl = (env.VOLC_ASR_WS_URL || DEFAULT_WS_URL).trim();
    const resourceId = (env.VOLC_ASR_RESOURCE_ID || DEFAULT_RESOURCE_ID).trim();
    const apiKey = (env.VOLC_ASR_API_KEY || env.DOUBAO_ASR_API_KEY || '').trim();
    if (apiKey) {
        return {
            wsUrl,
            resourceId,
            auth: {
                kind: 'apiKey',
                apiKey,
            },
        };
    }
    const appId = (env.VOLC_ASR_APP_ID ||
        env.VOLC_ASR_APPID ||
        env.DOUBAO_ASR_APP_ID ||
        env.DOUBAO_ASR_APPID ||
        '').trim();
    const accessKey = (env.VOLC_ASR_ACCESS_KEY ||
        env.VOLC_ASR_ACCESS_TOKEN ||
        env.VOLC_ASR_AT ||
        env.VOLC_ASR_TOKEN ||
        env.DOUBAO_ASR_ACCESS_KEY ||
        env.DOUBAO_ASR_ACCESS_TOKEN ||
        env.DOUBAO_ASR_AT ||
        env.DOUBAO_ASR_TOKEN ||
        '').trim();
    if (appId && accessKey) {
        return {
            wsUrl,
            resourceId,
            auth: {
                kind: 'legacy',
                appId,
                accessKey,
            },
        };
    }
    return null;
}
function createRequestPayload(options = {}) {
    return {
        user: {
            uid: options.uid || 'office-raccoon-electron',
        },
        audio: {
            format: 'pcm',
            codec: 'raw',
            rate: 16000,
            bits: 16,
            channel: 1,
            language: options.language || 'zh-CN',
        },
        request: {
            model_name: 'bigmodel',
            enable_itn: true,
            enable_punc: true,
            enable_ddc: true,
            enable_nonstream: true,
            show_utterances: true,
            result_type: 'full',
            end_window_size: 800,
            ...(options.request || {}),
        },
    };
}
function getTranscript(payload) {
    const text = typeof payload?.result?.text === 'string' ? payload.result.text : '';
    if (!text)
        return null;
    const utterances = payload.result?.utterances;
    const definite = Array.isArray(utterances) && utterances.length > 0
        ? utterances.some(item => item?.definite === true)
        : undefined;
    return { text, definite };
}
function normalizeError(error) {
    if (error instanceof Error && error.message)
        return error.message;
    if (typeof error === 'string')
        return error;
    return '语音识别连接失败';
}
class VolcAsrClient extends node_events_1.EventEmitter {
    config;
    requestId;
    socket = null;
    closed = false;
    sentAudioBytes = 0;
    lastTranscriptText = '';
    logId;
    constructor(config) {
        super();
        this.config = config;
        this.requestId = (0, node_crypto_1.randomUUID)();
    }
    start(options = {}) {
        if (this.socket) {
            return Promise.resolve();
        }
        const headers = {
            'X-Api-Resource-Id': this.config.resourceId,
            'X-Api-Request-Id': this.requestId,
            'X-Api-Connect-Id': this.requestId,
            'X-Api-Sequence': '-1',
        };
        if (this.config.auth.kind === 'apiKey') {
            headers['X-Api-Key'] = this.config.auth.apiKey;
        }
        else {
            headers['X-Api-App-Key'] = this.config.auth.appId;
            headers['X-Api-Access-Key'] = this.config.auth.accessKey;
        }
        return new Promise((resolve, reject) => {
            const socket = new ws_1.default(this.config.wsUrl, { headers });
            this.socket = socket;
            socket.once('upgrade', response => {
                this.logId = getVolcAsrLogId(response.headers);
                electron_log_1.default.info('[voice-input] ASR handshake response', {
                    requestId: this.requestId,
                    logId: this.logId,
                });
            });
            socket.once('open', () => {
                try {
                    socket.send((0, volcAsrProtocol_1.buildFullClientRequest)(createRequestPayload(options)));
                    this.emitEvent({
                        type: 'status',
                        status: 'open',
                        requestId: this.requestId,
                        logId: this.logId,
                    });
                    resolve();
                }
                catch (error) {
                    reject(error);
                }
            });
            socket.on('message', data => {
                this.handleMessage(data);
            });
            socket.once('error', error => {
                const message = normalizeError(error);
                this.emitEvent({
                    type: 'error',
                    message,
                    requestId: this.requestId,
                    logId: this.logId,
                });
                reject(new Error(message));
            });
            socket.once('close', (code, reason) => {
                this.closed = true;
                this.emitEvent({
                    type: 'status',
                    status: 'closed',
                    requestId: this.requestId,
                    logId: this.logId,
                    code,
                    reason: reason?.toString('utf8') || undefined,
                });
            });
        });
    }
    sendAudio(audio, options = {}) {
        const socket = this.socket;
        if (!socket || socket.readyState !== ws_1.default.OPEN || this.closed) {
            throw new Error('语音识别连接尚未建立');
        }
        const payload = Buffer.from(audio);
        if (payload.length > 0) {
            this.sentAudioBytes += payload.length;
        }
        if (options.last && this.sentAudioBytes === 0 && payload.length === 0) {
            return;
        }
        socket.send((0, volcAsrProtocol_1.buildAudioOnlyRequest)(payload, { last: options.last }));
    }
    finish(audio) {
        const finalAudio = Buffer.from(audio || []);
        if (finalAudio.length > 0) {
            this.sendAudio(finalAudio);
        }
        this.sendAudio(Buffer.alloc(0), { last: true });
    }
    close() {
        this.closed = true;
        const socket = this.socket;
        this.socket = null;
        if (socket && socket.readyState !== ws_1.default.CLOSED) {
            socket.close();
        }
    }
    handleMessage(data) {
        try {
            const message = (0, volcAsrProtocol_1.parseVolcAsrMessage)(data);
            if (message.type === 'error') {
                this.emitEvent({
                    type: 'error',
                    code: message.code,
                    message: message.message || '语音识别服务返回错误',
                    requestId: this.requestId,
                    logId: this.logId,
                });
                return;
            }
            const transcript = getTranscript(message.payload);
            if (!transcript) {
                const payload = message.payload;
                electron_log_1.default.info('[voice-input] ASR response without transcript', {
                    requestId: this.requestId,
                    final: message.final,
                    payloadKeys: payload && typeof payload === 'object' ? Object.keys(payload).slice(0, 8) : [],
                    resultKeys: payload?.result && typeof payload.result === 'object'
                        ? Object.keys(payload.result).slice(0, 8)
                        : [],
                    code: payload?.code || payload?.Code,
                    message: payload?.message || payload?.Message,
                });
                return;
            }
            if (transcript.text === this.lastTranscriptText && !message.final)
                return;
            this.lastTranscriptText = transcript.text;
            this.emitEvent({
                type: 'transcript',
                text: transcript.text,
                final: message.final,
                definite: transcript.definite,
                requestId: this.requestId,
            });
        }
        catch (error) {
            this.emitEvent({
                type: 'error',
                message: normalizeError(error),
                requestId: this.requestId,
                logId: this.logId,
            });
        }
    }
    emitEvent(event) {
        this.emit('event', event);
    }
}
exports.VolcAsrClient = VolcAsrClient;
exports.__test__ = {
    createRequestPayload,
    getTranscript,
    getVolcAsrLogId,
};
//# sourceMappingURL=volcAsrClient.js.map