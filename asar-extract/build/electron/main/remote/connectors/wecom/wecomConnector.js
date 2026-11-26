"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.wecomConnector = exports.WecomConnector = void 0;
const aibot_node_sdk_1 = require("@wecom/aibot-node-sdk");
const electron_log_1 = __importDefault(require("electron-log"));
const agentMessageText_1 = require("../../agent/agentMessageText");
const externalFileStore_1 = require("../../agent/externalFileStore");
const externalReplySanitizer_1 = require("../../agent/externalReplySanitizer");
const externalMessageGateway_1 = require("../../gateway/externalMessageGateway");
const security_1 = require("../../security");
const wecomProtocol_1 = require("./wecomProtocol");
const wecomStore_1 = require("./wecomStore");
const MAX_INBOUND_ATTACHMENT_BYTES = 100 * 1024 * 1024;
function maskBotId(botId) {
    if (botId.length <= 10)
        return botId;
    return `${botId.slice(0, 6)}...${botId.slice(-4)}`;
}
class WecomConnector {
    id = 'wecom';
    started = false;
    options = null;
    config = null;
    runtimeOwnerAccountId = null;
    runtimeGeneration = 0;
    client = null;
    runReplies = new Map();
    lastEventAt;
    lastError;
    connectionState;
    start(options) {
        this.options = options;
        let config;
        try {
            config = wecomStore_1.wecomStore.getConfig();
        }
        catch (error) {
            const identity = this.getOwnedRunIdentity();
            this.stopRuntime();
            void this.cancelOwnedRuns(identity);
            this.lastError = error instanceof Error ? error.message : String(error);
            this.connectionState = 'failed';
            return;
        }
        if (!config) {
            const identity = this.getOwnedRunIdentity();
            this.stopRuntime();
            void this.cancelOwnedRuns(identity);
            electron_log_1.default.info('[wecom-connector] no bot configured');
            return;
        }
        const currentAccountId = options.getAccountId?.() || '';
        if (this.started &&
            this.runtimeOwnerAccountId === currentAccountId &&
            this.config?.botId === config.botId) {
            return;
        }
        if (this.started) {
            const previousIdentity = this.getOwnedRunIdentity();
            this.stopRuntime();
            void this.cancelOwnedRuns(previousIdentity);
        }
        if (!config.ownerAccountId || config.ownerAccountId !== currentAccountId) {
            this.lastError = '企业微信机器人绑定账号与当前登录账号不一致，请重新扫码绑定。';
            this.connectionState = 'failed';
            electron_log_1.default.warn('[wecom-connector] owner account mismatch', {
                botId: maskBotId(config.botId),
            });
            return;
        }
        const client = (0, wecomProtocol_1.createWecomWsClient)(config);
        this.config = config;
        this.runtimeOwnerAccountId = currentAccountId;
        this.runtimeGeneration += 1;
        const generation = this.runtimeGeneration;
        this.client = client;
        this.started = true;
        this.connectionState = 'connecting';
        this.lastError = undefined;
        client.on('connected', () => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'connecting';
        });
        client.on('authenticated', () => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'connected';
            this.lastError = undefined;
            electron_log_1.default.info('[wecom-connector] websocket authenticated', { botId: maskBotId(config.botId) });
        });
        client.on('reconnecting', attempt => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'reconnecting';
            this.lastError = undefined;
            electron_log_1.default.info('[wecom-connector] websocket reconnecting', {
                botId: maskBotId(config.botId),
                attempt,
            });
        });
        client.on('disconnected', reason => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'disconnected';
            this.lastError = reason || '企业微信机器人连接已断开';
        });
        client.on('error', error => {
            if (!this.isCurrentClient(client))
                return;
            this.connectionState = 'failed';
            this.lastError = error.message;
            electron_log_1.default.warn('[wecom-connector] websocket error', { error: error.message });
        });
        client.on('message.text', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound message', { error: this.lastError });
            });
        });
        client.on('message.image', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound image', { error: this.lastError });
            });
        });
        client.on('message.mixed', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound mixed message', {
                    error: this.lastError,
                });
            });
        });
        client.on('message.voice', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound voice', { error: this.lastError });
            });
        });
        client.on('message.file', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound file', { error: this.lastError });
            });
        });
        client.on('message.video', frame => {
            if (!this.isCurrentClient(client) || generation !== this.runtimeGeneration)
                return;
            void this.handleInboundMessage(client, config, frame, generation).catch(error => {
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[wecom-connector] failed to handle inbound video', { error: this.lastError });
            });
        });
        try {
            client.connect();
        }
        catch (error) {
            this.lastError = error instanceof Error ? error.message : String(error);
            this.connectionState = 'failed';
            electron_log_1.default.warn('[wecom-connector] failed to start websocket', { error: this.lastError });
        }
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
        this.connectionState = undefined;
        this.lastEventAt = undefined;
        this.lastError = undefined;
        this.runReplies.clear();
    }
    getStatus() {
        const metadata = wecomStore_1.wecomStore.getMetadata();
        return {
            running: this.started,
            configured: Boolean(metadata),
            botId: metadata?.botId,
            connectionState: this.connectionState,
            lastEventAt: this.lastEventAt,
            lastError: this.lastError,
        };
    }
    async saveConfig(params) {
        const botId = params.botId.trim();
        const secret = params.secret.trim();
        if (!botId || !secret)
            throw new Error('企业微信 Bot ID 和 Secret 不能为空');
        const metadata = wecomStore_1.wecomStore.saveConfig({
            botId,
            secret,
            ownerAccountId: this.options?.getAccountId?.() || undefined,
        });
        if (this.options) {
            const options = this.options;
            const identity = this.getOwnedRunIdentity();
            this.stopRuntime();
            await this.cancelOwnedRuns(identity);
            this.start(options);
        }
        return { ...this.getStatus(), botId: metadata.botId };
    }
    async disconnect() {
        const identity = this.getOwnedRunIdentity();
        wecomStore_1.wecomStore.clearConfig();
        this.stopRuntime();
        await this.cancelOwnedRuns(identity);
        return this.getStatus();
    }
    getOwnedRunIdentity() {
        if (!this.config)
            return null;
        return {
            accountId: this.runtimeOwnerAccountId || undefined,
            connectorAccountId: this.config.botId,
        };
    }
    async cancelOwnedRuns(identity = this.getOwnedRunIdentity()) {
        if (!identity)
            return;
        await externalMessageGateway_1.externalMessageGateway.cancelByConnector({
            source: 'wecom',
            ...identity,
        });
    }
    async handleInboundMessage(client, config, frame, generation) {
        if (generation !== this.runtimeGeneration || !this.isCurrentClient(client))
            return;
        const body = frame.body;
        const parsed = (0, wecomProtocol_1.parseWecomInboundMessage)(frame, config.botId);
        if (!parsed)
            return;
        const { messageId, senderId, text, conversationType } = parsed;
        this.lastEventAt = Date.now();
        this.lastError = undefined;
        const attachments = await this.downloadInboundAttachments(client, config, parsed.attachments, messageId);
        const attachmentFileIds = attachments
            .map(attachment => attachment.fileId)
            .filter((id) => Boolean(id));
        if (generation !== this.runtimeGeneration || !this.isCurrentClient(client)) {
            await this.deleteTemporaryAttachments(attachmentFileIds, config.botId, messageId);
            return;
        }
        const fallbackText = attachments.length > 0
            ? `用户发送了${attachments[0].type === 'image' ? '一张图片' : '一个文件'}：${attachments[0].name || '未命名文件'}`
            : '';
        if (!text && !fallbackText)
            return;
        const runId = `wecom-${config.botId}-${messageId}`;
        const reply = {
            client,
            frame,
            targetId: parsed.platformConversationId,
            streamId: (0, aibot_node_sdk_1.generateReqId)('stream'),
            chunks: [],
            initialReplyQueued: false,
            replyChain: Promise.resolve(),
        };
        this.runReplies.set(runId, reply);
        try {
            const result = await externalMessageGateway_1.externalMessageGateway.handleMessage({
                source: 'wecom',
                accountId: this.runtimeOwnerAccountId || undefined,
                connectorAccountId: config.botId,
                externalUserId: senderId,
                externalConversationId: parsed.externalConversationId,
                externalMessageId: messageId,
                messageType: attachments.length > 0 && text
                    ? 'mixed'
                    : attachments.length > 0
                        ? attachments[0].type === 'image'
                            ? 'image'
                            : 'file'
                        : 'text',
                conversationType,
                text: text || fallbackText,
                attachments,
                replyMode: 'stream',
                trustLevel: parsed.trustLevel,
                metadata: {
                    runId,
                    botId: config.botId,
                    chatId: body?.chatid,
                    chatType: body?.chattype,
                },
            }, {
                ...this.options,
                onEvent: event => this.handleAgentEvent(event),
            });
            if (!result.accepted) {
                if (this.runReplies.get(runId) === reply)
                    this.runReplies.delete(runId);
                await this.deleteTemporaryAttachments(attachmentFileIds, config.botId, messageId);
            }
        }
        catch (error) {
            await this.deleteTemporaryAttachments(attachmentFileIds, config.botId, messageId);
            this.finishWithError(runId, error instanceof Error ? error.message : String(error));
        }
    }
    async deleteTemporaryAttachments(fileIds, botId, messageId) {
        if (!fileIds.length)
            return;
        try {
            await (0, externalFileStore_1.deleteExternalTemporaryFiles)(fileIds);
        }
        catch (error) {
            electron_log_1.default.warn('[wecom-connector] failed to delete temporary attachments', {
                botId: maskBotId(botId),
                messageId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    async downloadInboundAttachments(client, config, descriptors, messageId) {
        const attachments = [];
        for (const [index, descriptor] of descriptors
            .slice(0, security_1.MAX_EXTERNAL_ATTACHMENT_COUNT)
            .entries()) {
            try {
                const attachment = await (0, wecomProtocol_1.downloadWecomAttachment)({ client, descriptor });
                if (attachment.buffer.length > MAX_INBOUND_ATTACHMENT_BYTES) {
                    electron_log_1.default.warn('[wecom-connector] inbound attachment too large', {
                        botId: maskBotId(config.botId),
                        messageId,
                        size: attachment.buffer.length,
                    });
                    continue;
                }
                const filename = (0, security_1.sanitizeExternalFilename)(attachment.name, 'wecom-file');
                if (!(0, security_1.isSafeExternalFilename)(filename)) {
                    electron_log_1.default.warn('[wecom-connector] blocked unsafe inbound attachment type', {
                        botId: maskBotId(config.botId),
                        messageId,
                    });
                    continue;
                }
                const storedFile = await (0, externalFileStore_1.createExternalTemporaryFile)({
                    batchId: `wecom-${config.botId}-${messageId}-${index + 1}`,
                    fileName: filename,
                    buffer: attachment.buffer,
                });
                attachments.push({
                    type: attachment.type,
                    name: filename,
                    fileId: storedFile.id,
                    mime: (0, security_1.getMimeFromFilename)(filename),
                    size: attachment.buffer.length,
                    sha256: (0, security_1.sha256Buffer)(attachment.buffer),
                });
            }
            catch (error) {
                electron_log_1.default.warn('[wecom-connector] failed to download inbound attachment', {
                    botId: maskBotId(config.botId),
                    messageId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return attachments;
    }
    handleAgentEvent(event) {
        const reply = this.runReplies.get(event.runId);
        if (!reply)
            return;
        if (event.type === 'accepted' || event.type === 'started') {
            if (reply.initialReplyQueued)
                return;
            reply.initialReplyQueued = true;
            this.enqueueReply(event.runId, reply, () => reply.client
                .replyStream(reply.frame, reply.streamId, '正在处理中...', false)
                .then(() => { }));
            return;
        }
        if (event.type === 'agent_event') {
            const text = (0, agentMessageText_1.extractAgentMessageText)(event.event);
            if (text)
                reply.chunks.push(text);
            return;
        }
        if (event.type === 'done') {
            const text = (0, wecomProtocol_1.normalizeWecomReplyText)((0, externalReplySanitizer_1.sanitizeExternalReply)(reply.chunks.join(''), {
                hasArtifacts: Boolean(event.artifacts?.length),
            }));
            this.enqueueDoneReply(event, reply, text);
            return;
        }
        if (event.type === 'error') {
            this.enqueueFinalReply(event.runId, reply, `执行失败：${event.message}`);
            return;
        }
        if (event.type === 'cancelled') {
            this.enqueueFinalReply(event.runId, reply, '任务已取消。');
        }
    }
    finishWithError(runId, message) {
        const reply = this.runReplies.get(runId);
        if (!reply)
            return;
        this.enqueueFinalReply(runId, reply, `执行失败：${message}`);
    }
    enqueueFinalReply(runId, reply, text) {
        const pending = this.enqueueReply(runId, reply, () => reply.client
            .replyStream(reply.frame, reply.streamId, (0, wecomProtocol_1.normalizeWecomReplyText)(text), true)
            .then(() => { }));
        void pending.finally(() => {
            if (this.runReplies.get(runId) === reply)
                this.runReplies.delete(runId);
        });
    }
    enqueueDoneReply(event, reply, text) {
        const pending = this.enqueueReply(event.runId, reply, async () => {
            await reply.client.replyStream(reply.frame, reply.streamId, (0, wecomProtocol_1.normalizeWecomReplyText)(text), true);
            try {
                for (const artifact of event.artifacts || []) {
                    await (0, wecomProtocol_1.sendWecomArtifact)({
                        client: reply.client,
                        targetId: reply.targetId,
                        artifact,
                    });
                }
            }
            catch (error) {
                electron_log_1.default.warn('[wecom-connector] failed to upload artifact', {
                    runId: event.runId,
                    error: error instanceof Error ? error.message : String(error),
                });
                if ((event.artifacts || []).length > 0) {
                    await reply.client.sendMessage(reply.targetId, {
                        msgtype: 'markdown',
                        markdown: {
                            content: (0, wecomProtocol_1.normalizeWecomReplyText)(`文件已在桌面端生成，但上传到企业微信失败：${error instanceof Error ? error.message : String(error)}`),
                        },
                    });
                }
            }
        });
        void pending.finally(() => {
            if (this.runReplies.get(event.runId) === reply)
                this.runReplies.delete(event.runId);
        });
    }
    enqueueReply(runId, reply, task) {
        const next = reply.replyChain.catch(() => undefined).then(task);
        reply.replyChain = next.catch(error => {
            electron_log_1.default.warn('[wecom-connector] failed to reply message', {
                runId,
                error: error instanceof Error ? error.message : String(error),
            });
        });
        return reply.replyChain;
    }
}
exports.WecomConnector = WecomConnector;
exports.wecomConnector = new WecomConnector();
//# sourceMappingURL=wecomConnector.js.map