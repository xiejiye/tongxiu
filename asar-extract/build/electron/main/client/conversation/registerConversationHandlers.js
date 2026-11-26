"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerConversationHandlers = registerConversationHandlers;
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const conversationArchives_1 = require("./conversationArchives");
const conversationCreation_1 = require("./conversationCreation");
const conversationTitles_1 = require("./conversationTitles");
const sessionAccess_1 = require("./sessionAccess");
const sessionStatus_1 = require("./sessionStatus");
const external_session_1 = require("../../../../shared/client/external-session");
const scheduled_session_1 = require("../../../../shared/client/scheduled-session");
const mobileRelayConversationExport_1 = require("../../../../src/lib/server/mobileRelayConversationExport");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const localChatMutationEvents_1 = require("../../conversation/localChatMutationEvents");
const localConversationDeletionStore_1 = require("../../remote/connectors/mobile/sync/localConversationDeletionStore");
const cloudEntry_1 = require("../navigation/cloudEntry");
const conversationWorkspace_1 = require("../workspace/conversationWorkspace");
function registerConversationHandlers(dependencies) {
    const { agent, capabilities, handle, ownedSession, profile, sessionWorkspaces, storage, taskDefaults, teamWorkspaces, } = dependencies;
    const notifyArchivesChanged = () => {
        for (const contents of electron_1.webContents.getAllWebContents()) {
            try {
                if (!contents.isDestroyed())
                    contents.send('desktop-client:archives-changed');
            }
            catch {
                /* A closing auxiliary window must not fail a committed archive operation. */
            }
        }
    };
    let archiveStore;
    const archives = () => (archiveStore ??= (0, conversationArchives_1.createConversationArchives)(node_path_1.default.join(profile.userData, 'conversation-archives')));
    const archiveScope = () => {
        const account = dependencies.getArchiveAccount();
        if (account.status !== 'signed-in' || !account.profile?.id)
            throw new Error('archive.failed');
        return JSON.stringify([
            process.env.NEXT_PUBLIC_API_URL || (0, cloudEntry_1.resolveClientCloudEntry)(process.env),
            account.profile.id,
            account.profile.officeIdentity || 'personal',
        ]);
    };
    handle('desktop-client:list-archives', async (_payload, check) => {
        const records = await archives().list(archiveScope());
        check();
        return records;
    });
    handle('desktop-client:archive-conversation', async (payload, check) => {
        const scope = archiveScope();
        const { id, source } = payload;
        if (typeof id !== 'string' ||
            !id ||
            id.length > 200 ||
            !['local', 'cloud'].includes(String(source)))
            throw new Error('archive.failed');
        let title = payload.title, project = payload.project, updatedAt = payload.updatedAt, href = payload.href;
        const assertIdle = () => {
            if (source !== 'local')
                return;
            const state = boxAgentManager_1.boxAgentManager.getConversationState(id);
            if (state.busy || state.stopUnconfirmed || agent.hasPendingSession(id))
                throw new Error('archive.running');
        };
        if (source === 'local') {
            await ownedSession({ sessionId: id }, check);
            const session = await storage.getSession(id);
            check();
            if (!session || session.readonly || (0, external_session_1.isExternalSessionId)(id))
                throw new Error('archive.failed');
            title = session.title;
            project = session.workspace_dir || '';
            const activity = session.last_chatted_at || session.updated_at || session.created_at;
            updatedAt =
                typeof activity === 'number' ? activity : new Date(String(activity)).getTime() || 0;
            href = `/local-agent/?id=${encodeURIComponent(id)}`;
        }
        if (typeof title !== 'string' ||
            title.length > 1000 ||
            typeof project !== 'string' ||
            project.length > 4096 ||
            typeof updatedAt !== 'number' ||
            !Number.isFinite(updatedAt) ||
            typeof href !== 'string' ||
            !/^\/(?:local-agent|chat|analysis|plan|workspace)(?:\/|\?)/.test(href) ||
            href.includes('\\') ||
            href.length > 4096)
            throw new Error('archive.failed');
        assertIdle();
        const result = await archives().set(scope, id, source, {
            id,
            source: source,
            title,
            project,
            updatedAt,
            href,
            archivedAt: Date.now(),
        }, () => {
            check();
            assertIdle();
        });
        notifyArchivesChanged();
        return result;
    });
    handle('desktop-client:restore-conversation', async (payload, check) => {
        if (typeof payload.id !== 'string' || !['local', 'cloud'].includes(String(payload.source)))
            throw new Error('archive.failed');
        const result = await archives().set(archiveScope(), payload.id, payload.source, null, check);
        notifyArchivesChanged();
        return result;
    });
    const titles = (0, conversationTitles_1.createConversationTitles)(storage, boxAgentManager_1.boxAgentManager, id => {
        const binding = boxAgentManager_1.boxAgentManager.getSessionModelBinding(id);
        return binding ? { ...binding } : undefined;
    });
    handle('desktop-client:ensure-conversation-title', async (payload, check) => {
        const id = await ownedSession(payload, check);
        if (typeof payload.runId !== 'string' || !payload.runId || payload.runId.length > 200)
            throw new Error('Invalid title turn');
        return titles.ensure(id, payload.runId, check);
    });
    handle('desktop-client:wait-decision-deadline', async (payload, check) => {
        const id = await ownedSession(payload, check);
        if (!dependencies.decisionAlarms)
            throw new Error('Decision alarms unavailable');
        return dependencies.decisionAlarms.wait(id, payload.requestId, payload.deadlineAt);
    });
    handle('desktop-client:cancel-decision-deadline', async (payload, check) => {
        const id = await ownedSession(payload, check);
        dependencies.decisionAlarms?.cancel(id, payload.requestId);
    });
    // The project catalog must not depend on the current history/search page.
    // Read metadata only: per-session messages and runtime status are unnecessary here.
    handle('desktop-client:list-sidebar-sessions', async (_payload, check) => {
        const sessions = [];
        let offset = 0;
        let total = 1;
        while (offset < total) {
            const page = await storage.listSessions({ limit: 1000, offset });
            check();
            for (const session of page.sessions) {
                if ((0, sessionAccess_1.isRetiredTeamSession)(session))
                    continue;
                sessions.push({
                    id: session.id,
                    title: session.title,
                    created_at: session.created_at,
                    updated_at: session.updated_at,
                    last_chatted_at: session.last_chatted_at,
                    workspace_dir: session.workspace_dir,
                    clientWorkspaceGrant: session.clientWorkspaceGrant,
                    clientTaskType: (0, conversationWorkspace_1.conversationTaskType)(session),
                    clientOrigin: session.clientOrigin,
                    clientSidebarOpenedAt: session.clientSidebarOpenedAt,
                    expertSelection: session.expertSelection,
                    readonly: session.readonly,
                    source: session.source,
                });
            }
            offset += page.sessions.length;
            total = page.paging.total;
            if (!page.sessions.length)
                break;
        }
        return sessions;
    });
    handle('desktop-client:list-sessions', async (payload, check) => {
        if (payload.query !== undefined &&
            (typeof payload.query !== 'string' || payload.query.length > 200))
            throw new Error('会话搜索词过长或无效');
        const offset = payload.offset ?? 0;
        if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0)
            throw new Error('会话分页位置无效');
        const page = await storage.listSessions({
            limit: 100,
            offset,
            title: payload.query,
        });
        check();
        const sessions = [];
        for (const session of page.sessions) {
            if ((0, sessionAccess_1.isRetiredTeamSession)(session))
                continue;
            const copy = { ...session };
            const taskType = (0, conversationWorkspace_1.conversationTaskType)(session);
            if (taskType)
                copy.clientTaskType = taskType;
            delete copy.modelPresetChoice;
            const messages = await storage.getMessagePage(session.id, 2, 0);
            check();
            copy.status = (0, sessionStatus_1.sessionStatus)(boxAgentManager_1.boxAgentManager.getConversationState(session.id).busy, messages.messages);
            sessions.push(copy);
        }
        return { ...page, sessions };
    });
    handle('desktop-client:list-external-sessions', async (payload, check) => {
        const offset = payload.offset ?? 0;
        if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0)
            throw new Error('Invalid external history offset');
        const { listExternalHistory } = await Promise.resolve().then(() => __importStar(require('./externalHistory')));
        check();
        const result = await listExternalHistory(storage, offset);
        check();
        return result;
    });
    handle('desktop-client:delete-conversation', async (payload, check) => {
        if ((0, external_session_1.isExternalSessionId)(payload.sessionId)) {
            const { deleteExternalHistory } = await Promise.resolve().then(() => __importStar(require('./externalHistory')));
            check();
            const result = await deleteExternalHistory(payload.sessionId);
            dependencies.onDeleted?.(String(payload.sessionId));
            check();
            return result;
        }
        const id = await ownedSession(payload, check);
        const assertStopped = () => {
            const state = boxAgentManager_1.boxAgentManager.getConversationState(id);
            if (state.stopUnconfirmed)
                throw new Error('taskHistory.mutation.stopFailed');
            if (agent.hasPendingSession(id) || state.busy)
                throw new Error('taskHistory.mutation.stillRunning');
        };
        assertStopped();
        const session = await storage.getSession(id);
        check();
        const remove = async () => {
            check();
            assertStopped();
            return storage.deleteSessions([id]);
        };
        const result = session && (0, mobileRelayConversationExport_1.isRelayEligibleSession)(session)
            ? await (0, localConversationDeletionStore_1.deleteWithLocalConversationDeletion)(node_path_1.default.join(profile.userData, 'mobile-relay-deletions.json'), id, remove, async () => Boolean(await storage.getSession(id)))
            : await remove();
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'sessions_deleted', sessionIds: [id] });
        check();
        sessionWorkspaces.delete(id);
        dependencies.onDeleted?.(id);
        return result;
    });
    handle('desktop-client:rename-conversation', async (payload, check) => {
        if (typeof payload.title !== 'string' ||
            !payload.title.trim() ||
            payload.title.length > 80 ||
            Array.from(payload.title).some(character => {
                const code = character.charCodeAt(0);
                return code <= 0x1f || code === 0x7f;
            }))
            throw new Error('对话名称无效');
        if ((0, external_session_1.isExternalSessionId)(payload.sessionId)) {
            const { renameExternalHistory } = await Promise.resolve().then(() => __importStar(require('./externalHistory')));
            check();
            const result = await renameExternalHistory(payload.sessionId, payload.title.trim());
            check();
            return result;
        }
        const id = await ownedSession(payload, check);
        if (agent.hasPending() || boxAgentManager_1.boxAgentManager.getConversationState(id).busy)
            throw new Error('请等待当前对话操作结束后再修改名称');
        if (!(await titles.rename(id, payload.title.trim(), check)))
            throw new Error('对话名称未保存');
        check();
        const session = await storage.getSession(id);
        check();
        const taskType = (0, conversationWorkspace_1.conversationTaskType)(session);
        return {
            id,
            title: session.title,
            workspace_dir: session.workspace_dir,
            ...(taskType ? { clientTaskType: taskType } : {}),
            expertSelection: session.expertSelection || null,
        };
    });
    handle('desktop-client:set-conversation-expert', async (payload, check) => {
        const id = await ownedSession(payload, check);
        return capabilities.runConfigurationMutation(check, async () => {
            if (payload.selection === undefined)
                throw new Error('缺少专家选择');
            const resolved = await capabilities.resolveSelection(payload.selection);
            check();
            const selection = resolved.expert
                ? { expertId: resolved.expert.id }
                : resolved.expertTeam
                    ? { expertTeamId: resolved.expertTeam.id }
                    : null;
            await storage.updateSession(id, { expertSelection: selection });
            const record = await storage.getSession(id);
            check();
            const taskType = (0, conversationWorkspace_1.conversationTaskType)(record);
            return {
                id,
                title: record?.title || '新对话',
                workspace_dir: record?.workspace_dir,
                ...(taskType ? { clientTaskType: taskType } : {}),
                expertSelection: selection,
            };
        });
    });
    handle('desktop-client:create-conversation', async (payload, check, event) => {
        const teamWorkspace = payload.teamWorkspace === undefined
            ? undefined
            : await teamWorkspaces.prepare(event.sender.id, payload.teamWorkspace);
        check();
        const workspace = teamWorkspace ||
            (payload.workspaceId === undefined ? undefined : taskDefaults.resolve(payload.workspaceId));
        if (teamWorkspace && payload.workspaceId !== undefined)
            throw new Error('TEAM_WORKSPACE_PATH_INVALID');
        return (0, conversationCreation_1.createClientConversation)(storage, payload, (teamWorkspace?.executionMode === 'project'
            ? teamWorkspace.workspaceDir
            : teamWorkspace?.taskDir) ||
            (workspace && 'path' in workspace ? workspace.path : undefined) ||
            profile.workspace, teamWorkspace
            ? {
                id: teamWorkspace.bindingId,
                path: teamWorkspace.executionMode === 'project'
                    ? teamWorkspace.workspaceDir
                    : teamWorkspace.taskDir,
                taskType: teamWorkspace.executionMode === 'project' ? 'code' : 'general',
            }
            : workspace && 'path' in workspace
                ? workspace
                : undefined);
    });
    handle('desktop-client:get-messages', async (payload, check) => {
        const offset = payload.offset ?? 0;
        const limit = payload.limit ?? 100;
        if (typeof offset !== 'number' ||
            !Number.isSafeInteger(offset) ||
            offset < 0 ||
            typeof limit !== 'number' ||
            (payload.markOpened !== undefined && typeof payload.markOpened !== 'boolean') ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 200)
            throw new Error('Invalid message pagination');
        if ((0, external_session_1.isExternalSessionId)(payload.sessionId)) {
            const { readExternalHistory } = await Promise.resolve().then(() => __importStar(require('./externalHistory')));
            check();
            const page = await readExternalHistory(storage, payload.sessionId, limit, offset);
            check();
            return page;
        }
        const id = await ownedSession(payload, check);
        const page = await storage.getMessagePage(id, limit, offset);
        check();
        const session = await storage.getSession(id);
        check();
        const workspaceDir = session?.clientBinding?.workspaceDir;
        let sidebarOpenedAt;
        if (payload.markOpened === true && session && (0, scheduled_session_1.isScheduledSession)(session)) {
            sidebarOpenedAt = new Date().toISOString();
            if (!(await storage.updateSession(id, {
                clientSidebarOpenedAt: sidebarOpenedAt,
                last_chatted_at: sidebarOpenedAt,
            })))
                throw new Error('SESSION_SIDEBAR_SAVE_FAILED');
            check();
        }
        return {
            ...page,
            ...(typeof workspaceDir === 'string' ? { workspaceDir } : {}),
            ...(sidebarOpenedAt ? { sidebarOpenedAt } : {}),
        };
    });
    handle('desktop-client:append-messages', async (payload, check) => {
        const id = await ownedSession(payload, check);
        if (!Array.isArray(payload.messages) ||
            payload.messages.length < 1 ||
            payload.messages.length > 100 ||
            payload.messages.some(message => !message || typeof message !== 'object' || !['user', 'assistant'].includes(message.role)) ||
            JSON.stringify(payload.messages).length > 2_000_000)
            throw new Error('消息格式无效或内容过大');
        if (payload.replaceFromTurnId !== undefined &&
            (typeof payload.replaceFromTurnId !== 'string' ||
                !payload.replaceFromTurnId ||
                payload.replaceFromTurnId.length > 200 ||
                payload.messages.length !== 2 ||
                payload.messages[0].role !== 'user' ||
                payload.messages[1].role !== 'assistant'))
            throw new Error('INVALID_MESSAGE_EDIT');
        if (payload.replaceFromTurnId !== undefined) {
            const session = await storage.getSession(id);
            check();
            const binding = session?.clientBinding;
            const messages = payload.messages;
            if (![binding?.historyEdit, binding?.historyEditApplied].some(edit => edit?.fromTurnId === payload.replaceFromTurnId && edit?.runId === messages[0].runId))
                throw new Error('INVALID_MESSAGE_EDIT');
        }
        return storage.appendMessages(id, payload.messages, false, {
            replaceFromTurnId: payload.replaceFromTurnId,
        });
    });
    handle('desktop-client:update-assistant', async (payload, check) => {
        const id = await ownedSession(payload, check);
        if (typeof payload.runId !== 'string' ||
            !payload.runId ||
            typeof payload.content !== 'object' ||
            !payload.content ||
            Array.isArray(payload.content) ||
            JSON.stringify(payload.content).length > 2_000_000)
            throw new Error('消息更新无效或内容过大');
        const result = await storage.updateAssistantByRunId(id, payload.runId, {
            content: payload.content,
        });
        if (!result.changed)
            throw new Error('原消息记录不存在，未保存回复');
        return result;
    });
}
//# sourceMappingURL=registerConversationHandlers.js.map