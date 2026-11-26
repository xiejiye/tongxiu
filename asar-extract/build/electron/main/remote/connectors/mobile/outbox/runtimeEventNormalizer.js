"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RuntimeEventForwarder = void 0;
const agentMessageText_1 = require("../../../agent/agentMessageText");
const externalReplySanitizer_1 = require("../../../agent/externalReplySanitizer");
const artifactPolicy_1 = require("../artifacts/artifactPolicy");
const STREAM_FLUSH_INTERVAL_MS = 300;
class RuntimeEventForwarder {
    outbox;
    options;
    buffers = new Map();
    queues = new Map();
    constructor(outbox, options) {
        this.outbox = outbox;
        this.options = options;
    }
    observe(runtimeEvent) {
        const artifactSync = this.options.artifacts?.observe(runtimeEvent) || Promise.resolve();
        const accountScope = runtimeEvent.accountScope;
        this.collectLocalArtifact(runtimeEvent);
        const text = (0, agentMessageText_1.extractAgentMessageText)(runtimeEvent.event);
        if (text) {
            const buffer = this.getBuffer(accountScope, runtimeEvent);
            buffer.totalContent += text;
            if (!buffer.timer) {
                buffer.timer = setTimeout(() => {
                    buffer.timer = undefined;
                    this.enqueue(buffer.executionId, () => this.flushBuffer(buffer, false));
                }, STREAM_FLUSH_INTERVAL_MS);
            }
            return;
        }
        if (runtimeEvent.event.kind === 'session/update') {
            const stage = normalizeRuntimeStage(runtimeEvent.event.update);
            if (stage) {
                const buffer = this.getBuffer(accountScope, runtimeEvent);
                if (buffer.timer)
                    clearTimeout(buffer.timer);
                buffer.timer = undefined;
                this.enqueue(buffer.executionId, async () => {
                    await this.flushBuffer(buffer, false);
                    await this.enqueueStageUpdate(buffer, stage);
                });
            }
            return;
        }
        if (runtimeEvent.event.kind === 'done' || runtimeEvent.event.kind === 'error') {
            const terminalEvent = runtimeEvent.event;
            const buffer = this.getBuffer(accountScope, runtimeEvent);
            if (buffer.timer)
                clearTimeout(buffer.timer);
            buffer.timer = undefined;
            this.enqueue(buffer.executionId, async () => {
                await this.flushBuffer(buffer, true);
                await artifactSync.catch(() => undefined);
                if (terminalEvent.kind === 'done') {
                    await this.prepareLocalArtifacts(buffer, runtimeEvent.workspaceDir);
                    await this.options.history
                        ?.finalize({
                        localConversationId: runtimeEvent.localConversationId,
                        executionId: runtimeEvent.executionId,
                        content: buffer.publishedContent,
                        status: 'done',
                        ...(runtimeEvent.workspaceDir ? { workspaceDir: runtimeEvent.workspaceDir } : {}),
                        ...(terminalEvent.changeSet ? { changeSet: terminalEvent.changeSet } : {}),
                        ...(buffer.localArtifacts.size
                            ? {
                                artifacts: Array.from(buffer.localArtifacts.values()).sort((left, right) => left.relativePath.localeCompare(right.relativePath)),
                            }
                            : {}),
                    })
                        .catch(() => undefined);
                    await this.options.beforeTerminalEvents?.(runtimeEvent).catch(() => undefined);
                    if (terminalEvent.changeSet) {
                        await this.enqueueStageUpdate(buffer, {
                            stageType: 'change_set',
                            sessionUpdateType: 'done',
                            content: { content: sanitizeRelayValue(terminalEvent.changeSet) },
                        });
                    }
                    if (typeof terminalEvent.totalTokens === 'number') {
                        await this.enqueueStageUpdate(buffer, {
                            stageType: 'usage',
                            sessionUpdateType: 'done',
                            content: { content: { total_tokens: terminalEvent.totalTokens } },
                        });
                    }
                    await this.enqueueTerminalEvents(buffer, 'completed');
                    if (this.options.canUploadAccount?.(accountScope) !== false) {
                        await this.outbox.flush(accountScope).catch(() => undefined);
                        await this.options.afterCompletedEvents?.(accountScope).catch(() => undefined);
                    }
                }
                else {
                    await this.enqueueStageUpdate(buffer, {
                        stageType: 'error',
                        sessionUpdateType: 'error',
                        content: {
                            content: sanitizeRelayString(terminalEvent.message),
                            ...(terminalEvent.code !== undefined ? { error_code: terminalEvent.code } : {}),
                            ...(terminalEvent.category ? { error_category: terminalEvent.category } : {}),
                        },
                    });
                    await this.enqueueTerminalEvents(buffer, 'failed', terminalEvent.message);
                    await this.options.history
                        ?.finalize({
                        localConversationId: runtimeEvent.localConversationId,
                        executionId: runtimeEvent.executionId,
                        content: buffer.publishedContent,
                        status: 'error',
                        errorMessage: terminalEvent.message,
                        ...(runtimeEvent.workspaceDir ? { workspaceDir: runtimeEvent.workspaceDir } : {}),
                    })
                        .catch(() => undefined);
                }
                this.buffers.delete(runtimeEvent.executionId);
                if (terminalEvent.kind !== 'done' &&
                    this.options.canUploadAccount?.(accountScope) !== false) {
                    void this.outbox.flush(accountScope).catch(() => undefined);
                }
            });
        }
    }
    async finalizeCanceled(execution, input) {
        const runtimeEvent = {
            ...execution,
            event: {
                kind: 'done',
                sessionId: execution.localConversationId,
                promptId: execution.promptId,
                stopReason: 'cancelled',
            },
        };
        const artifactSync = this.options.artifacts?.observe(runtimeEvent) || Promise.resolve();
        const buffer = this.getBuffer(execution.accountScope, runtimeEvent);
        if (buffer.timer)
            clearTimeout(buffer.timer);
        buffer.timer = undefined;
        await this.enqueue(buffer.executionId, async () => {
            await this.flushBuffer(buffer, true);
            await artifactSync.catch(() => undefined);
            await this.enqueueTerminalEvents(buffer, 'canceled', undefined, input);
            await this.options.history
                ?.finalize({
                localConversationId: execution.localConversationId,
                executionId: execution.executionId,
                content: buffer.publishedContent,
                status: 'cancelled',
                ...(execution.workspaceDir ? { workspaceDir: execution.workspaceDir } : {}),
            })
                .catch(() => undefined);
            this.buffers.delete(execution.executionId);
            if (this.options.canUploadAccount?.(execution.accountScope) !== false) {
                void this.outbox.flush(execution.accountScope).catch(() => undefined);
            }
        });
    }
    async waitForIdle() {
        while (this.queues.size > 0) {
            await Promise.all(Array.from(this.queues.values()));
        }
    }
    getBuffer(accountScope, runtimeEvent) {
        const existing = this.buffers.get(runtimeEvent.executionId);
        if (existing)
            return existing;
        const created = {
            accountScope,
            conversationId: runtimeEvent.conversationId,
            localConversationId: runtimeEvent.localConversationId,
            commandId: runtimeEvent.commandId,
            executionId: runtimeEvent.executionId,
            messageId: `${runtimeEvent.executionId}:assistant`,
            totalContent: '',
            publishedContent: '',
            chunkIndex: 0,
            stageIndex: 0,
            localArtifactCandidates: new Map(),
            localArtifacts: new Map(),
        };
        this.buffers.set(runtimeEvent.executionId, created);
        return created;
    }
    collectLocalArtifact(runtimeEvent) {
        if (!runtimeEvent.workspaceDir)
            return;
        const candidates = (0, artifactPolicy_1.discoverArtifactCandidates)(runtimeEvent.event, runtimeEvent.executionId, runtimeEvent.workspaceDir);
        if (!candidates.length)
            return;
        const buffer = this.getBuffer(runtimeEvent.accountScope, runtimeEvent);
        for (const candidate of candidates) {
            buffer.localArtifactCandidates.set(candidate.relativePath, candidate);
        }
    }
    async prepareLocalArtifacts(buffer, workspaceDir) {
        if (!workspaceDir || !buffer.localArtifactCandidates.size)
            return;
        await Promise.allSettled(Array.from(buffer.localArtifactCandidates.values()).map(async (candidate) => {
            const prepared = await (0, artifactPolicy_1.prepareArtifact)(workspaceDir, candidate);
            if (prepared.kind !== 'ready')
                return;
            const artifact = prepared.artifact;
            buffer.localArtifacts.set(artifact.relativePath, {
                kind: artifact.mimeType.startsWith('image/') ? 'image' : 'file',
                relativePath: artifact.relativePath,
                name: artifact.name,
                mimeType: artifact.mimeType,
                sizeBytes: artifact.sizeBytes,
                sha256: artifact.sha256,
            });
        }));
    }
    async flushBuffer(buffer, final) {
        const visibleContent = (0, externalReplySanitizer_1.sanitizeExternalReplyStream)(buffer.totalContent, { final });
        if (!visibleContent.startsWith(buffer.publishedContent))
            return;
        const content = visibleContent.slice(buffer.publishedContent.length);
        if (!content)
            return;
        const chunkIndex = buffer.chunkIndex;
        buffer.publishedContent = visibleContent;
        buffer.chunkIndex += 1;
        await this.outbox.enqueue({
            accountScope: buffer.accountScope,
            conversationId: buffer.conversationId,
            event: {
                clientEventId: `${buffer.executionId}:assistant:${chunkIndex}`,
                type: 'assistant_message_delta',
                origin: 'desktop',
                payload: {
                    command_id: buffer.commandId,
                    execution_id: buffer.executionId,
                    message_id: buffer.messageId,
                    chunk_index: chunkIndex,
                    stage_type: 'generate',
                    content_type: 'text',
                    delta: content,
                },
            },
        });
        if (this.options.canUploadAccount?.(buffer.accountScope) !== false) {
            void this.outbox.flush(buffer.accountScope).catch(() => undefined);
        }
    }
    async enqueueStageUpdate(buffer, stage) {
        const stageIndex = buffer.stageIndex;
        buffer.stageIndex += 1;
        await this.outbox.enqueue({
            accountScope: buffer.accountScope,
            conversationId: buffer.conversationId,
            event: {
                clientEventId: `${buffer.executionId}:stage:${stageIndex}`,
                type: stage.sessionUpdateType === 'session_title_update' ||
                    stage.sessionUpdateType === 'session_info_update'
                    ? 'session_title_update'
                    : 'assistant_stage_update',
                origin: 'desktop',
                payload: {
                    command_id: buffer.commandId,
                    execution_id: buffer.executionId,
                    message_id: buffer.messageId,
                    stage_index: stageIndex,
                    stage_type: stage.stageType,
                    session_update_type: stage.sessionUpdateType,
                    ...stage.content,
                },
            },
        });
        if (this.options.canUploadAccount?.(buffer.accountScope) !== false) {
            void this.outbox.flush(buffer.accountScope).catch(() => undefined);
        }
    }
    async enqueueTerminalEvents(buffer, outcome, errorMessage, cancellation) {
        await this.outbox.enqueue({
            accountScope: buffer.accountScope,
            conversationId: buffer.conversationId,
            event: {
                clientEventId: `${buffer.executionId}:assistant:completed`,
                type: 'assistant_message_completed',
                origin: 'desktop',
                payload: {
                    command_id: buffer.commandId,
                    execution_id: buffer.executionId,
                    message_id: buffer.messageId,
                },
            },
        });
        await this.outbox.enqueue({
            accountScope: buffer.accountScope,
            conversationId: buffer.conversationId,
            event: {
                clientEventId: `${buffer.executionId}:task:${outcome}`,
                type: outcome === 'completed'
                    ? 'task_completed'
                    : outcome === 'canceled'
                        ? 'task_canceled'
                        : 'task_failed',
                origin: 'desktop',
                payload: {
                    command_id: buffer.commandId,
                    execution_id: buffer.executionId,
                    ...(errorMessage ? { error_message: errorMessage.slice(0, 500) } : {}),
                    ...(cancellation
                        ? {
                            cancel_command_id: cancellation.cancelCommandId,
                            ...(cancellation.reason ? { reason: cancellation.reason } : {}),
                        }
                        : {}),
                },
            },
        });
        await this.outbox.enqueue({
            accountScope: buffer.accountScope,
            conversationId: buffer.conversationId,
            ...(outcome === 'completed' ? { localConversationId: buffer.localConversationId } : {}),
            event: {
                clientEventId: `${buffer.executionId}:status:waiting-input`,
                type: 'status_changed',
                origin: 'desktop',
                payload: {
                    command_id: buffer.commandId,
                    execution_id: buffer.executionId,
                    status: outcome === 'completed' ? 'waiting_input' : outcome,
                    execution_state: outcome === 'completed' ? 'waiting_input' : outcome,
                    ...(cancellation ? { cancel_command_id: cancellation.cancelCommandId } : {}),
                },
            },
        });
    }
    enqueue(executionId, operation) {
        const previous = this.queues.get(executionId) || Promise.resolve();
        const current = previous.then(operation, operation);
        this.queues.set(executionId, current);
        void current.then(() => this.clearQueue(executionId, current), () => this.clearQueue(executionId, current));
        return current;
    }
    clearQueue(executionId, current) {
        if (this.queues.get(executionId) === current)
            this.queues.delete(executionId);
    }
}
exports.RuntimeEventForwarder = RuntimeEventForwarder;
function normalizeRuntimeStage(value) {
    if (!isRecord(value))
        return undefined;
    const sessionUpdateType = normalizeType(value.sessionUpdate);
    if (!sessionUpdateType)
        return undefined;
    if (sessionUpdateType === 'agent_message_chunk') {
        const rawContent = value.content ?? (isRecord(value.message) ? value.message.content : undefined);
        const contentType = readContentType(rawContent);
        if (extractText(rawContent) || contentType === 'text')
            return undefined;
        const content = sanitizeRelayValue(rawContent);
        if (content === undefined)
            return undefined;
        return {
            stageType: contentType,
            sessionUpdateType,
            content: { content_type: contentType, content },
        };
    }
    if (sessionUpdateType === 'agent_thought_chunk') {
        const delta = extractText(value.content);
        if (!delta)
            return undefined;
        return {
            stageType: 'think',
            sessionUpdateType,
            content: { content_type: readContentType(value.content), delta: sanitizeRelayString(delta) },
        };
    }
    if (sessionUpdateType === 'session_title_update' || sessionUpdateType === 'session_info_update') {
        const title = readString(value.title);
        if (!title)
            return undefined;
        return {
            stageType: 'session_title_update',
            sessionUpdateType,
            content: { title: sanitizeRelayString(title) },
        };
    }
    const stageType = inferStageType(value, sessionUpdateType);
    const update = sanitizeRelayValue(value);
    if (!isRecord(update))
        return undefined;
    delete update.sessionUpdate;
    return {
        stageType,
        sessionUpdateType,
        content: { content: update },
    };
}
function inferStageType(update, sessionUpdateType) {
    if (sessionUpdateType === 'artifact') {
        const kind = normalizeType(update.kind);
        const mime = readString(update.mime || update.mime_type)?.toLowerCase();
        return kind === 'image' || mime?.startsWith('image/') ? 'image' : 'file';
    }
    if (sessionUpdateType === 'plan')
        return 'plan';
    return sessionUpdateType;
}
function sanitizeRelayValue(value, depth = 0) {
    if (depth > 6)
        return undefined;
    if (typeof value === 'string')
        return sanitizeRelayString(value);
    if (typeof value === 'number' || typeof value === 'boolean' || value === null)
        return value;
    if (Array.isArray(value)) {
        return value
            .slice(0, 100)
            .map(item => sanitizeRelayValue(item, depth + 1))
            .filter(item => item !== undefined);
    }
    if (!isRecord(value))
        return undefined;
    const sanitized = {};
    for (const [key, item] of Object.entries(value).slice(0, 100)) {
        if (key === 'data' && value.type === 'image' && typeof item === 'string') {
            sanitized.data_omitted = true;
            continue;
        }
        const next = sanitizeRelayValue(item, depth + 1);
        if (next !== undefined)
            sanitized[key] = next;
    }
    return sanitized;
}
function sanitizeRelayString(value) {
    const sanitized = (0, externalReplySanitizer_1.sanitizeExternalReplyStream)(value, { final: true })
        .replace(/local-file:\/\/[^\s)"'`]+/g, '[本地文件]')
        .replace(/(^|[\s("'`])(?:\/(?:Users|home|private|var|tmp|opt|etc|Volumes)\/[^\s)"'`]+|[A-Za-z]:\\[^\s)"'`]+)/g, (_match, prefix) => `${prefix}[本地路径]`)
        .replace(/\b(?:Bearer\s+)?(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9._-]+)\b/gi, '[凭据已隐藏]')
        .replace(/\u0000/g, '');
    return truncateUtf8(sanitized, 8 * 1024);
}
function extractText(value) {
    if (typeof value === 'string')
        return value;
    if (!isRecord(value))
        return '';
    if (typeof value.text === 'string')
        return value.text;
    return value.type === 'text' && typeof value.content === 'string' ? value.content : '';
}
function readContentType(value) {
    if (Array.isArray(value)) {
        for (const item of value) {
            const type = readContentType(item);
            if (type !== 'text')
                return type;
        }
        return 'text';
    }
    return isRecord(value) ? normalizeType(value.type) || 'text' : 'text';
}
function truncateUtf8(value, maxBytes) {
    if (new TextEncoder().encode(value).byteLength <= maxBytes)
        return value;
    let low = 0;
    let high = value.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (new TextEncoder().encode(value.slice(0, middle)).byteLength <= maxBytes - 3)
            low = middle;
        else
            high = middle - 1;
    }
    return `${value.slice(0, low)}...`;
}
function normalizeType(value) {
    return typeof value === 'string'
        ? value
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_.-]/g, '')
            .slice(0, 64)
        : '';
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value : undefined;
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=runtimeEventNormalizer.js.map