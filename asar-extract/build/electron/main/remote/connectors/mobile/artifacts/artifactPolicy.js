"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_EXECUTION_ARTIFACT_BYTES = exports.MAX_ARTIFACT_BYTES = void 0;
exports.discoverArtifactCandidates = discoverArtifactCandidates;
exports.prepareArtifact = prepareArtifact;
exports.createSourceArtifactId = createSourceArtifactId;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const localAgentArtifactGuard_1 = require("../../../../artifacts/localAgentArtifactGuard");
const security_1 = require("../../../security");
const artifactEligibility_1 = require("./artifactEligibility");
exports.MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;
exports.MAX_EXECUTION_ARTIFACT_BYTES = 500 * 1024 * 1024;
function discoverArtifactCandidates(event, executionId, workspaceDir) {
    if (event.kind === 'session/update') {
        const record = (0, localAgentArtifactGuard_1.getLocalAgentArtifactRecordFromUpdate)(event.update);
        if (!record)
            return [];
        const absolutePath = readString(record.abs_path || record.absolute_path || record.path);
        const relativeHint = readString(record.rel_path || record.relative_path);
        const relativePath = absolutePath
            ? toWorkspaceRelativePath(workspaceDir, absolutePath)
            : (0, artifactEligibility_1.normalizeArtifactRelativePath)(relativeHint || '');
        if (!relativePath)
            return [];
        return [
            {
                relativePath,
                explicit: true,
                operationId: executionId,
            },
        ];
    }
    if (event.kind !== 'done' || !event.changeSet?.filesPreview?.length)
        return [];
    return event.changeSet.filesPreview.flatMap(file => {
        if (file.changeType !== 'added' && file.changeType !== 'modified')
            return [];
        const relativePath = (0, artifactEligibility_1.normalizeArtifactRelativePath)(file.relativePath);
        if (!relativePath?.startsWith('output/'))
            return [];
        return [
            {
                relativePath,
                explicit: false,
                operationId: event.changeSet?.operationId || executionId,
            },
        ];
    });
}
async function prepareArtifact(workspaceDir, candidate) {
    const relativePath = (0, artifactEligibility_1.normalizeArtifactRelativePath)(candidate.relativePath);
    if (!relativePath || !(0, artifactEligibility_1.isEligibleArtifactRelativePath)(relativePath, candidate.explicit)) {
        return { kind: 'excluded' };
    }
    const workspaceRealPath = await realpathOrResolve(workspaceDir);
    const absolutePath = node_path_1.default.resolve(workspaceRealPath, ...relativePath.split('/'));
    if (!isPathInside(workspaceRealPath, absolutePath))
        return { kind: 'excluded' };
    let stat;
    try {
        stat = await promises_1.default.lstat(absolutePath);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return { kind: 'missing' };
        throw error;
    }
    if (!stat.isFile() || stat.isSymbolicLink())
        return { kind: 'excluded' };
    const realPath = await promises_1.default.realpath(absolutePath);
    if (!isPathInside(workspaceRealPath, realPath))
        return { kind: 'excluded' };
    if (stat.size > exports.MAX_ARTIFACT_BYTES)
        throw new Error('ARTIFACT_TOO_LARGE');
    const name = sanitizeName(node_path_1.default.basename(relativePath));
    const mimeType = (0, security_1.getMimeFromFilename)(name);
    const sha256 = await hashFile(realPath);
    const after = await promises_1.default.stat(realPath);
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) {
        throw new Error('ARTIFACT_CHANGED_DURING_HASH');
    }
    return {
        kind: 'ready',
        artifact: {
            absolutePath: realPath,
            relativePath,
            name,
            mimeType,
            sizeBytes: stat.size,
            sha256,
            mtimeMs: stat.mtimeMs,
        },
    };
}
function createSourceArtifactId(localConversationId, operationId, relativePath, contentHash) {
    return [
        'local',
        (0, security_1.stableDigest)(localConversationId, 16),
        (0, security_1.stableDigest)(operationId, 16),
        (0, security_1.stableDigest)(`${relativePath}\u0000${contentHash}`, 24),
    ].join(':');
}
function toWorkspaceRelativePath(workspaceDir, value) {
    if (!node_path_1.default.isAbsolute(value))
        return (0, artifactEligibility_1.normalizeArtifactRelativePath)(value);
    const relative = node_path_1.default.relative(node_path_1.default.resolve(workspaceDir), node_path_1.default.resolve(value));
    if (!relative || relative.startsWith('..') || node_path_1.default.isAbsolute(relative))
        return undefined;
    return (0, artifactEligibility_1.normalizeArtifactRelativePath)(relative);
}
function sanitizeName(value) {
    const name = node_path_1.default
        .basename(value)
        .normalize('NFKC')
        .replace(/[\u0000-\u001f]/g, '')
        .slice(0, 255);
    if (!name)
        throw new Error('ARTIFACT_NAME_INVALID');
    return name;
}
async function hashFile(filePath) {
    const handle = await promises_1.default.open(filePath, 'r');
    const hash = (0, node_crypto_1.createHash)('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    try {
        for (;;) {
            const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, null);
            if (!bytesRead)
                break;
            hash.update(buffer.subarray(0, bytesRead));
        }
        return hash.digest('hex');
    }
    finally {
        await handle.close();
    }
}
async function realpathOrResolve(value) {
    try {
        return await promises_1.default.realpath(value);
    }
    catch {
        return node_path_1.default.resolve(value);
    }
}
function isPathInside(parent, candidate) {
    const relative = node_path_1.default.relative(parent, candidate);
    return relative === '' || (!relative.startsWith(`..${node_path_1.default.sep}`) && relative !== '..');
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
//# sourceMappingURL=artifactPolicy.js.map