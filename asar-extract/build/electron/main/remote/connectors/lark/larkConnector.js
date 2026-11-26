"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.larkConnector = void 0;
const electron_log_1 = __importDefault(require("electron-log"));
const agentMessageText_1 = require("../../agent/agentMessageText");
const externalReplySanitizer_1 = require("../../agent/externalReplySanitizer");
const externalFileStore_1 = require("../../agent/externalFileStore");
const externalMessageGateway_1 = require("../../gateway/externalMessageGateway");
const security_1 = require("../../security");
const larkProtocol_1 = require("./larkProtocol");
const larkStore_1 = require("./larkStore");
const MAX_INBOUND_ATTACHMENT_BYTES = 100 * 1024 * 1024;
function maskAppId(appId) {
    if (appId.length <= 8)
        return appId;
    return `${appId.slice(0, 6)}...${appId.slice(-4)}`;
}
function getSenderId(event) {
    const sender = event.sender?.sender_id;
    return sender?.open_id || sender?.user_id || sender?.union_id || '';
}
function sanitizeFilename(filename) {
    return (0, security_1.sanitizeExternalFilename)(filename, 'lark-file');
}
class LarkConnector {
    id = 'lark';
    started = false;
    options = null;
    config = null;
    client = null;
    wsClient = null;
    runReplies = new Map();
    lastEventAt;
    lastError;
    connectionState;
    start(options) {
        this.options = options;
        if (this.started)
            return;
        const config = larkStore_1.larkStore.getConfig();
        if (!config) {
            electron_log_1.default.info('[lark-connector] no app configured');
            return;
        }
        const currentAccountId = options.getAccountId?.() || '';
        if (!config.ownerAccountId || config.ownerAccountId !== currentAccountId) {
            this.lastError = '飞书机器人绑定账号与当前登录账号不一致，请重新保存配置。';
            electron_log_1.default.warn('[lark-connector] owner account mismatch', {
                appId: maskAppId(config.appId),
            });
            return;
        }
        this.config = config;
        this.client = (0, larkProtocol_1.createLarkClient)(config);
        let wsClient;
        wsClient = (0, larkProtocol_1.createLarkWsClient)(config, {
            onReady: () => {
                if (!this.isCurrentWsClient(wsClient))
                    return;
                this.connectionState = 'connected';
                this.lastError = undefined;
                electron_log_1.default.info('[lark-connector] websocket ready', { appId: maskAppId(config.appId) });
            },
            onError: error => {
                if (!this.isCurrentWsClient(wsClient))
                    return;
                this.connectionState = 'failed';
                this.lastError = error.message;
                electron_log_1.default.warn('[lark-connector] websocket error', { error: error.message });
            },
            onReconnecting: () => {
                if (!this.isCurrentWsClient(wsClient))
                    return;
                this.connectionState = 'reconnecting';
            },
            onReconnected: () => {
                if (!this.isCurrentWsClient(wsClient))
                    return;
                this.connectionState = 'connected';
                this.lastError = undefined;
            },
        });
        this.wsClient = wsClient;
        const dispatcher = (0, larkProtocol_1.createLarkEventDispatcher)({
            onMessage: event => this.handleInboundMessage(event),
        });
        this.started = true;
        this.connectionState = 'connecting';
        void wsClient
            .start({ eventDispatcher: dispatcher })
            .then(() => {
            if (this.isCurrentWsClient(wsClient))
                return;
            try {
                wsClient.close();
            }
            catch { }
        })
            .catch(error => {
            if (!this.isCurrentWsClient(wsClient))
                return;
            this.lastError = error instanceof Error ? error.message : String(error);
            this.connectionState = 'failed';
            electron_log_1.default.warn('[lark-connector] failed to start websocket', { error: this.lastError });
        });
    }
    isCurrentWsClient(wsClient) {
        return this.started && this.wsClient === wsClient;
    }
    stop() {
        const wsClient = this.wsClient;
        this.started = false;
        this.wsClient = null;
        try {
            wsClient?.close();
        }
        catch { }
        this.client = null;
        this.config = null;
        this.connectionState = undefined;
        this.lastEventAt = undefined;
        this.lastError = undefined;
        this.runReplies.clear();
    }
    getStatus() {
        const config = larkStore_1.larkStore.getConfig();
        const sdkStatus = this.wsClient?.getConnectionStatus();
        return {
            running: this.started,
            configured: Boolean(config),
            appId: config?.appId,
            connectionState: sdkStatus?.state || this.connectionState,
            lastEventAt: this.lastEventAt,
            lastError: this.lastError,
        };
    }
    saveConfig(params) {
        const appId = params.appId.trim();
        const appSecret = params.appSecret.trim();
        if (!appId || !appSecret) {
            throw new Error('飞书 App ID 和 App Secret 不能为空');
        }
        const config = larkStore_1.larkStore.saveConfig({
            appId,
            appSecret,
            ownerAccountId: this.options?.getAccountId?.() || undefined,
        });
        if (this.options) {
            this.stop();
            this.start(this.options);
        }
        return { ...this.getStatus(), appId: config.appId };
    }
    disconnect() {
        larkStore_1.larkStore.clearConfig();
        this.stop();
        return this.getStatus();
    }
    async handleInboundMessage(event) {
        const options = this.options;
        const client = this.client;
        const config = this.config;
        if (!options || !client || !config)
            return;
        this.lastEventAt = Date.now();
        this.lastError = undefined;
        const messageId = event.message?.message_id || event.event_id || '';
        const chatId = event.message?.chat_id || '';
        const senderId = getSenderId(event);
        const text = (0, larkProtocol_1.extractLarkText)(event.message);
        if (!messageId || !chatId || !senderId)
            return;
        const attachments = await this.downloadInboundAttachments(client, event.message, messageId);
        const fallbackText = attachments.length > 0
            ? `用户发送了${attachments[0].type === 'image' ? '一张图片' : '一个文件'}：${attachments[0].name || '未命名文件'}`
            : '';
        if (!text && !fallbackText)
            return;
        const runId = `lark-${chatId}-${messageId}`;
        await externalMessageGateway_1.externalMessageGateway.handleMessage({
            source: 'lark',
            accountId: options.getAccountId?.() || undefined,
            connectorAccountId: config.appId,
            externalUserId: senderId,
            externalConversationId: `${config.appId}:${chatId}`,
            externalMessageId: messageId,
            messageType: attachments.length > 0 && text ? 'mixed' : attachments.length > 0 ? 'file' : 'text',
            conversationType: event.message.chat_type === 'group' ? 'group' : 'direct',
            text: text || fallbackText,
            attachments,
            replyMode: 'block',
            trustLevel: event.message.chat_type === 'group' ? 'group_bot' : 'bound_connector',
            metadata: {
                runId,
                chatId,
                messageId,
                chatType: event.message.chat_type,
            },
        }, {
            ...options,
            onEvent: agentEvent => this.handleAgentEvent(agentEvent, client, messageId),
        });
    }
    async downloadInboundAttachments(client, message, messageId) {
        const descriptors = (0, larkProtocol_1.extractLarkAttachmentDescriptors)(message);
        if (descriptors.length === 0)
            return [];
        const attachments = [];
        for (const [index, descriptor] of descriptors.entries()) {
            try {
                const attachment = await (0, larkProtocol_1.downloadLarkAttachment)({
                    client,
                    messageId,
                    descriptor,
                });
                if (attachment.buffer.length > MAX_INBOUND_ATTACHMENT_BYTES) {
                    electron_log_1.default.warn('[lark-connector] inbound attachment too large', {
                        messageId,
                        fileKey: descriptor.fileKey,
                        size: attachment.buffer.length,
                    });
                    continue;
                }
                const filename = sanitizeFilename(attachment.name);
                if (!(0, security_1.isSafeExternalFilename)(filename)) {
                    electron_log_1.default.warn('[lark-connector] blocked unsafe inbound attachment type', {
                        messageId,
                        fileKey: descriptor.fileKey,
                    });
                    continue;
                }
                const storedFile = await (0, externalFileStore_1.createExternalTemporaryFile)({
                    batchId: `lark-${messageId}-${index + 1}`,
                    fileName: filename,
                    buffer: attachment.buffer,
                });
                attachments.push({
                    type: attachment.type,
                    name: filename,
                    fileId: storedFile.id,
                    mime: attachment.mime,
                    size: attachment.buffer.length,
                    sha256: (0, security_1.sha256Buffer)(attachment.buffer),
                });
            }
            catch (error) {
                electron_log_1.default.warn('[lark-connector] failed to download inbound attachment', {
                    messageId,
                    fileKey: descriptor.fileKey,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return attachments;
    }
    handleAgentEvent(event, client, messageId) {
        if (event.type === 'accepted' || event.type === 'started') {
            const reply = this.runReplies.get(event.runId) || {
                client,
                messageId,
                chunks: [],
            };
            this.runReplies.set(event.runId, reply);
            return;
        }
        const reply = this.runReplies.get(event.runId);
        if (!reply)
            return;
        if (event.type === 'agent_event') {
            const text = (0, agentMessageText_1.extractAgentMessageText)(event.event);
            if (text)
                reply.chunks.push(text);
            return;
        }
        if (event.type === 'done') {
            const text = (0, externalReplySanitizer_1.sanitizeExternalReply)(reply.chunks.join(''), {
                hasArtifacts: Boolean(event.artifacts?.length),
            });
            void this.replyDone(event, reply, text);
            this.runReplies.delete(event.runId);
            return;
        }
        if (event.type === 'error') {
            void (0, larkProtocol_1.replyLarkText)({
                client: reply.client,
                messageId: reply.messageId,
                text: `执行失败：${event.message}`,
            }).catch(error => {
                electron_log_1.default.warn('[lark-connector] failed to reply error message', {
                    runId: event.runId,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
            this.runReplies.delete(event.runId);
        }
    }
    async replyDone(event, reply, text) {
        try {
            await (0, larkProtocol_1.replyLarkMarkdown)({
                client: reply.client,
                messageId: reply.messageId,
                text,
            });
            for (const artifact of event.artifacts || []) {
                await (0, larkProtocol_1.replyLarkArtifact)({
                    client: reply.client,
                    messageId: reply.messageId,
                    artifact,
                });
            }
        }
        catch (error) {
            electron_log_1.default.warn('[lark-connector] failed to reply message', {
                runId: event.runId,
                error: error instanceof Error ? error.message : String(error),
            });
            if ((event.artifacts || []).length > 0) {
                await (0, larkProtocol_1.replyLarkText)({
                    client: reply.client,
                    messageId: reply.messageId,
                    text: `文件已在桌面端生成，但上传到飞书失败：${error instanceof Error ? error.message : String(error)}`,
                }).catch(replyError => {
                    electron_log_1.default.warn('[lark-connector] failed to reply artifact error', {
                        runId: event.runId,
                        error: replyError instanceof Error ? replyError.message : String(replyError),
                    });
                });
            }
        }
    }
}
exports.larkConnector = new LarkConnector();
//# sourceMappingURL=larkConnector.js.map