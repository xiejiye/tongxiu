"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dingtalkConnector = exports.DingtalkConnector = void 0;
const electron_log_1 = __importDefault(require("electron-log"));
const agentMessageText_1 = require("../../agent/agentMessageText");
const externalFileStore_1 = require("../../agent/externalFileStore");
const externalReplySanitizer_1 = require("../../agent/externalReplySanitizer");
const externalMessageGateway_1 = require("../../gateway/externalMessageGateway");
const security_1 = require("../../security");
const dingtalkProtocol_1 = require("./dingtalkProtocol");
const dingtalkStore_1 = require("./dingtalkStore");
const dingtalkInboxStore_1 = require("./dingtalkInboxStore");
const INBOX_RETRY_DELAY_MS = 5_000;
class DingtalkAttachmentPolicyError extends Error {
}
function maskClientId(clientId) {
    if (clientId.length <= 8)
        return clientId;
    return `${clientId.slice(0, 4)}...${clientId.slice(-4)}`;
}
class DingtalkConnector {
    id = 'dingtalk';
    started = false;
    options = null;
    config = null;
    runtimeOwnerAccountId = null;
    runtimeGeneration = 0;
    client = null;
    runReplies = new Map();
    processingInboxIds = new Set();
    inboxRetryTimers = new Map();
    lastEventAt;
    lastError;
    connectionState;
    accessTokenCache = null;
    start(options) {
        this.options = options;
        const config = dingtalkStore_1.dingtalkStore.getConfig();
        if (!config) {
            if (dingtalkStore_1.dingtalkStore.hasStoredConfig()) {
                this.lastError = '无法解密钉钉机器人凭据，请重新保存配置。';
            }
            else {
                electron_log_1.default.info('[dingtalk-connector] no bot configured');
            }
            return;
        }
        const currentAccountId = options.getAccountId?.() || '';
        if (this.started &&
            this.runtimeOwnerAccountId === currentAccountId &&
            this.config?.clientId === config.clientId) {
            return;
        }
        if (this.started) {
            const previousIdentity = this.getOwnedRunIdentity();
            this.stopRuntime();
            void this.cancelOwnedRuns(previousIdentity);
        }
        if (!config.ownerAccountId || config.ownerAccountId !== currentAccountId) {
            this.lastError = '钉钉机器人绑定账号与当前登录账号不一致，请重新保存配置。';
            electron_log_1.default.warn('[dingtalk-connector] owner account mismatch', {
                clientId: maskClientId(config.clientId),
            });
            return;
        }
        const client = (0, dingtalkProtocol_1.createDingtalkClient)(config);
        client.registerCallbackListener(dingtalkProtocol_1.TOPIC_ROBOT, downstream => {
            void this.acceptInboundMessage(client, downstream);
        });
        this.config = config;
        this.runtimeOwnerAccountId = currentAccountId;
        this.runtimeGeneration += 1;
        this.client = client;
        this.started = true;
        this.connectionState = 'connecting';
        this.lastError = undefined;
        void client
            .connect()
            .then(() => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = client.registered ? 'connected' : 'connecting';
            void this.drainRecoverableInbox();
        })
            .catch(error => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'failed';
            this.lastError = error instanceof Error ? error.message : String(error);
            electron_log_1.default.warn('[dingtalk-connector] failed to connect', { error: this.lastError });
        });
    }
    isCurrentClient(client) {
        return this.started && this.client === client;
    }
    stop() {
        const identity = this.getOwnedRunIdentity();
        this.stopRuntime();
        void this.cancelOwnedRuns(identity);
    }
    stopRuntime() {
        this.runtimeGeneration += 1;
        const client = this.client;
        this.started = false;
        this.client = null;
        try {
            client?.disconnect();
        }
        catch { }
        this.config = null;
        this.runtimeOwnerAccountId = null;
        this.runReplies.clear();
        this.processingInboxIds.clear();
        for (const timer of this.inboxRetryTimers.values())
            clearTimeout(timer);
        this.inboxRetryTimers.clear();
        this.accessTokenCache = null;
        this.connectionState = undefined;
        this.lastEventAt = undefined;
        this.lastError = undefined;
    }
    getStatus() {
        const runtimeConfig = dingtalkStore_1.dingtalkStore.getConfig();
        if (this.client?.registered)
            this.connectionState = 'connected';
        else if (this.client?.reconnecting)
            this.connectionState = 'reconnecting';
        return {
            running: this.started,
            configured: dingtalkStore_1.dingtalkStore.hasStoredConfig(),
            clientId: runtimeConfig?.clientId,
            connectionState: this.connectionState,
            lastEventAt: this.lastEventAt,
            lastError: this.lastError,
        };
    }
    async saveConfig(params) {
        const clientId = params.clientId.trim();
        const clientSecret = params.clientSecret.trim();
        if (!clientId || !clientSecret)
            throw new Error('钉钉 Client ID 和 Client Secret 不能为空');
        const config = dingtalkStore_1.dingtalkStore.saveConfig({
            clientId,
            clientSecret,
            ownerAccountId: this.options?.getAccountId?.() || undefined,
        });
        if (this.options) {
            const options = this.options;
            const identity = this.getOwnedRunIdentity();
            this.stopRuntime();
            await this.cancelOwnedRuns(identity);
            this.start(options);
        }
        return { ...this.getStatus(), clientId: config.clientId };
    }
    async disconnect() {
        const identity = this.getOwnedRunIdentity();
        dingtalkStore_1.dingtalkStore.clearConfig();
        this.stopRuntime();
        await this.cancelOwnedRuns(identity);
        return this.getStatus();
    }
    getOwnedRunIdentity() {
        if (!this.config)
            return null;
        return {
            accountId: this.runtimeOwnerAccountId || undefined,
            connectorAccountId: this.config.clientId,
        };
    }
    async cancelOwnedRuns(identity = this.getOwnedRunIdentity()) {
        if (!identity)
            return;
        await externalMessageGateway_1.externalMessageGateway.cancelByConnector({
            source: 'dingtalk',
            ...identity,
        });
    }
    async acceptInboundMessage(client, downstream) {
        if (!this.isCurrentClient(client) || !this.config || !this.runtimeOwnerAccountId)
            return;
        try {
            const queued = await dingtalkInboxStore_1.dingtalkInboxStore.enqueue({
                connectorAccountId: this.config.clientId,
                ownerAccountId: this.runtimeOwnerAccountId,
                downstream,
            });
            client.socketCallBackResponse(downstream.headers.messageId, { status: 'SUCCESS' });
            if (queued.record.status !== 'completed') {
                void this.processInboxRecord(queued.record, this.runtimeGeneration);
            }
        }
        catch (error) {
            this.lastError = error instanceof Error ? error.message : String(error);
            electron_log_1.default.warn('[dingtalk-connector] failed to persist callback before acknowledgement', {
                error: this.lastError,
            });
            // Intentionally do not ACK: DingTalk will retry until the message is durably queued.
        }
    }
    async drainRecoverableInbox() {
        const config = this.config;
        const ownerAccountId = this.runtimeOwnerAccountId;
        if (!config || !ownerAccountId)
            return;
        const records = await dingtalkInboxStore_1.dingtalkInboxStore.listRecoverable({
            connectorAccountId: config.clientId,
            ownerAccountId,
        });
        const generation = this.runtimeGeneration;
        records.forEach(record => void this.processInboxRecord(record, generation));
    }
    async processInboxRecord(record, generation) {
        if (generation !== this.runtimeGeneration)
            return;
        if (this.processingInboxIds.has(record.id))
            return;
        if (!this.config ||
            !this.runtimeOwnerAccountId ||
            record.connectorAccountId !== this.config.clientId ||
            record.ownerAccountId !== this.runtimeOwnerAccountId) {
            return;
        }
        this.processingInboxIds.add(record.id);
        try {
            await dingtalkInboxStore_1.dingtalkInboxStore.markProcessing(record.id);
            const consumed = await this.handleInboundMessage(record.downstream, generation);
            if (consumed) {
                await dingtalkInboxStore_1.dingtalkInboxStore.markCompleted(record.id);
            }
            else {
                await dingtalkInboxStore_1.dingtalkInboxStore.markQueued(record.id, '钉钉机器人连接已切换，等待恢复处理');
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await dingtalkInboxStore_1.dingtalkInboxStore.markQueued(record.id, message).catch(() => undefined);
            electron_log_1.default.warn('[dingtalk-connector] failed to process durable inbox message', {
                messageId: record.messageId,
                error: message,
            });
            if (this.started && !this.inboxRetryTimers.has(record.id)) {
                const timer = setTimeout(() => {
                    this.inboxRetryTimers.delete(record.id);
                    void this.processInboxRecord({ ...record, status: 'queued', lastError: message }, generation);
                }, INBOX_RETRY_DELAY_MS);
                timer.unref?.();
                this.inboxRetryTimers.set(record.id, timer);
            }
        }
        finally {
            this.processingInboxIds.delete(record.id);
        }
    }
    async getAccessToken() {
        if (this.accessTokenCache && this.accessTokenCache.expiresAt > Date.now()) {
            return this.accessTokenCache.value;
        }
        const client = this.client;
        if (!client)
            throw new Error('钉钉机器人连接未启动');
        const token = String(await client.getAccessToken());
        if (!token)
            throw new Error('获取钉钉 access token 失败');
        this.accessTokenCache = { value: token, expiresAt: Date.now() + 90 * 60 * 1000 };
        return token;
    }
    buildReplyContext(message) {
        return {
            sessionWebhook: String(message.sessionWebhook || ''),
            sessionWebhookExpiredTime: Number(message.sessionWebhookExpiredTime) || undefined,
            robotCode: String(message.robotCode || this.config?.clientId || ''),
            senderStaffId: String(message.senderStaffId || ''),
            conversationId: String(message.conversationId || ''),
            conversationType: (0, dingtalkProtocol_1.isDingtalkGroupMessage)(message) ? 'group' : 'direct',
        };
    }
    async handleInboundMessage(downstream, generation) {
        if (generation !== this.runtimeGeneration)
            return false;
        const options = this.options;
        const config = this.config;
        if (!options || !config)
            return false;
        const message = (0, dingtalkProtocol_1.parseDingtalkRobotMessage)(downstream.data);
        if (!message)
            return true;
        this.lastEventAt = Date.now();
        this.lastError = undefined;
        const messageId = String(message.msgId || downstream.headers.messageId || '').trim();
        const conversationId = String(message.conversationId || '').trim();
        const senderStaffId = String(message.senderStaffId || '').trim();
        if (!messageId || !conversationId || !senderStaffId)
            return true;
        const group = (0, dingtalkProtocol_1.isDingtalkGroupMessage)(message);
        if (group && message.isInAtList === false)
            return true;
        const replyContext = this.buildReplyContext(message);
        if (message.msgtype === 'audio' || message.msgtype === 'video') {
            await this.safeReplyText(replyContext, '暂不支持语音或视频消息，请发送文字、图片或文件。');
            return true;
        }
        const descriptors = (0, dingtalkProtocol_1.extractDingtalkAttachmentDescriptors)(message);
        if (descriptors.length > security_1.MAX_EXTERNAL_ATTACHMENT_COUNT) {
            await this.safeReplyText(replyContext, `附件数量不能超过 ${security_1.MAX_EXTERNAL_ATTACHMENT_COUNT} 个。`);
            return true;
        }
        if (group && descriptors.length > 0) {
            await this.safeReplyText(replyContext, '群聊暂不支持附件输入，请在单聊中发送文件。');
            return true;
        }
        const chatbotCorpId = String(message.chatbotCorpId || '').trim();
        const senderCorpId = String(message.senderCorpId || '').trim();
        if (!chatbotCorpId || !senderCorpId || chatbotCorpId !== senderCorpId) {
            await this.safeReplyText(replyContext, '暂不支持跨组织调用本地 AI。');
            return true;
        }
        let attachments = [];
        try {
            attachments = await this.downloadInboundAttachments(descriptors, replyContext.robotCode, messageId);
        }
        catch (error) {
            if (error instanceof DingtalkAttachmentPolicyError) {
                await this.safeReplyText(replyContext, error.message);
                return true;
            }
            throw error;
        }
        if (descriptors.length > 0 && attachments.length === 0) {
            await this.safeReplyText(replyContext, '图片下载失败，请重新发送。若持续失败，请检查机器人应用是否已获得「下载机器人接收的消息文件」权限。');
            return true;
        }
        const text = (0, dingtalkProtocol_1.extractDingtalkText)(message);
        const fallbackText = attachments.length > 0
            ? `用户发送了${attachments[0].type === 'image' ? '一张图片' : '一个文件'}：${attachments[0].name || '未命名文件'}`
            : '';
        if (!text && !fallbackText)
            return true;
        const runId = `dingtalk-${conversationId}-${messageId}`;
        if (generation !== this.runtimeGeneration) {
            await (0, externalFileStore_1.deleteExternalTemporaryFiles)(attachments.map(attachment => attachment.fileId).filter((id) => !!id));
            return false;
        }
        this.runReplies.set(runId, { context: replyContext, chunks: [] });
        const result = await externalMessageGateway_1.externalMessageGateway.handleMessage({
            source: 'dingtalk',
            accountId: this.runtimeOwnerAccountId || undefined,
            connectorAccountId: config.clientId,
            externalTenantId: senderCorpId,
            externalUserId: senderStaffId,
            externalUserName: message.senderNick,
            externalConversationId: `${config.clientId}:${conversationId}`,
            externalMessageId: messageId,
            messageType: attachments.length > 0 && text ? 'mixed' : attachments.length > 0 ? 'file' : 'text',
            conversationType: group ? 'group' : 'direct',
            text: text || fallbackText,
            attachments,
            replyMode: 'block',
            trustLevel: group ? 'group_bot' : 'bound_connector',
            metadata: {
                runId,
                chatbotCorpId,
                conversationId,
                messageId,
            },
        }, {
            ...options,
            onEvent: event => this.handleAgentEvent(event, replyContext),
        });
        if (!result.accepted) {
            this.runReplies.delete(runId);
            await (0, externalFileStore_1.deleteExternalTemporaryFiles)(attachments.map(attachment => attachment.fileId).filter((id) => !!id));
        }
        return true;
    }
    async downloadInboundAttachments(descriptors, robotCode, messageId) {
        if (descriptors.length === 0)
            return [];
        const accessToken = await this.getAccessToken();
        const attachments = [];
        const createdFileIds = [];
        let totalBytes = 0;
        for (const [index, descriptor] of descriptors.entries()) {
            try {
                const filename = (0, security_1.sanitizeExternalFilename)(descriptor.name, 'dingtalk-file');
                if (!(0, security_1.isSafeExternalFilename)(filename))
                    continue;
                const remainingBytes = security_1.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES - totalBytes;
                if (remainingBytes <= 0) {
                    throw new DingtalkAttachmentPolicyError('附件总大小超过 150MB 限制。');
                }
                const maxBytes = Math.min(security_1.MAX_EXTERNAL_ATTACHMENT_BYTES, remainingBytes);
                let downloaded;
                let lastDownloadError;
                for (const downloadCode of descriptor.downloadCodes) {
                    try {
                        downloaded = await (0, dingtalkProtocol_1.downloadDingtalkAttachment)({
                            accessToken,
                            robotCode,
                            descriptor: { ...descriptor, downloadCode },
                            maxBytes,
                        });
                        break;
                    }
                    catch (error) {
                        lastDownloadError = error;
                    }
                }
                if (!downloaded)
                    throw lastDownloadError || new Error('钉钉附件下载失败');
                const stored = await (0, externalFileStore_1.createExternalTemporaryFileFromStream)({
                    batchId: `dingtalk-${messageId}-${index + 1}`,
                    fileName: filename,
                    stream: downloaded.stream,
                    maxBytes,
                });
                totalBytes += stored.file_size || 0;
                createdFileIds.push(stored.id);
                attachments.push({
                    type: descriptor.type,
                    name: filename,
                    fileId: stored.id,
                    mime: downloaded.mime,
                    size: stored.file_size,
                    sha256: stored.sha256,
                });
            }
            catch (error) {
                if (error instanceof DingtalkAttachmentPolicyError) {
                    await (0, externalFileStore_1.deleteExternalTemporaryFiles)(createdFileIds);
                    throw error;
                }
                if (error instanceof Error && error.message.includes('超过大小限制')) {
                    await (0, externalFileStore_1.deleteExternalTemporaryFiles)(createdFileIds);
                    throw new DingtalkAttachmentPolicyError(`单个附件不能超过 ${security_1.MAX_EXTERNAL_ATTACHMENT_BYTES / 1024 / 1024}MB。`);
                }
                electron_log_1.default.warn('[dingtalk-connector] failed to download inbound attachment', {
                    messageId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return attachments;
    }
    handleAgentEvent(event, context) {
        if (event.type === 'accepted' || event.type === 'started') {
            const reply = this.runReplies.get(event.runId) || { context, chunks: [] };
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
            void this.safeReplyText(reply.context, `执行失败：${event.message}`);
            this.runReplies.delete(event.runId);
        }
    }
    async safeReplyText(context, text) {
        try {
            await (0, dingtalkProtocol_1.replyDingtalkText)({ context, accessToken: await this.getAccessToken(), text });
        }
        catch (error) {
            electron_log_1.default.warn('[dingtalk-connector] failed to reply text', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    async replyDone(event, reply, text) {
        try {
            const accessToken = await this.getAccessToken();
            await (0, dingtalkProtocol_1.replyDingtalkText)({ context: reply.context, accessToken, text });
            for (const artifact of event.artifacts || []) {
                await (0, dingtalkProtocol_1.replyDingtalkArtifact)({
                    context: reply.context,
                    accessToken,
                    artifact,
                });
            }
        }
        catch (error) {
            electron_log_1.default.warn('[dingtalk-connector] failed to reply message', {
                runId: event.runId,
                error: error instanceof Error ? error.message : String(error),
            });
            if ((event.artifacts || []).length > 0) {
                await this.safeReplyText(reply.context, `文件已在桌面端生成，但上传到钉钉失败：${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
}
exports.DingtalkConnector = DingtalkConnector;
exports.dingtalkConnector = new DingtalkConnector();
//# sourceMappingURL=dingtalkConnector.js.map