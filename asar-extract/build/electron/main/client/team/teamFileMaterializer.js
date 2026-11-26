"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TeamFileMaterializer = void 0;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const node_stream_1 = require("node:stream");
const promises_2 = require("node:stream/promises");
const teamServiceProxy_1 = require("../../../../src/lib/server/teamServiceProxy");
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Reject path separators and control characters before creating a local file.
// eslint-disable-next-line no-control-regex
const UNSAFE_FILE_NAME = /[/\\\x00-\x1f\x7f]/;
class TeamFileMaterializer {
    workspaces = new Map();
    requests = new Map();
    async grant(ownerId, directory) {
        const roots = this.workspaces.get(ownerId) ?? new Set();
        roots.add(await (0, promises_1.realpath)(directory));
        this.workspaces.set(ownerId, roots);
    }
    async hasGrant(ownerId, directory) {
        return this.workspaces.get(ownerId)?.has(await (0, promises_1.realpath)(directory)) ?? false;
    }
    revoke(ownerId) {
        this.workspaces.delete(ownerId);
        for (const [key, controller] of this.requests)
            if (key.startsWith(`${ownerId}:`))
                controller.abort();
    }
    cancel(ownerId, requestId) {
        this.requests.get(`${ownerId}:${requestId}`)?.abort();
    }
    async materialize(ownerId, input) {
        const root = await (0, promises_1.realpath)(input.workspaceDir);
        if (!this.workspaces.get(ownerId)?.has(root))
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        if (!UUID.test(input.requestId) ||
            !UUID.test(input.projectId) ||
            !UUID.test(input.taskId) ||
            !input.accessToken ||
            !Array.isArray(input.files) ||
            input.files.length > 30 ||
            input.files.reduce((total, file) => total + file.sizeBytes, 0) > 900 * 1024 * 1024) {
            throw new Error('TEAM_FILE_REQUEST_INVALID');
        }
        const baseUrl = (0, teamServiceProxy_1.resolveTeamServiceBaseUrl)();
        if (!baseUrl)
            throw new Error('TEAM_SERVICE_NOT_CONFIGURED');
        const directory = await (0, promises_1.mkdtemp)(node_path_1.default.join(root, '.team-inputs-'));
        const requestKey = `${ownerId}:${input.requestId}`;
        const abort = new AbortController();
        this.requests.set(requestKey, abort);
        const deadline = AbortSignal.any([abort.signal, AbortSignal.timeout(600_000)]);
        try {
            const result = [];
            for (const file of input.files) {
                if ((file.sourceScope !== undefined && file.sourceScope !== 'project') ||
                    (file.sourceTaskId !== undefined &&
                        (!UUID.test(file.sourceTaskId) || file.sourceScope !== undefined)) ||
                    !UUID.test(file.fileVersionId) ||
                    !/^[a-f0-9]{64}$/.test(file.sha256) ||
                    !Number.isSafeInteger(file.sizeBytes) ||
                    file.sizeBytes < 1 ||
                    file.sizeBytes > 100 * 1024 * 1024 ||
                    !file.name ||
                    UNSAFE_FILE_NAME.test(file.name))
                    throw new Error('TEAM_FILE_REQUEST_INVALID');
                const extension = file.name.split('.').pop()?.toLowerCase() || 'bin';
                if (!/^[a-z0-9]{1,12}$/.test(extension))
                    throw new Error('TEAM_FILE_REQUEST_INVALID');
                const target = node_path_1.default.join(directory, `${file.fileVersionId}.${extension}`);
                const url = (0, teamServiceProxy_1.buildTeamServiceTarget)(baseUrl, [
                    'projects',
                    input.projectId,
                    ...(file.sourceScope === 'project' ? [] : ['tasks', file.sourceTaskId ?? input.taskId]),
                    'files',
                    file.fileVersionId,
                    'content',
                ], '');
                const controller = deadline;
                const response = await fetch(url, {
                    headers: {
                        Authorization: `Bearer ${input.accessToken}`,
                        ...(input.organizationCode ? { 'X-Team-Space': input.organizationCode } : {}),
                    },
                    redirect: 'error',
                    signal: controller,
                });
                if (!response.ok || !response.body)
                    throw new Error(`TEAM_FILE_DOWNLOAD_FAILED:${response.status}`);
                const digest = (0, node_crypto_1.createHash)('sha256');
                let size = 0;
                await (0, promises_2.pipeline)(node_stream_1.Readable.fromWeb(response.body), new node_stream_1.Transform({
                    transform(chunk, _encoding, callback) {
                        size += chunk.length;
                        digest.update(chunk);
                        callback(size > file.sizeBytes ? new Error('FILE_INTEGRITY_MISMATCH') : null, chunk);
                    },
                }), (0, node_fs_1.createWriteStream)(target, { flags: 'wx', mode: 0o600 }), { signal: controller });
                if (size !== file.sizeBytes || digest.digest('hex') !== file.sha256)
                    throw new Error('FILE_INTEGRITY_MISMATCH');
                result.push({ fileVersionId: file.fileVersionId, name: file.name, absolutePath: target });
            }
            return { files: result };
        }
        catch (error) {
            await (0, promises_1.rm)(directory, { recursive: true, force: true });
            throw error;
        }
        finally {
            this.requests.delete(requestKey);
        }
    }
}
exports.TeamFileMaterializer = TeamFileMaterializer;
//# sourceMappingURL=teamFileMaterializer.js.map