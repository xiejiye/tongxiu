"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TeamTaskWorkspaceManager = void 0;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const node_url_1 = require("node:url");
const jszip_1 = __importDefault(require("jszip"));
const localFileProtocol_1 = require("../../workspace/localFileProtocol");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
const teamHtmlSnapshot_1 = require("./teamHtmlSnapshot");
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_BYTES = 100 * 1024 * 1024;
const inside = (root, candidate) => {
    const relative = node_path_1.default.relative(root, candidate);
    return (relative !== '' &&
        relative !== '..' &&
        !relative.startsWith(`..${node_path_1.default.sep}`) &&
        !node_path_1.default.isAbsolute(relative));
};
async function childDirectory(root, name) {
    const directory = node_path_1.default.join(root, name);
    await (0, promises_1.mkdir)(directory).catch(error => {
        if (error.code !== 'EEXIST')
            throw error;
    });
    if ((await (0, promises_1.lstat)(directory)).isSymbolicLink() || (await (0, promises_1.realpath)(directory)) !== directory)
        throw new Error('TEAM_WORKSPACE_PATH_INVALID');
    return directory;
}
/** Only a native directory selection can establish a durable project binding. */
class TeamTaskWorkspaceManager {
    permissionsDir;
    files;
    accountId;
    constructor(permissionsDir, files, accountId) {
        this.permissionsDir = permissionsDir;
        this.files = files;
        this.accountId = accountId;
    }
    async root(input, ownerId) {
        const accountId = this.accountId();
        if (!input || typeof input !== 'object' || !accountId)
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        if (![input.organizationId, input.projectId, input.taskId, input.bindingId].every(id => UUID.test(id)) ||
            !node_path_1.default.isAbsolute(input.workspaceDir))
            throw new Error('TEAM_WORKSPACE_PATH_INVALID');
        const root = await (0, promises_1.realpath)(input.workspaceDir).catch(() => {
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        });
        const permissionFile = node_path_1.default.join(this.permissionsDir, `${input.bindingId}.json`);
        const permission = {
            accountId,
            organizationId: input.organizationId,
            projectId: input.projectId,
            root,
        };
        let saved;
        try {
            saved = JSON.parse(await (0, promises_1.readFile)(permissionFile, 'utf8'));
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        if (saved?.accountId === permission.accountId &&
            saved?.organizationId === permission.organizationId &&
            saved?.projectId === permission.projectId &&
            saved?.root === root) {
            if (this.accountId() !== accountId)
                throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
            return root;
        }
        if (this.accountId() !== accountId)
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        if (ownerId === undefined || !(await this.files.hasGrant(ownerId, root)))
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        await (0, promises_1.mkdir)(this.permissionsDir, { recursive: true, mode: 0o700 });
        const temporary = `${permissionFile}.${(0, node_crypto_1.randomUUID)()}.tmp`;
        try {
            await (0, promises_1.writeFile)(temporary, JSON.stringify(permission), { mode: 0o600, flag: 'wx' });
            if (this.accountId() !== accountId)
                throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
            await (0, promises_1.rename)(temporary, permissionFile);
        }
        finally {
            await (0, promises_1.rm)(temporary, { force: true });
        }
        return root;
    }
    async prepare(ownerId, input) {
        const root = await this.root(input, ownerId);
        const tasks = await childDirectory(root, 'tasks');
        const taskDir = await childDirectory(tasks, input.taskId);
        const inputsDir = await childDirectory(taskDir, 'inputs');
        const outputsDir = await childDirectory(taskDir, 'outputs');
        await childDirectory(taskDir, 'work');
        await this.files.grant(ownerId, inputsDir);
        return { ...input, workspaceDir: root, taskDir, inputsDir, outputsDir };
    }
    async artifact(input, reference) {
        const root = await this.root(input);
        const taskDir = input.executionMode === 'project' ? root : node_path_1.default.join(root, 'tasks', input.taskId);
        if ((await (0, promises_1.realpath)(taskDir)) !== taskDir)
            throw new Error('TEAM_WORKSPACE_PATH_INVALID');
        const value = reference.startsWith('file:') ? (0, node_url_1.fileURLToPath)(reference) : reference;
        const target = node_path_1.default.resolve(taskDir, value);
        if (!inside(taskDir, target))
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        // Reject symlink escapes and aliases, including symlinked parent directories.
        if ((await (0, promises_1.realpath)(target)) !== target || (await (0, promises_1.lstat)(target)).isSymbolicLink())
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        return { target, relativePath: node_path_1.default.relative(taskDir, target) };
    }
    async describe(input, references) {
        await this.root(input);
        if (!Array.isArray(references) || references.length > 100)
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        const candidates = new Map();
        for (const reference of references) {
            if (typeof reference !== 'string')
                continue;
            try {
                const { target, relativePath } = await this.artifact(input, reference);
                const stat = await (0, promises_1.lstat)(target);
                if (stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES)
                    candidates.set(relativePath, {
                        relativePath,
                        name: node_path_1.default.basename(target),
                        sizeBytes: stat.size,
                    });
            }
            catch {
                /* A missing or unowned artifact must never trigger a directory scan. */
            }
        }
        return [...candidates.values()];
    }
    /** 完整保存明确产物目录，保留原始 HTML、页面、资源及其他生成文件的相对结构。 */
    async bundle(input, references) {
        const root = await this.root(input);
        const scope = input.executionMode === 'project' ? root : node_path_1.default.join(root, 'tasks', input.taskId);
        if (!Array.isArray(references) || references.length > 100)
            throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
        const selected = new Set();
        const directories = new Set();
        if (input.executionMode !== 'project')
            directories.add(node_path_1.default.join(scope, 'outputs'));
        for (const reference of references) {
            const { target } = await this.artifact(input, reference);
            const stat = await (0, promises_1.lstat)(target);
            if (stat.isDirectory())
                directories.add(target);
            else if (stat.isFile()) {
                selected.add(target);
                // 项目模式不能递归整个共享工作目录；只收集明确产物所在的子目录。
                const directory = node_path_1.default.dirname(target);
                if (directory !== scope)
                    directories.add(directory);
            }
        }
        const visited = new Set();
        async function collect(directory) {
            if (visited.has(directory))
                return;
            visited.add(directory);
            const listing = await (0, workspaceFiles_1.listClientWorkspace)(scope, directory);
            if (listing.partial)
                throw new Error('PAYLOAD_TOO_LARGE');
            for (const entry of listing.entries) {
                const target = node_path_1.default.join(scope, entry.relativePath);
                if (entry.kind === 'directory')
                    await collect(target);
                else
                    selected.add(target);
                if (selected.size + visited.size > 2000)
                    throw new Error('PAYLOAD_TOO_LARGE');
            }
        }
        for (const directory of directories)
            await collect(directory);
        const archive = new jszip_1.default();
        let total = 0;
        for (const target of [...selected].sort()) {
            if ((await (0, promises_1.realpath)(target)) !== target || (await (0, promises_1.lstat)(target)).isSymbolicLink())
                throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
            const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(scope, target, MAX_BYTES);
            total += file.bytes.byteLength;
            if (total > MAX_BYTES)
                throw new Error('PAYLOAD_TOO_LARGE');
            archive.file(node_path_1.default.relative(scope, target).split(node_path_1.default.sep).join('/'), file.bytes);
        }
        const bytes = await archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        if (bytes.byteLength > MAX_BYTES)
            throw new Error('PAYLOAD_TOO_LARGE');
        // 重新验证账号与持久授权，避免收集期间切换身份后发布旧账号文件。
        await this.root(input);
        return { name: 'task-outputs.zip', bytes, fileCount: selected.size };
    }
    async read(input, reference) {
        const { target } = await this.artifact(input, reference);
        if (/\.html?$/i.test(target)) {
            return { name: node_path_1.default.basename(target), bytes: await (0, teamHtmlSnapshot_1.snapshotTeamHtml)(target), contentType: 'text/html' };
        }
        const file = await (0, promises_1.open)(target, node_fs_1.constants.O_RDONLY | (node_fs_1.constants.O_NOFOLLOW || 0));
        try {
            const before = await file.stat();
            if (!before.isFile() || before.size < 1 || before.size > MAX_BYTES)
                throw new Error('TEAM_ARTIFACT_UNAVAILABLE');
            const bytes = Buffer.alloc(before.size);
            let offset = 0;
            while (offset < bytes.length) {
                const read = await file.read(bytes, offset, bytes.length - offset, offset);
                if (!read.bytesRead)
                    throw new Error('TEAM_ARTIFACT_CHANGED');
                offset += read.bytesRead;
            }
            const after = await file.stat();
            if (after.size !== before.size ||
                after.mtimeMs !== before.mtimeMs ||
                after.ctimeMs !== before.ctimeMs)
                throw new Error('TEAM_ARTIFACT_CHANGED');
            return { name: node_path_1.default.basename(target), bytes: Uint8Array.from(bytes), contentType: (0, localFileProtocol_1.getLocalFileContentType)(target, process.platform) };
        }
        finally {
            await file.close();
        }
    }
}
exports.TeamTaskWorkspaceManager = TeamTaskWorkspaceManager;
//# sourceMappingURL=teamTaskWorkspace.js.map