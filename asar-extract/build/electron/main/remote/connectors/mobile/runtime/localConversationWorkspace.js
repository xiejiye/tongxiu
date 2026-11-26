"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLocalConversationWorkspace = getLocalConversationWorkspace;
exports.resolveConversationWorkspace = resolveConversationWorkspace;
const node_path_1 = __importDefault(require("node:path"));
const localApi_1 = require("../../../../api/localApi");
async function getLocalConversationWorkspace(sessionId, request = localApi_1.requestDesktopLocalApi) {
    // The regular UI response synthesizes a workspace for unbound mobile records.
    // That is not evidence of the cwd previously used by the runtime.
    const response = await request(`/api/web/office/v3/sessions/${encodeURIComponent(sessionId)}?workspace_fallback=false`);
    if (!response.ok)
        throw new Error(`LOCAL_CONVERSATION_WORKSPACE_READ_FAILED:${response.status}`);
    const payload = await response.json();
    if (payload.code !== 0 || !payload.data || typeof payload.data !== 'object') {
        throw new Error('LOCAL_CONVERSATION_WORKSPACE_READ_FAILED');
    }
    return resolveConversationWorkspace(payload.data);
}
function resolveConversationWorkspace(session) {
    const binding = session.workspace_binding;
    if (binding?.version === 1 &&
        typeof binding.workspaceDir === 'string' &&
        binding.workspaceDir.trim()) {
        const workspaceDir = binding.workspaceDir.trim();
        if (!node_path_1.default.isAbsolute(workspaceDir))
            throw new Error('LOCAL_CONVERSATION_WORKSPACE_INVALID');
        if ((binding.workspaceInputKind !== 'session_workspace' &&
            binding.workspaceInputKind !== 'project_workspace') ||
            (binding.artifactMode !== 'output' && binding.artifactMode !== 'project'))
            throw new Error('LOCAL_CONVERSATION_WORKSPACE_INVALID');
        return {
            workspaceDir,
            workspaceInputKind: binding.workspaceInputKind,
            workspaceModeHint: binding.artifactMode === 'project' ? 'code_project' : 'session_output',
            ...(binding.sessionMode === 'data_analysis' || binding.sessionMode === 'code_agent'
                ? { sessionMode: binding.sessionMode }
                : {}),
        };
    }
    const workspaceDir = typeof session.workspace_dir === 'string' ? session.workspace_dir.trim() : '';
    if (!workspaceDir)
        return undefined;
    if (!node_path_1.default.isAbsolute(workspaceDir))
        throw new Error('LOCAL_CONVERSATION_WORKSPACE_INVALID');
    const project = session.workspace_hint === 'current';
    return {
        workspaceDir,
        workspaceInputKind: project ? 'project_workspace' : 'session_workspace',
        workspaceModeHint: project ? 'code_project' : 'session_output',
    };
}
//# sourceMappingURL=localConversationWorkspace.js.map