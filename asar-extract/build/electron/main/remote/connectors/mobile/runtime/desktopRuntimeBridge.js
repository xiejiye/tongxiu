"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopRuntimeBridge = void 0;
const node_crypto_1 = require("node:crypto");
const remotePromptPolicy_1 = require("../../../remotePromptPolicy");
class DesktopRuntimeBridge {
    manager;
    options;
    executions = new Map();
    dispatchEvents = new Map();
    subscribers = new Set();
    unsubscribeManager;
    constructor(manager, options) {
        this.manager = manager;
        this.options = options;
        this.unsubscribeManager = manager.subscribeEvents(event => this.onRuntimeEvent(event));
    }
    getConversationState(localConversationId) {
        return this.manager.getConversationState(localConversationId);
    }
    resolveWorkspace(workspaceHint) {
        if (workspaceHint !== 'current') {
            return { workspaceHint, workspaceModeHint: 'session_output' };
        }
        const workspaceDir = this.options.getCurrentWorkspaceDir?.();
        if (!workspaceDir)
            throw new Error('CURRENT_WORKSPACE_UNAVAILABLE');
        return {
            workspaceHint,
            workspaceDir,
            workspaceModeHint: 'code_project',
        };
    }
    async prepareConversation(input) {
        const state = this.manager.getConversationState(input.localConversationId);
        if (state.busy) {
            return { prepared: false, reason: 'CONVERSATION_BUSY' };
        }
        const ownerWebContentsId = this.options.getOwnerWebContentsId();
        if (!ownerWebContentsId)
            return { prepared: false, reason: 'DESKTOP_UI_UNAVAILABLE' };
        const workspace = state.workspaceDir
            ? {
                workspaceDir: state.workspaceDir,
                workspaceInputKind: state.artifactMode === 'project'
                    ? 'project_workspace'
                    : 'session_workspace',
                workspaceModeHint: state.artifactMode === 'project'
                    ? 'code_project'
                    : 'session_output',
                sessionMode: state.sessionMode,
            }
            : await this.options.getConversationWorkspace?.(input.localConversationId);
        const workspaceDir = workspace?.workspaceDir || input.workspaceDir;
        const workspaceModeHint = workspace?.workspaceModeHint ||
            (input.workspaceHint === 'current' ? 'code_project' : 'session_output');
        // The relay bypasses the renderer's create-session IPC, including its config sync.
        const existingModel = await this.options.prepareRuntime?.(input.localConversationId);
        const selectedModel = input.content
            ? await this.options.resolveModelBinding?.({
                sessionId: input.localConversationId,
                content: input.content,
                workspaceModeHint,
            })
            : undefined;
        // Applying configuration can restart ACP and discard its in-memory session binding.
        const modelBinding = selectedModel || existingModel || undefined;
        const session = await this.manager.createSession({
            sessionId: input.localConversationId,
            ...(workspaceDir ? { workspaceDir } : {}),
            workspaceModeHint,
            ...(workspace?.workspaceInputKind
                ? { workspaceInputKind: workspace.workspaceInputKind }
                : {}),
            ...(workspace?.sessionMode ? { sessionMode: workspace.sessionMode } : {}),
            ...(modelBinding ? { modelBinding } : {}),
        }, ownerWebContentsId);
        return {
            prepared: true,
            workspaceDir: session.workspaceDir,
            workspaceModeHint,
            ...(workspace?.workspaceInputKind
                ? { workspaceInputKind: workspace.workspaceInputKind }
                : {}),
            ...(workspace?.sessionMode ? { sessionMode: workspace.sessionMode } : {}),
        };
    }
    async injectRemoteMessage(input) {
        if (this.manager.getConversationState(input.localConversationId).busy) {
            return { accepted: false, reason: 'CONVERSATION_BUSY' };
        }
        const prepared = await this.prepareConversation(input);
        if (!prepared.prepared)
            return { accepted: false, reason: prepared.reason };
        if (this.manager.getConversationState(input.localConversationId).busy) {
            return { accepted: false, reason: 'CONVERSATION_BUSY' };
        }
        const ownerWebContentsId = this.options.getOwnerWebContentsId();
        if (!ownerWebContentsId)
            return { accepted: false, reason: 'DESKTOP_UI_UNAVAILABLE' };
        try {
            this.dispatchEvents.set(input.localConversationId, []);
            const result = await this.manager.sendPrompt({
                sessionId: input.localConversationId,
                prompt: input.content,
                workspaceDir: prepared.workspaceDir,
                workspaceModeHint: prepared.workspaceModeHint,
                ...(prepared.workspaceInputKind
                    ? { workspaceInputKind: prepared.workspaceInputKind }
                    : {}),
                ...(prepared.sessionMode ? { sessionMode: prepared.sessionMode } : {}),
                _meta: (0, remotePromptPolicy_1.buildRemotePromptMeta)(),
            }, ownerWebContentsId);
            if (!result.accepted || typeof result.promptId !== 'number') {
                this.dispatchEvents.delete(input.localConversationId);
                return { accepted: false, reason: 'REMOTE_MESSAGE_REJECTED' };
            }
            const execution = {
                accountScope: input.accountScope,
                executionId: this.options.createExecutionId?.() || (0, node_crypto_1.randomUUID)(),
                commandId: input.commandId,
                conversationId: input.conversationId,
                localConversationId: input.localConversationId,
                workspaceDir: prepared.workspaceDir,
                promptId: result.promptId,
                active: false,
                pendingEvents: (this.dispatchEvents.get(input.localConversationId) || []).filter(event => event.promptId === result.promptId),
            };
            this.dispatchEvents.delete(input.localConversationId);
            this.executions.set(executionKey(input.localConversationId, result.promptId), execution);
            return {
                accepted: true,
                executionId: execution.executionId,
                promptId: result.promptId,
                localConversationId: input.localConversationId,
            };
        }
        catch (error) {
            this.dispatchEvents.delete(input.localConversationId);
            if (/正在处理上一条消息|in flight|busy/i.test(String(error))) {
                return { accepted: false, reason: 'CONVERSATION_BUSY' };
            }
            throw error;
        }
    }
    activateExecution(executionId) {
        const execution = Array.from(this.executions.values()).find(current => current.executionId === executionId);
        if (!execution || execution.active)
            return false;
        execution.active = true;
        const pendingEvents = execution.pendingEvents.splice(0);
        for (const event of pendingEvents)
            this.publishExecutionEvent(execution, event);
        return true;
    }
    getActiveExecution(localConversationId) {
        const execution = Array.from(this.executions.values()).find(current => current.localConversationId === localConversationId);
        return execution ? toCorrelation(execution) : undefined;
    }
    async cancelExecution(executionId, localConversationId) {
        const entry = Array.from(this.executions.entries()).find(([, current]) => current.executionId === executionId);
        if (!entry) {
            if (!localConversationId || !this.manager.getConversationState(localConversationId).busy) {
                return { status: 'already_finished' };
            }
            const ownerWebContentsId = this.options.getOwnerWebContentsId();
            if (!ownerWebContentsId)
                throw new Error('DESKTOP_UI_UNAVAILABLE');
            await withTimeout(this.manager.cancelPrompt({ sessionId: localConversationId }, ownerWebContentsId), this.options.cancelTimeoutMs ?? 10_000, 'CANCEL_TIMEOUT');
            return { status: 'canceled' };
        }
        const [key, execution] = entry;
        const correlation = toCorrelation(execution);
        const ownerWebContentsId = this.options.getOwnerWebContentsId();
        if (!ownerWebContentsId)
            throw new Error('DESKTOP_UI_UNAVAILABLE');
        await withTimeout(this.manager.cancelPrompt({ sessionId: execution.localConversationId }, ownerWebContentsId), this.options.cancelTimeoutMs ?? 10_000, 'CANCEL_TIMEOUT');
        if (this.executions.get(key) !== execution) {
            return { status: 'already_finished', execution: correlation };
        }
        this.executions.delete(key);
        return { status: 'canceled', execution: correlation };
    }
    async abortExecution(executionId) {
        const entry = Array.from(this.executions.entries()).find(([, current]) => current.executionId === executionId);
        if (!entry)
            return false;
        const [key, execution] = entry;
        this.executions.delete(key);
        const ownerWebContentsId = this.options.getOwnerWebContentsId();
        if (!ownerWebContentsId)
            return false;
        await this.manager.cancelPrompt({ sessionId: execution.localConversationId }, ownerWebContentsId);
        return true;
    }
    subscribe(listener) {
        this.subscribers.add(listener);
        return () => this.subscribers.delete(listener);
    }
    dispose() {
        this.unsubscribeManager();
        this.executions.clear();
        this.dispatchEvents.clear();
        this.subscribers.clear();
    }
    onRuntimeEvent(event) {
        if (typeof event.promptId !== 'number')
            return;
        const key = executionKey(event.sessionId, event.promptId);
        const execution = this.executions.get(key);
        if (!execution) {
            this.dispatchEvents.get(event.sessionId)?.push(event);
            return;
        }
        if (!execution.active) {
            execution.pendingEvents.push(event);
            return;
        }
        this.publishExecutionEvent(execution, event);
    }
    publishExecutionEvent(execution, event) {
        const key = executionKey(execution.localConversationId, execution.promptId);
        const correlated = {
            accountScope: execution.accountScope,
            executionId: execution.executionId,
            commandId: execution.commandId,
            conversationId: execution.conversationId,
            localConversationId: execution.localConversationId,
            workspaceDir: execution.workspaceDir,
            promptId: execution.promptId,
            event,
        };
        for (const listener of this.subscribers)
            listener(correlated);
        if (event.kind === 'done' || event.kind === 'error')
            this.executions.delete(key);
    }
}
exports.DesktopRuntimeBridge = DesktopRuntimeBridge;
function executionKey(localConversationId, promptId) {
    return `${localConversationId}\u0000${promptId}`;
}
function toCorrelation(execution) {
    return {
        accountScope: execution.accountScope,
        executionId: execution.executionId,
        commandId: execution.commandId,
        conversationId: execution.conversationId,
        localConversationId: execution.localConversationId,
        workspaceDir: execution.workspaceDir,
        promptId: execution.promptId,
    };
}
async function withTimeout(promise, timeoutMs, errorCode) {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error(errorCode)), timeoutMs);
            }),
        ]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
//# sourceMappingURL=desktopRuntimeBridge.js.map