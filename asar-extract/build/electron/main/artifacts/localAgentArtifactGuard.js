"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLocalAgentArtifactRecordFromUpdate = getLocalAgentArtifactRecordFromUpdate;
exports.shouldForwardLocalAgentArtifactUpdate = shouldForwardLocalAgentArtifactUpdate;
const path_1 = __importDefault(require("path"));
const artifacts_1 = require("../../../shared/client/artifacts");
const localAgentWorkspace_1 = require("../workspace/localAgentWorkspace");
const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|gif|webp|svg)$/i;
const isRecord = (value) => {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
};
const getString = (record, key) => {
    const value = record[key];
    return typeof value === 'string' && value.trim() ? value.trim() : '';
};
const isLikelyAbsolutePath = (value) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(value);
const normalizeArtifactPath = (value) => {
    if (!value || /!\[|\]\(/.test(value)) {
        return '';
    }
    if (/^Users\/[^/]+\/.+/.test(value)) {
        return path_1.default.resolve(`/${value}`);
    }
    if (!isLikelyAbsolutePath(value)) {
        return '';
    }
    return path_1.default.resolve(value);
};
const isPathInsideOrEqual = (root, target) => {
    const resolvedRoot = path_1.default.resolve(root);
    const resolvedTarget = path_1.default.resolve(target);
    return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(`${resolvedRoot}${path_1.default.sep}`);
};
const getAllowedArtifactRoots = (state) => {
    const roots = state.artifactMode === 'project'
        ? [state.projectRootDir || state.workspaceDir]
        : [state.artifactRootDir || state.workspaceDir];
    return roots.filter((root) => Boolean(root)).map(root => path_1.default.resolve(root));
};
const looksLikeGeneratedImageOutput = (record) => {
    const mime = getString(record, 'mime') || getString(record, 'mime_type');
    if (mime.startsWith('image/'))
        return true;
    const filePath = getString(record, 'abs_path') ||
        getString(record, 'absolute_path') ||
        getString(record, 'path') ||
        getString(record, 'rel_path');
    return Boolean(filePath && IMAGE_FILE_EXT_RE.test(filePath));
};
function getLocalAgentArtifactRecordFromUpdate(update) {
    if (!isRecord(update))
        return null;
    if (update.sessionUpdate === 'artifact') {
        return update;
    }
    if (update.sessionUpdate !== 'tool_call_update' || !isRecord(update.rawOutput)) {
        return null;
    }
    const rawOutput = update.rawOutput;
    if (rawOutput.type === 'artifact') {
        return rawOutput;
    }
    if (looksLikeGeneratedImageOutput(rawOutput)) {
        return rawOutput;
    }
    return null;
}
function shouldForwardLocalAgentArtifactUpdate(update, state) {
    const artifact = getLocalAgentArtifactRecordFromUpdate(update);
    if (!artifact) {
        return { allowed: true };
    }
    const artifactSessionId = getString(artifact, 'sessionId') || getString(artifact, 'session_id');
    if (artifactSessionId && artifactSessionId !== state.sessionId) {
        return {
            allowed: false,
            reason: 'session_mismatch',
            artifactSessionId,
        };
    }
    // Reusing an ACP session does not give an earlier task or turn the current prompt's identity.
    for (const [expected, keys, reason] of [
        [state.taskId, ['task_id', 'taskId'], 'task_mismatch'],
        [state.turnId, ['turn_id', 'turnId'], 'turn_mismatch'],
    ]) {
        if (expected &&
            keys.some(key => getString(artifact, key) && getString(artifact, key) !== expected)) {
            return { allowed: false, reason, artifactSessionId: artifactSessionId || undefined };
        }
    }
    const artifactPath = normalizeArtifactPath(getString(artifact, 'abs_path') ||
        getString(artifact, 'absolute_path') ||
        getString(artifact, 'path'));
    if ((0, artifacts_1.isArtifactProtocolMetadata)(artifact)) {
        return {
            allowed: false,
            reason: 'internal_path',
            artifactPath: artifactPath || undefined,
            artifactSessionId: artifactSessionId || undefined,
        };
    }
    if (!artifactPath) {
        return { allowed: true, artifactSessionId: artifactSessionId || undefined };
    }
    const allowedRoots = getAllowedArtifactRoots(state);
    const containingRoot = allowedRoots.find(root => isPathInsideOrEqual(root, artifactPath));
    if (containingRoot) {
        if ((0, localAgentWorkspace_1.isLocalAgentInternalPath)(path_1.default.relative(containingRoot, artifactPath))) {
            return {
                allowed: false,
                reason: 'internal_path',
                artifactPath,
                artifactSessionId: artifactSessionId || undefined,
                allowedRoots,
            };
        }
        return {
            allowed: true,
            artifactPath,
            artifactSessionId: artifactSessionId || undefined,
            allowedRoots,
        };
    }
    return {
        allowed: false,
        reason: 'outside_session_roots',
        artifactPath,
        artifactSessionId: artifactSessionId || undefined,
        allowedRoots,
    };
}
//# sourceMappingURL=localAgentArtifactGuard.js.map