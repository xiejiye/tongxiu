"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.remoteAgentRunner = void 0;
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const agentMessageText_1 = require("./agentMessageText");
const externalConversationStore_1 = require("./externalConversationStore");
const externalFileStore_1 = require("./externalFileStore");
const historyStore_1 = require("./historyStore");
const citations_1 = require("../../../../shared/client/citations");
const localAgentModelRoutingCore_1 = require("../../../../src/lib/agent/localAgentModelRoutingCore");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const scheduleAuth_1 = require("../../schedules/scheduleAuth");
const remotePromptPolicy_1 = require("../remotePromptPolicy");
const security_1 = require("../security");
function buildPromptWithHistory(content, historyContext) {
    if (!historyContext.trim())
        return content;
    return [
        `以下是当前会话最近的上下文，请在此基础上继续回答：\n${historyContext}`,
        `用户任务：${content}`,
    ].join('\n\n');
}
function classifyAttachmentType(candidate) {
    const mime = candidate.mime || (candidate.name ? (0, security_1.getMimeFromFilename)(candidate.name) : '');
    const typeHint = `${candidate.kind || ''} ${candidate.artifactType || ''}`.toLowerCase();
    if (typeHint.includes('image') || mime.startsWith('image/'))
        return 'image';
    if (typeHint.includes('audio') || mime.startsWith('audio/'))
        return 'audio';
    if (typeHint.includes('video') || mime.startsWith('video/'))
        return 'video';
    return 'file';
}
function getExternalModelRoutingSignals(request) {
    const attachments = request.attachments || [];
    return {
        content: request.text,
        hasFiles: attachments.length > 0,
        hasImages: attachments.some(attachment => {
            const mime = attachment.mime || (attachment.name ? (0, security_1.getMimeFromFilename)(attachment.name) : '');
            return attachment.type === 'image' || mime.startsWith('image/');
        }),
    };
}
function isSafeOutputRelPath(relPath) {
    const normalized = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    return (normalized.startsWith('output/') && !normalized.includes('../') && !path_1.default.isAbsolute(normalized));
}
function isPathInside(parent, child) {
    const relative = path_1.default.relative(parent, child);
    return relative === '' || (!relative.startsWith('..') && !path_1.default.isAbsolute(relative));
}
function getArtifactFromUpdate(event) {
    if (event.kind !== 'session/update')
        return null;
    const update = event.update;
    if (!update)
        return null;
    const source = update.sessionUpdate === 'artifact'
        ? update
        : update.sessionUpdate === 'tool_call_update' &&
            update.rawOutput &&
            typeof update.rawOutput === 'object' &&
            update.rawOutput.type === 'artifact'
            ? update.rawOutput
            : null;
    if (!source)
        return null;
    const artifactPath = typeof source.abs_path === 'string'
        ? source.abs_path
        : typeof source.path === 'string'
            ? source.path
            : undefined;
    const relPath = typeof source.rel_path === 'string' ? source.rel_path : undefined;
    const name = typeof source.filename === 'string'
        ? source.filename
        : artifactPath
            ? path_1.default.basename(artifactPath)
            : relPath
                ? path_1.default.basename(relPath)
                : undefined;
    const mime = typeof source.mime === 'string'
        ? source.mime
        : typeof source.mime_type === 'string'
            ? source.mime_type
            : undefined;
    const size = typeof source.size === 'number'
        ? source.size
        : typeof source.size_bytes === 'number'
            ? source.size_bytes
            : undefined;
    return {
        path: artifactPath,
        relPath,
        name,
        mime,
        size,
        kind: typeof source.kind === 'string' ? source.kind : undefined,
        artifactType: typeof source.artifact_type === 'string' ? source.artifact_type : undefined,
    };
}
function getOutputLinksFromText(text) {
    const relPaths = new Set();
    const markdownLinkRegex = /!?\[[^\]]*]\((output\/[^)\s]+)\)/g;
    const bareOutputRegex = /(^|[\s(])((?:\.\/)?output\/[^\s)'"<>]+)/g;
    let match;
    while ((match = markdownLinkRegex.exec(text)) !== null) {
        relPaths.add(decodeURIComponent(match[1]));
    }
    while ((match = bareOutputRegex.exec(text)) !== null) {
        relPaths.add(decodeURIComponent(match[2].replace(/^\.\//, '')));
    }
    return Array.from(relPaths);
}
function getAttachmentPromptText(attachments) {
    if (attachments.length === 0)
        return '';
    const lines = attachments.map((attachment, index) => {
        const name = attachment.name || `attachment-${index + 1}`;
        const meta = [attachment.mime, attachment.size ? `${attachment.size} bytes` : '']
            .filter(Boolean)
            .join(', ');
        return `- file_${index + 1}: ${attachment.relPath}${meta ? ` (${meta})` : ''}, sha256=${attachment.sha256.slice(0, 12)}, original_name=${name}`;
    });
    return [
        '用户随消息发送了以下文件，已放入当前会话工作区，请只使用下列相对路径读取：',
        ...lines,
    ].join('\n');
}
class RemoteAgentRunner {
    runs = new Map();
    runningConversationKeys = new Map();
    eventQueue = Promise.resolve();
    generation = 0;
    disposed = false;
    resetting = Promise.resolve();
    pendingRuns = new Set();
    pendingCancellations = new Set();
    unsubscribeEvents;
    constructor() {
        this.unsubscribeEvents = boxAgentManager_1.boxAgentManager.subscribeEvents(event => {
            this.handleLocalAgentEvent(event);
        });
    }
    run(request, callbacks = {}) {
        const generation = this.generation;
        const pending = this.resetting.then(() => this.runCurrent(request, callbacks, generation));
        this.pendingRuns.add(pending);
        void pending.finally(() => this.pendingRuns.delete(pending)).catch(() => undefined);
        return pending;
    }
    async runCurrent(request, callbacks, generation) {
        const runId = request.metadata?.runId;
        const resolvedRunId = typeof runId === 'string' && runId.trim() ? runId.trim() : request.externalMessageId;
        const canceled = () => ({ accepted: false, runId: resolvedRunId });
        const current = () => !this.disposed && generation === this.generation;
        if (!current())
            return canceled();
        const binding = await externalConversationStore_1.externalConversationStore.resolveBinding(request);
        if (!current())
            return canceled();
        const conversationKey = (0, externalConversationStore_1.getExternalConversationKey)(request);
        const rejectConcurrentRun = (activeRunId) => {
            electron_log_1.default.warn('[remote-agent-runner] rejected concurrent external run', {
                ...(0, security_1.getExternalAuditFields)(request),
                runId: resolvedRunId,
                activeRunId,
            });
            callbacks.onEvent?.({
                type: 'error',
                runId: resolvedRunId,
                desktopSessionId: binding.desktopSessionId,
                message: '上一条消息仍在处理中，请稍后再试。',
            });
            return { accepted: false, runId: resolvedRunId, desktopSessionId: binding.desktopSessionId };
        };
        let activeRunId = this.runningConversationKeys.get(conversationKey);
        if (activeRunId)
            return rejectConcurrentRun(activeRunId);
        const persisted = await (0, historyStore_1.hasPersistedExternalMessage)(request);
        if (!current())
            return canceled();
        if (persisted) {
            electron_log_1.default.info('[remote-agent-runner] skipped duplicate external run', {
                ...(0, security_1.getExternalAuditFields)(request),
                runId: resolvedRunId,
                desktopSessionId: binding.desktopSessionId,
            });
            callbacks.onEvent?.({
                type: 'done',
                runId: resolvedRunId,
                desktopSessionId: binding.desktopSessionId,
                stopReason: 'duplicate',
            });
            return { accepted: false, runId: resolvedRunId, desktopSessionId: binding.desktopSessionId };
        }
        // The persisted-message lookup may let another run claim this conversation.
        activeRunId = this.runningConversationKeys.get(conversationKey);
        if (activeRunId)
            return rejectConcurrentRun(activeRunId);
        const state = {
            generation,
            runId: resolvedRunId,
            desktopSessionId: binding.desktopSessionId,
            request,
            responseChunks: [],
            citationSources: [],
            sourceToolTypes: new Map(),
            artifacts: [],
            artifactPaths: new Set(),
            historyStarted: false,
            callbacks,
        };
        this.runs.set(resolvedRunId, state);
        this.runningConversationKeys.set(conversationKey, resolvedRunId);
        electron_log_1.default.info('[remote-agent-runner] accepted external run', {
            ...(0, security_1.getExternalAuditFields)(request),
            runId: resolvedRunId,
            desktopSessionId: binding.desktopSessionId,
        });
        this.emit(state, {
            type: 'accepted',
            runId: resolvedRunId,
            desktopSessionId: binding.desktopSessionId,
        });
        this.emit(state, {
            type: 'started',
            runId: resolvedRunId,
            desktopSessionId: binding.desktopSessionId,
        });
        const ensureCurrent = () => {
            if (!current())
                throw new Error('External run canceled');
        };
        try {
            ensureCurrent();
            await (0, historyStore_1.beginExternalRunHistory)({
                request,
                runId: resolvedRunId,
                desktopSessionId: binding.desktopSessionId,
            });
            ensureCurrent();
            state.historyStarted = true;
            this.notifyHistoryChanged(state, 'started');
            const auth = await (0, scheduleAuth_1.prepareBoxAgentAuthForWarmup)();
            ensureCurrent();
            if (auth.status === 'missing') {
                throw new Error('登录态已过期，请在桌面端重新登录后再使用消息机器人。');
            }
            if (auth.status === 'failed') {
                throw new Error(auth.error || '登录态刷新失败，请稍后重试。');
            }
            const persistedBinding = await (0, historyStore_1.getPersistedExternalSessionBinding)(binding.desktopSessionId);
            const persistedModelBinding = persistedBinding?.modelBinding;
            ensureCurrent();
            if (persistedModelBinding) {
                electron_log_1.default.info('[remote-agent-runner] reusing persisted session model binding', {
                    ...(0, security_1.getExternalAuditFields)(request),
                    desktopSessionId: binding.desktopSessionId,
                    source: persistedModelBinding.source,
                    model: persistedModelBinding.model,
                });
            }
            const defaultModelBinding = persistedModelBinding
                ? undefined
                : await boxAgentManager_1.boxAgentManager.getDefaultModelBinding();
            if (defaultModelBinding) {
                electron_log_1.default.info('[remote-agent-runner] using new-session default model binding', {
                    ...(0, security_1.getExternalAuditFields)(request),
                    desktopSessionId: binding.desktopSessionId,
                    source: defaultModelBinding.source,
                    model: defaultModelBinding.model,
                });
            }
            const baseModelBinding = persistedModelBinding || defaultModelBinding;
            const effectiveModelBinding = baseModelBinding
                ? (0, localAgentModelRoutingCore_1.resolveBoundSessionModelBinding)(baseModelBinding, getExternalModelRoutingSignals(request))
                : undefined;
            if (baseModelBinding && effectiveModelBinding?.model !== baseModelBinding.model) {
                electron_log_1.default.info('[remote-agent-runner] auto-routed external session model binding', {
                    ...(0, security_1.getExternalAuditFields)(request),
                    desktopSessionId: binding.desktopSessionId,
                    previousModel: baseModelBinding.model,
                    model: effectiveModelBinding?.model,
                });
            }
            const session = await boxAgentManager_1.boxAgentManager.createExternalSession({
                sessionId: binding.desktopSessionId,
                ...(persistedBinding
                    ? {
                        workspaceDir: persistedBinding.workspaceDir,
                        workspaceInputKind: persistedBinding.workspaceInputKind,
                    }
                    : {}),
                ...(effectiveModelBinding ? { modelBinding: effectiveModelBinding } : {}),
                ...(defaultModelBinding ? { forceNewSession: true } : {}),
            });
            ensureCurrent();
            if (effectiveModelBinding) {
                await (0, historyStore_1.persistExternalSessionModelBinding)(binding.desktopSessionId, session.modelBinding || effectiveModelBinding, session);
            }
            ensureCurrent();
            const historyContext = session?.created
                ? await (0, historyStore_1.buildHistoryContextPrompt)(binding.desktopSessionId, {
                    excludeRunId: resolvedRunId,
                })
                : '';
            ensureCurrent();
            state.workspaceDir = session.workspaceDir;
            const materializedAttachments = await this.materializeAttachments(request, session.workspaceDir, binding.desktopSessionId, resolvedRunId);
            ensureCurrent();
            const promptContent = [request.text, getAttachmentPromptText(materializedAttachments)]
                .filter(part => part.trim())
                .join('\n\n');
            const prompt = buildPromptWithHistory(promptContent, historyContext);
            const accepted = await boxAgentManager_1.boxAgentManager.sendExternalPrompt({
                sessionId: binding.desktopSessionId,
                prompt,
                _meta: (0, remotePromptPolicy_1.buildRemotePromptMeta)(),
            });
            state.promptId = accepted?.promptId;
            ensureCurrent();
        }
        catch (error) {
            if (!current()) {
                await boxAgentManager_1.boxAgentManager.releaseExternalSession(binding.desktopSessionId);
                return canceled();
            }
            const message = error instanceof Error ? error.message : String(error);
            await this.finishRun(state, message);
            this.emit(state, {
                type: 'error',
                runId: resolvedRunId,
                desktopSessionId: binding.desktopSessionId,
                message,
            });
        }
        return { accepted: true, runId: resolvedRunId, desktopSessionId: binding.desktopSessionId };
    }
    async cancel(runId) {
        const state = this.runs.get(runId);
        if (!state)
            return false;
        try {
            await boxAgentManager_1.boxAgentManager.cancelExternalPrompt({ sessionId: state.desktopSessionId });
            await this.finishRun(state, undefined, 'cancelled');
            this.emit(state, {
                type: 'cancelled',
                runId,
                desktopSessionId: state.desktopSessionId,
            });
            return true;
        }
        catch (error) {
            this.emit(state, {
                type: 'error',
                runId,
                desktopSessionId: state.desktopSessionId,
                message: error instanceof Error ? error.message : String(error),
            });
            return false;
        }
        finally {
            this.cleanupRun(state);
        }
    }
    cancelByConnector(params) {
        const pending = this.cancelConnectorRuns(params, this.generation);
        this.pendingCancellations.add(pending);
        void pending.finally(() => this.pendingCancellations.delete(pending)).catch(() => undefined);
        return pending;
    }
    async cancelConnectorRuns(params, generation) {
        const matches = Array.from(this.runs.values()).filter(state => {
            if (state.request.source !== params.source)
                return false;
            if (params.accountId && state.request.accountId !== params.accountId)
                return false;
            if (params.connectorAccountId &&
                state.request.connectorAccountId !== params.connectorAccountId) {
                return false;
            }
            return true;
        });
        await Promise.all(matches.map(state => this.cancel(state.runId)));
        if (generation !== this.generation)
            return { cancelled: matches.length, released: 0 };
        const bindings = await externalConversationStore_1.externalConversationStore.listBindings(params);
        if (generation !== this.generation)
            return { cancelled: matches.length, released: 0 };
        const sessionIds = new Set([
            ...matches.map(state => state.desktopSessionId),
            ...bindings.map(binding => binding.desktopSessionId),
        ]);
        await Promise.all(Array.from(sessionIds, sessionId => boxAgentManager_1.boxAgentManager.releaseExternalSession(sessionId)));
        return { cancelled: matches.length, released: sessionIds.size };
    }
    reset() {
        this.generation++;
        const sessions = new Set(Array.from(this.runs.values(), state => state.desktopSessionId));
        const preparing = [...this.pendingRuns];
        this.runs.clear();
        this.runningConversationKeys.clear();
        externalConversationStore_1.externalConversationStore.clear();
        // Block new work until old preparations have exited and active sessions are released.
        this.resetting = Promise.allSettled([
            this.resetting,
            ...preparing,
            ...this.pendingCancellations,
            ...Array.from(sessions, id => boxAgentManager_1.boxAgentManager.releaseExternalSession(id)),
        ]);
        return this.resetting;
    }
    dispose() {
        this.disposed = true;
        this.unsubscribeEvents();
        return this.reset();
    }
    handleLocalAgentEvent(event) {
        this.eventQueue = this.eventQueue
            .then(() => this.handleLocalAgentEventAsync(event))
            .catch(error => {
            electron_log_1.default.warn('[remote-agent-runner] failed to handle local agent event', {
                error: error instanceof Error ? error.message : String(error),
            });
        });
    }
    async handleLocalAgentEventAsync(event) {
        const run = Array.from(this.runs.values()).find(item => item.desktopSessionId === event.sessionId);
        if (!run || run.completion)
            return;
        if (run.promptId !== undefined &&
            event.promptId !== undefined &&
            event.promptId !== run.promptId)
            return;
        if (event.kind === 'session/update' &&
            ['tool_call', 'tool_call_update'].includes(event.update?.sessionUpdate)) {
            const update = event.update;
            const sourceType = (0, citations_1.citationUpdateSourceType)(update);
            if (sourceType && typeof update.toolCallId === 'string')
                run.sourceToolTypes.set(update.toolCallId, sourceType);
            const payload = (0, citations_1.extractCitationSourcePayload)(update, sourceType || run.sourceToolTypes.get(update.toolCallId) || null);
            if (payload && typeof payload.toolCallId === 'string') {
                // 外部回复正文仍为字符串；来源单独保存，避免工具结果在历史恢复时丢失。
                run.citationSources = (0, citations_1.upsertCitationSourceGroup)(run.citationSources, {
                    toolCallId: payload.toolCallId,
                    sourceType: payload.type,
                    ...('summary' in payload ? { summary: payload.summary } : {}),
                    refs: payload.refs,
                });
            }
        }
        const textChunk = (0, agentMessageText_1.extractAgentMessageText)(event);
        if (textChunk) {
            run.responseChunks.push(textChunk);
            await this.collectArtifactsFromText(run, textChunk);
        }
        const artifact = getArtifactFromUpdate(event);
        if (artifact) {
            await this.addArtifact(run, artifact);
        }
        this.emit(run, {
            type: 'agent_event',
            runId: run.runId,
            desktopSessionId: run.desktopSessionId,
            event,
        });
        if (event.kind === 'done') {
            await this.collectArtifactsFromChangeSet(run, event.changeSet);
            if (!run.responseChunks.join('').trim() && run.artifacts.length === 0) {
                const message = '模型未返回可展示内容，请重试或切换模型。';
                await this.finishRun(run, message);
                this.emit(run, {
                    type: 'error',
                    runId: run.runId,
                    desktopSessionId: run.desktopSessionId,
                    message,
                });
                return;
            }
            await this.finishRun(run);
            this.emit(run, {
                type: 'done',
                runId: run.runId,
                desktopSessionId: run.desktopSessionId,
                stopReason: event.stopReason || 'end_turn',
                artifacts: run.artifacts,
            });
        }
        if (event.kind === 'error') {
            const message = event.message || '本地 Agent 执行失败';
            await this.finishRun(run, message);
            this.emit(run, {
                type: 'error',
                runId: run.runId,
                desktopSessionId: run.desktopSessionId,
                message,
            });
        }
        if (event.kind === 'cancelled')
            await this.finishRun(run, undefined, 'cancelled');
    }
    async collectArtifactsFromChangeSet(state, changeSet) {
        if (!state.workspaceDir || !changeSet?.filesPreview?.length)
            return;
        for (const file of changeSet.filesPreview) {
            if (file.changeType !== 'added' && file.changeType !== 'modified')
                continue;
            if (!isSafeOutputRelPath(file.relativePath))
                continue;
            await this.addArtifact(state, { relPath: file.relativePath });
        }
    }
    finishRun(state, errorMessage, status) {
        // 取消与终态事件可能同时到达；同一轮只写入一次最终快照。
        return (state.completion ??= this.persistFinishedRun(state, errorMessage, status));
    }
    async persistFinishedRun(state, errorMessage, status) {
        const responseText = state.responseChunks.join('').trim();
        try {
            await (0, historyStore_1.updateExternalAssistantMessage)({
                desktopSessionId: state.desktopSessionId,
                runId: state.runId,
                content: responseText ||
                    (errorMessage
                        ? `⚠️ 本地 Agent 出错：${errorMessage}`
                        : '本地 Agent 已完成，但没有返回可展示文本。'),
                status: status || (errorMessage ? 'error' : 'done'),
                citationSources: state.citationSources,
                errorMessage,
            });
        }
        catch (error) {
            electron_log_1.default.warn('[remote-agent-runner] failed to finalize external run history', {
                runId: state.runId,
                desktopSessionId: state.desktopSessionId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
        finally {
            this.notifyHistoryChanged(state, 'finished');
            this.cleanupRun(state);
        }
    }
    cleanupRun(state) {
        if (this.runs.get(state.runId) !== state)
            return;
        this.runs.delete(state.runId);
        const conversationKey = this.getConversationKey(state.request);
        if (this.runningConversationKeys.get(conversationKey) === state.runId)
            this.runningConversationKeys.delete(conversationKey);
    }
    notifyHistoryChanged(state, phase) {
        for (const window of electron_1.BrowserWindow.getAllWindows()) {
            if (window.isDestroyed())
                continue;
            window.webContents.send('remote-history:changed', {
                sessionId: state.desktopSessionId,
                source: state.request.source,
                phase,
            });
        }
    }
    emit(state, event) {
        if (state.generation !== this.generation || this.disposed)
            return;
        try {
            state.callbacks.onEvent?.(event);
        }
        catch (error) {
            electron_log_1.default.warn('[remote-agent-runner] external event callback failed', {
                runId: state.runId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    getConversationKey(request) {
        return (0, externalConversationStore_1.getExternalConversationKey)(request);
    }
    async materializeAttachments(request, workspaceDir, desktopSessionId, runId) {
        const attachments = request.attachments || [];
        if (attachments.length === 0)
            return [];
        if (attachments.length > security_1.MAX_EXTERNAL_ATTACHMENT_COUNT) {
            throw new Error(`附件数量不能超过 ${security_1.MAX_EXTERNAL_ATTACHMENT_COUNT} 个`);
        }
        const fileIds = attachments.map(attachment => attachment.fileId);
        if (fileIds.some(fileId => !fileId)) {
            throw new Error('附件缺少 fileId，无法送达本地 Agent');
        }
        const workspaceRealPath = await promises_1.default.realpath(workspaceDir);
        const materializedFiles = await (0, externalFileStore_1.materializeExternalTemporaryFiles)({
            fileIds: fileIds,
            sessionId: desktopSessionId,
            workspaceDir: workspaceRealPath,
        });
        const filesById = new Map(materializedFiles.map(file => [file.id, file]));
        const materialized = [];
        let totalSize = 0;
        for (const [index, attachment] of attachments.entries()) {
            const fileId = attachment.fileId;
            const file = filesById.get(fileId);
            if (!file) {
                electron_log_1.default.warn('[remote-agent-runner] external attachment file not found', {
                    runId,
                    ...(0, security_1.getExternalAuditFields)(request),
                    fileId,
                });
                continue;
            }
            const resolvedPath = path_1.default.resolve(file.file_path);
            if (!isPathInside(workspaceRealPath, resolvedPath)) {
                throw new Error('附件目标路径越界');
            }
            const stat = await promises_1.default.stat(resolvedPath);
            if (!stat.isFile())
                continue;
            if (stat.size > security_1.MAX_EXTERNAL_ATTACHMENT_BYTES) {
                throw new Error('单个附件超过大小限制');
            }
            totalSize += stat.size;
            if (totalSize > security_1.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES) {
                throw new Error('附件总大小超过限制');
            }
            const name = file.file_name || attachment.name || `attachment-${index + 1}`;
            materialized.push({
                name,
                path: resolvedPath,
                relPath: path_1.default.relative(workspaceRealPath, resolvedPath).replace(/\\/g, '/'),
                mime: attachment.mime || (0, security_1.getMimeFromFilename)(name),
                size: stat.size,
                sha256: attachment.sha256 || (0, security_1.sha256Buffer)(await promises_1.default.readFile(resolvedPath)),
            });
        }
        return materialized;
    }
    async collectArtifactsFromText(state, text) {
        if (!state.workspaceDir)
            return;
        for (const relPath of getOutputLinksFromText(text)) {
            if (!isSafeOutputRelPath(relPath))
                continue;
            await this.addArtifact(state, { relPath });
        }
    }
    async addArtifact(state, candidate) {
        const workspaceDir = state.workspaceDir;
        let artifactPath = candidate.path;
        if (!artifactPath &&
            workspaceDir &&
            candidate.relPath &&
            isSafeOutputRelPath(candidate.relPath)) {
            artifactPath = path_1.default.join(workspaceDir, candidate.relPath);
        }
        if (!artifactPath)
            return;
        const resolvedPath = path_1.default.resolve(artifactPath);
        if (workspaceDir && !isPathInside(path_1.default.resolve(workspaceDir), resolvedPath)) {
            electron_log_1.default.warn('[remote-agent-runner] ignored artifact outside workspace', {
                runId: state.runId,
                artifactPath: (0, security_1.redactPath)(resolvedPath),
                workspaceDir: (0, security_1.redactPath)(workspaceDir),
            });
            return;
        }
        if (state.artifactPaths.has(resolvedPath))
            return;
        try {
            const linkStat = await promises_1.default.lstat(resolvedPath);
            if (linkStat.isSymbolicLink()) {
                electron_log_1.default.warn('[remote-agent-runner] ignored symlink artifact', {
                    runId: state.runId,
                    artifactPath: (0, security_1.redactPath)(resolvedPath),
                });
                return;
            }
            const realWorkspaceDir = workspaceDir ? await promises_1.default.realpath(workspaceDir) : undefined;
            const realArtifactPath = await promises_1.default.realpath(resolvedPath);
            if (realWorkspaceDir && !isPathInside(realWorkspaceDir, realArtifactPath)) {
                electron_log_1.default.warn('[remote-agent-runner] ignored artifact resolving outside workspace', {
                    runId: state.runId,
                    artifactPath: (0, security_1.redactPath)(realArtifactPath),
                    workspaceDir: (0, security_1.redactPath)(realWorkspaceDir),
                });
                return;
            }
            const stat = await promises_1.default.stat(realArtifactPath);
            if (!stat.isFile())
                return;
            const name = candidate.name || path_1.default.basename(realArtifactPath);
            const mime = candidate.mime || (0, security_1.getMimeFromFilename)(name);
            state.artifactPaths.add(realArtifactPath);
            state.artifacts.push({
                type: classifyAttachmentType({ ...candidate, name, mime }),
                name,
                path: realArtifactPath,
                relPath: candidate.relPath,
                mime,
                size: candidate.size || stat.size,
            });
        }
        catch (error) {
            electron_log_1.default.warn('[remote-agent-runner] failed to collect artifact', {
                runId: state.runId,
                artifactPath: (0, security_1.redactPath)(resolvedPath),
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
exports.remoteAgentRunner = new RemoteAgentRunner();
//# sourceMappingURL=remoteAgentRunner.js.map