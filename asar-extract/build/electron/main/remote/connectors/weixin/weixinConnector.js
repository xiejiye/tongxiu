"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.weixinConnector = void 0;
const electron_log_1 = __importDefault(require("electron-log"));
const weixinProtocol_1 = require("./weixinProtocol");
const weixinStore_1 = require("./weixinStore");
const agentMessageText_1 = require("../../agent/agentMessageText");
const externalFileStore_1 = require("../../agent/externalFileStore");
const externalReplySanitizer_1 = require("../../agent/externalReplySanitizer");
const externalMessageGateway_1 = require("../../gateway/externalMessageGateway");
const security_1 = require("../../security");
const CONFIG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TYPING_KEEPALIVE_MS = 5000;
const MAX_INBOUND_ATTACHMENT_BYTES = 100 * 1024 * 1024;
function sanitizeFilename(filename) {
    return (0, security_1.sanitizeExternalFilename)(filename, 'weixin-file');
}
class WeixinConnector {
    id = 'weixin';
    started = false;
    options = null;
    abortController = null;
    loginGeneration = 0;
    loginSessions = new Map();
    runReplies = new Map();
    typingConfigCache = new Map();
    lastEventAt;
    lastError;
    start(options) {
        this.options = options;
        if (this.started)
            return;
        const currentAccountId = options.getAccountId?.() || '';
        const accounts = weixinStore_1.weixinStore.listAccountsByOwner(currentAccountId);
        if (accounts.length === 0) {
            electron_log_1.default.info('[weixin-connector] no account configured for current user');
            return;
        }
        this.started = true;
        this.abortController = new AbortController();
        for (const account of accounts) {
            void this.monitorAccount(account, this.abortController.signal);
        }
    }
    stop() {
        this.loginGeneration++;
        this.loginSessions.clear();
        this.started = false;
        this.abortController?.abort();
        this.abortController = null;
        for (const reply of this.runReplies.values()) {
            this.stopTyping(reply);
        }
        this.runReplies.clear();
    }
    getStatus() {
        const currentAccountId = this.options?.getAccountId?.() || '';
        return {
            running: this.started,
            accounts: weixinStore_1.weixinStore.listAccountsByOwner(currentAccountId).map(account => ({
                accountId: account.accountId,
                baseUrl: account.baseUrl,
                userId: account.userId,
                updatedAt: account.updatedAt,
            })),
            lastEventAt: this.lastEventAt,
            lastError: this.lastError,
        };
    }
    async startLogin() {
        const generation = this.loginGeneration;
        const result = await (0, weixinProtocol_1.fetchWeixinQrCode)();
        if (generation !== this.loginGeneration)
            throw new Error('Channel login canceled');
        if (result.qrcode && result.qrcodeUrl) {
            this.loginSessions.set(result.sessionKey, {
                sessionKey: result.sessionKey,
                qrcode: result.qrcode,
                qrcodeUrl: result.qrcodeUrl,
                startedAt: Date.now(),
            });
        }
        return result;
    }
    async pollLogin(sessionKey) {
        const session = this.loginSessions.get(sessionKey);
        if (!session) {
            return {
                status: 'error',
                connected: false,
                message: '登录会话不存在，请重新生成二维码。',
            };
        }
        try {
            const result = await (0, weixinProtocol_1.pollWeixinQrStatus)(session);
            if (this.loginSessions.get(sessionKey) !== session) {
                return { status: 'error', connected: false, message: 'Channel login canceled' };
            }
            if (result.connected && result.account) {
                this.loginSessions.delete(sessionKey);
                weixinStore_1.weixinStore.upsertAccount({
                    ...result.account,
                    ownerAccountId: this.options?.getAccountId?.() || undefined,
                });
                if (this.options) {
                    this.stop();
                    this.start(this.options);
                }
            }
            if (result.status === 'expired' || result.status === 'error') {
                this.loginSessions.delete(sessionKey);
            }
            return result;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.lastError = message;
            return {
                status: 'error',
                connected: false,
                message,
            };
        }
    }
    disconnect(accountId) {
        if (accountId) {
            weixinStore_1.weixinStore.removeAccount(accountId);
        }
        else {
            weixinStore_1.weixinStore.removeAccountsByOwner(this.options?.getAccountId?.() || '');
        }
        if (this.options) {
            this.stop();
            this.start(this.options);
        }
        return this.getStatus();
    }
    async monitorAccount(account, signal) {
        electron_log_1.default.info('[weixin-connector] monitor account started', {
            accountId: (0, security_1.redactIdentifier)(account.accountId),
        });
        let syncBuf = weixinStore_1.weixinStore.getSyncBuf(account.accountId);
        let nextTimeoutMs = 35000;
        while (this.started && !signal.aborted) {
            try {
                const response = await (0, weixinProtocol_1.getWeixinUpdates)({
                    account,
                    getUpdatesBuf: syncBuf,
                    timeoutMs: nextTimeoutMs,
                    signal,
                });
                this.lastEventAt = Date.now();
                this.lastError = undefined;
                if (response.longpolling_timeout_ms && response.longpolling_timeout_ms > 0) {
                    nextTimeoutMs = response.longpolling_timeout_ms;
                }
                if (response.get_updates_buf) {
                    syncBuf = response.get_updates_buf;
                    weixinStore_1.weixinStore.setSyncBuf(account.accountId, syncBuf);
                }
                for (const message of response.msgs || []) {
                    await this.handleInboundMessage(account, message);
                }
            }
            catch (error) {
                if (signal.aborted)
                    return;
                this.lastError = error instanceof Error ? error.message : String(error);
                electron_log_1.default.warn('[weixin-connector] monitor failed', {
                    accountId: (0, security_1.redactIdentifier)(account.accountId),
                    error: this.lastError,
                });
                await new Promise(resolve => setTimeout(resolve, 3000));
            }
        }
    }
    async handleInboundMessage(account, message) {
        const options = this.options;
        if (!options)
            return;
        const fromUserId = message.from_user_id || '';
        const text = (0, weixinProtocol_1.extractWeixinText)(message);
        if (!fromUserId)
            return;
        if (message.context_token) {
            weixinStore_1.weixinStore.setContextToken(account.accountId, fromUserId, message.context_token);
        }
        const messageId = String(message.message_id || message.client_id || message.seq || `${fromUserId}-${Date.now()}`);
        const runId = `weixin-${account.accountId}-${messageId}`;
        const contextToken = message.context_token || weixinStore_1.weixinStore.getContextToken(account.accountId, fromUserId);
        const typingTicket = await this.getTypingTicket(account, fromUserId, contextToken);
        const attachments = await this.downloadInboundAttachments(account, message, messageId);
        const fallbackText = attachments.length > 0
            ? `用户发送了${attachments[0].type === 'image' ? '一张图片' : '一个文件'}：${attachments[0].name || '未命名文件'}`
            : '';
        if (!text && !fallbackText)
            return;
        await externalMessageGateway_1.externalMessageGateway.handleMessage({
            source: 'weixin',
            accountId: options.getAccountId?.() || undefined,
            connectorAccountId: account.accountId,
            externalUserId: fromUserId,
            externalConversationId: `${account.accountId}:${fromUserId}`,
            externalMessageId: messageId,
            messageType: attachments.length > 0 && text ? 'mixed' : attachments.length > 0 ? 'file' : 'text',
            conversationType: 'direct',
            text: text || fallbackText,
            attachments,
            replyMode: 'block',
            trustLevel: 'bound_connector',
            metadata: {
                runId,
                contextToken,
            },
        }, {
            ...options,
            onEvent: event => this.handleAgentEvent(event, account, fromUserId, contextToken, typingTicket),
        });
    }
    async downloadInboundAttachments(account, message, messageId) {
        try {
            const attachment = await (0, weixinProtocol_1.downloadWeixinAttachment)(message);
            if (!attachment)
                return [];
            if (attachment.buffer.length > MAX_INBOUND_ATTACHMENT_BYTES) {
                electron_log_1.default.warn('[weixin-connector] inbound attachment too large', {
                    accountId: (0, security_1.redactIdentifier)(account.accountId),
                    messageId,
                    size: attachment.buffer.length,
                });
                return [];
            }
            const filename = sanitizeFilename(attachment.filename);
            if (!(0, security_1.isSafeExternalFilename)(filename)) {
                electron_log_1.default.warn('[weixin-connector] blocked unsafe inbound attachment type', {
                    accountId: (0, security_1.redactIdentifier)(account.accountId),
                    messageId,
                });
                return [];
            }
            const storedFile = await (0, externalFileStore_1.createExternalTemporaryFile)({
                batchId: `weixin-${account.accountId}-${messageId}`,
                fileName: filename,
                buffer: attachment.buffer,
            });
            return [
                {
                    type: attachment.type,
                    name: filename,
                    fileId: storedFile.id,
                    mime: attachment.mime,
                    size: attachment.buffer.length,
                    sha256: (0, security_1.sha256Buffer)(attachment.buffer),
                },
            ];
        }
        catch (error) {
            electron_log_1.default.warn('[weixin-connector] failed to download inbound attachment', {
                accountId: (0, security_1.redactIdentifier)(account.accountId),
                messageId,
                error: error instanceof Error ? error.message : String(error),
            });
            return [];
        }
    }
    async getTypingTicket(account, userId, contextToken) {
        const cacheKey = `${account.accountId}:${userId}`;
        const cached = this.typingConfigCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.typingTicket || undefined;
        }
        try {
            const config = await (0, weixinProtocol_1.getWeixinConfig)({ account, userId, contextToken });
            const typingTicket = config.ret === 0 ? config.typing_ticket || '' : '';
            this.typingConfigCache.set(cacheKey, {
                typingTicket,
                expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
            });
            return typingTicket || undefined;
        }
        catch (error) {
            electron_log_1.default.warn('[weixin-connector] failed to load typing config', {
                accountId: (0, security_1.redactIdentifier)(account.accountId),
                userId: (0, security_1.redactIdentifier)(userId),
                error: error instanceof Error ? error.message : String(error),
            });
            this.typingConfigCache.set(cacheKey, {
                typingTicket: '',
                expiresAt: Date.now() + 60 * 1000,
            });
            return undefined;
        }
    }
    handleAgentEvent(event, account, toUserId, contextToken, typingTicket) {
        if (event.type === 'accepted' || event.type === 'started') {
            const reply = this.runReplies.get(event.runId) || {
                account,
                toUserId,
                contextToken,
                typingTicket,
                chunks: [],
            };
            reply.contextToken = contextToken;
            reply.typingTicket = typingTicket;
            this.runReplies.set(event.runId, reply);
            this.startTyping(event.runId, reply);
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
            this.stopTyping(reply);
            void this.sendDoneReply(event, reply, text);
            this.runReplies.delete(event.runId);
            return;
        }
        if (event.type === 'error') {
            this.stopTyping(reply);
            void (0, weixinProtocol_1.sendWeixinText)({
                account: reply.account,
                toUserId: reply.toUserId,
                text: `执行失败：${event.message}`,
                contextToken: reply.contextToken,
            }).catch(error => {
                electron_log_1.default.warn('[weixin-connector] failed to send error reply', {
                    runId: event.runId,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
            this.runReplies.delete(event.runId);
        }
    }
    async sendDoneReply(event, reply, text) {
        try {
            await (0, weixinProtocol_1.sendWeixinText)({
                account: reply.account,
                toUserId: reply.toUserId,
                text,
                contextToken: reply.contextToken,
            });
            for (const artifact of event.artifacts || []) {
                await (0, weixinProtocol_1.sendWeixinArtifact)({
                    account: reply.account,
                    toUserId: reply.toUserId,
                    artifact,
                    contextToken: reply.contextToken,
                });
            }
        }
        catch (error) {
            electron_log_1.default.warn('[weixin-connector] failed to send reply', {
                runId: event.runId,
                error: error instanceof Error ? error.message : String(error),
            });
            if ((event.artifacts || []).length > 0) {
                await (0, weixinProtocol_1.sendWeixinText)({
                    account: reply.account,
                    toUserId: reply.toUserId,
                    text: `文件已在桌面端生成，但上传到微信失败：${error instanceof Error ? error.message : String(error)}`,
                    contextToken: reply.contextToken,
                }).catch(replyError => {
                    electron_log_1.default.warn('[weixin-connector] failed to send artifact error reply', {
                        runId: event.runId,
                        error: replyError instanceof Error ? replyError.message : String(replyError),
                    });
                });
            }
        }
    }
    startTyping(runId, reply) {
        if (!reply.typingTicket || reply.typingActive)
            return;
        reply.typingActive = true;
        const sendTyping = () => {
            void (0, weixinProtocol_1.sendWeixinTyping)({
                account: reply.account,
                toUserId: reply.toUserId,
                typingTicket: reply.typingTicket,
                status: weixinProtocol_1.WeixinTypingStatus.TYPING,
            }).catch(error => {
                electron_log_1.default.warn('[weixin-connector] failed to send typing status', {
                    runId,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        };
        sendTyping();
        reply.typingTimer = setInterval(sendTyping, TYPING_KEEPALIVE_MS);
    }
    stopTyping(reply) {
        if (reply.typingTimer) {
            clearInterval(reply.typingTimer);
            reply.typingTimer = undefined;
        }
        if (!reply.typingTicket || !reply.typingActive)
            return;
        reply.typingActive = false;
        void (0, weixinProtocol_1.sendWeixinTyping)({
            account: reply.account,
            toUserId: reply.toUserId,
            typingTicket: reply.typingTicket,
            status: weixinProtocol_1.WeixinTypingStatus.CANCEL,
        }).catch(error => {
            electron_log_1.default.warn('[weixin-connector] failed to cancel typing status', {
                error: error instanceof Error ? error.message : String(error),
            });
        });
    }
}
exports.weixinConnector = new WeixinConnector();
//# sourceMappingURL=weixinConnector.js.map