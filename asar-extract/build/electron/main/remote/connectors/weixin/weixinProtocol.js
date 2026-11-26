"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WeixinTypingStatus = void 0;
exports.fetchWeixinQrCode = fetchWeixinQrCode;
exports.pollWeixinQrStatus = pollWeixinQrStatus;
exports.getWeixinUpdates = getWeixinUpdates;
exports.sendWeixinText = sendWeixinText;
exports.sendWeixinArtifact = sendWeixinArtifact;
exports.getWeixinConfig = getWeixinConfig;
exports.sendWeixinTyping = sendWeixinTyping;
exports.downloadWeixinAttachment = downloadWeixinAttachment;
exports.extractWeixinText = extractWeixinText;
const crypto_1 = __importDefault(require("crypto"));
const promises_1 = __importDefault(require("fs/promises"));
const ILINK_APP_ID = 'bot';
const ILINK_APP_CLIENT_VERSION = '132099';
const DEFAULT_BOT_AGENT = 'OfficeRaccoon/0.1.0';
const DEFAULT_API_BASE_URL = 'https://ilinkai.weixin.qq.com';
const DEFAULT_CDN_BASE_URL = 'https://novac2c.cdn.weixin.qq.com/c2c';
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_LONG_POLL_TIMEOUT_MS = 35000;
const CDN_UPLOAD_MAX_RETRIES = 3;
const WeixinUploadMediaType = {
    IMAGE: 1,
    VIDEO: 2,
    FILE: 3,
    VOICE: 4,
};
exports.WeixinTypingStatus = {
    TYPING: 1,
    CANCEL: 2,
};
function ensureTrailingSlash(value) {
    return value.endsWith('/') ? value : `${value}/`;
}
function randomWechatUin() {
    const uint32 = crypto_1.default.randomBytes(4).readUInt32BE(0);
    return Buffer.from(String(uint32), 'utf-8').toString('base64');
}
function buildBaseInfo() {
    return {
        channel_version: '2.4.3',
        bot_agent: DEFAULT_BOT_AGENT,
    };
}
function getMimeFromFilename(filename) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.pdf'))
        return 'application/pdf';
    if (lower.endsWith('.doc'))
        return 'application/msword';
    if (lower.endsWith('.docx')) {
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (lower.endsWith('.xls'))
        return 'application/vnd.ms-excel';
    if (lower.endsWith('.xlsx')) {
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    if (lower.endsWith('.ppt'))
        return 'application/vnd.ms-powerpoint';
    if (lower.endsWith('.pptx')) {
        return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    }
    if (lower.endsWith('.txt'))
        return 'text/plain';
    if (lower.endsWith('.csv'))
        return 'text/csv';
    if (lower.endsWith('.zip'))
        return 'application/zip';
    if (lower.endsWith('.png'))
        return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
        return 'image/jpeg';
    if (lower.endsWith('.gif'))
        return 'image/gif';
    if (lower.endsWith('.webp'))
        return 'image/webp';
    if (lower.endsWith('.mp3'))
        return 'audio/mpeg';
    if (lower.endsWith('.wav'))
        return 'audio/wav';
    if (lower.endsWith('.mp4'))
        return 'video/mp4';
    return 'application/octet-stream';
}
function encryptAesEcb(buffer, key) {
    const cipher = crypto_1.default.createCipheriv('aes-128-ecb', key, null);
    return Buffer.concat([cipher.update(buffer), cipher.final()]);
}
function aesEcbPaddedSize(plaintextSize) {
    return Math.ceil((plaintextSize + 1) / 16) * 16;
}
function buildCdnDownloadUrl(encryptedQueryParam, cdnBaseUrl = DEFAULT_CDN_BASE_URL) {
    return `${cdnBaseUrl}/download?encrypted_query_param=${encodeURIComponent(encryptedQueryParam)}`;
}
function buildCdnUploadUrl(params) {
    return `${params.cdnBaseUrl || DEFAULT_CDN_BASE_URL}/upload?encrypted_query_param=${encodeURIComponent(params.uploadParam)}&filekey=${encodeURIComponent(params.filekey)}`;
}
function getCdnUrl(media, cdnBaseUrl) {
    if (media.full_url)
        return media.full_url;
    if (media.encrypt_query_param) {
        return buildCdnDownloadUrl(media.encrypt_query_param, cdnBaseUrl);
    }
    return '';
}
function parseAesKey(aesKeyBase64, label) {
    const decoded = Buffer.from(aesKeyBase64, 'base64');
    if (decoded.length === 16)
        return decoded;
    if (decoded.length === 32 && /^[0-9a-fA-F]{32}$/.test(decoded.toString('ascii'))) {
        return Buffer.from(decoded.toString('ascii'), 'hex');
    }
    throw new Error(`${label}: invalid aes_key length ${decoded.length}`);
}
function decryptAesEcb(buffer, aesKeyBase64, label) {
    const key = parseAesKey(aesKeyBase64, label);
    const decipher = crypto_1.default.createDecipheriv('aes-128-ecb', key, null);
    decipher.setAutoPadding(true);
    return Buffer.concat([decipher.update(buffer), decipher.final()]);
}
async function downloadCdnBuffer(media, label, cdnBaseUrl) {
    const url = getCdnUrl(media, cdnBaseUrl);
    if (!url)
        throw new Error(`${label}: missing CDN url`);
    const response = await fetch(url);
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`${label}: CDN download failed ${response.status} ${body}`);
    }
    return Buffer.from(await response.arrayBuffer());
}
async function downloadMaybeEncryptedMedia(params) {
    const raw = await downloadCdnBuffer(params.media, params.label, params.cdnBaseUrl);
    return params.aesKeyBase64 ? decryptAesEcb(raw, params.aesKeyBase64, params.label) : raw;
}
function hasDownloadableMedia(media) {
    return Boolean(media?.full_url || media?.encrypt_query_param);
}
function pickWeixinMediaItem(message) {
    const items = message.item_list || [];
    return (items.find(item => item.type === 2 && hasDownloadableMedia(item.image_item?.media)) ||
        items.find(item => item.type === 5 && hasDownloadableMedia(item.video_item?.media)) ||
        items.find(item => item.type === 4 && hasDownloadableMedia(item.file_item?.media)) ||
        items.find(item => item.type === 3 && hasDownloadableMedia(item.voice_item?.media)));
}
function buildCommonHeaders() {
    return {
        'iLink-App-Id': ILINK_APP_ID,
        'iLink-App-ClientVersion': ILINK_APP_CLIENT_VERSION,
    };
}
function buildHeaders(token) {
    return {
        'Content-Type': 'application/json',
        AuthorizationType: 'ilink_bot_token',
        'X-WECHAT-UIN': randomWechatUin(),
        ...buildCommonHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
}
async function requestText(params) {
    const base = ensureTrailingSlash(params.baseUrl);
    const url = new URL(params.endpoint, base);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
        const response = await fetch(url.toString(), {
            method: params.method,
            headers: params.method === 'GET' ? buildCommonHeaders() : buildHeaders(params.token),
            body: params.method === 'POST'
                ? JSON.stringify({
                    ...(params.body && typeof params.body === 'object' ? params.body : {}),
                    ...(params.includeBaseInfo ? { base_info: buildBaseInfo() } : {}),
                })
                : undefined,
            signal: controller.signal,
        });
        const text = await response.text();
        if (!response.ok) {
            throw new Error(`${params.method} ${url.pathname} ${response.status}: ${text}`);
        }
        return text;
    }
    finally {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
    }
}
async function requestCdnUpload(params) {
    const uploadUrl = params.uploadFullUrl?.trim()
        ? params.uploadFullUrl.trim()
        : params.uploadParam
            ? buildCdnUploadUrl({
                uploadParam: params.uploadParam,
                filekey: params.filekey,
                cdnBaseUrl: params.cdnBaseUrl,
            })
            : '';
    if (!uploadUrl)
        throw new Error(`${params.label}: CDN upload url missing`);
    const ciphertext = encryptAesEcb(params.buffer, params.aeskey);
    let lastError;
    for (let attempt = 1; attempt <= CDN_UPLOAD_MAX_RETRIES; attempt += 1) {
        try {
            const response = await fetch(uploadUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/octet-stream',
                },
                body: new Uint8Array(ciphertext),
            });
            if (response.status >= 400 && response.status < 500) {
                const message = response.headers.get('x-error-message') || (await response.text());
                throw new Error(`CDN upload client error ${response.status}: ${message}`);
            }
            if (response.status !== 200) {
                const message = response.headers.get('x-error-message') || `status ${response.status}`;
                throw new Error(`CDN upload server error: ${message}`);
            }
            const downloadParam = response.headers.get('x-encrypted-param') || undefined;
            if (!downloadParam)
                throw new Error('CDN upload response missing x-encrypted-param');
            return { downloadParam };
        }
        catch (error) {
            lastError = error;
            if (error instanceof Error && error.message.includes('client error'))
                throw error;
            if (attempt < CDN_UPLOAD_MAX_RETRIES)
                continue;
        }
    }
    throw lastError instanceof Error
        ? lastError
        : new Error(`CDN upload failed after ${CDN_UPLOAD_MAX_RETRIES} attempts`);
}
async function fetchWeixinQrCode() {
    const raw = await requestText({
        method: 'POST',
        baseUrl: DEFAULT_API_BASE_URL,
        endpoint: 'ilink/bot/get_bot_qrcode?bot_type=3',
        body: {
            local_token_list: [],
        },
    });
    const parsed = JSON.parse(raw);
    return {
        sessionKey: crypto_1.default.randomUUID(),
        qrcodeUrl: parsed.qrcode_img_content,
        qrcode: parsed.qrcode || '',
        message: parsed.qrcode_img_content ? '请用手机微信扫码连接。' : '二维码生成失败。',
    };
}
async function pollWeixinQrStatus(session) {
    const baseUrl = session.currentApiBaseUrl || DEFAULT_API_BASE_URL;
    const raw = await requestText({
        method: 'GET',
        baseUrl,
        endpoint: `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(session.qrcode)}`,
        timeoutMs: DEFAULT_LONG_POLL_TIMEOUT_MS,
    });
    const parsed = JSON.parse(raw);
    const status = parsed.status || 'wait';
    if (status === 'scaned_but_redirect' && parsed.redirect_host) {
        session.currentApiBaseUrl = `https://${parsed.redirect_host}`;
    }
    if (status === 'confirmed' && parsed.ilink_bot_id && parsed.bot_token) {
        return {
            status,
            connected: true,
            account: {
                accountId: parsed.ilink_bot_id,
                token: parsed.bot_token,
                baseUrl: parsed.baseurl || session.currentApiBaseUrl || DEFAULT_API_BASE_URL,
                userId: parsed.ilink_user_id,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            },
            message: '微信机器人已连接。',
        };
    }
    return {
        status,
        connected: false,
        message: status === 'scaned'
            ? '已扫码，请在手机微信确认。'
            : status === 'expired'
                ? '二维码已过期，请重新生成。'
                : status === 'binded_redirect'
                    ? '此微信机器人已连接过。'
                    : '等待微信扫码。',
    };
}
async function getWeixinUpdates(params) {
    try {
        const raw = await requestText({
            method: 'POST',
            baseUrl: params.account.baseUrl,
            endpoint: 'ilink/bot/getupdates',
            body: {
                get_updates_buf: params.getUpdatesBuf || '',
            },
            includeBaseInfo: true,
            token: params.account.token,
            timeoutMs: params.timeoutMs ?? DEFAULT_LONG_POLL_TIMEOUT_MS,
            signal: params.signal,
        });
        return JSON.parse(raw);
    }
    catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            return { ret: 0, msgs: [], get_updates_buf: params.getUpdatesBuf };
        }
        throw error;
    }
}
async function sendWeixinText(params) {
    const clientId = `office-raccoon-${crypto_1.default.randomUUID()}`;
    await requestText({
        method: 'POST',
        baseUrl: params.account.baseUrl,
        endpoint: 'ilink/bot/sendmessage',
        body: {
            msg: {
                from_user_id: '',
                to_user_id: params.toUserId,
                client_id: clientId,
                message_type: 2,
                message_state: 2,
                context_token: params.contextToken,
                item_list: params.text
                    ? [
                        {
                            type: 1,
                            text_item: {
                                text: params.text,
                            },
                        },
                    ]
                    : undefined,
            },
        },
        includeBaseInfo: true,
        token: params.account.token,
    });
    return { messageId: clientId };
}
async function getWeixinUploadUrl(params) {
    const raw = await requestText({
        method: 'POST',
        baseUrl: params.account.baseUrl,
        endpoint: 'ilink/bot/getuploadurl',
        body: {
            filekey: params.filekey,
            media_type: params.mediaType,
            to_user_id: params.toUserId,
            rawsize: params.rawsize,
            rawfilemd5: params.rawfilemd5,
            filesize: params.filesize,
            no_need_thumb: true,
            aeskey: params.aeskey,
        },
        includeBaseInfo: true,
        token: params.account.token,
    });
    return JSON.parse(raw);
}
async function uploadWeixinArtifactToCdn(params) {
    const plaintext = await promises_1.default.readFile(params.artifact.path);
    const filekey = crypto_1.default.randomBytes(16).toString('hex');
    const aeskey = crypto_1.default.randomBytes(16);
    const rawfilemd5 = crypto_1.default.createHash('md5').update(plaintext).digest('hex');
    const uploadUrl = await getWeixinUploadUrl({
        account: params.account,
        toUserId: params.toUserId,
        filekey,
        mediaType: params.mediaType,
        rawsize: plaintext.length,
        rawfilemd5,
        filesize: aesEcbPaddedSize(plaintext.length),
        aeskey: aeskey.toString('hex'),
    });
    const { downloadParam } = await requestCdnUpload({
        buffer: plaintext,
        uploadFullUrl: uploadUrl.upload_full_url,
        uploadParam: uploadUrl.upload_param,
        filekey,
        aeskey,
        label: `uploadWeixinArtifactToCdn:${params.artifact.name}`,
    });
    return {
        filekey,
        downloadEncryptedQueryParam: downloadParam,
        aeskey: aeskey.toString('hex'),
        fileSize: plaintext.length,
        fileSizeCiphertext: aesEcbPaddedSize(plaintext.length),
    };
}
async function sendWeixinMediaItem(params) {
    const clientId = `office-raccoon-${crypto_1.default.randomUUID()}`;
    await requestText({
        method: 'POST',
        baseUrl: params.account.baseUrl,
        endpoint: 'ilink/bot/sendmessage',
        body: {
            msg: {
                from_user_id: '',
                to_user_id: params.toUserId,
                client_id: clientId,
                message_type: 2,
                message_state: 2,
                context_token: params.contextToken,
                item_list: [params.mediaItem],
            },
        },
        includeBaseInfo: true,
        token: params.account.token,
    });
    return { messageId: clientId };
}
async function sendWeixinArtifact(params) {
    if (params.artifact.type === 'image') {
        const uploaded = await uploadWeixinArtifactToCdn({
            account: params.account,
            toUserId: params.toUserId,
            artifact: params.artifact,
            mediaType: WeixinUploadMediaType.IMAGE,
        });
        return sendWeixinMediaItem({
            account: params.account,
            toUserId: params.toUserId,
            contextToken: params.contextToken,
            mediaItem: {
                type: 2,
                image_item: {
                    media: {
                        encrypt_query_param: uploaded.downloadEncryptedQueryParam,
                        aes_key: Buffer.from(uploaded.aeskey).toString('base64'),
                        encrypt_type: 1,
                    },
                    mid_size: uploaded.fileSizeCiphertext,
                },
            },
        });
    }
    const mediaType = params.artifact.type === 'video' ? WeixinUploadMediaType.VIDEO : WeixinUploadMediaType.FILE;
    const uploaded = await uploadWeixinArtifactToCdn({
        account: params.account,
        toUserId: params.toUserId,
        artifact: params.artifact,
        mediaType,
    });
    if (params.artifact.type === 'video') {
        return sendWeixinMediaItem({
            account: params.account,
            toUserId: params.toUserId,
            contextToken: params.contextToken,
            mediaItem: {
                type: 5,
                video_item: {
                    media: {
                        encrypt_query_param: uploaded.downloadEncryptedQueryParam,
                        aes_key: Buffer.from(uploaded.aeskey).toString('base64'),
                        encrypt_type: 1,
                    },
                    video_size: uploaded.fileSizeCiphertext,
                },
            },
        });
    }
    return sendWeixinMediaItem({
        account: params.account,
        toUserId: params.toUserId,
        contextToken: params.contextToken,
        mediaItem: {
            type: 4,
            file_item: {
                media: {
                    encrypt_query_param: uploaded.downloadEncryptedQueryParam,
                    aes_key: Buffer.from(uploaded.aeskey).toString('base64'),
                    encrypt_type: 1,
                },
                file_name: params.artifact.name,
                len: String(uploaded.fileSize),
            },
        },
    });
}
async function getWeixinConfig(params) {
    const raw = await requestText({
        method: 'POST',
        baseUrl: params.account.baseUrl,
        endpoint: 'ilink/bot/getconfig',
        body: {
            ilink_user_id: params.userId,
            context_token: params.contextToken,
        },
        includeBaseInfo: true,
        token: params.account.token,
    });
    return JSON.parse(raw);
}
async function sendWeixinTyping(params) {
    await requestText({
        method: 'POST',
        baseUrl: params.account.baseUrl,
        endpoint: 'ilink/bot/sendtyping',
        body: {
            ilink_user_id: params.toUserId,
            typing_ticket: params.typingTicket,
            status: params.status,
        },
        includeBaseInfo: true,
        token: params.account.token,
    });
}
async function downloadWeixinAttachment(message, cdnBaseUrl = DEFAULT_CDN_BASE_URL) {
    const item = pickWeixinMediaItem(message);
    if (!item)
        return null;
    if (item.type === 2 && item.image_item?.media) {
        const image = item.image_item;
        const media = image.media;
        if (!media)
            return null;
        const aesKeyBase64 = image.aeskey
            ? Buffer.from(image.aeskey, 'hex').toString('base64')
            : media.aes_key;
        const buffer = await downloadMaybeEncryptedMedia({
            media,
            label: 'weixin image',
            cdnBaseUrl,
            aesKeyBase64,
        });
        return {
            type: 'image',
            filename: `weixin-image-${message.message_id || message.seq || crypto_1.default.randomUUID()}.jpg`,
            mime: 'image/jpeg',
            buffer,
        };
    }
    if (item.type === 5 && item.video_item?.media) {
        const video = item.video_item;
        const media = video.media;
        if (!media)
            return null;
        const buffer = await downloadMaybeEncryptedMedia({
            media,
            label: 'weixin video',
            cdnBaseUrl,
            aesKeyBase64: media.aes_key,
        });
        return {
            type: 'video',
            filename: `weixin-video-${message.message_id || message.seq || crypto_1.default.randomUUID()}.mp4`,
            mime: 'video/mp4',
            buffer,
        };
    }
    if (item.type === 4 && item.file_item?.media) {
        const file = item.file_item;
        const media = file.media;
        if (!media)
            return null;
        const filename = file.file_name || `weixin-file-${message.message_id || message.seq || crypto_1.default.randomUUID()}`;
        const buffer = await downloadMaybeEncryptedMedia({
            media,
            label: 'weixin file',
            cdnBaseUrl,
            aesKeyBase64: media.aes_key,
        });
        return {
            type: 'file',
            filename,
            mime: getMimeFromFilename(filename),
            buffer,
        };
    }
    if (item.type === 3 && item.voice_item?.media) {
        const voice = item.voice_item;
        const media = voice.media;
        if (!media)
            return null;
        const buffer = await downloadMaybeEncryptedMedia({
            media,
            label: 'weixin voice',
            cdnBaseUrl,
            aesKeyBase64: media.aes_key,
        });
        return {
            type: 'audio',
            filename: `weixin-voice-${message.message_id || message.seq || crypto_1.default.randomUUID()}.silk`,
            mime: 'audio/silk',
            buffer,
        };
    }
    return null;
}
function extractWeixinText(message) {
    const items = message.item_list || [];
    for (const item of items) {
        if (item.type === 1 && item.text_item?.text) {
            return item.text_item.text.trim();
        }
        if (item.type === 3 && item.voice_item?.text) {
            return item.voice_item.text.trim();
        }
    }
    return '';
}
//# sourceMappingURL=weixinProtocol.js.map