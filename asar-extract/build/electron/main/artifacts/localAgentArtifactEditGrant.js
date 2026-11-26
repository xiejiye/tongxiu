"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.localAgentArtifactEditGrants = exports.LocalAgentArtifactEditGrantStore = void 0;
exports.isEditableArtifactRevision = isEditableArtifactRevision;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const EDIT_GRANT_TTL_MS = 60 * 60 * 1000;
function normalizeSha256(value) {
    return value.trim().toLowerCase();
}
function isEditableArtifactRevision(revision) {
    return revision.editMode === 'editable';
}
class LocalAgentArtifactEditGrantStore {
    grants = new Map();
    issue(params) {
        this.removeExpired();
        const editGrant = (0, node_crypto_1.randomUUID)();
        this.grants.set(editGrant, {
            ...params,
            targetPath: node_path_1.default.resolve(params.targetPath),
            currentSha256: normalizeSha256(params.currentSha256),
            expiresAt: Date.now() + EDIT_GRANT_TTL_MS,
        });
        return editGrant;
    }
    validate(params) {
        this.removeExpired();
        const grant = this.grants.get(params.editGrant);
        if (!grant ||
            grant.ownerWebContentsId !== params.ownerWebContentsId ||
            grant.sessionId !== params.sessionId ||
            grant.targetPath !== node_path_1.default.resolve(params.targetPath) ||
            grant.currentSha256 !== normalizeSha256(params.expectedSha256)) {
            return null;
        }
        return grant;
    }
    advance(editGrant, sha256) {
        const grant = this.grants.get(editGrant);
        if (!grant)
            return;
        grant.currentSha256 = normalizeSha256(sha256);
        grant.expiresAt = Date.now() + EDIT_GRANT_TTL_MS;
    }
    revokeOwner(ownerWebContentsId) {
        for (const [editGrant, grant] of this.grants) {
            if (grant.ownerWebContentsId === ownerWebContentsId) {
                this.grants.delete(editGrant);
            }
        }
    }
    removeExpired() {
        const now = Date.now();
        for (const [editGrant, grant] of this.grants) {
            if (grant.expiresAt <= now)
                this.grants.delete(editGrant);
        }
    }
}
exports.LocalAgentArtifactEditGrantStore = LocalAgentArtifactEditGrantStore;
exports.localAgentArtifactEditGrants = new LocalAgentArtifactEditGrantStore();
//# sourceMappingURL=localAgentArtifactEditGrant.js.map