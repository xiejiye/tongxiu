"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeSessionWorkspaceBinding = normalizeSessionWorkspaceBinding;
function normalizeLocalAgentSessionMode(value) {
    return value === 'data_analysis' || value === 'code_agent' ? value : undefined;
}
function normalizeLocalAgentWorkspaceInputKind(value) {
    return value === 'selected_root' || value === 'session_workspace' || value === 'project_workspace'
        ? value
        : undefined;
}
function normalizeSessionWorkspaceBinding(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return undefined;
    const raw = value;
    const workspaceDir = typeof raw.workspaceDir === 'string' ? raw.workspaceDir.trim() : '';
    const workspaceInputKind = normalizeLocalAgentWorkspaceInputKind(raw.workspaceInputKind);
    const artifactMode = raw.artifactMode === 'project'
        ? 'project'
        : raw.artifactMode === 'output'
            ? 'output'
            : undefined;
    const sessionMode = normalizeLocalAgentSessionMode(raw.sessionMode);
    if (raw.version !== 1 ||
        !workspaceDir ||
        (workspaceInputKind !== 'session_workspace' && workspaceInputKind !== 'project_workspace') ||
        !artifactMode) {
        return undefined;
    }
    return {
        version: 1,
        workspaceDir,
        workspaceInputKind,
        artifactMode,
        ...(typeof raw.artifactRootDir === 'string' && raw.artifactRootDir.trim()
            ? { artifactRootDir: raw.artifactRootDir.trim() }
            : {}),
        ...(typeof raw.projectRootDir === 'string' && raw.projectRootDir.trim()
            ? { projectRootDir: raw.projectRootDir.trim() }
            : {}),
        ...(sessionMode ? { sessionMode } : {}),
        ...(raw.modelBinding && typeof raw.modelBinding === 'object' && !Array.isArray(raw.modelBinding)
            ? { modelBinding: { ...raw.modelBinding } }
            : {}),
    };
}
//# sourceMappingURL=sessionWorkspaceBinding.js.map