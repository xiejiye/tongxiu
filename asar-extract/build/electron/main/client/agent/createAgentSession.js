"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAgentSession = createAgentSession;
const agentBoundary_1 = require("./agentBoundary");
const modelProfileRegistry_1 = require("../../agent/modelProfileRegistry");
/** Office main.ts's create-session binding policy with explicit host dependencies. */
function createAgentSession(manager, currentSettings, permissions, defaultWorkspaceDir, params, ownerWebContentsId, restored, connectorMeta) {
    if (restored)
        (0, agentBoundary_1.assertBoundWorkspace)(defaultWorkspaceDir, restored.workspaceDir);
    const sessionId = params.sessionId;
    const existingModelBinding = manager.getSessionModelBinding(sessionId);
    const persistedProfileBinding = params.modelBinding?.source === 'profile' && params.modelBinding.version === 2
        ? params.modelBinding
        : undefined;
    const persistedProfileSettings = persistedProfileBinding
        ? (0, modelProfileRegistry_1.sessionModelProfileSettings)(persistedProfileBinding)
        : undefined;
    const environmentReboundProfileBinding = persistedProfileBinding &&
        currentSettings.useDefaultRemotePreset === true &&
        persistedProfileSettings?.useDefaultRemotePreset === true &&
        String(persistedProfileSettings.remoteBaseUrl || '')
            .trim()
            .replace(/\/+$/, '') !==
            String(currentSettings.remoteBaseUrl || '')
                .trim()
                .replace(/\/+$/, '')
        ? (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(currentSettings, {
            source: 'builtin',
            model: persistedProfileBinding.model,
            ...(persistedProfileBinding.contextWindow
                ? { contextWindow: persistedProfileBinding.contextWindow }
                : {}),
            ...(persistedProfileBinding.maxTokens
                ? { maxTokens: persistedProfileBinding.maxTokens }
                : {}),
            ...(persistedProfileBinding.autoRouting
                ? { autoRouting: persistedProfileBinding.autoRouting }
                : {}),
        })
        : persistedProfileBinding;
    const modelRebindRequested = params.modelRebindRequested === true ||
        environmentReboundProfileBinding !== persistedProfileBinding;
    if (params.modelBinding !== undefined &&
        (!existingModelBinding || modelRebindRequested) &&
        !persistedProfileBinding &&
        currentSettings.useDefaultRemotePreset !== true) {
        throw new Error('当前自定义模型配置不支持内置模型绑定');
    }
    const requestedBinding = () => (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(currentSettings, params.modelBinding);
    const selectedBinding = modelRebindRequested
        ? environmentReboundProfileBinding || requestedBinding()
        : (existingModelBinding
            ? (0, modelProfileRegistry_1.resolveExistingSessionModelBinding)(existingModelBinding, environmentReboundProfileBinding)
            : undefined) ||
            environmentReboundProfileBinding ||
            requestedBinding();
    const modelBinding = (0, modelProfileRegistry_1.refreshSessionModelCredential)(selectedBinding, currentSettings);
    return manager.createSession({
        sessionId,
        modelBinding,
        workspaceDir: restored?.workspaceDir || defaultWorkspaceDir,
        ...(restored ? { allowMissingWorkspace: true } : {}),
        workspaceInputKind: params.sessionMode === 'code_agent' || restored?.workspaceInputKind === 'project_workspace'
            ? 'project_workspace'
            : restored
                ? 'session_workspace'
                : 'selected_root',
        thinkingEnabled: params.thinkingEnabled,
        executionProfile: params.executionProfile,
        ...(params.sessionMode ? { sessionMode: params.sessionMode } : {}),
        expert: params.expert,
        expertTeam: params.expertTeam,
        forceNewSession: params.forceNewSession,
        _meta: {
            ...connectorMeta,
            ...(restored?.taskId ? { task_id: restored.taskId, taskId: restored.taskId } : {}),
            follow_up_suggestions: true,
        },
        // A private profile always has an explicit workspace. No OS-home fallback.
        defaultWorkspaceRootDir: undefined,
        permissionPolicy: permissions.get(sessionId),
    }, ownerWebContentsId);
}
//# sourceMappingURL=createAgentSession.js.map