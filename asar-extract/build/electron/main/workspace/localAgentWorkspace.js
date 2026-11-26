"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_LOCAL_AGENT_WORKSPACE_DIRECTORY_NAME = void 0;
exports.isLocalAgentInternalDirectoryName = isLocalAgentInternalDirectoryName;
exports.isLocalAgentInternalPath = isLocalAgentInternalPath;
exports.isLocalAgentChangeTrackingInternalPath = isLocalAgentChangeTrackingInternalPath;
exports.resolveDefaultWorkspaceRootForFileAccessScope = resolveDefaultWorkspaceRootForFileAccessScope;
exports.resolveDefaultLocalAgentWorkspaceDirectory = resolveDefaultLocalAgentWorkspaceDirectory;
exports.safeSessionDirectoryName = safeSessionDirectoryName;
exports.friendlySessionDirectoryName = friendlySessionDirectoryName;
exports.resolveSessionDirectoryName = resolveSessionDirectoryName;
exports.canUpgradeSelectedWorkspaceToProject = canUpgradeSelectedWorkspaceToProject;
exports.findCodeWorkspaceRoot = findCodeWorkspaceRoot;
exports.resolveLocalAgentWorkspace = resolveLocalAgentWorkspace;
exports.resolveLocalAgentSessionModeForWorkspace = resolveLocalAgentSessionModeForWorkspace;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const LOCAL_AGENT_INTERNAL_DIRECTORY_NAMES = new Set(['.box-agent', '.box-agent-scratch']);
function isLocalAgentInternalDirectoryName(name) {
    return LOCAL_AGENT_INTERNAL_DIRECTORY_NAMES.has(name);
}
function isLocalAgentInternalPath(value) {
    const segments = value
        .replace(/\\/g, '/')
        .split('/')
        .map(segment => segment.trim())
        .filter(Boolean);
    return segments.some((segment, index) => isLocalAgentInternalDirectoryName(segment) ||
        (segment === '.box-agent' && segments[index + 1] === 'scratch'));
}
function isLocalAgentChangeTrackingInternalPath(value) {
    if (isLocalAgentInternalPath(value)) {
        return true;
    }
    const segments = value
        .replace(/\\/g, '/')
        .split('/')
        .map(segment => segment.trim())
        .filter(Boolean);
    return segments.some((segment, index) => segment === '.box-agent' && segments[index + 1] === 'task-registry');
}
exports.DEFAULT_LOCAL_AGENT_WORKSPACE_DIRECTORY_NAME = 'RaccoonWork';
function normalizeAbsoluteWorkspaceRoot(value) {
    const normalizedValue = typeof value === 'string' ? value.trim() : '';
    return normalizedValue && path_1.default.isAbsolute(normalizedValue)
        ? path_1.default.resolve(normalizedValue)
        : undefined;
}
function resolveDefaultWorkspaceRootForFileAccessScope(fileAccessScope, userHomeDir) {
    if (fileAccessScope !== 'user_home')
        return undefined;
    return normalizeAbsoluteWorkspaceRoot(userHomeDir);
}
function resolveDefaultLocalAgentWorkspaceDirectory(userHomeDir) {
    const normalizedHomeDir = normalizeAbsoluteWorkspaceRoot(userHomeDir);
    return normalizedHomeDir
        ? path_1.default.join(normalizedHomeDir, exports.DEFAULT_LOCAL_AGENT_WORKSPACE_DIRECTORY_NAME)
        : undefined;
}
const CODE_WORKSPACE_MARKERS = [
    'package.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'package-lock.json',
    'bun.lock',
    'bun.lockb',
    'deno.json',
    'deno.jsonc',
    'pyproject.toml',
    'setup.py',
    'setup.cfg',
    'Pipfile',
    'uv.lock',
    'requirements.txt',
    'Cargo.toml',
    'go.mod',
    'go.work',
    'pom.xml',
    'settings.gradle',
    'settings.gradle.kts',
    'build.gradle',
    'build.gradle.kts',
    'build.sbt',
    'composer.json',
    'Gemfile',
    'Package.swift',
    'pubspec.yaml',
    'CMakeLists.txt',
    'meson.build',
    'mix.exs',
    'rebar.config',
    'deps.edn',
    'project.clj',
    'MODULE.bazel',
    'WORKSPACE.bazel',
    'WORKSPACE',
    'build.zig',
    'tsconfig.json',
    'vite.config.ts',
    'vite.config.js',
    'next.config.js',
    'next.config.mjs',
];
function safeSessionDirectoryName(sessionId) {
    const trimmed = String(sessionId || '').trim();
    /* eslint-disable no-control-regex -- Session names must strip C0 controls before disk access. */
    const safe = trimmed
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
        .replace(/\.+/g, '.')
        .replace(/^\.+/, '')
        .replace(/^\.+$/, '')
        .replace(/^-+|-+$/g, '');
    /* eslint-enable no-control-regex */
    return safe || 'session';
}
const UUID_SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FRIENDLY_SESSION_DIRECTORY_PATTERN = /^\d{4}-\d{2}-\d{2}-([0-9a-f]{8})$/i;
function formatLocalDate(date) {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
function friendlySessionDirectoryName(sessionId, now = new Date()) {
    const safeSessionId = safeSessionDirectoryName(sessionId);
    if (!UUID_SESSION_ID_PATTERN.test(safeSessionId)) {
        return safeSessionId;
    }
    return `${formatLocalDate(now)}-${safeSessionId.slice(0, 8).toLowerCase()}`;
}
function pathExists(targetPath) {
    try {
        fs_1.default.statSync(targetPath);
        return true;
    }
    catch {
        return false;
    }
}
function isIgnorableWorkspaceEntry(name) {
    return (name === '.DS_Store' || name === '.localized' || name === 'Thumbs.db' || name === 'desktop.ini');
}
function readSignificantEntries(dir) {
    try {
        return fs_1.default.readdirSync(dir, { withFileTypes: true }).filter(entry => {
            return !isIgnorableWorkspaceEntry(entry.name);
        });
    }
    catch {
        return null;
    }
}
function resolveSessionDirectoryName(params) {
    const safeSessionId = safeSessionDirectoryName(params.sessionId);
    if (!UUID_SESSION_ID_PATTERN.test(safeSessionId)) {
        return safeSessionId;
    }
    try {
        if (fs_1.default.statSync(path_1.default.join(params.rootDir, safeSessionId)).isDirectory()) {
            return safeSessionId;
        }
    }
    catch { }
    const shortId = safeSessionId.slice(0, 8).toLowerCase();
    const existingFriendlyDirectory = readSignificantEntries(params.rootDir)?.find(entry => {
        if (!entry.isDirectory()) {
            return false;
        }
        const match = FRIENDLY_SESSION_DIRECTORY_PATTERN.exec(entry.name);
        return match?.[1].toLowerCase() === shortId;
    });
    if (existingFriendlyDirectory) {
        return existingFriendlyDirectory.name;
    }
    return friendlySessionDirectoryName(safeSessionId, params.now);
}
function isSelectedSessionWorkspace(params) {
    const directoryName = path_1.default.basename(params.selectedRootDir);
    const safeSessionId = safeSessionDirectoryName(params.sessionId);
    if (directoryName === safeSessionId) {
        return true;
    }
    if (!UUID_SESSION_ID_PATTERN.test(safeSessionId)) {
        return false;
    }
    const friendlyMatch = FRIENDLY_SESSION_DIRECTORY_PATTERN.exec(directoryName);
    return friendlyMatch?.[1].toLowerCase() === safeSessionId.slice(0, 8).toLowerCase();
}
function canUpgradeSelectedWorkspaceToProject(params) {
    const selectedRootDir = typeof params.selectedWorkspaceDir === 'string' &&
        params.selectedWorkspaceDir.trim() &&
        path_1.default.isAbsolute(params.selectedWorkspaceDir.trim())
        ? path_1.default.resolve(params.selectedWorkspaceDir.trim())
        : '';
    if (!selectedRootDir) {
        return false;
    }
    try {
        if (!fs_1.default.statSync(selectedRootDir).isDirectory()) {
            return false;
        }
    }
    catch {
        return false;
    }
    const sessionDirName = resolveSessionDirectoryName({
        rootDir: selectedRootDir,
        sessionId: params.sessionId,
    });
    const entries = readSignificantEntries(selectedRootDir);
    if (entries === null) {
        return false;
    }
    return entries.every(entry => {
        return entry.name === sessionDirName && entry.isDirectory();
    });
}
function isGitWorkspaceRoot(dir) {
    return pathExists(path_1.default.join(dir, '.git'));
}
function hasCodeWorkspaceMarker(dir) {
    return CODE_WORKSPACE_MARKERS.some(marker => pathExists(path_1.default.join(dir, marker)));
}
function findCodeWorkspaceRoot(selectedDir) {
    if (!selectedDir || !path_1.default.isAbsolute(selectedDir)) {
        return null;
    }
    let current = path_1.default.resolve(selectedDir);
    try {
        const stat = fs_1.default.statSync(current);
        if (!stat.isDirectory()) {
            current = path_1.default.dirname(current);
        }
    }
    catch {
        return null;
    }
    let cursor = current;
    let parent = path_1.default.dirname(cursor);
    while (parent !== cursor) {
        if (isGitWorkspaceRoot(cursor)) {
            return cursor;
        }
        cursor = parent;
        parent = path_1.default.dirname(cursor);
    }
    if (isGitWorkspaceRoot(cursor))
        return cursor;
    return hasCodeWorkspaceMarker(current) ? current : null;
}
function shouldUseSessionOutputForSelectedWorkspace(params) {
    // 保留任务模式区分；所有模式都直接使用选定目录，不再分配会话子目录。
    if (params.workspaceModeHint === 'code_project' || params.sessionMode === 'code_agent') {
        return false;
    }
    return true;
}
function resolveLocalAgentWorkspace(params) {
    const selectedRootDir = typeof params.selectedWorkspaceDir === 'string' &&
        params.selectedWorkspaceDir.trim() &&
        path_1.default.isAbsolute(params.selectedWorkspaceDir.trim())
        ? path_1.default.resolve(params.selectedWorkspaceDir.trim())
        : '';
    if (!selectedRootDir) {
        const defaultWorkspaceRootDir = typeof params.defaultWorkspaceRootDir === 'string' &&
            params.defaultWorkspaceRootDir.trim() &&
            path_1.default.isAbsolute(params.defaultWorkspaceRootDir.trim())
            ? path_1.default.resolve(params.defaultWorkspaceRootDir.trim())
            : '';
        const workspaceRootDir = defaultWorkspaceRootDir || path_1.default.join(params.appUserDataDir, 'mnt');
        const sessionWorkspaceDir = workspaceRootDir;
        return {
            selectedRootKind: 'none',
            sessionWorkspaceDir,
            artifactRootDir: sessionWorkspaceDir,
            artifactMode: 'output',
            workspaceInputKind: 'selected_root',
        };
    }
    if (params.workspaceInputKind === 'session_workspace') {
        return {
            selectedRootDir,
            selectedRootKind: 'plain',
            sessionWorkspaceDir: selectedRootDir,
            artifactRootDir: selectedRootDir,
            artifactMode: 'output',
            workspaceInputKind: 'session_workspace',
        };
    }
    if (params.workspaceInputKind === 'project_workspace') {
        return {
            selectedRootDir,
            selectedRootKind: findCodeWorkspaceRoot(selectedRootDir) ? 'code' : 'plain',
            projectRootDir: selectedRootDir,
            sessionWorkspaceDir: selectedRootDir,
            artifactMode: 'project',
            workspaceInputKind: 'project_workspace',
        };
    }
    const selectedRootKind = findCodeWorkspaceRoot(selectedRootDir)
        ? 'code'
        : 'plain';
    if (!shouldUseSessionOutputForSelectedWorkspace({
        sessionMode: params.sessionMode,
        workspaceModeHint: params.workspaceModeHint,
    })) {
        return {
            selectedRootDir,
            selectedRootKind,
            projectRootDir: selectedRootDir,
            sessionWorkspaceDir: selectedRootDir,
            artifactRootDir: selectedRootDir,
            artifactMode: 'project',
            workspaceInputKind: 'project_workspace',
        };
    }
    // Session restoration stores the resolved workspace directory, not only the
    // user-selected parent. Treat that resolved directory as idempotent input so
    // continuing a task after navigation or an app restart cannot append the
    // same session directory a second time.
    if (isSelectedSessionWorkspace({
        selectedRootDir,
        sessionId: params.sessionId,
    })) {
        return {
            selectedRootDir,
            selectedRootKind,
            sessionWorkspaceDir: selectedRootDir,
            artifactRootDir: selectedRootDir,
            artifactMode: 'output',
            workspaceInputKind: 'session_workspace',
        };
    }
    const sessionWorkspaceDir = selectedRootDir;
    return {
        selectedRootDir,
        selectedRootKind,
        sessionWorkspaceDir,
        artifactRootDir: sessionWorkspaceDir,
        artifactMode: 'output',
        workspaceInputKind: 'selected_root',
    };
}
function resolveLocalAgentSessionModeForWorkspace(params) {
    if (params.explicitSessionMode) {
        return params.explicitSessionMode;
    }
    return params.artifactMode === 'project' && params.workspaceModeHint === 'code_project'
        ? 'code_agent'
        : undefined;
}
//# sourceMappingURL=localAgentWorkspace.js.map