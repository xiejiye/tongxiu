"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.conversationBinding = conversationBinding;
exports.createConversationWorkspaceResolver = createConversationWorkspaceResolver;
exports.conversationTaskType = conversationTaskType;
exports.conversationWorkspaceRoot = conversationWorkspaceRoot;
const node_path_1 = __importDefault(require("node:path"));
const sessionWorkspaceBinding_1 = require("./sessionWorkspaceBinding");
const workspaceFiles_1 = require("./workspaceFiles");
const external_session_1 = require("../../../../shared/client/external-session");
const externalSessionBinding_1 = require("../../remote/agent/externalSessionBinding");
function legacySessionBinding(record) {
    if (record?.chat_type !== 'agent' ||
        record.clientWorkspaceGrant ||
        record.clientOrigin ||
        record.workspace_binding === undefined)
        return undefined;
    const binding = (0, sessionWorkspaceBinding_1.normalizeSessionWorkspaceBinding)(record.workspace_binding);
    if (!binding ||
        !node_path_1.default.isAbsolute(binding.workspaceDir) ||
        typeof record.workspace_dir !== 'string' ||
        !node_path_1.default.isAbsolute(record.workspace_dir) ||
        node_path_1.default.relative(binding.workspaceDir, record.workspace_dir) !== '')
        throw new Error('历史会话工作区绑定无效');
    return { ...binding, workspaceDir: node_path_1.default.resolve(binding.workspaceDir) };
}
function conversationBinding(record) {
    return (0, external_session_1.isExternalSessionRecord)(record)
        ? (0, externalSessionBinding_1.externalSessionBinding)(record)
        : record?.clientBinding || legacySessionBinding(record);
}
/** Share native workspace recovery between file access and Agent continuation. */
function createConversationWorkspaceResolver(options) {
    return async (record, sessionId) => {
        if (options.userData &&
            (0, external_session_1.isMobileRelaySessionId)(sessionId) &&
            record &&
            record.workspace_binding === undefined &&
            !record.clientWorkspaceGrant &&
            !record.clientOrigin) {
            const legacyRoot = node_path_1.default.join(options.userData, 'mnt');
            const sharedWorkspace = record.source === 'mobile' &&
                record.chat_type === 'agent' &&
                record.workspace_dir === legacyRoot;
            const expected = sharedWorkspace ? legacyRoot : node_path_1.default.join(legacyRoot, sessionId);
            if (record.workspace_dir === expected) {
                // This exact profile-owned legacy location is the authority, never an IPC path.
                const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(options.userData, expected);
                const canonicalExpected = sharedWorkspace
                    ? node_path_1.default.join(entry.root, 'mnt')
                    : node_path_1.default.join(entry.root, 'mnt', sessionId);
                if (!entry.stat.isDirectory() || entry.path !== canonicalExpected)
                    throw new Error('工作区目录不可用');
                if (record.clientBinding && record.clientBinding.workspaceDir !== entry.path)
                    throw new Error('历史会话工作区绑定无效');
                return {
                    binding: record.clientBinding || {
                        workspaceDir: entry.path,
                        workspaceInputKind: 'session_workspace',
                    },
                    authorizedRoot: entry.path,
                };
            }
        }
        return {
            binding: conversationBinding(record),
            authorizedRoot: conversationWorkspaceRoot(record, options.workspaceDir),
        };
    };
}
function conversationTaskType(record) {
    if (record?.clientTaskType === 'code')
        return 'code';
    try {
        if (conversationBinding(record)?.sessionMode === 'code_agent')
            return 'code';
    }
    catch {
        // Invalid historical bindings must not prevent the session list from loading.
    }
    return record?.clientTaskType === 'general' ? 'general' : undefined;
}
/** Trust only persisted native bindings; renderer requests cannot set workspace roots. */
function conversationWorkspaceRoot(record, defaultRoot) {
    if ((0, external_session_1.isExternalSessionRecord)(record)) {
        const binding = (0, externalSessionBinding_1.externalSessionBinding)(record);
        if (!binding)
            throw new Error('外部会话缺少原工作区绑定，请等待原任务完成后重试');
        return binding.workspaceDir;
    }
    const legacyBinding = legacySessionBinding(record);
    if (legacyBinding) {
        const clientWorkspace = record?.clientBinding?.workspaceDir;
        if (clientWorkspace !== undefined &&
            (typeof clientWorkspace !== 'string' ||
                !node_path_1.default.isAbsolute(clientWorkspace) ||
                node_path_1.default.relative(clientWorkspace, legacyBinding.workspaceDir) !== ''))
            throw new Error('历史会话工作区绑定无效');
        return legacyBinding.workspaceDir;
    }
    if (record?.clientWorkspaceGrant?.kind === 'selected-workspace') {
        const grant = record.clientWorkspaceGrant;
        if (grant.version !== 1 ||
            typeof grant.workspaceId !== 'string' ||
            typeof grant.path !== 'string' ||
            !node_path_1.default.isAbsolute(grant.path) ||
            node_path_1.default.resolve(grant.path) !== grant.path ||
            record.workspace_dir !== grant.path)
            throw new Error('会话工作区来源无效');
        return grant.path;
    }
    if (!record?.clientWorkspaceGrant && !record?.clientOrigin)
        return defaultRoot;
    const grant = record?.clientWorkspaceGrant, origin = record?.clientOrigin;
    if (!grant ||
        grant.version !== 1 ||
        grant.kind !== 'schedule-result' ||
        origin?.kind !== 'schedule-result' ||
        !/^schedule-task-[0-9a-f-]{36}$/.test(origin.taskId || '') ||
        !/^schedule-run-[0-9a-f-]{36}$/.test(origin.runId || '') ||
        grant.taskId !== origin.taskId ||
        grant.runId !== origin.runId ||
        typeof grant.path !== 'string' ||
        !node_path_1.default.isAbsolute(grant.path) ||
        node_path_1.default.resolve(grant.path) !== grant.path ||
        record.workspace_dir !== grant.path)
        throw new Error('会话工作区来源无效，请重新打开原任务结果');
    return grant.path;
}
//# sourceMappingURL=conversationWorkspace.js.map