"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.externalMessageGateway = void 0;
const electron_log_1 = __importDefault(require("electron-log"));
const remoteAgentRunner_1 = require("../agent/remoteAgentRunner");
const policy_1 = require("../policy");
const security_1 = require("../security");
class ExternalMessageGateway {
    async handleMessage(request, options) {
        if (options.isCurrent && !options.isCurrent())
            return { accepted: false, runId: request.externalMessageId };
        const normalizedRequest = {
            ...request,
            accountId: request.accountId || options.getAccountId?.() || undefined,
            trustLevel: request.trustLevel || 'unknown',
            conversationType: request.conversationType || 'unknown',
            messageType: request.messageType ||
                (request.text.trim() && request.attachments?.length
                    ? 'mixed'
                    : request.attachments?.length
                        ? request.attachments[0]?.type === 'image'
                            ? 'image'
                            : 'file'
                        : 'text'),
        };
        const runId = typeof normalizedRequest.metadata?.runId === 'string' &&
            normalizedRequest.metadata.runId.trim()
            ? normalizedRequest.metadata.runId.trim()
            : normalizedRequest.externalMessageId;
        if (!normalizedRequest.externalMessageId ||
            !normalizedRequest.externalConversationId ||
            (!normalizedRequest.text.trim() && !normalizedRequest.attachments?.length)) {
            options.onEvent?.({
                type: 'error',
                runId,
                message: 'Invalid external agent request',
            });
            return { accepted: false, runId };
        }
        const policyDecision = (0, policy_1.evaluateExternalRequestPolicy)(normalizedRequest);
        if (!policyDecision.allowed) {
            electron_log_1.default.warn('[external-gateway] rejected external message by policy', {
                ...(0, security_1.getExternalAuditFields)(normalizedRequest),
                reason: policyDecision.reason,
            });
            options.onEvent?.({
                type: 'error',
                runId,
                message: policyDecision.reason || '外部消息权限校验未通过',
            });
            return { accepted: false, runId };
        }
        electron_log_1.default.info('[external-gateway] handling external message', {
            ...(0, security_1.getExternalAuditFields)(normalizedRequest),
            runId,
        });
        return remoteAgentRunner_1.remoteAgentRunner.run(normalizedRequest, {
            onEvent: options.onEvent,
        });
    }
    async cancel(runId) {
        return remoteAgentRunner_1.remoteAgentRunner.cancel(runId);
    }
    async cancelByConnector(params) {
        return remoteAgentRunner_1.remoteAgentRunner.cancelByConnector(params);
    }
    resetForAccountChange() {
        remoteAgentRunner_1.remoteAgentRunner.reset();
    }
    stop() {
        remoteAgentRunner_1.remoteAgentRunner.dispose();
    }
}
exports.externalMessageGateway = new ExternalMessageGateway();
//# sourceMappingURL=externalMessageGateway.js.map