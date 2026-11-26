"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isRetiredTeamSession = isRetiredTeamSession;
exports.authorizeClientSession = authorizeClientSession;
exports.createSessionAccess = createSessionAccess;
const node_path_1 = __importDefault(require("node:path"));
const external_session_1 = require("../../../../shared/client/external-session");
const conversationWorkspace_1 = require("../workspace/conversationWorkspace");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
/** 旧团队自动化已下线，不能把其带权限的历史结果当作个人会话访问。 */
function isRetiredTeamSession(record) {
    return Boolean(record.teamAutomation) || 'clientTeamScheduleBinding' in record;
}
async function authorizeClientSession(record) {
    if (isRetiredTeamSession(record))
        throw new Error('当前客户端中不存在该会话');
}
function createSessionAccess(options) {
    const { storage, sessionWorkspaces } = options;
    const resolveWorkspace = (0, conversationWorkspace_1.createConversationWorkspaceResolver)(options);
    async function ownedSession(payload, check) {
        const id = payload.sessionId;
        if (typeof id !== 'string' ||
            (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) &&
                !(0, external_session_1.isExternalSessionId)(id) &&
                !(0, external_session_1.isMobileRelaySessionId)(id)))
            throw new Error('当前客户端中不存在该会话');
        const record = await storage.getSession(id);
        if (!record ||
            record.available === false ||
            ((0, external_session_1.isExternalSessionId)(id) && !(0, external_session_1.isExternalSessionRecord)(record)))
            throw new Error('当前客户端中不存在该会话');
        await authorizeClientSession(record);
        await options.authorizeSession?.(record);
        check();
        return id;
    }
    async function workspaceFor(payload, check) {
        const sessionId = await ownedSession(payload, check);
        const record = await storage.getSession(sessionId);
        check();
        const { binding, authorizedRoot } = await resolveWorkspace(record, sessionId);
        check();
        const workspace = (0, external_session_1.isExternalSessionRecord)(record)
            ? binding?.workspaceDir
            : sessionWorkspaces.get(sessionId) || binding?.workspaceDir;
        if (typeof workspace !== 'string' || !workspace)
            return null;
        // Revalidate even persisted bindings: an old or tampered record is not a new grant.
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(authorizedRoot, workspace);
        check();
        if (!entry.stat.isDirectory())
            throw new Error('工作区目录不可用');
        return entry.path;
    }
    async function projectWorkspaceFor(payload, check) {
        const sessionId = await ownedSession(payload, check);
        const record = await storage.getSession(sessionId);
        check();
        const { authorizedRoot } = await resolveWorkspace(record, sessionId);
        check();
        // Older Office projects may only have workspace_dir. An explicit project
        // selection can reuse that persisted path without changing the old session's grants.
        if (record?.chat_type === 'agent' &&
            !record.clientWorkspaceGrant &&
            !record.clientOrigin &&
            record.clientBinding === undefined &&
            record.workspace_binding === undefined &&
            record.workspace_dir !== undefined) {
            const directory = record.workspace_dir;
            if (typeof directory !== 'string' ||
                !node_path_1.default.isAbsolute(directory) ||
                node_path_1.default.resolve(directory) !== directory)
                throw new Error('历史会话工作区绑定无效');
            return directory;
        }
        // A saved project remains selectable after its folder is moved or deleted.
        // Actual file operations still validate through workspaceFor.
        return authorizedRoot;
    }
    return { ownedSession, workspaceFor, projectWorkspaceFor };
}
//# sourceMappingURL=sessionAccess.js.map