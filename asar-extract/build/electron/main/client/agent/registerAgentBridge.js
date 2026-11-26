"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAgentBridge = registerAgentBridge;
const agentBoundary_1 = require("./agentBoundary");
const createAgentSession_1 = require("./createAgentSession");
const responseMeta_1 = require("./responseMeta");
const conversation_title_1 = require("../../../../shared/client/conversation-title");
const external_session_1 = require("../../../../shared/client/external-session");
const messageCapability_1 = require("../capabilities/messageCapability");
const continuationHistory_1 = require("../conversation/continuationHistory");
const conversationModel_1 = require("../conversation/conversationModel");
const historyRevision_1 = require("../conversation/historyRevision");
const sessionContinuation_1 = require("../conversation/sessionContinuation");
const conversationWorkspace_1 = require("../workspace/conversationWorkspace");
function sessionIdOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('无效的会话参数');
    const id = value.sessionId;
    if (typeof id !== 'string' ||
        (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) &&
            !(0, external_session_1.isExternalSessionId)(id) &&
            !(0, external_session_1.isMobileRelaySessionId)(id)))
        throw new Error('无效的会话 ID');
    return id;
}
function sessionModeOf(value) {
    if (value === undefined)
        return undefined;
    if (value !== 'data_analysis')
        throw new Error('不支持的会话模式');
    return value;
}
/** Named Office channels only; no renderer-supplied IPC channel, process or credential API. */
function registerAgentBridge(ipc, dependencies) {
    const { manager, storage, permissions, getSettings, workspaceDir, assertSender } = dependencies;
    const channels = [];
    const pending = new Map();
    const pendingSessionIds = new Map();
    const sending = new Set();
    let closed = false;
    function assertOpen(event) {
        if (closed)
            throw new Error('客户端连接已关闭');
        assertSender(event);
    }
    const resolveSessionWorkspace = async (record, sessionId) => {
        if (dependencies.resolveSessionWorkspace)
            return dependencies.resolveSessionWorkspace(record, sessionId);
        return {
            binding: (0, conversationWorkspace_1.conversationBinding)(record),
            authorizedRoot: record && dependencies.workspaceRootForSession
                ? dependencies.workspaceRootForSession(record)
                : workspaceDir,
        };
    };
    function handle(channel, operation, requiresSession = false) {
        ipc.handle(channel, (event, payload) => {
            const request = (async () => {
                assertOpen(event);
                let record;
                if (requiresSession) {
                    const sessionId = sessionIdOf(payload);
                    record = await storage.getSession(sessionId);
                    if (!record ||
                        record.available === false ||
                        ((0, external_session_1.isExternalSessionId)(sessionId) && !(0, external_session_1.isExternalSessionRecord)(record)))
                        throw new Error('当前客户端中不存在该会话');
                    assertOpen(event);
                }
                if (record)
                    await dependencies.authorizeSession?.(record);
                assertOpen(event);
                return operation(event, payload, record);
            })();
            pending.set(request, channel);
            if (requiresSession &&
                payload &&
                typeof payload === 'object' &&
                typeof payload.sessionId === 'string')
                pendingSessionIds.set(request, payload.sessionId);
            void request.then(() => {
                pending.delete(request);
                pendingSessionIds.delete(request);
            }, () => {
                pending.delete(request);
                pendingSessionIds.delete(request);
            });
            return request;
        });
        channels.push(channel);
    }
    handle('local-agent:status', () => manager.getStatus());
    handle('local-agent:prompt-outcome', (event, params) => {
        if (!Number.isSafeInteger(params.promptId) || params.promptId < 0)
            throw new Error('无效的任务请求 ID');
        return manager.getPromptOutcome?.(params.sessionId, params.promptId, event.sender.id) ?? null;
    }, true);
    handle('local-agent:healthcheck', () => manager.healthcheck());
    handle('local-agent:get-workspace-directory', () => ({ workspaceDir }));
    handle('local-agent:create-session', async (event, params, record) => {
        const { binding: storedBinding, authorizedRoot } = await resolveSessionWorkspace(record, params.sessionId);
        assertOpen(event);
        const sessionMode = record?.clientTaskType === 'code' || storedBinding?.sessionMode === 'code_agent'
            ? 'code_agent'
            : sessionModeOf(params.sessionMode);
        dependencies.assertConfigurationReady?.();
        await dependencies.prepareAuth?.();
        assertOpen(event);
        dependencies.assertConfigurationReady?.();
        const pendingModel = (0, conversationModel_1.pendingConversationModel)(record?.pendingModelBinding);
        const configuration = await getSettings(pendingModel ||
            manager.getSessionModelBinding(params.sessionId) ||
            storedBinding?.modelBinding);
        const { settings, modelBinding: defaultModelBinding } = 'settings' in configuration
            ? configuration
            : { settings: configuration, modelBinding: undefined };
        // Persist configuration before starting ACP, but connector readiness must not gate chat.
        void dependencies.prepareRuntime?.().catch(error => {
            console.warn('[local-agent] background connector preparation failed', error);
        });
        const expert = await dependencies.resolveExpertSelection(record?.expertSelection);
        const capabilitySelection = (0, messageCapability_1.readMessageCapability)(expert.expert
            ? { kind: 'expert', id: expert.expert.id, name: expert.expert.name }
            : expert.expertTeam
                ? { kind: 'team', id: expert.expertTeam.id, name: expert.expertTeam.name }
                : undefined);
        const savedWorkspace = storedBinding?.workspaceDir;
        if (savedWorkspace !== undefined) {
            (0, agentBoundary_1.assertBoundWorkspace)(authorizedRoot, savedWorkspace);
            await dependencies.validateWorkspace(savedWorkspace, authorizedRoot);
        }
        assertOpen(event);
        dependencies.assertConfigurationReady?.();
        const connectorMeta = params.selectedConnectorIds === undefined
            ? undefined
            : await dependencies.resolveConnectorSelection?.(params.selectedConnectorIds);
        assertOpen(event);
        if (params.selectedConnectorIds !== undefined && !connectorMeta)
            throw new Error('连接器选择服务不可用');
        if ((0, external_session_1.isExternalSessionRecord)(record)) {
            manager.handoffExternalSession(params.sessionId, event.sender.id);
        }
        const result = await (0, createAgentSession_1.createAgentSession)(manager, settings, permissions, authorizedRoot, {
            sessionId: params.sessionId,
            thinkingEnabled: params.thinkingEnabled,
            executionProfile: params.executionProfile,
            ...(sessionMode ? { sessionMode } : {}),
            modelBinding: pendingModel || storedBinding?.modelBinding || defaultModelBinding,
            ...(pendingModel ? { modelRebindRequested: true } : {}),
            ...expert,
            forceNewSession: JSON.stringify(record?.expertSelection || null) !==
                JSON.stringify(record?.clientBinding?.expertSelection || null),
        }, event.sender.id, savedWorkspace
            ? {
                workspaceDir: savedWorkspace,
                workspaceInputKind: storedBinding?.workspaceInputKind === 'project_workspace'
                    ? 'project_workspace'
                    : 'session_workspace',
                taskId: typeof storedBinding?.taskId === 'string' ? storedBinding.taskId : undefined,
            }
            : undefined, connectorMeta);
        assertOpen(event);
        (0, agentBoundary_1.assertBoundWorkspace)(authorizedRoot, result.workspaceDir);
        await dependencies.validateWorkspace(result.workspaceDir, authorizedRoot);
        assertOpen(event);
        const saved = await storage.updateSession(params.sessionId, {
            ...(pendingModel ? { pendingModelBinding: null } : {}),
            ...((0, external_session_1.isExternalSessionRecord)(record)
                ? {
                    workspace_dir: result.workspaceDir,
                    workspace_binding: {
                        ...record.workspace_binding,
                        version: 1,
                        workspaceDir: result.workspaceDir,
                        workspaceInputKind: result.workspaceInputKind,
                        modelBinding: result.modelBinding,
                        artifactMode: result.artifactMode,
                        artifactRootDir: result.artifactRootDir,
                        projectRootDir: result.projectRootDir,
                    },
                }
                : {}),
            clientBinding: {
                modelBinding: result.modelBinding,
                taskId: result.taskId,
                workspaceDir: result.workspaceDir,
                workspaceInputKind: result.workspaceInputKind,
                ...(storedBinding?.sessionMode === 'code_agent' ? { sessionMode: 'code_agent' } : {}),
                selectedWorkspaceDir: result.selectedWorkspaceDir,
                expertSelection: record?.expertSelection || null,
                continuationSupported: (0, sessionContinuation_1.supportsLocalAgentContinuation)(result._meta),
                historyEditSupported: (0, historyRevision_1.supportsHistoryEdit)(result._meta),
                historyRevisionId: result._meta?.history_revision_id || 'initial',
                ...(storedBinding?.historyEdit ? { historyEdit: storedBinding.historyEdit } : {}),
                ...(storedBinding?.historyEditApplied
                    ? { historyEditApplied: storedBinding.historyEditApplied }
                    : {}),
            },
        });
        if (!saved)
            throw new Error('会话模型与工作区绑定未保存，请重试');
        assertOpen(event);
        dependencies.onSessionCreated?.(params.sessionId, result);
        return capabilitySelection ? { ...result, capabilitySelection } : result;
    }, true);
    handle('local-agent:send', async (event, params, record) => {
        if (sending.has(params.sessionId))
            throw new Error('LOCAL_AGENT_SESSION_BUSY');
        sending.add(params.sessionId);
        let rollbackEdit;
        try {
            const resolved = await resolveSessionWorkspace(record, params.sessionId);
            let { binding } = resolved;
            const { authorizedRoot } = resolved;
            assertOpen(event);
            const codeTask = record?.clientTaskType === 'code';
            const sessionMode = codeTask || binding?.sessionMode === 'code_agent'
                ? 'code_agent'
                : sessionModeOf(params.sessionMode);
            dependencies.assertConfigurationReady?.();
            if (typeof params.prompt !== 'string' || !params.prompt.trim())
                throw new Error('消息不能为空');
            await dependencies.prepareAuth?.();
            assertOpen(event);
            dependencies.assertConfigurationReady?.();
            (0, agentBoundary_1.assertBoundWorkspace)(authorizedRoot, binding?.workspaceDir);
            await dependencies.validateWorkspace(binding.workspaceDir, authorizedRoot);
            const meta = (0, agentBoundary_1.clientPromptMeta)(params._meta, binding, params.sessionId);
            // Native names win; a new conversation uses the renderer's visible-input summary.
            const title = (0, conversation_title_1.localAgentRequestTitle)(record?.title, typeof meta.title === 'string' ? meta.title : '', record?.clientTitleManual === true);
            if (title)
                meta.title = title;
            if (params._meta?.selected_connector_ids !== undefined) {
                const connectorMeta = await dependencies.resolveConnectorSelection?.(params._meta.selected_connector_ids);
                if (!connectorMeta)
                    throw new Error('连接器选择服务不可用');
                Object.assign(meta, connectorMeta);
            }
            if (params.replaceFromTurnId !== undefined) {
                if (typeof params.replaceFromTurnId !== 'string' ||
                    !params.replaceFromTurnId ||
                    record?.readonly ||
                    record?.clientOrigin ||
                    (0, external_session_1.isExternalSessionRecord)(record) ||
                    typeof meta.turn_id !== 'string' ||
                    !meta.turn_id ||
                    meta.turn_id.length > 200)
                    throw new Error('INVALID_MESSAGE_EDIT');
                if (binding.historyEditSupported !== true)
                    throw new Error('HISTORY_EDIT_UNSUPPORTED');
                if (binding.historyEdit && binding.historyEdit.runId !== meta.turn_id)
                    throw new Error('HISTORY_EDIT_PENDING');
                const previous = binding;
                const request = binding.historyEdit?.request ||
                    (await (0, historyRevision_1.historyEditRequest)(storage, params.sessionId, params.replaceFromTurnId, binding.historyRevisionId || 'initial'));
                if (request.target_turn_id !== params.replaceFromTurnId)
                    throw new Error('INVALID_MESSAGE_EDIT');
                const next = {
                    ...previous,
                    historyEdit: {
                        fromTurnId: params.replaceFromTurnId,
                        runId: meta.turn_id,
                        request,
                    },
                };
                if (!(await storage.updateSession(params.sessionId, { clientBinding: next })))
                    throw new Error('SESSION_WORKSPACE_SAVE_FAILED');
                rollbackEdit = async () => {
                    if (!(await storage.updateSession(params.sessionId, { clientBinding: previous })))
                        throw new Error('HISTORY_EDIT_RESTORE_FAILED');
                };
                binding = next;
            }
            const requiresContinuation = record?.clientOrigin?.kind === 'schedule-result' || (0, external_session_1.isExternalSessionRecord)(record);
            // client-v2 seeds persisted product history whenever the runtime negotiates v1.
            // Box-Agent ignores this seed when its durable session history already exists.
            if (binding.historyEdit) {
                if (binding.historyEdit.runId !== meta.turn_id)
                    throw new Error('HISTORY_EDIT_PENDING');
                if (!binding.historyEdit.request)
                    throw new Error('HISTORY_EDIT_UNSUPPORTED');
                meta.history_edit = binding.historyEdit.request;
            }
            else if (requiresContinuation || binding.continuationSupported === true) {
                if (binding.continuationSupported !== true)
                    throw new Error('当前运行时不支持会话历史续接，请检查运行环境');
                const history = await storage.getMessagePage(params.sessionId, 12, 0);
                const seed = (0, sessionContinuation_1.buildLocalAgentSessionContinuation)({
                    productSessionId: params.sessionId,
                    messages: (0, continuationHistory_1.continuationHistory)(history),
                });
                if (!seed && requiresContinuation)
                    throw new Error('任务结果对话缺少可恢复的历史内容');
                if (seed) {
                    if (history.paging.total > history.messages.length)
                        seed.truncated = true;
                    meta.session_continuation = seed;
                }
            }
            for (const image of meta.image_attachment_paths || [])
                await dependencies.validateImage(binding.workspaceDir, image);
            assertOpen(event);
            dependencies.assertConfigurationReady?.();
            const accepted = await manager.sendPrompt({
                sessionId: params.sessionId,
                prompt: params.prompt,
                ...(sessionMode ? { sessionMode } : {}),
                workspaceDir: binding.workspaceDir,
                allowMissingWorkspace: true,
                workspaceInputKind: codeTask || binding.workspaceInputKind === 'project_workspace'
                    ? 'project_workspace'
                    : 'session_workspace',
                _meta: (0, responseMeta_1.applyClientPlanPolicy)(meta, dependencies.getPlanApprovalPolicy?.() === true),
            }, event.sender.id);
            const rollback = rollbackEdit;
            rollbackEdit = undefined;
            if (!accepted.accepted)
                await rollback?.();
            return accepted;
        }
        catch (error) {
            const rollback = rollbackEdit;
            rollbackEdit = undefined;
            await rollback?.();
            throw error;
        }
        finally {
            sending.delete(params.sessionId);
        }
    }, true);
    handle('local-agent:goal', async (event, params, record) => {
        const { binding, authorizedRoot } = await resolveSessionWorkspace(record, params.sessionId);
        assertOpen(event);
        (0, agentBoundary_1.assertBoundWorkspace)(authorizedRoot, binding?.workspaceDir);
        return manager.goal({
            sessionId: params.sessionId,
            action: params.action,
            objective: params.objective,
            progress: params.progress,
            blockedReason: params.blockedReason,
            evidence: params.evidence,
            completedBy: params.completedBy,
        }, event.sender.id);
    }, true);
    handle('local-agent:inject', (event, params) => {
        if (typeof params.text !== 'string' || !params.text.trim())
            throw new Error('补充消息不能为空');
        sessionIdOf({ sessionId: params.injectionId });
        return manager.injectPrompt({ sessionId: params.sessionId, text: params.text, injectionId: params.injectionId }, event.sender.id);
    }, true);
    handle('local-agent:cancel-inject', (event, params) => {
        sessionIdOf({ sessionId: params.injectionId });
        return manager.cancelInjectPrompt({ sessionId: params.sessionId, injectionId: params.injectionId }, event.sender.id);
    }, true);
    handle('local-agent:cancel', (event, params) => manager.cancelPrompt({ sessionId: params.sessionId }, event.sender.id), true);
    handle('local-agent:get-session-permission', (_event, params) => permissions.get(params.sessionId), true);
    handle('local-agent:set-session-permission-mode', (_event, params) => permissions.setPermissionMode(params.sessionId, params.permissionMode), true);
    handle('local-agent:permission-respond', (event, payload) => {
        if (!payload ||
            typeof payload.requestId !== 'string' ||
            !payload.requestId ||
            !['temporary', 'persistent', 'cancel'].includes(payload.decision))
            throw new Error('无效的权限回复');
        // Office manager additionally enforces the pending request's owning window.
        return manager.resolvePermission(payload.requestId, payload.decision, event.sender.id);
    });
    return {
        hasPendingSession(id) {
            return [...pendingSessionIds.values()].includes(id);
        },
        hasPending() {
            return pending.size > 0;
        },
        hasPendingTasks() {
            // client-v2 quit confirmation counts tasks, not background status/health requests.
            return [...pending.values()].some(channel => channel === 'local-agent:create-session' || channel === 'local-agent:send');
        },
        retire() {
            if (closed)
                return;
            closed = true;
            for (const channel of channels)
                ipc.removeHandler(channel);
        },
        async settled() {
            await Promise.allSettled([...pending.keys()]);
        },
    };
}
//# sourceMappingURL=registerAgentBridge.js.map