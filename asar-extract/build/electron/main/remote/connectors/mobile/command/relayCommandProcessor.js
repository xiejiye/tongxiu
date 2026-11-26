"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RelayCommandProcessor = void 0;
const commandReceiptStore_1 = require("./commandReceiptStore");
const conversationMappingStore_1 = require("../mapping/conversationMappingStore");
const mobileRelayLog_1 = require("../relay/mobileRelayLog");
const mobileAttachmentMaterializer_1 = require("../attachments/mobileAttachmentMaterializer");
const security_1 = require("../../../security");
const commandLog = (0, mobileRelayLog_1.createMobileRelayLogger)('4.command-runtime');
const MAX_MESSAGE_LENGTH = 100_000;
class RelayCommandProcessor {
    deps;
    handle;
    attachmentControllers = new Map();
    constructor(deps) {
        this.deps = deps;
        this.handle = (command, context) => {
            const accountScope = context.accountScope || this.deps.accountScope();
            if (!accountScope || (context.accountScope && accountScope !== this.deps.accountScope()))
                return;
            return this.deps.dispatcher.dispatch(`${accountScope}:${command.conversationId}`, () => this.process(accountScope, command));
        };
    }
    cancelPendingAttachments(accountScope) {
        for (const [key, controller] of this.attachmentControllers) {
            if (!accountScope || key.startsWith(`${accountScope}\u0000`)) {
                controller.abort();
                this.attachmentControllers.delete(key);
            }
        }
    }
    getPendingAttachmentCount(accountScope) {
        let count = 0;
        for (const key of this.attachmentControllers.keys()) {
            if (key.startsWith(`${accountScope}\u0000`))
                count += 1;
        }
        return count;
    }
    async process(accountScope, command) {
        if (isTerminalCommandStatus(command.status)) {
            await Promise.resolve(this.deps.ackOutbox.flush(accountScope)).catch(() => undefined);
            return;
        }
        if (command.status === 'unknown')
            return;
        const observed = await this.deps.receipts.observe({
            accountScope,
            commandId: command.commandId,
            conversationId: command.conversationId,
            commandType: command.type,
            payloadHash: (0, commandReceiptStore_1.hashCommandPayload)(command.payload),
        });
        if (await this.recoverTerminalAck(accountScope, command, observed.receipt))
            return;
        if (observed.receipt.state === 'dispatching' && command.type !== 'cancel_conversation') {
            await this.reject(accountScope, command, 'failed', 'DESKTOP_RESTARTED_DURING_DISPATCH');
            return;
        }
        if (command.type === 'session_start') {
            await this.processSessionStart(accountScope, command, observed.receipt.state);
            return;
        }
        if (command.type === 'user_message') {
            await this.processUserMessage(accountScope, command, observed.receipt.state);
            return;
        }
        if (command.type === 'cancel_conversation') {
            await this.processCancelConversation(accountScope, command, observed.receipt.state);
            return;
        }
        if (command.type === 'approval_decision') {
            await this.reject(accountScope, command, 'rejected', 'APPROVAL_UNSUPPORTED');
            return;
        }
        await this.reject(accountScope, command, 'rejected', 'UNSUPPORTED_COMMAND_TYPE');
    }
    async processCancelConversation(accountScope, command, receiptState) {
        let reason;
        try {
            reason = readCancelReason(command.payload.reason);
        }
        catch (error) {
            await this.reject(accountScope, command, 'rejected', safeErrorCode(error), 'Remote cancellation reason is invalid');
            return;
        }
        const mapping = await this.deps.mappings.getByConversationId(accountScope, command.conversationId);
        if (!mapping || mapping.state === 'deleted' || mapping.state === 'error') {
            await this.reject(accountScope, command, 'rejected', 'CONVERSATION_NOT_MAPPED');
            return;
        }
        let receipt = await this.deps.receipts.get(accountScope, command.commandId);
        if (!receipt)
            throw new Error('COMMAND_RECEIPT_NOT_FOUND');
        let active = this.deps.runtime.getActiveExecution(mapping.localConversationId);
        const conversationState = this.deps.runtime.getConversationState(mapping.localConversationId);
        let executionId = receipt.executionId ||
            active?.executionId ||
            (conversationState.busy
                ? createLocalCancellationExecutionId(mapping.localConversationId, conversationState.activePromptId, command.commandId)
                : undefined);
        const targetCommandId = receipt.targetCommandId || active?.commandId || command.commandId;
        const targetPromptId = receipt.targetPromptId ?? active?.promptId ?? conversationState.activePromptId ?? 0;
        if (receiptState === 'observed') {
            receipt = await this.deps.receipts.transition(accountScope, command.commandId, 'dispatching', {
                localConversationId: mapping.localConversationId,
                ...(executionId ? { executionId } : {}),
                ...(executionId ? { targetCommandId, targetPromptId } : {}),
            });
        }
        else if (receiptState === 'dispatching' && !receipt.executionId && executionId) {
            receipt = await this.deps.receipts.transition(accountScope, command.commandId, 'dispatching', {
                localConversationId: mapping.localConversationId,
                executionId,
                targetCommandId,
                targetPromptId,
            });
        }
        executionId = receipt.executionId || executionId;
        let cancellationResult = receipt.cancellationResult || (executionId ? 'canceled' : 'already_finished');
        await this.persistAck(accountScope, command.commandId, {
            status: 'accepted',
            ackPayload: { mode: 'immediate' },
        });
        let correlation;
        if (receiptState !== 'runtime_accepted' && executionId) {
            try {
                active =
                    active?.executionId === executionId
                        ? active
                        : this.deps.runtime.getActiveExecution(mapping.localConversationId);
                const result = await this.deps.runtime.cancelExecution(executionId, mapping.localConversationId);
                cancellationResult = result.status;
                if (result.status === 'canceled')
                    correlation = result.execution || active;
                await this.deps.receipts.transition(accountScope, command.commandId, 'runtime_accepted', {
                    localConversationId: mapping.localConversationId,
                    executionId,
                    targetCommandId,
                    targetPromptId,
                    cancellationResult,
                });
            }
            catch (error) {
                await this.reject(accountScope, command, 'failed', cancelErrorCode(error), 'Desktop failed to cancel the local execution');
                return;
            }
        }
        else if (receiptState !== 'runtime_accepted') {
            await this.deps.receipts.transition(accountScope, command.commandId, 'runtime_accepted', {
                localConversationId: mapping.localConversationId,
                cancellationResult,
            });
        }
        if (executionId && cancellationResult === 'canceled') {
            correlation ||= active?.executionId === executionId ? active : undefined;
            correlation ||= {
                accountScope,
                executionId,
                commandId: receipt.targetCommandId || targetCommandId,
                conversationId: command.conversationId,
                localConversationId: mapping.localConversationId,
                workspaceDir: mapping.workspaceDir,
                promptId: receipt.targetPromptId ?? targetPromptId,
            };
            try {
                await this.deps.runtimeEvents.finalizeCanceled(correlation, {
                    cancelCommandId: command.commandId,
                    reason,
                });
            }
            catch (error) {
                commandLog.warn('cancel_finalize_failed', {
                    status: 'error',
                    errorCode: safeErrorCode(error),
                    commandId: command.commandId,
                    conversationId: command.conversationId,
                    localConversationId: mapping.localConversationId,
                    executionId,
                });
                return;
            }
        }
        await this.persistTerminalAck(accountScope, command.commandId, {
            status: 'completed',
            ackPayload: {
                mode: 'immediate',
                result: cancellationResult,
            },
        });
        await this.deps.eventOutbox.flush(accountScope).catch(() => undefined);
    }
    async processSessionStart(accountScope, command, receiptState) {
        let content;
        let workspaceHint;
        let attachments;
        try {
            attachments = (0, mobileAttachmentMaterializer_1.parseRelayAttachmentRefs)(command.payload.attachments);
            content = readMessage(command.payload.initial_message, true);
            workspaceHint = (0, conversationMappingStore_1.validateWorkspaceHint)(command.payload.workspace_hint);
        }
        catch (error) {
            await this.reject(accountScope, command, 'rejected', safeErrorCode(error), 'Remote session request is invalid');
            return;
        }
        let workspace;
        try {
            workspace = this.deps.runtime.resolveWorkspace(workspaceHint);
        }
        catch (error) {
            await this.reject(accountScope, command, 'rejected', safeErrorCode(error), 'Remote workspace request is invalid');
            return;
        }
        let mapping;
        try {
            mapping = await this.deps.mappings.reserve(accountScope, command.conversationId, workspace);
            if (mapping.state === 'reserved') {
                await this.deps.factory.ensureConversation({
                    localConversationId: mapping.localConversationId,
                    titleHint: content,
                    workspaceHint: mapping.workspaceHint,
                    workspaceDir: mapping.workspaceDir,
                    accountScope,
                });
                mapping = await this.transitionSessionMapping(accountScope, command.conversationId, mapping.localConversationId, 'local_created');
            }
        }
        catch (error) {
            const failure = runtimeAckFailure(error, 'create_local_session', {
                fallbackCode: 'LOCAL_SESSION_CREATE_FAILED',
                fallbackMessage: 'Desktop failed to create the local session',
            });
            await this.reject(accountScope, command, 'failed', failure.errorCode, failure.errorMessage, failure.ackPayload);
            return;
        }
        if (mapping.state === 'deleted' || mapping.state === 'error') {
            await this.reject(accountScope, command, 'rejected', 'CONVERSATION_MAPPING_UNAVAILABLE');
            return;
        }
        if (!content && attachments.length === 0) {
            await this.completeSessionStartWithoutExecution(accountScope, command, mapping.localConversationId, receiptState, mapping.state);
            return;
        }
        await this.executeMappedCommand(accountScope, command, content, mapping.localConversationId, {
            isSessionStart: true,
            receiptState,
            mappingState: mapping.state,
            workspaceHint: mapping.workspaceHint,
            workspaceDir: mapping.workspaceDir,
            attachments,
        });
    }
    async completeSessionStartWithoutExecution(accountScope, command, localConversationId, receiptState, mappingState) {
        let currentReceiptState = receiptState;
        let currentMappingState = mappingState;
        if (currentReceiptState === 'observed') {
            await this.deps.receipts.transition(accountScope, command.commandId, 'dispatching', {
                localConversationId,
            });
            currentReceiptState = 'dispatching';
        }
        if (currentReceiptState === 'dispatching') {
            await this.deps.receipts.transition(accountScope, command.commandId, 'runtime_accepted', {
                localConversationId,
            });
        }
        if (currentMappingState === 'local_created') {
            await this.transitionSessionMapping(accountScope, command.conversationId, localConversationId, 'runtime_accepted');
            currentMappingState = 'runtime_accepted';
        }
        await this.persistAck(accountScope, command.commandId, {
            status: 'accepted',
            ackPayload: { mode: 'immediate', result: 'session_created' },
            desktopLocalConversationId: localConversationId,
        });
        await this.persistTerminalAck(accountScope, command.commandId, {
            status: 'completed',
            ackPayload: { mode: 'immediate', result: 'session_created' },
            desktopLocalConversationId: localConversationId,
        });
        if (currentMappingState === 'runtime_accepted') {
            await this.transitionSessionMapping(accountScope, command.conversationId, localConversationId, 'active');
        }
        try {
            await this.deps.onEmptySessionReady?.({
                accountScope,
                conversationId: command.conversationId,
                localConversationId,
            });
        }
        catch (error) {
            await this.deps.onEmptySessionReadyError?.(error);
            commandLog.warn('empty_session_ready_sync_failed', {
                status: 'error',
                errorCode: safeErrorCode(error),
                commandId: command.commandId,
                conversationId: command.conversationId,
                localConversationId,
            });
        }
    }
    async processUserMessage(accountScope, command, receiptState) {
        let content;
        let attachments;
        try {
            attachments = (0, mobileAttachmentMaterializer_1.parseRelayAttachmentRefs)(command.payload.attachments);
            content = readMessage(command.payload.content, attachments.length > 0);
        }
        catch (error) {
            await this.reject(accountScope, command, 'rejected', safeErrorCode(error), 'Remote message request is invalid');
            return;
        }
        const mapping = await this.deps.mappings.getByConversationId(accountScope, command.conversationId);
        if (!mapping || mapping.state === 'deleted' || mapping.state === 'error') {
            await this.reject(accountScope, command, 'rejected', 'CONVERSATION_NOT_MAPPED');
            return;
        }
        await this.executeMappedCommand(accountScope, command, content, mapping.localConversationId, {
            isSessionStart: false,
            receiptState,
            mappingState: mapping.state,
            workspaceHint: mapping.workspaceHint,
            workspaceDir: mapping.workspaceDir,
            attachments,
        });
    }
    async executeMappedCommand(accountScope, command, content, localConversationId, context) {
        if (this.deps.accountScope() !== accountScope)
            return;
        if (context.receiptState === 'runtime_accepted') {
            const receipt = await this.deps.receipts.get(accountScope, command.commandId);
            if (!receipt?.executionId) {
                await this.reject(accountScope, command, 'failed', 'MISSING_EXECUTION_CORRELATION');
                return;
            }
            await this.failInterruptedExecution(accountScope, command, content, localConversationId, receipt.executionId, context.isSessionStart, context.mappingState);
            return;
        }
        await this.deps.receipts.transition(accountScope, command.commandId, 'dispatching', {
            localConversationId,
        });
        let acceptedExecutionId;
        try {
            const attachments = await this.materializeAttachments(accountScope, command, localConversationId, context);
            if (this.deps.accountScope() !== accountScope) {
                throw new Error('REMOTE_ACCOUNT_CONTEXT_CHANGED');
            }
            const prompt = buildPrompt(content, attachments);
            const result = await this.deps.runtime.injectRemoteMessage({
                accountScope,
                localConversationId,
                commandId: command.commandId,
                conversationId: command.conversationId,
                content: prompt,
                workspaceHint: context.workspaceHint,
                workspaceDir: context.workspaceDir,
            });
            if (!result.accepted) {
                await this.reject(accountScope, command, 'rejected', result.reason);
                return;
            }
            acceptedExecutionId = result.executionId;
            await this.deps.receipts.transition(accountScope, command.commandId, 'runtime_accepted', {
                localConversationId,
                executionId: result.executionId,
            });
            if (context.isSessionStart && context.mappingState === 'local_created') {
                await this.transitionSessionMapping(accountScope, command.conversationId, localConversationId, 'runtime_accepted');
            }
            await this.finishAccepted(accountScope, command, content, localConversationId, result.executionId, context.isSessionStart, context.isSessionStart && context.mappingState === 'local_created'
                ? 'runtime_accepted'
                : context.mappingState, attachments);
            this.deps.runtime.activateExecution(result.executionId);
            acceptedExecutionId = undefined;
        }
        catch (error) {
            if (!acceptedExecutionId) {
                const failure = runtimeAckFailure(error, context.isSessionStart ? 'create_local_session' : 'execute_local_command', {
                    fallbackCode: 'LOCAL_RUNTIME_EXECUTION_FAILED',
                    fallbackMessage: 'Desktop failed to execute the remote command',
                });
                await this.reject(accountScope, command, 'failed', failure.errorCode, failure.errorMessage, failure.ackPayload);
                return;
            }
            await this.deps.runtime.abortExecution(acceptedExecutionId).catch(() => undefined);
            await this.failStartedExecution(accountScope, command, localConversationId, acceptedExecutionId, setupErrorCode(error), 'Desktop failed to prepare the local execution');
        }
    }
    async materializeAttachments(accountScope, command, localConversationId, context) {
        const attachments = context.attachments || [];
        if (attachments.length === 0)
            return [];
        if (!this.deps.attachments)
            throw new Error('ATTACHMENT_RUNTIME_UNAVAILABLE');
        const prepared = await this.deps.runtime.prepareConversation({
            localConversationId,
            workspaceHint: context.workspaceHint,
            workspaceDir: context.workspaceDir,
        });
        if (!prepared.prepared)
            throw new Error(prepared.reason);
        if (this.deps.accountScope() !== accountScope) {
            throw new Error('REMOTE_ACCOUNT_CONTEXT_CHANGED');
        }
        const controllerKey = `${accountScope}\u0000${command.commandId}`;
        const controller = new AbortController();
        this.attachmentControllers.set(controllerKey, controller);
        try {
            return await this.deps.attachments.materialize({
                attachments,
                accountScope,
                commandId: command.commandId,
                conversationId: command.conversationId,
                localConversationId,
                workspaceDir: prepared.workspaceDir,
                signal: controller.signal,
            });
        }
        finally {
            if (this.attachmentControllers.get(controllerKey) === controller) {
                this.attachmentControllers.delete(controllerKey);
            }
        }
    }
    async finishAccepted(accountScope, command, content, localConversationId, executionId, isSessionStart, mappingState, attachments) {
        await this.deps.history?.begin({
            localConversationId,
            commandId: command.commandId,
            executionId,
            content,
            attachments,
        });
        const accepted = {
            status: 'accepted',
            ackPayload: { mode: 'immediate' },
            ...(isSessionStart ? { desktopLocalConversationId: localConversationId } : {}),
        };
        await this.persistAck(accountScope, command.commandId, accepted);
        await this.deps.eventOutbox.enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${command.commandId}:user`,
                type: 'user_message',
                origin: 'mobile',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    message_id: `${command.commandId}:user`,
                    content,
                    ...(attachments.length
                        ? {
                            attachments: attachments.map(attachment => ({
                                attachment_id: attachment.attachmentId,
                                name: attachment.name,
                                mime_type: attachment.mimeType,
                                size_bytes: attachment.sizeBytes,
                                hash: `sha256:${attachment.sha256}`,
                                workspace_relative_path: attachment.relativePath,
                            })),
                        }
                        : {}),
                },
            },
        });
        await this.deps.eventOutbox.enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${command.commandId}:status:running`,
                type: 'status_changed',
                origin: 'mobile',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    status: 'running',
                    execution_state: 'running',
                },
            },
        });
        const completed = {
            status: 'completed',
            ackPayload: { mode: 'immediate' },
            ...(isSessionStart ? { desktopLocalConversationId: localConversationId } : {}),
        };
        await this.persistTerminalAck(accountScope, command.commandId, completed);
        if (isSessionStart && mappingState === 'runtime_accepted') {
            await this.transitionSessionMapping(accountScope, command.conversationId, localConversationId, 'active');
        }
        await this.deps.eventOutbox.flush(accountScope).catch(() => undefined);
    }
    async failInterruptedExecution(accountScope, command, content, localConversationId, executionId, isSessionStart, mappingState) {
        await this.deps.history?.begin({
            localConversationId,
            commandId: command.commandId,
            executionId,
            content,
        });
        await this.deps.history
            ?.finalize({
            localConversationId,
            executionId,
            content: '',
            status: 'error',
            errorMessage: '桌面端在任务执行期间重启，请重新发送消息',
        })
            .catch(() => undefined);
        await this.deps.eventOutbox.enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${executionId}:task:failed`,
                type: 'task_failed',
                origin: 'desktop',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    error_code: 'DESKTOP_RESTARTED_DURING_EXECUTION',
                },
            },
        });
        await this.deps.eventOutbox.enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${executionId}:status:failed`,
                type: 'status_changed',
                origin: 'desktop',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    status: 'failed',
                    execution_state: 'failed',
                },
            },
        });
        await this.persistTerminalAck(accountScope, command.commandId, {
            status: 'failed',
            errorCode: 'DESKTOP_RESTARTED_DURING_EXECUTION',
            errorMessage: 'Desktop restarted while executing the remote command',
            ...(isSessionStart ? { desktopLocalConversationId: localConversationId } : {}),
        });
        if (isSessionStart && mappingState === 'runtime_accepted') {
            await this.transitionSessionMapping(accountScope, command.conversationId, localConversationId, 'active');
        }
        await this.deps.eventOutbox.flush(accountScope).catch(() => undefined);
    }
    async transitionSessionMapping(accountScope, conversationId, localConversationId, state) {
        let mapping = await this.deps.mappings.getByConversationId(accountScope, conversationId);
        if (!mapping || mapping.localConversationId !== localConversationId) {
            mapping = await this.deps.mappings.getByLocalConversationId(accountScope, localConversationId);
        }
        if (!mapping)
            throw new Error('CONVERSATION_MAPPING_NOT_FOUND');
        if (mapping.state === state || (state === 'runtime_accepted' && mapping.state === 'active')) {
            return mapping;
        }
        return this.deps.mappings.transition(accountScope, mapping.conversationId, state);
    }
    async failStartedExecution(accountScope, command, localConversationId, executionId, errorCode, errorMessage) {
        await this.deps.history
            ?.finalize({
            localConversationId,
            executionId,
            content: '',
            status: 'error',
            errorMessage: '桌面端准备远程任务失败，请重新发送消息',
        })
            .catch(() => undefined);
        await this.deps.eventOutbox
            .enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${executionId}:task:failed`,
                type: 'task_failed',
                origin: 'desktop',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    error_code: errorCode,
                },
            },
        })
            .catch(() => undefined);
        await this.deps.eventOutbox
            .enqueue({
            accountScope,
            conversationId: command.conversationId,
            event: {
                clientEventId: `${executionId}:status:failed`,
                type: 'status_changed',
                origin: 'desktop',
                payload: {
                    command_id: command.commandId,
                    execution_id: executionId,
                    status: 'failed',
                    execution_state: 'failed',
                },
            },
        })
            .catch(() => undefined);
        const receipt = await this.deps.receipts.get(accountScope, command.commandId);
        if (receipt?.state !== 'completed') {
            await this.persistTerminalAck(accountScope, command.commandId, {
                status: 'failed',
                errorCode,
                errorMessage,
                ackPayload: {
                    stage: command.type === 'session_start' ? 'create_local_session' : 'execute_local_command',
                },
            });
        }
        await this.deps.eventOutbox.flush(accountScope).catch(() => undefined);
        commandLog.warn('runtime_setup_failed', {
            status: 'failed',
            errorCode,
            commandId: command.commandId,
            conversationId: command.conversationId,
            localConversationId,
            executionId,
        });
    }
    async reject(accountScope, command, status, errorCode, errorMessage = errorCode, ackPayload) {
        await this.persistTerminalAck(accountScope, command.commandId, {
            status,
            errorCode,
            errorMessage,
            ...(ackPayload ? { ackPayload } : {}),
        });
        commandLog.warn('command_rejected', {
            status,
            errorCode,
            commandId: command.commandId,
            conversationId: command.conversationId,
            commandType: command.type,
        });
    }
    async recoverTerminalAck(accountScope, command, receipt) {
        const savedTerminalAck = isTerminalAck(receipt.lastAck) ? receipt.lastAck : undefined;
        if (!isTerminal(receipt.state) && !savedTerminalAck)
            return false;
        const status = isTerminal(receipt.state)
            ? receipt.state
            : savedTerminalAck.status;
        const persisted = await this.deps.ackOutbox.get(accountScope, command.commandId, status);
        if (!persisted) {
            const recoveredAck = savedTerminalAck?.status === status
                ? savedTerminalAck
                : recoveredTerminalAck(command, receipt, status);
            await this.deps.ackOutbox.enqueue(accountScope, command.commandId, recoveredAck);
        }
        if (!isTerminal(receipt.state)) {
            await this.deps.receipts.transition(accountScope, command.commandId, status);
        }
        if (status === 'completed' && command.type === 'session_start' && receipt.localConversationId) {
            const mapping = await this.deps.mappings.getByLocalConversationId(accountScope, receipt.localConversationId);
            if (mapping?.state === 'runtime_accepted') {
                await this.deps.mappings.transition(accountScope, mapping.conversationId, 'active');
            }
        }
        await Promise.resolve(this.deps.ackOutbox.flush(accountScope)).catch(() => undefined);
        return true;
    }
    async persistTerminalAck(accountScope, commandId, ack) {
        await this.deps.receipts.saveAck(accountScope, commandId, ack);
        await this.deps.ackOutbox.enqueue(accountScope, commandId, ack);
        const receipt = await this.deps.receipts.get(accountScope, commandId);
        if (!receipt)
            throw new Error('COMMAND_RECEIPT_NOT_FOUND');
        if (receipt.state !== ack.status) {
            if (isTerminal(receipt.state))
                throw new Error('TERMINAL_RECEIPT_ACK_MISMATCH');
            await this.deps.receipts.transition(accountScope, commandId, ack.status);
        }
        await this.deps.ackOutbox.persistAndSend(accountScope, commandId, ack).catch(() => undefined);
    }
    async persistAck(accountScope, commandId, ack) {
        await this.deps.receipts.saveAck(accountScope, commandId, ack);
        await this.deps.ackOutbox.persistAndSend(accountScope, commandId, ack).catch(() => undefined);
    }
}
exports.RelayCommandProcessor = RelayCommandProcessor;
function readMessage(value, allowEmpty = false) {
    if ((value === undefined || value === null || (typeof value === 'string' && !value.trim())) &&
        allowEmpty) {
        return '';
    }
    if (typeof value !== 'string' || !value.trim())
        throw new Error('INVALID_MESSAGE_CONTENT');
    const content = value.trim();
    if (content.length > MAX_MESSAGE_LENGTH)
        throw new Error('MESSAGE_TOO_LARGE');
    return content;
}
function readCancelReason(value) {
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'string')
        throw new Error('INVALID_CANCEL_REASON');
    const reason = value.trim();
    if (!reason || reason.length > 100 || /[\u0000-\u001f\u007f]/.test(reason)) {
        throw new Error('INVALID_CANCEL_REASON');
    }
    return reason;
}
function buildPrompt(content, attachments) {
    const attachmentPrompt = attachments.length
        ? [
            '用户随消息发送了以下文件，已放入当前会话工作区，请只使用下列相对路径读取：',
            ...attachments.map((attachment, index) => {
                const meta = [attachment.mimeType, `${attachment.sizeBytes} bytes`].join(', ');
                return `- file_${index + 1}: ${attachment.relativePath} (${meta}), sha256=${attachment.sha256.slice(0, 12)}, original_name=${attachment.name}`;
            }),
        ].join('\n')
        : '';
    return [content, attachmentPrompt].filter(Boolean).join('\n\n');
}
function safeErrorCode(error, fallback = 'REMOTE_COMMAND_FAILED') {
    const explicitCode = error && typeof error === 'object' && 'code' in error
        ? error.code
        : undefined;
    if (typeof explicitCode === 'string' && /^[A-Z][A-Z0-9_]+$/.test(explicitCode)) {
        return explicitCode;
    }
    if (error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)) {
        return error.message;
    }
    return fallback;
}
function runtimeAckFailure(error, stage, fallback) {
    const rawErrorCode = safeErrorCode(error, fallback.fallbackCode);
    const runtimeUnavailable = rawErrorCode === 'ENOENT' || rawErrorCode === 'LOCAL_AGENT_RUNTIME_UNAVAILABLE';
    return {
        errorCode: runtimeUnavailable ? 'LOCAL_AGENT_RUNTIME_UNAVAILABLE' : rawErrorCode,
        errorMessage: runtimeUnavailable
            ? 'Desktop local Agent runtime is unavailable'
            : fallback.fallbackMessage,
        ackPayload: {
            stage,
            ...(runtimeUnavailable && rawErrorCode !== 'LOCAL_AGENT_RUNTIME_UNAVAILABLE'
                ? { runtime_error_code: rawErrorCode }
                : {}),
        },
    };
}
function setupErrorCode(error) {
    const code = safeErrorCode(error);
    return code === 'REMOTE_COMMAND_FAILED' ? 'LOCAL_EXECUTION_SETUP_FAILED' : code;
}
function cancelErrorCode(error) {
    const code = safeErrorCode(error);
    return code === 'REMOTE_COMMAND_FAILED' ? 'CANCEL_FAILED' : code;
}
function createLocalCancellationExecutionId(localConversationId, activePromptId, cancelCommandId) {
    return `desktop:${(0, security_1.stableDigest)(`${localConversationId}\u0000${activePromptId ?? cancelCommandId}`, 24)}`;
}
function isTerminal(state) {
    return state === 'completed' || state === 'rejected' || state === 'failed';
}
function isTerminalAck(ack) {
    return Boolean(ack && isTerminal(ack.status));
}
function recoveredTerminalAck(command, receipt, status) {
    if (status === 'completed') {
        return {
            status,
            ...(command.type === 'session_start' && receipt.localConversationId
                ? { desktopLocalConversationId: receipt.localConversationId }
                : {}),
        };
    }
    return {
        status,
        errorCode: 'DESKTOP_TERMINAL_ACK_RECOVERED',
        errorMessage: 'Desktop recovered a terminal command acknowledgement',
    };
}
function isTerminalCommandStatus(status) {
    return (status === 'completed' ||
        status === 'failed' ||
        status === 'rejected' ||
        status === 'expired' ||
        status === 'cancelled');
}
//# sourceMappingURL=relayCommandProcessor.js.map