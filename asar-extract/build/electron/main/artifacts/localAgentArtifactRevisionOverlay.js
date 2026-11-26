"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.findLocalAgentArtifactRevisionOverlay = findLocalAgentArtifactRevisionOverlay;
exports.listLocalAgentArtifactRevisionOverlays = listLocalAgentArtifactRevisionOverlays;
exports.persistLocalAgentArtifactHostEditRevision = persistLocalAgentArtifactHostEditRevision;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const localAgentArtifactRevision_1 = require("./localAgentArtifactRevision");
const ARTIFACT_REVISION_OVERLAY_DB_FILE = 'local_agent_artifact_revisions.db';
let overlayDbPromise = null;
let overlayDbBasePath = '';
const overlayWrites = new Map();
function normalizeSha256(value) {
    const normalized = value.trim().toLowerCase();
    return /^[a-f0-9]{64}$/.test(normalized) ? normalized : undefined;
}
function getDbBasePath() {
    return process.env.ELECTRON_USER_DATA_PATH || 'data';
}
function getOverlayDb() {
    const dbBasePath = getDbBasePath();
    if (overlayDbBasePath !== dbBasePath) {
        overlayDbBasePath = dbBasePath;
        overlayDbPromise = null;
    }
    if (!overlayDbPromise) {
        overlayDbPromise = promises_1.default
            .mkdir(dbBasePath, { recursive: true })
            .then(() => nedb_promises_1.default.create({
            filename: node_path_1.default.join(dbBasePath, ARTIFACT_REVISION_OVERLAY_DB_FILE),
            autoload: true,
        }))
            .catch(error => {
            overlayDbPromise = null;
            throw error;
        });
    }
    return overlayDbPromise;
}
function identityQuery(params) {
    return {
        type: 'artifact_revision_overlay',
        sessionId: params.sessionId,
        taskId: params.taskId,
        artifactId: params.artifactId,
        artifactRevisionId: params.artifactRevisionId,
    };
}
function identityKey(params) {
    return [params.sessionId, params.taskId, params.artifactId, params.artifactRevisionId].join('\u0001');
}
async function findLocalAgentArtifactRevisionOverlay(params) {
    const db = await getOverlayDb();
    return db.findOne(identityQuery(params));
}
async function listLocalAgentArtifactRevisionOverlays(sessionId) {
    const db = await getOverlayDb();
    return db.find({ type: 'artifact_revision_overlay', sessionId });
}
function persistLocalAgentArtifactHostEditRevision(params) {
    const key = identityKey(params);
    const previousWrite = overlayWrites.get(key);
    const nextWrite = (previousWrite ? previousWrite.catch(() => undefined) : Promise.resolve()).then(async () => {
        const sourceSha256 = normalizeSha256(params.sourceSha256);
        const hostSha256 = normalizeSha256(params.hostSha256);
        if (!sourceSha256 || !hostSha256) {
            throw new Error('artifact revision overlay requires full SHA-256 digests');
        }
        const db = await getOverlayDb();
        const query = identityQuery(params);
        const existing = await db.findOne(query);
        if (existing?.hostEditRevision.sha256 === hostSha256)
            return existing;
        const now = new Date().toISOString();
        const overlay = {
            ...query,
            workspaceDir: node_path_1.default.resolve(params.workspaceDir),
            relativePath: params.relativePath.replace(/\\/g, '/'),
            absolutePath: node_path_1.default.resolve(params.absolutePath),
            sha256: existing?.sha256 || sourceSha256,
            editMode: 'editable',
            hostEditRevision: (0, localAgentArtifactRevision_1.createNextHostEditRevision)(existing?.hostEditRevision, hostSha256, now),
            createdAt: existing?.createdAt || now,
            updatedAt: now,
            ...(existing?._id ? { _id: existing._id } : {}),
        };
        if (existing?._id) {
            await db.update({ _id: existing._id }, overlay);
        }
        else {
            await db.insert(overlay);
        }
        return overlay;
    });
    overlayWrites.set(key, nextWrite);
    return nextWrite.finally(() => {
        if (overlayWrites.get(key) === nextWrite)
            overlayWrites.delete(key);
    });
}
//# sourceMappingURL=localAgentArtifactRevisionOverlay.js.map