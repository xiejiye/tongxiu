"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCurrentArtifactRevisionSha256 = getCurrentArtifactRevisionSha256;
exports.createNextHostEditRevision = createNextHostEditRevision;
function normalizeSha256(value) {
    const normalized = value?.trim().toLowerCase() || '';
    return /^[a-f0-9]{64}$/.test(normalized) ? normalized : undefined;
}
function getCurrentArtifactRevisionSha256(revision) {
    return normalizeSha256(revision.hostEditRevision?.sha256) || normalizeSha256(revision.sha256);
}
function createNextHostEditRevision(current, sha256, updatedAt = new Date().toISOString()) {
    const normalizedSha256 = normalizeSha256(sha256);
    if (!normalizedSha256) {
        throw new Error('host edit revision requires a full SHA-256 digest');
    }
    const revisionCandidate = current?.revision;
    const currentRevision = typeof revisionCandidate === 'number' && Number.isSafeInteger(revisionCandidate)
        ? revisionCandidate
        : 0;
    return {
        revision: Math.max(0, currentRevision) + 1,
        sha256: normalizedSha256,
        updatedAt,
    };
}
//# sourceMappingURL=localAgentArtifactRevision.js.map