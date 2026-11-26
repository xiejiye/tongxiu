"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createWecomClientOptions = createWecomClientOptions;
exports.createWecomWsClient = createWecomWsClient;
exports.extractWecomText = extractWecomText;
exports.extractWecomInboundContent = extractWecomInboundContent;
exports.parseWecomInboundMessage = parseWecomInboundMessage;
exports.parseWecomTextMessage = parseWecomTextMessage;
exports.downloadWecomAttachment = downloadWecomAttachment;
exports.sendWecomArtifact = sendWecomArtifact;
exports.normalizeWecomReplyText = normalizeWecomReplyText;
const aibot_node_sdk_1 = require("@wecom/aibot-node-sdk");
const electron_log_1 = __importDefault(require("electron-log"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const MAX_REPLY_BYTES = 20_000;
const MAX_WECOM_MEDIA_BYTES = 100 * 512 * 1024;
function createWecomClientOptions(config) {
    return {
        botId: config.botId,
        secret: config.secret,
        maxReconnectAttempts: -1,
        logger: {
            debug: () => { },
            info: (message, ...args) => electron_log_1.default.info(`[wecom-sdk] ${message}`, ...args),
            warn: (message, ...args) => electron_log_1.default.warn(`[wecom-sdk] ${message}`, ...args),
            error: (message, ...args) => electron_log_1.default.error(`[wecom-sdk] ${message}`, ...args),
        },
    };
}
function createWecomWsClient(config) {
    return new aibot_node_sdk_1.WSClient(createWecomClientOptions(config));
}
function extractWecomText(frame) {
    return String(frame.body?.text?.content || '').trim();
}
function extractWecomInboundContent(frame) {
    const body = frame.body;
    const messageId = String(body?.msgid || '').trim() || 'unknown';
    const attachments = [];
    let text = '';
    if (body?.msgtype === 'text') {
        text = String(body.text?.content || '').trim();
    }
    else if (body?.msgtype === 'voice') {
        text = String(body.voice?.content || '').trim();
    }
    else if (body?.msgtype === 'image') {
        const image = body.image;
        if (image?.url) {
            attachments.push({
                type: 'image',
                url: image.url,
                aesKey: image.aeskey,
                fallbackName: `wecom-image-${messageId}.jpg`,
            });
        }
    }
    else if (body?.msgtype === 'file') {
        const file = body.file;
        if (file?.url) {
            attachments.push({
                type: 'file',
                url: file.url,
                aesKey: file.aeskey,
                fallbackName: `wecom-file-${messageId}`,
            });
        }
    }
    else if (body?.msgtype === 'video') {
        const video = body.video;
        if (video?.url) {
            attachments.push({
                type: 'video',
                url: video.url,
                aesKey: video.aeskey,
                fallbackName: `wecom-video-${messageId}.mp4`,
            });
        }
    }
    else if (body?.msgtype === 'mixed') {
        const items = body.mixed?.msg_item || [];
        const textParts = [];
        for (const [index, item] of items.entries()) {
            if (item.msgtype === 'text' && item.text?.content) {
                textParts.push(item.text.content.trim());
            }
            else if (item.msgtype === 'image' && item.image?.url) {
                attachments.push({
                    type: 'image',
                    url: item.image.url,
                    aesKey: item.image.aeskey,
                    fallbackName: `wecom-image-${messageId}-${index + 1}.jpg`,
                });
            }
        }
        text = textParts.filter(Boolean).join('\n');
    }
    return { text, attachments };
}
function parseWecomInboundMessage(frame, botId) {
    const body = frame.body;
    const callbackBotId = String(body?.aibotid || '').trim();
    if (callbackBotId && callbackBotId !== botId)
        return undefined;
    const messageId = String(body?.msgid || '').trim();
    const senderId = String(body?.from?.userid || '').trim();
    const conversationType = body?.chattype === 'group' ? 'group' : 'direct';
    const platformConversationId = conversationType === 'group' ? String(body?.chatid || '').trim() : senderId;
    const content = extractWecomInboundContent(frame);
    if (!messageId ||
        !senderId ||
        !platformConversationId ||
        (!content.text && content.attachments.length === 0)) {
        return undefined;
    }
    return {
        messageId,
        senderId,
        conversationType,
        platformConversationId,
        externalConversationId: `${botId}:${conversationType}:${platformConversationId}`,
        trustLevel: conversationType === 'group' ? 'group_bot' : 'bound_connector',
        ...content,
    };
}
function parseWecomTextMessage(frame, botId) {
    return parseWecomInboundMessage(frame, botId);
}
async function downloadWecomAttachment(params) {
    const downloaded = await params.client.downloadFile(params.descriptor.url, params.descriptor.aesKey);
    return {
        type: params.descriptor.type,
        name: downloaded.filename?.trim() || params.descriptor.fallbackName,
        buffer: downloaded.buffer,
    };
}
function getWecomMediaType(artifact) {
    if (artifact.type === 'image')
        return 'image';
    if (artifact.type === 'audio' && path_1.default.extname(artifact.name).toLowerCase() === '.amr') {
        return 'voice';
    }
    if (artifact.type === 'video')
        return 'video';
    return 'file';
}
async function sendWecomArtifact(params) {
    const buffer = await promises_1.default.readFile(params.artifact.path);
    if (buffer.length > MAX_WECOM_MEDIA_BYTES) {
        throw new Error('企业微信单个媒体文件不能超过 50 MB');
    }
    const mediaType = getWecomMediaType(params.artifact);
    const filename = path_1.default.basename(params.artifact.name || params.artifact.path);
    const uploaded = await params.client.uploadMedia(buffer, {
        type: mediaType,
        filename,
    });
    return params.client.sendMediaMessage(params.targetId, mediaType, uploaded.media_id, mediaType === 'video' ? { title: filename } : undefined);
}
function normalizeWecomReplyText(text) {
    const normalized = text.trim() || '任务已完成。';
    if (Buffer.byteLength(normalized, 'utf8') <= MAX_REPLY_BYTES)
        return normalized;
    const suffix = '\n\n（内容过长，已截断）';
    let low = 0;
    let high = normalized.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        const candidate = `${normalized.slice(0, middle).trimEnd()}${suffix}`;
        if (Buffer.byteLength(candidate, 'utf8') <= MAX_REPLY_BYTES)
            low = middle;
        else
            high = middle - 1;
    }
    return `${normalized.slice(0, low).trimEnd()}${suffix}`;
}
//# sourceMappingURL=wecomProtocol.js.map