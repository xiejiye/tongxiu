"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateExternalRequestPolicy = evaluateExternalRequestPolicy;
const security_1 = require("./security");
function hasTextOrAttachment(request) {
    return Boolean(request.text.trim()) || Boolean(request.attachments?.length);
}
function validateAttachments(request) {
    const attachments = request.attachments || [];
    if (attachments.length > security_1.MAX_EXTERNAL_ATTACHMENT_COUNT) {
        return { allowed: false, reason: `附件数量不能超过 ${security_1.MAX_EXTERNAL_ATTACHMENT_COUNT} 个` };
    }
    let totalSize = 0;
    for (const attachment of attachments) {
        const size = Number(attachment.size) || 0;
        totalSize += size;
        if (size > security_1.MAX_EXTERNAL_ATTACHMENT_BYTES) {
            return { allowed: false, reason: '单个附件超过大小限制' };
        }
        if (attachment.name) {
            const filename = (0, security_1.sanitizeExternalFilename)(attachment.name);
            if (!(0, security_1.isSafeExternalFilename)(filename)) {
                return { allowed: false, reason: '暂不支持该附件类型' };
            }
        }
    }
    if (totalSize > security_1.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES) {
        return { allowed: false, reason: '附件总大小超过限制' };
    }
    return { allowed: true };
}
function evaluateExternalRequestPolicy(request) {
    if (!request.source || !request.externalMessageId || !request.externalConversationId) {
        return { allowed: false, reason: '缺少外部消息必要字段' };
    }
    if (!hasTextOrAttachment(request)) {
        return { allowed: false, reason: '消息内容为空' };
    }
    if (!request.accountId) {
        return { allowed: false, reason: '当前桌面端未登录' };
    }
    if (!request.connectorAccountId) {
        return { allowed: false, reason: '外部连接未绑定账号' };
    }
    if ((request.source === 'weixin' ||
        request.source === 'wecom' ||
        request.source === 'lark' ||
        request.source === 'dingtalk') &&
        !request.externalUserId) {
        return { allowed: false, reason: '缺少外部用户身份' };
    }
    if (request.source === 'dingtalk') {
        const chatbotCorpId = String(request.metadata?.chatbotCorpId || '').trim();
        if (!request.externalTenantId || !chatbotCorpId) {
            return { allowed: false, reason: '缺少钉钉组织身份' };
        }
        if (request.externalTenantId !== chatbotCorpId) {
            return { allowed: false, reason: '跨组织会话暂不支持远程执行' };
        }
    }
    if (request.trustLevel === 'unknown') {
        return { allowed: false, reason: '未知来源不允许执行' };
    }
    if (request.conversationType === 'external' || request.conversationType === 'cross_tenant') {
        return { allowed: false, reason: '跨租户会话暂不支持远程执行' };
    }
    if (request.conversationType === 'group' && request.attachments?.length) {
        return { allowed: false, reason: '群聊暂不支持附件输入' };
    }
    return validateAttachments(request);
}
//# sourceMappingURL=policy.js.map