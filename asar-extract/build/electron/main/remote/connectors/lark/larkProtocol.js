"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLarkClient = createLarkClient;
exports.createLarkWsClientOptions = createLarkWsClientOptions;
exports.createLarkWsClient = createLarkWsClient;
exports.createLarkEventDispatcher = createLarkEventDispatcher;
exports.extractLarkText = extractLarkText;
exports.extractLarkAttachmentDescriptors = extractLarkAttachmentDescriptors;
exports.downloadLarkAttachment = downloadLarkAttachment;
exports.replyLarkText = replyLarkText;
exports.createLarkMarkdownCard = createLarkMarkdownCard;
exports.replyLarkMarkdown = replyLarkMarkdown;
exports.replyLarkArtifact = replyLarkArtifact;
const Lark = __importStar(require("@larksuiteoapi/node-sdk"));
const promises_1 = __importDefault(require("fs/promises"));
function createLarkClient(config) {
    return new Lark.Client({
        appId: config.appId,
        appSecret: config.appSecret,
    });
}
function createLarkWsClientOptions(config, callbacks) {
    return {
        appId: config.appId,
        appSecret: config.appSecret,
        loggerLevel: Lark.LoggerLevel.info,
        autoReconnect: true,
        source: 'office-raccoon',
        wsConfig: {
            pingTimeout: 10,
        },
        onReady: callbacks.onReady,
        onError: callbacks.onError,
        onReconnecting: callbacks.onReconnecting,
        onReconnected: callbacks.onReconnected,
    };
}
function createLarkWsClient(config, callbacks) {
    return new Lark.WSClient(createLarkWsClientOptions(config, callbacks));
}
function createLarkEventDispatcher(params) {
    return new Lark.EventDispatcher({}).register({
        'im.message.receive_v1': params.onMessage,
    });
}
function extractLarkText(message) {
    try {
        const content = JSON.parse(message.content || '{}');
        if (message.message_type === 'text') {
            return String(content.text || '').trim();
        }
        if (message.message_type === 'post') {
            const zhCn = content.zh_cn || content.en_us || content;
            const parts = [];
            for (const block of zhCn.content || []) {
                for (const item of block || []) {
                    if (item?.tag === 'text' && item.text)
                        parts.push(String(item.text));
                    if (item?.tag === 'a' && item.text)
                        parts.push(String(item.text));
                    if (item?.tag === 'at' && item.user_name)
                        parts.push(`@${item.user_name}`);
                }
            }
            return parts.join('').trim();
        }
    }
    catch {
        return '';
    }
    return '';
}
function sanitizeLarkFilename(filename) {
    const sanitized = filename.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').trim();
    return sanitized || 'lark-file';
}
function readableToBuffer(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on('data', chunk => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        stream.on('end', () => resolve(Buffer.concat(chunks)));
        stream.on('error', reject);
    });
}
async function downloadResponseToBuffer(response) {
    if (Buffer.isBuffer(response))
        return response;
    if (response instanceof Uint8Array)
        return Buffer.from(response);
    if (response && typeof response === 'object') {
        const result = response;
        if (typeof result.getReadableStream === 'function') {
            return readableToBuffer(result.getReadableStream());
        }
        if (Buffer.isBuffer(result.data))
            return result.data;
        if (result.data instanceof Uint8Array)
            return Buffer.from(result.data);
    }
    throw new Error('飞书资源下载失败：未知响应类型');
}
function getHeaderValue(headers, name) {
    if (!headers)
        return undefined;
    const lowerName = name.toLowerCase();
    if (typeof headers.get === 'function') {
        return headers.get(name) || undefined;
    }
    const record = headers;
    const value = record[name] || record[lowerName];
    return Array.isArray(value) ? value[0] : value;
}
function getMimeFromDownloadResponse(response) {
    if (!response || typeof response !== 'object')
        return undefined;
    const headers = response.headers;
    return getHeaderValue(headers, 'content-type')?.split(';')[0]?.trim();
}
function getExtensionFromMime(mime) {
    if (!mime)
        return '';
    if (mime === 'image/png')
        return '.png';
    if (mime === 'image/jpeg')
        return '.jpg';
    if (mime === 'image/gif')
        return '.gif';
    if (mime === 'image/webp')
        return '.webp';
    if (mime === 'application/pdf')
        return '.pdf';
    if (mime === 'text/plain')
        return '.txt';
    if (mime === 'text/markdown')
        return '.md';
    if (mime === 'video/mp4')
        return '.mp4';
    if (mime === 'audio/mpeg')
        return '.mp3';
    return '';
}
function extractLarkAttachmentDescriptors(message) {
    let content;
    try {
        content = JSON.parse(message.content || '{}');
    }
    catch {
        return [];
    }
    if (message.message_type === 'image' && typeof content.image_key === 'string') {
        return [
            {
                type: 'image',
                fileKey: content.image_key,
                name: `lark-image-${content.image_key}.png`,
                resourceType: 'image',
            },
        ];
    }
    if (message.message_type === 'file' && typeof content.file_key === 'string') {
        return [
            {
                type: 'file',
                fileKey: content.file_key,
                name: sanitizeLarkFilename(String(content.file_name || `lark-file-${content.file_key}`)),
                resourceType: 'file',
            },
        ];
    }
    if (message.message_type === 'media' && typeof content.file_key === 'string') {
        return [
            {
                type: 'video',
                fileKey: content.file_key,
                name: sanitizeLarkFilename(String(content.file_name || `lark-video-${content.file_key}.mp4`)),
                resourceType: 'media',
            },
        ];
    }
    if (message.message_type === 'audio' && typeof content.file_key === 'string') {
        return [
            {
                type: 'audio',
                fileKey: content.file_key,
                name: sanitizeLarkFilename(String(content.file_name || `lark-audio-${content.file_key}`)),
                resourceType: 'audio',
            },
        ];
    }
    return [];
}
async function downloadLarkAttachment(params) {
    const response = await params.client.im.v1.messageResource.get({
        path: {
            message_id: params.messageId,
            file_key: params.descriptor.fileKey,
        },
        params: {
            type: params.descriptor.resourceType,
        },
    });
    const mime = getMimeFromDownloadResponse(response);
    const buffer = await downloadResponseToBuffer(response);
    const hasExtension = /\.[A-Za-z0-9]{1,8}$/.test(params.descriptor.name);
    const name = hasExtension
        ? params.descriptor.name
        : `${params.descriptor.name}${getExtensionFromMime(mime)}`;
    return {
        ...params.descriptor,
        name: sanitizeLarkFilename(name),
        mime,
        buffer,
    };
}
async function replyLarkText(params) {
    await params.client.im.v1.message.reply({
        path: {
            message_id: params.messageId,
        },
        data: {
            msg_type: 'text',
            content: JSON.stringify({
                text: params.text,
            }),
            ...(params.uuid ? { uuid: params.uuid } : {}),
        },
    });
}
function createLarkMarkdownCard(text) {
    return {
        schema: '2.0',
        body: {
            elements: [
                {
                    tag: 'markdown',
                    content: text,
                },
            ],
        },
    };
}
async function replyLarkMarkdown(params) {
    await params.client.im.v1.message.reply({
        path: {
            message_id: params.messageId,
        },
        data: {
            msg_type: 'interactive',
            content: JSON.stringify(createLarkMarkdownCard(params.text)),
            ...(params.uuid ? { uuid: params.uuid } : {}),
        },
    });
}
function getLarkFileType(artifact) {
    const lowerName = artifact.name.toLowerCase();
    if (artifact.mime === 'application/pdf' || lowerName.endsWith('.pdf'))
        return 'pdf';
    if (artifact.mime === 'application/msword' ||
        artifact.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        lowerName.endsWith('.doc') ||
        lowerName.endsWith('.docx')) {
        return 'doc';
    }
    if (artifact.mime === 'application/vnd.ms-excel' ||
        artifact.mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        lowerName.endsWith('.xls') ||
        lowerName.endsWith('.xlsx')) {
        return 'xls';
    }
    if (artifact.mime === 'application/vnd.ms-powerpoint' ||
        artifact.mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
        lowerName.endsWith('.ppt') ||
        lowerName.endsWith('.pptx')) {
        return 'ppt';
    }
    if (artifact.mime === 'video/mp4' || lowerName.endsWith('.mp4'))
        return 'mp4';
    return 'stream';
}
async function replyLarkArtifact(params) {
    const file = await promises_1.default.readFile(params.artifact.path);
    if (params.artifact.type === 'image') {
        const response = await params.client.im.v1.image.create({
            data: {
                image_type: 'message',
                image: file,
            },
        });
        const imageKey = response.image_key ||
            response.data?.image_key;
        if (!imageKey)
            throw new Error('飞书图片上传失败：缺少 image_key');
        await params.client.im.v1.message.reply({
            path: {
                message_id: params.messageId,
            },
            data: {
                msg_type: 'image',
                content: JSON.stringify({
                    image_key: imageKey,
                }),
            },
        });
        return;
    }
    const response = await params.client.im.v1.file.create({
        data: {
            file_type: getLarkFileType(params.artifact),
            file_name: params.artifact.name,
            file,
        },
    });
    const fileKey = response.file_key ||
        response.data?.file_key;
    if (!fileKey)
        throw new Error('飞书文件上传失败：缺少 file_key');
    await params.client.im.v1.message.reply({
        path: {
            message_id: params.messageId,
        },
        data: {
            msg_type: 'file',
            content: JSON.stringify({
                file_key: fileKey,
            }),
        },
    });
}
//# sourceMappingURL=larkProtocol.js.map