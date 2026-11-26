"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOPIC_ROBOT = void 0;
exports.createDingtalkClient = createDingtalkClient;
exports.parseDingtalkRobotMessage = parseDingtalkRobotMessage;
exports.isDingtalkGroupMessage = isDingtalkGroupMessage;
exports.extractDingtalkText = extractDingtalkText;
exports.extractDingtalkAttachmentDescriptors = extractDingtalkAttachmentDescriptors;
exports.splitDingtalkText = splitDingtalkText;
exports.isDingtalkSessionWebhookUsable = isDingtalkSessionWebhookUsable;
exports.replyDingtalkText = replyDingtalkText;
exports.downloadDingtalkAttachment = downloadDingtalkAttachment;
exports.replyDingtalkArtifact = replyDingtalkArtifact;
const promises_1 = __importDefault(require("fs/promises"));
const fs_1 = require("fs");
const net_1 = require("net");
const path_1 = __importDefault(require("path"));
const dingtalk_stream_1 = require("dingtalk-stream");
Object.defineProperty(exports, "TOPIC_ROBOT", { enumerable: true, get: function () { return dingtalk_stream_1.TOPIC_ROBOT; } });
const security_1 = require("../../security");
const DINGTALK_API = 'https://api.dingtalk.com';
const DINGTALK_OAPI = 'https://oapi.dingtalk.com';
const MAX_REPLY_TEXT_LENGTH = 1800;
const MAX_OUTBOUND_FILE_BYTES = 20 * 1024 * 1024;
const DINGTALK_FETCH_TIMEOUT_MS = 30_000;
function asRecord(value) {
    if (!value)
        return null;
    if (typeof value === 'object')
        return value;
    if (typeof value !== 'string')
        return null;
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? parsed : null;
    }
    catch {
        return null;
    }
}
function resolveContent(message) {
    const typedPayload = asRecord(message[String(message.msgtype || '')]);
    return asRecord(message.content) || typedPayload || {};
}
function safeHttpsUrl(value, allowedHosts) {
    const url = new URL(value);
    if (url.protocol !== 'https:')
        throw new Error('钉钉返回了不安全的下载或回复地址');
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || (0, net_1.isIP)(hostname) !== 0) {
        throw new Error('钉钉返回了无效的 IP 地址');
    }
    if (allowedHosts && !allowedHosts.has(hostname)) {
        throw new Error('钉钉回复地址不在允许的域名内');
    }
    return url;
}
async function readJsonResponse(response) {
    const text = await response.text();
    let payload = {};
    try {
        payload = text ? JSON.parse(text) : {};
    }
    catch {
        payload = { message: text };
    }
    if (!response.ok || payload?.errcode || payload?.success === false) {
        throw new Error(payload?.message || payload?.errmsg || `钉钉接口请求失败（HTTP ${response.status}）`);
    }
    return payload;
}
function createDingtalkClient(params) {
    return new dingtalk_stream_1.DWClient({
        clientId: params.clientId,
        clientSecret: params.clientSecret,
        keepAlive: true,
        debug: false,
    });
}
function parseDingtalkRobotMessage(data) {
    try {
        const parsed = JSON.parse(data);
        return parsed && typeof parsed === 'object' ? parsed : null;
    }
    catch {
        return null;
    }
}
function isDingtalkGroupMessage(message) {
    return String(message.conversationType || '') === '2';
}
function extractDingtalkText(message) {
    if (message.msgtype === 'text' || message.msgtype === 'markdown') {
        return String(message.text?.content || '').trim();
    }
    if (message.msgtype === 'richText') {
        const content = resolveContent(message);
        const items = Array.isArray(content.richText)
            ? content.richText
            : Array.isArray(message.richText?.richTextList)
                ? message.richText?.richTextList
                : [];
        return items
            .map(item => (asRecord(item)?.text ? String(asRecord(item)?.text) : ''))
            .join('')
            .trim();
    }
    if (message.msgtype === 'audio') {
        return String(resolveContent(message).recognition || '').trim();
    }
    return '';
}
function extractDingtalkAttachmentDescriptors(message) {
    const descriptors = [];
    const seen = new Set();
    const append = (value, fallbackType, fallbackName) => {
        const record = asRecord(value);
        if (!record)
            return;
        const downloadCodes = [record.downloadCode, record.pictureDownloadCode, record.download_code]
            .map(value => String(value || '').trim())
            .filter((value, index, values) => value && values.indexOf(value) === index);
        const downloadCode = downloadCodes[0];
        if (downloadCode && !seen.has(downloadCode)) {
            seen.add(downloadCode);
            const itemType = String(record.type || message.msgtype || '');
            const type = itemType === 'picture' || itemType === 'image' ? 'image' : fallbackType;
            const rawName = String(record.fileName || record.name || fallbackName);
            descriptors.push({
                downloadCode,
                downloadCodes,
                name: (0, security_1.sanitizeExternalFilename)(rawName, fallbackName),
                type,
            });
        }
        const richText = Array.isArray(record.richText) ? record.richText : [];
        richText.forEach(item => append(item, 'image', `dingtalk-image-${message.msgId || 'unknown'}.jpg`));
    };
    const isImageMessage = message.msgtype === 'picture' || message.msgtype === 'image';
    const fallbackName = isImageMessage
        ? `dingtalk-image-${message.msgId || 'unknown'}.jpg`
        : String(message.file?.fileName || `dingtalk-file-${message.msgId || 'unknown'}`);
    append(resolveContent(message), isImageMessage ? 'image' : 'file', fallbackName);
    append(message.picture, 'image', `dingtalk-image-${message.msgId || 'unknown'}.jpg`);
    append(message.image, 'image', `dingtalk-image-${message.msgId || 'unknown'}.jpg`);
    const legacyRichText = Array.isArray(message.richText?.richTextList)
        ? message.richText?.richTextList
        : [];
    legacyRichText.forEach(item => append(item, 'image', `dingtalk-image-${message.msgId || 'unknown'}.jpg`));
    return descriptors;
}
function splitDingtalkText(text, maxLength = MAX_REPLY_TEXT_LENGTH) {
    const normalized = text.trim();
    if (!normalized)
        return [];
    const chunks = [];
    let remaining = normalized;
    while (remaining.length > maxLength) {
        let splitAt = remaining.lastIndexOf('\n', maxLength);
        if (splitAt < Math.floor(maxLength / 2))
            splitAt = maxLength;
        chunks.push(remaining.slice(0, splitAt).trim());
        remaining = remaining.slice(splitAt).trim();
    }
    if (remaining)
        chunks.push(remaining);
    return chunks;
}
function isDingtalkSessionWebhookUsable(context, now = Date.now()) {
    if (!context.sessionWebhook)
        return false;
    try {
        safeHttpsUrl(context.sessionWebhook, new Set(['api.dingtalk.com', 'oapi.dingtalk.com']));
    }
    catch {
        return false;
    }
    const expiresAt = Number(context.sessionWebhookExpiredTime) || 0;
    return !expiresAt || expiresAt > now + 5_000;
}
async function postSessionWebhook(context, accessToken, body) {
    const url = safeHttpsUrl(context.sessionWebhook, new Set(['api.dingtalk.com', 'oapi.dingtalk.com']));
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-acs-dingtalk-access-token': accessToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DINGTALK_FETCH_TIMEOUT_MS),
    });
    return readJsonResponse(response);
}
async function postProactiveMessage(context, accessToken, msgKey, msgParam) {
    const direct = context.conversationType === 'direct';
    const endpoint = direct
        ? `${DINGTALK_API}/v1.0/robot/oToMessages/batchSend`
        : `${DINGTALK_API}/v1.0/robot/groupMessages/send`;
    const body = {
        robotCode: context.robotCode,
        msgKey,
        msgParam: JSON.stringify(msgParam),
        ...(direct
            ? { userIds: [context.senderStaffId] }
            : { openConversationId: context.conversationId }),
    };
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-acs-dingtalk-access-token': accessToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DINGTALK_FETCH_TIMEOUT_MS),
    });
    return readJsonResponse(response);
}
async function replyDingtalkText(params) {
    for (const chunk of splitDingtalkText(params.text)) {
        if (isDingtalkSessionWebhookUsable(params.context)) {
            await postSessionWebhook(params.context, params.accessToken, {
                msgtype: 'text',
                text: { content: chunk },
            });
        }
        else {
            await postProactiveMessage(params.context, params.accessToken, 'sampleText', {
                content: chunk,
            });
        }
    }
}
async function downloadDingtalkAttachment(params) {
    const response = await fetch(`${DINGTALK_API}/v1.0/robot/messageFiles/download`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-acs-dingtalk-access-token': params.accessToken,
        },
        body: JSON.stringify({
            downloadCode: params.descriptor.downloadCode,
            robotCode: params.robotCode,
        }),
        signal: AbortSignal.timeout(DINGTALK_FETCH_TIMEOUT_MS),
    });
    const payload = await readJsonResponse(response);
    const downloadUrl = String(payload?.downloadUrl || '');
    if (!downloadUrl)
        throw new Error('钉钉附件下载失败：缺少 downloadUrl');
    const fileResponse = await fetch(safeHttpsUrl(downloadUrl), {
        signal: AbortSignal.timeout(DINGTALK_FETCH_TIMEOUT_MS),
    });
    if (!fileResponse.ok)
        throw new Error(`钉钉附件下载失败（HTTP ${fileResponse.status}）`);
    const contentLength = Number(fileResponse.headers.get('content-length')) || 0;
    if (contentLength > params.maxBytes)
        throw new Error('钉钉附件超过大小限制');
    if (!fileResponse.body)
        throw new Error('钉钉附件下载失败：响应内容为空');
    const mime = fileResponse.headers.get('content-type') || (0, security_1.getMimeFromFilename)(params.descriptor.name);
    return { stream: fileResponse.body, mime, contentLength };
}
async function replyDingtalkArtifact(params) {
    const linkStats = await promises_1.default.lstat(params.artifact.path);
    if (linkStats.isSymbolicLink())
        throw new Error('生成文件不能为符号链接');
    const handle = await promises_1.default.open(params.artifact.path, fs_1.constants.O_RDONLY | (fs_1.constants.O_NOFOLLOW ?? 0));
    let bytes;
    try {
        const stats = await handle.stat();
        if (!stats.isFile())
            throw new Error('生成文件不存在');
        if (stats.size > MAX_OUTBOUND_FILE_BYTES) {
            throw new Error('生成文件超过钉钉 20MB 上传限制');
        }
        bytes = await handle.readFile();
    }
    finally {
        await handle.close();
    }
    const fileName = (0, security_1.sanitizeExternalFilename)(params.artifact.name || path_1.default.basename(params.artifact.path), 'generated-file');
    const mediaType = params.artifact.type === 'image' ? 'image' : 'file';
    const form = new FormData();
    form.append('media', new Blob([new Uint8Array(bytes)], {
        type: params.artifact.mime || (0, security_1.getMimeFromFilename)(fileName),
    }), fileName);
    const uploadResponse = await fetch(`${DINGTALK_OAPI}/media/upload?access_token=${encodeURIComponent(params.accessToken)}&type=${mediaType}`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(DINGTALK_FETCH_TIMEOUT_MS),
    });
    const upload = await readJsonResponse(uploadResponse);
    const mediaId = String(upload?.media_id || '');
    if (!mediaId)
        throw new Error('钉钉文件上传失败：缺少 media_id');
    const fileType = path_1.default.extname(fileName).replace(/^\./, '') || 'file';
    if (isDingtalkSessionWebhookUsable(params.context)) {
        await postSessionWebhook(params.context, params.accessToken, {
            msgtype: 'file',
            file: { mediaId, fileName, fileType },
        });
        return;
    }
    await postProactiveMessage(params.context, params.accessToken, 'sampleFile', {
        mediaId,
        fileName,
        fileType,
    });
}
//# sourceMappingURL=dingtalkProtocol.js.map