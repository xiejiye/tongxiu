"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadDesktopTemporaryFile = uploadDesktopTemporaryFile;
exports.materializeDesktopSessionFiles = materializeDesktopSessionFiles;
exports.removeDesktopTemporaryFile = removeDesktopTemporaryFile;
exports.registerDesktopAttachmentDraft = registerDesktopAttachmentDraft;
exports.getDesktopAttachmentRecords = getDesktopAttachmentRecords;
exports.registerDesktopSessionAttachment = registerDesktopSessionAttachment;
exports.setDesktopAttachmentDraftPending = setDesktopAttachmentDraftPending;
exports.isDesktopLocalApiRequest = isDesktopLocalApiRequest;
exports.handleDesktopLocalApiRequest = handleDesktopLocalApiRequest;
exports.requestDesktopLocalApi = requestDesktopLocalApi;
exports.resetDesktopLocalApiForTests = resetDesktopLocalApiForTests;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const mime_types_1 = __importDefault(require("mime-types"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const citations_1 = require("../../../shared/client/citations");
const localProfileData_1 = require("../../../src/lib/db/localProfileData");
const mobileRelayConversationExport_1 = require("../../../src/lib/server/mobileRelayConversationExport");
const localChatMutationEvents_1 = require("../conversation/localChatMutationEvents");
const client_1 = require("../localChatStorage/client");
const artifactEligibility_1 = require("../remote/connectors/mobile/artifacts/artifactEligibility");
const localConversationDeletionStore_1 = require("../remote/connectors/mobile/sync/localConversationDeletionStore");
const safetyReview_1 = require("../security/safetyReview");
const localFileProtocol_1 = require("../workspace/localFileProtocol");
const LOCAL_API_PREFIX = '/api/web/office/v3';
const LOCAL_PROFILE_ID = 'local-profile';
const databasesByUserDataPath = new Map();
const localChatStorageClients = new Map();
const localChatStorageAttempts = new Map();
const localChatMigrationStatuses = new Map();
function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: {
            'Cache-Control': 'no-store',
        },
    });
}
function errorResponse(message, status = 500) {
    return json({ code: status, message, data: null }, status);
}
function getUserDataPath() {
    return process.env.ELECTRON_USER_DATA_PATH || electron_1.app.getPath('userData');
}
function createDatastore(userDataPath, filename, options = {}) {
    // nedb-promises loads lazily itself. Passing autoload here makes the underlying
    // datastore load twice, including once after a repair-triggered compaction.
    return nedb_promises_1.default.create({
        filename: path_1.default.join(userDataPath, filename),
        ...options,
    });
}
function getDatabaseCache() {
    const userDataPath = getUserDataPath();
    let cache = databasesByUserDataPath.get(userDataPath);
    if (!cache) {
        cache = {};
        databasesByUserDataPath.set(userDataPath, cache);
    }
    return { cache, userDataPath };
}
function getFilesDb() {
    const { cache, userDataPath } = getDatabaseCache();
    if (!cache.files) {
        cache.files = createDatastore(userDataPath, 'files.db');
    }
    return cache.files;
}
function getProfileDb() {
    const { cache, userDataPath } = getDatabaseCache();
    if (!cache.profile) {
        cache.profile = createDatastore(userDataPath, 'local_profile.db');
    }
    return cache.profile;
}
function getMemoriesDb() {
    const { cache, userDataPath } = getDatabaseCache();
    if (!cache.memories) {
        cache.memories = createDatastore(userDataPath, 'memories.db');
    }
    return cache.memories;
}
function readFileSize(filePath) {
    try {
        return fs_1.default.statSync(filePath).size;
    }
    catch {
        return 0;
    }
}
function getLocalChatStorageFileSnapshot(userDataPath) {
    const databasePath = path_1.default.join(userDataPath, 'local-chat.sqlite3');
    return {
        databaseExists: fs_1.default.existsSync(databasePath),
        databaseBytes: readFileSize(databasePath),
        walBytes: readFileSize(`${databasePath}-wal`),
        shmBytes: readFileSize(`${databasePath}-shm`),
        legacySessionsBytes: readFileSize(path_1.default.join(userDataPath, 'sessions.db')),
        legacyMessagesBytes: readFileSize(path_1.default.join(userDataPath, 'messages.db')),
    };
}
function getLocalChatStorageErrorCode(error) {
    const message = error instanceof Error ? error.message : String(error);
    return (message.match(/(?:LOCAL|SQLITE|ERR_SQLITE)_[A-Z0-9_]+(?::[a-zA-Z0-9_-]+)?/)?.[0] || 'UNKNOWN');
}
function getLocalChatStorageClient(trigger = 'data-api') {
    const userDataPath = getUserDataPath();
    const databasePath = path_1.default.join(userDataPath, 'local-chat.sqlite3');
    let clientPromise = localChatStorageClients.get(userDataPath);
    if (!clientPromise) {
        const initId = (0, crypto_1.randomUUID)();
        const attempt = (localChatStorageAttempts.get(userDataPath) || 0) + 1;
        localChatStorageAttempts.set(userDataPath, attempt);
        const initStartedAt = Date.now();
        electron_log_1.default.info('[local-chat-storage] init:start', {
            initId,
            attempt,
            trigger,
            ...getLocalChatStorageFileSnapshot(userDataPath),
        });
        localChatMigrationStatuses.set(userDataPath, {
            state: 'checking',
            phase: 'opening',
            percent: 0,
            processedBytes: 0,
            totalBytes: 0,
            sourceBytes: 0,
            slow: false,
            initId,
            attempt,
        });
        const handleLifecycleEvent = (event) => {
            const method = 'method' in event ? event.method : undefined;
            const relevant = event.event === 'worker:phase' ||
                event.event === 'worker:failure' ||
                method === 'open' ||
                method === 'migrateLegacy' ||
                method === 'close';
            if (!relevant)
                return;
            const details = { initId, attempt, trigger, ...event };
            if (event.event === 'request:slow' ||
                event.event === 'request:timeout' ||
                event.event === 'response:late' ||
                event.event === 'worker:failure' ||
                (event.event === 'worker:phase' && (event.state === 'failed' || event.state === 'retrying'))) {
                electron_log_1.default.warn(`[local-chat-storage] ${event.event}`, details);
            }
            else {
                electron_log_1.default.info(`[local-chat-storage] ${event.event}`, details);
            }
            if (event.event === 'request:slow' && event.method === 'open') {
                const current = localChatMigrationStatuses.get(userDataPath);
                if (current?.state === 'checking' && current.initId === initId) {
                    localChatMigrationStatuses.set(userDataPath, { ...current, slow: true });
                }
            }
        };
        clientPromise = (async () => {
            const client = new client_1.LocalChatStorageClient({
                onLifecycleEvent: handleLifecycleEvent,
                onMigrationProgress: progress => {
                    const currentStatus = localChatMigrationStatuses.get(userDataPath);
                    localChatMigrationStatuses.set(userDataPath, {
                        ...currentStatus,
                        state: 'migrating',
                        slow: false,
                        ...progress,
                    });
                },
            });
            let failureStage = 'open';
            let migrationRequired;
            let migrationStartedAt;
            try {
                let status = await client.open(databasePath);
                electron_log_1.default.info('[local-chat-storage] open:completed', {
                    initId,
                    attempt,
                    trigger,
                    durationMs: Date.now() - initStartedAt,
                    schemaVersion: status.schemaVersion,
                    journalMode: status.journalMode,
                    foreignKeysEnabled: status.foreignKeysEnabled,
                    activeStorageGeneration: status.activeStorageGeneration,
                    healthy: status.health.healthy,
                });
                migrationRequired = false;
                if (status.activeStorageGeneration !== 'sqlite-v1') {
                    const sessionsPath = path_1.default.join(userDataPath, 'sessions.db');
                    const messagesPath = path_1.default.join(userDataPath, 'messages.db');
                    migrationRequired = [sessionsPath, messagesPath].some(filePath => {
                        try {
                            return fs_1.default.statSync(filePath).size > 0;
                        }
                        catch {
                            return false;
                        }
                    });
                    migrationStartedAt = migrationRequired ? Date.now() : undefined;
                    failureStage = 'migration';
                    electron_log_1.default.info('[local-chat-storage] migration:required', {
                        initId,
                        attempt,
                        trigger,
                        migrationRequired,
                        activeStorageGeneration: status.activeStorageGeneration,
                        legacySessionsBytes: readFileSize(sessionsPath),
                        legacyMessagesBytes: readFileSize(messagesPath),
                    });
                    localChatMigrationStatuses.set(userDataPath, {
                        ...(localChatMigrationStatuses.get(userDataPath) || {
                            percent: 0,
                            processedBytes: 0,
                            totalBytes: 0,
                            sourceBytes: 0,
                        }),
                        state: 'migrating',
                        migrationRequired,
                        startedAt: migrationStartedAt,
                        slow: false,
                        initId,
                        attempt,
                    });
                    electron_log_1.default.info('[local-chat-storage] migration:start', {
                        initId,
                        attempt,
                        trigger,
                        migrationRequired,
                    });
                    await client.migrateLegacy(sessionsPath, messagesPath);
                    status = await client.getStatus();
                    if (status.activeStorageGeneration !== 'sqlite-v1') {
                        throw new Error('LOCAL_HISTORY_MIGRATION_FAILED');
                    }
                    electron_log_1.default.info('[local-chat-storage] migration:completed', {
                        initId,
                        attempt,
                        trigger,
                        durationMs: migrationStartedAt ? Date.now() - migrationStartedAt : 0,
                        migrationRequired,
                        activeStorageGeneration: status.activeStorageGeneration,
                    });
                }
                const completedProgress = localChatMigrationStatuses.get(userDataPath);
                localChatMigrationStatuses.set(userDataPath, {
                    ...completedProgress,
                    state: 'completed',
                    phase: 'completed',
                    percent: 100,
                    processedBytes: completedProgress?.processedBytes || 0,
                    totalBytes: completedProgress?.totalBytes || 0,
                    sourceBytes: completedProgress?.sourceBytes || 0,
                    migrationRequired,
                    startedAt: migrationStartedAt,
                    completedAt: Date.now(),
                    slow: false,
                    failureStage: undefined,
                    initId,
                    attempt,
                });
                electron_log_1.default.info('[local-chat-storage] init:completed', {
                    initId,
                    attempt,
                    trigger,
                    durationMs: Date.now() - initStartedAt,
                    migrationRequired,
                    activeStorageGeneration: status.activeStorageGeneration,
                    ...getLocalChatStorageFileSnapshot(userDataPath),
                });
                return client;
            }
            catch (error) {
                if (getLocalChatStorageErrorCode(error).startsWith('LOCAL_CHAT_DATABASE_UNHEALTHY')) {
                    failureStage = 'health';
                }
                localChatMigrationStatuses.set(userDataPath, {
                    state: 'failed',
                    percent: 0,
                    processedBytes: 0,
                    totalBytes: 0,
                    sourceBytes: 0,
                    error: error instanceof Error ? error.message : String(error),
                    migrationRequired,
                    startedAt: migrationStartedAt,
                    slow: false,
                    failureStage,
                    initId,
                    attempt,
                });
                electron_log_1.default.error('[local-chat-storage] init:failed', {
                    initId,
                    attempt,
                    trigger,
                    durationMs: Date.now() - initStartedAt,
                    failureStage,
                    errorCode: getLocalChatStorageErrorCode(error),
                    migrationRequired,
                    ...getLocalChatStorageFileSnapshot(userDataPath),
                });
                await client.close().catch(() => undefined);
                throw error;
            }
        })();
        localChatStorageClients.set(userDataPath, clientPromise);
        void clientPromise.catch(() => {
            if (localChatStorageClients.get(userDataPath) === clientPromise) {
                localChatStorageClients.delete(userDataPath);
            }
        });
    }
    return clientPromise;
}
function parsePositiveInteger(value, fallback) {
    const parsed = Number.parseInt(value || '', 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
async function readJsonBody(request) {
    const text = await request.text();
    if (!text)
        return {};
    try {
        return JSON.parse(text);
    }
    catch {
        throw new Error('invalid JSON body');
    }
}
function dateOrUndefined(value) {
    if (value === undefined)
        return undefined;
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? undefined : date;
}
function createSessionRecord(body) {
    const now = new Date();
    const id = (0, crypto_1.randomUUID)();
    const record = {
        id,
        title: '新会话',
        created_at: now,
        updated_at: now,
        available: true,
        project_uuid: typeof body.project_uuid === 'string' ? body.project_uuid : '',
        doc_uid: typeof body.doc_uid === 'string' ? body.doc_uid : '',
        chat_type: typeof body.chat_type === 'string' ? body.chat_type : 'agent',
        name: 'raccoon',
        user_id: '142',
        description: '',
        character_setting: {
            name: 'raccoon',
            detail_setting: '',
        },
        language: 'zh-CN',
        last_chatted_at: now,
        character_setting_code: typeof body.character_setting_code === 'string' ? body.character_setting_code : '',
        files: '',
        ...(typeof body.workspace_dir === 'string' ? { workspace_dir: body.workspace_dir } : {}),
    };
    return record;
}
async function handleSqliteSessionsRoot(request, url, client) {
    if (request.method === 'GET') {
        const limit = parsePositiveInteger(url.searchParams.get('paging.limit'), 1000);
        const offset = parsePositiveInteger(url.searchParams.get('paging.offset'), 0);
        const sessions = await client.listSessions({
            limit,
            offset,
            title: url.searchParams.get('query_title')?.trim() || undefined,
            docUid: url.searchParams.get('doc_uid')?.trim() || undefined,
            chatTypes: (url.searchParams.get('chat_types') || '')
                .split(',')
                .map(value => value.trim())
                .filter(Boolean),
        });
        return json({ code: 0, message: 'success', data: sessions });
    }
    if (request.method === 'POST') {
        const session = createSessionRecord(await readJsonBody(request));
        await client.createSession(session);
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'session_created', sessionIds: [String(session.id)] });
        return json({
            code: 0,
            message: 'success',
            data: {
                available: true,
                description: '',
                id: session.id,
                name: 'raccoon',
                user_id: '',
                character_setting_code: session.character_setting_code,
                workspace_dir: session.workspace_dir,
            },
        });
    }
    return errorResponse('Method not allowed', 405);
}
async function handleSqliteSession(request, sessionId, client) {
    if (request.method === 'GET') {
        const session = await client.getSession(sessionId);
        if (!session)
            return errorResponse('未找到指定会话', 404);
        const fallbackWorkspaceDir = new URL(request.url).searchParams.get('workspace_fallback') !== 'false' &&
            (0, mobileRelayConversationExport_1.isRelayEligibleSession)(session) &&
            session.workspace_hint !== 'current'
            ? resolveMobileRelayWorkspaceDir(sessionId, session.workspace_dir)
            : undefined;
        return json({
            code: 0,
            message: 'success',
            data: fallbackWorkspaceDir ? { ...session, workspace_dir: fallbackWorkspaceDir } : session,
        });
    }
    if (request.method === 'PATCH') {
        const body = await readJsonBody(request);
        const updates = {};
        if (body.title !== undefined)
            updates.title = body.title || '新会话';
        for (const key of [
            'updated_at',
            'last_chatted_at',
            'source',
            'readonly',
            'externalConversationId',
            'externalUserId',
            'externalUserName',
            'connectorAccountId',
            'externalTenantId',
            'workspace_dir',
            'workspace_binding',
            'history_compact_summary',
            'history_compact_turns',
        ]) {
            if (body[key] !== undefined)
                updates[key] = body[key];
        }
        if (typeof updates.title === 'string' && updates.title !== '新会话') {
            try {
                await (0, safetyReview_1.reviewFields)([{ name: 'title', value: updates.title }], 'nickname');
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return errorResponse(message, 400);
            }
        }
        const changed = await client.updateSession(sessionId, updates);
        if (changed)
            (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'session_updated', sessionIds: [sessionId] });
        return json(changed ? 1 : 0);
    }
    return errorResponse('Method not allowed', 405);
}
async function handleSqliteSessionMessages(request, url, sessionId, client) {
    if (request.method === 'GET') {
        const limit = Math.min(200, Math.max(1, parsePositiveInteger(url.searchParams.get('paging.limit'), 20)));
        const offset = parsePositiveInteger(url.searchParams.get('paging.offset'), 0);
        const [page, session] = await Promise.all([
            client.getMessagePage(sessionId, limit, offset),
            client.getSession(sessionId),
        ]);
        return json({
            code: 0,
            message: 'success',
            data: withMobileRelayAttachmentPreviews(page, sessionId, session),
        });
    }
    if (request.method === 'POST') {
        const body = await readJsonBody(request);
        const messages = Array.isArray(body.messages) ? body.messages : [];
        if (!messages.length)
            return errorResponse('messages 不能为空', 400);
        const result = await client.appendMessages(sessionId, messages, body.assignMessageSeq === true);
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'messages_updated', sessionIds: [sessionId] });
        const session = await client.getSession(sessionId);
        return json({
            code: 0,
            message: 'success',
            data: {
                title: session?.title || '新会话',
                updated_at: session?.updated_at || new Date().toISOString(),
                total: result.total,
            },
        });
    }
    if (request.method === 'PATCH') {
        const body = await readJsonBody(request);
        const runId = typeof body.runId === 'string' ? body.runId.trim() : '';
        if (!runId)
            return errorResponse('runId 不能为空', 400);
        const now = new Date().toISOString();
        const result = await client.updateAssistantByRunId(sessionId, runId, {
            type: body.status === 'error' ? 'error' : 'generate',
            content: body.errorMessage || body.content || '',
            ...(body.citationSources !== undefined
                ? { citationSources: (0, citations_1.readCitationSources)(body.citationSources) }
                : {}),
            status: body.status || 'done',
            updatedAt: now,
        });
        if (result.changed) {
            (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'messages_updated', sessionIds: [sessionId] });
        }
        return json({
            code: 0,
            message: 'success',
            data: { updated_at: now, changed: result.changed },
        });
    }
    return errorResponse('Method not allowed', 405);
}
function withMobileRelayAttachmentPreviews(page, sessionId, session) {
    if (!session || (session.source !== 'mobile' && !sessionId.startsWith('remote-mobile-'))) {
        return page;
    }
    const workspaceDir = resolveMobileRelayWorkspaceDir(sessionId, session.workspace_dir);
    if (!workspaceDir)
        return page;
    return {
        ...page,
        messages: page.messages.map(message => {
            const files = Array.isArray(message.attachments)
                ? message.attachments.flatMap(attachment => toMobileRelaySessionFile(attachment, workspaceDir))
                : [];
            if (!files.length)
                return message;
            const existing = Array.isArray(message.default_session_files)
                ? message.default_session_files
                : [];
            const byId = new Map();
            [...existing, ...files].forEach(file => {
                if (file && typeof file === 'object' && typeof file.id === 'string') {
                    byId.set(file.id, file);
                }
            });
            return { ...message, default_session_files: [...byId.values()] };
        }),
    };
}
function resolveMobileRelayWorkspaceDir(sessionId, value) {
    if (typeof value === 'string' && value.trim())
        return path_1.default.resolve(value);
    if (!/^remote-mobile-[a-zA-Z0-9-]+$/.test(sessionId))
        return undefined;
    return path_1.default.join(path_1.default.resolve(getUserDataPath()), 'mnt', sessionId);
}
function toMobileRelaySessionFile(value, workspaceDir) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return [];
    const attachment = value;
    const id = readNonEmptyString(attachment.attachment_id);
    const fileName = readNonEmptyString(attachment.name);
    const relativePath = readNonEmptyString(attachment.relative_path);
    if (!id ||
        !fileName ||
        !relativePath ||
        !relativePath.startsWith('.remote-input/') ||
        relativePath.split('/').includes('..')) {
        return [];
    }
    const absolutePath = path_1.default.resolve(workspaceDir, ...relativePath.split('/'));
    const relativeToWorkspace = path_1.default.relative(workspaceDir, absolutePath);
    if (!relativeToWorkspace ||
        relativeToWorkspace === '..' ||
        relativeToWorkspace.startsWith(`..${path_1.default.sep}`) ||
        path_1.default.isAbsolute(relativeToWorkspace)) {
        return [];
    }
    return [
        {
            id,
            file_name: fileName,
            file_size: typeof attachment.size_bytes === 'number' && attachment.size_bytes >= 0
                ? attachment.size_bytes
                : 0,
            preview_url: `/api/local-file?filePath=${encodeURIComponent(absolutePath)}`,
            created_at: '',
            updated_at: '',
            batch_id: id,
        },
    ];
}
async function handleMobileRelayExport(request, url, client) {
    if (request.method !== 'GET')
        return errorResponse('Method not allowed', 405);
    const requestedLocalConversationId = readNonEmptyString(url.searchParams.get('local_conversation_id'));
    const limit = Math.min(1, Math.max(1, parsePositiveInteger(url.searchParams.get('paging.limit'), 1)));
    const offset = parsePositiveInteger(url.searchParams.get('paging.offset'), 0);
    const allSessions = await client.listSessions({ limit: 10_000, offset: 0 });
    const eligible = allSessions.sessions.filter(session => (0, mobileRelayConversationExport_1.isRelayEligibleSession)(session) &&
        (!requestedLocalConversationId || session.id === requestedLocalConversationId));
    const page = eligible.slice(offset, offset + limit);
    const conversations = await Promise.all(page.map(async (session) => {
        const history = await client.listRelayMessages(String(session.id));
        return (0, mobileRelayConversationExport_1.buildMobileRelayConversationExport)(session, { messages: history.messages });
    }));
    return json({
        code: 0,
        message: 'success',
        data: {
            conversations,
            paging: { total: eligible.length, limit, offset },
        },
    });
}
async function handleMobileRelayHistory(request, client) {
    if (request.method !== 'POST')
        return errorResponse('Method not allowed', 405);
    const body = await readJsonBody(request);
    const operation = readNonEmptyString(body.operation);
    const localConversationId = readNonEmptyString(body.localConversationId);
    const executionId = readNonEmptyString(body.executionId);
    if (!localConversationId || !executionId || (operation !== 'begin' && operation !== 'finalize')) {
        return errorResponse('invalid history request', 400);
    }
    const session = await client.getSession(localConversationId);
    if (!session || !(0, mobileRelayConversationExport_1.isRelayEligibleSession)(session)) {
        return errorResponse('relay conversation not found', 404);
    }
    if (operation === 'begin') {
        const commandId = readNonEmptyString(body.commandId);
        if (!commandId)
            return errorResponse('commandId 不能为空', 400);
        const attachments = readMobileRelayAttachments(body.attachments);
        const history = await client.listRelayMessages(localConversationId);
        if (history.messages.some(message => hasMobileRelayIdentity(message, commandId, executionId))) {
            return json({ code: 0, message: 'success', data: { created: false } });
        }
        await client.appendMessages(localConversationId, [
            {
                role: 'user',
                type: 'text',
                content: typeof body.content === 'string' ? body.content : '',
                turn_id: `${commandId}:user`,
                uuid: `${commandId}:user`,
                messageId: `${commandId}:user`,
                status: 'done',
                externalMessageId: commandId,
                externalIdempotencyKey: `mobile-relay:${commandId}:user`,
                runId: executionId,
                source: 'mobile',
                ...(attachments.length ? { attachments } : {}),
            },
            {
                role: 'assistant',
                type: 'generate',
                content: '',
                turn_id: `${executionId}:assistant`,
                uuid: `${executionId}:assistant`,
                messageId: `${executionId}:assistant`,
                status: 'streaming',
                runId: executionId,
                source: 'mobile',
                message_config: {
                    deep_think: false,
                    enable_web_search: false,
                    skill_template_codes: [],
                },
            },
        ], true);
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({
            kind: 'messages_updated',
            sessionIds: [localConversationId],
        });
        return json({ code: 0, message: 'success', data: { created: true } });
    }
    const status = body.status === 'error'
        ? 'error'
        : body.status === 'done'
            ? 'done'
            : body.status === 'cancelled'
                ? 'cancelled'
                : undefined;
    if (!status)
        return errorResponse('status 无效', 400);
    const requestedWorkspaceDir = readNonEmptyString(body.workspaceDir);
    if (requestedWorkspaceDir && !path_1.default.isAbsolute(requestedWorkspaceDir)) {
        return errorResponse('workspaceDir 无效', 400);
    }
    const workspaceDir = requestedWorkspaceDir
        ? path_1.default.resolve(requestedWorkspaceDir)
        : resolveMobileRelayWorkspaceDir(localConversationId, session.workspace_dir);
    let sessionChanged = false;
    if (workspaceDir && session.workspace_dir !== workspaceDir) {
        sessionChanged = await client.updateSession(localConversationId, {
            workspace_dir: workspaceDir,
            updated_at: new Date().toISOString(),
        });
    }
    const result = await client.updateAssistantByRunId(localConversationId, executionId, {
        type: status === 'error' ? 'error' : 'generate',
        content: status === 'error'
            ? readNonEmptyString(body.errorMessage) || String(body.content || '')
            : String(body.content || ''),
        status,
        updatedAt: new Date().toISOString(),
    });
    const artifacts = readMobileRelayHistoryArtifacts(body.artifacts, session.workspace_hint);
    const changeSet = status === 'done' ? readMobileRelayChangeSet(body.changeSet, localConversationId) : undefined;
    let appendedMessages = false;
    if (status === 'done' && (artifacts.length || changeSet)) {
        const artifactMessages = workspaceDir
            ? artifacts.flatMap((artifact, index) => {
                const idempotencyKey = `mobile-relay:${executionId}:artifact:${artifact.relativePath}`;
                const absolutePath = path_1.default.resolve(workspaceDir, ...artifact.relativePath.split('/'));
                const relativeToWorkspace = path_1.default.relative(workspaceDir, absolutePath);
                if (!relativeToWorkspace ||
                    relativeToWorkspace === '..' ||
                    relativeToWorkspace.startsWith(`..${path_1.default.sep}`) ||
                    path_1.default.isAbsolute(relativeToWorkspace)) {
                    return [];
                }
                const localFileUrl = (0, localFileProtocol_1.createLocalFileUrl)(absolutePath, process.platform);
                return [
                    {
                        role: 'assistant',
                        type: artifact.kind,
                        content: artifact.kind === 'image'
                            ? localFileUrl
                            : {
                                type: 'artifact',
                                kind: 'file',
                                filename: artifact.name,
                                rel_path: artifact.relativePath,
                                abs_path: absolutePath,
                                path: absolutePath,
                                mime: artifact.mimeType,
                                size: artifact.sizeBytes,
                                sha256: artifact.sha256,
                            },
                        turn_id: `${executionId}:assistant`,
                        uuid: `${executionId}:artifact:${index}`,
                        messageId: `${executionId}:artifact:${index}`,
                        status: 'done',
                        source: 'mobile',
                        externalIdempotencyKey: idempotencyKey,
                    },
                ];
            })
            : [];
        const changeSetKey = changeSet
            ? `mobile-relay:${executionId}:change-set:${changeSet.operationId}`
            : undefined;
        const changeSetMessages = changeSet && changeSetKey
            ? [
                {
                    role: 'assistant',
                    type: 'change_set',
                    content: changeSet,
                    turn_id: `${executionId}:assistant`,
                    uuid: `${executionId}:change-set:${changeSet.operationId}`,
                    messageId: `${executionId}:change-set:${changeSet.operationId}`,
                    status: 'done',
                    source: 'mobile',
                    externalIdempotencyKey: changeSetKey,
                },
            ]
            : [];
        const messagesToAppend = [...artifactMessages, ...changeSetMessages];
        if (messagesToAppend.length) {
            const appendResult = await client.appendMessages(localConversationId, messagesToAppend, true, {
                skipExistingExternalIdempotencyKeys: true,
            });
            appendedMessages = (appendResult.added || 0) > 0;
        }
    }
    if (sessionChanged) {
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'session_updated', sessionIds: [localConversationId] });
    }
    if (result.changed || appendedMessages) {
        (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'messages_updated', sessionIds: [localConversationId] });
    }
    return json({ code: 0, message: 'success', data: result });
}
function mobileRelayDeletionPath() {
    return path_1.default.join(getUserDataPath(), 'mobile-relay-deletions.json');
}
async function handleMobileRelayDeletions(request, url, sqliteClient) {
    if (request.method === 'GET') {
        const limit = parsePositiveInteger(url.searchParams.get('limit'), 100);
        return json({
            code: 0,
            message: 'success',
            data: {
                deletions: await (0, localConversationDeletionStore_1.listLocalConversationDeletions)(mobileRelayDeletionPath(), limit, async (id) => Boolean(await sqliteClient.getSession(id))),
            },
        });
    }
    if (request.method === 'POST') {
        const body = await readJsonBody(request);
        const ids = Array.isArray(body.local_conversation_ids)
            ? body.local_conversation_ids.filter((value) => typeof value === 'string' && Boolean(value.trim()))
            : [];
        if (!ids.length)
            return errorResponse('local_conversation_ids 不能为空', 400);
        const removed = await (0, localConversationDeletionStore_1.acknowledgeLocalConversationDeletions)(mobileRelayDeletionPath(), ids);
        return json({ code: 0, message: 'success', data: { removed } });
    }
    return errorResponse('Method not allowed', 405);
}
function readNonEmptyString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function hasMobileRelayIdentity(message, commandId, executionId) {
    const ids = new Set([commandId, executionId, `${commandId}:user`, `${executionId}:assistant`]);
    return (message.externalMessageId === commandId ||
        message.runId === executionId ||
        (typeof message.turn_id === 'string' && ids.has(message.turn_id)) ||
        (typeof message.uuid === 'string' && ids.has(message.uuid)));
}
function readMobileRelayAttachments(value) {
    if (!Array.isArray(value))
        return [];
    return value.slice(0, 5).flatMap(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item))
            return [];
        const source = item;
        const attachmentId = readNonEmptyString(source.attachmentId);
        const name = readNonEmptyString(source.name);
        const relativePath = readNonEmptyString(source.relativePath);
        const mimeType = readNonEmptyString(source.mimeType);
        const sha256 = readNonEmptyString(source.sha256);
        const sizeBytes = source.sizeBytes;
        if (!attachmentId ||
            attachmentId.length > 200 ||
            !name ||
            name.length > 160 ||
            !relativePath ||
            !relativePath.startsWith('.remote-input/') ||
            relativePath.split('/').includes('..') ||
            !mimeType ||
            mimeType.length > 200 ||
            typeof sizeBytes !== 'number' ||
            !Number.isSafeInteger(sizeBytes) ||
            sizeBytes < 0 ||
            !sha256 ||
            !/^[a-f0-9]{64}$/i.test(sha256)) {
            return [];
        }
        return [
            {
                attachment_id: attachmentId,
                name,
                relative_path: relativePath,
                mime_type: mimeType,
                size_bytes: sizeBytes,
                hash: `sha256:${sha256.toLowerCase()}`,
            },
        ];
    });
}
function readMobileRelayHistoryArtifacts(value, workspaceHint) {
    if (!Array.isArray(value))
        return [];
    const explicit = workspaceHint === 'current';
    return value.slice(0, 20).flatMap(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item))
            return [];
        const source = item;
        const kind = source.kind === 'image' ? 'image' : source.kind === 'file' ? 'file' : undefined;
        const relativePath = (0, artifactEligibility_1.normalizeArtifactRelativePath)(readNonEmptyString(source.relativePath) || '');
        const name = readNonEmptyString(source.name);
        const mimeType = readNonEmptyString(source.mimeType)?.toLowerCase();
        const sizeBytes = source.sizeBytes;
        const sha256 = readNonEmptyString(source.sha256)?.toLowerCase();
        const expectedName = relativePath
            ? path_1.default.posix
                .basename(relativePath)
                .normalize('NFKC')
                .split('')
                .filter(char => char.charCodeAt(0) >= 32)
                .join('')
                .slice(0, 255)
            : '';
        if (!kind ||
            !relativePath ||
            !(0, artifactEligibility_1.isEligibleArtifactRelativePath)(relativePath, explicit) ||
            !name ||
            name !== expectedName ||
            !mimeType ||
            (kind === 'image' && !mimeType.startsWith('image/')) ||
            typeof sizeBytes !== 'number' ||
            !Number.isSafeInteger(sizeBytes) ||
            sizeBytes < 0 ||
            !sha256 ||
            !/^[a-f0-9]{64}$/.test(sha256)) {
            return [];
        }
        return [{ kind, relativePath, name, mimeType, sizeBytes, sha256 }];
    });
}
function readMobileRelayChangeSet(value, localConversationId) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return undefined;
    const source = value;
    const operationId = readNonEmptyString(source.operationId);
    const sessionId = readNonEmptyString(source.sessionId);
    const createdAt = readNonEmptyString(source.createdAt);
    const summary = source.summary;
    if (!operationId ||
        operationId.length > 200 ||
        sessionId !== localConversationId ||
        !createdAt ||
        Number.isNaN(Date.parse(createdAt)) ||
        typeof source.checkpointCreated !== 'boolean' ||
        !summary ||
        typeof summary !== 'object' ||
        Array.isArray(summary)) {
        return undefined;
    }
    const summaryRecord = summary;
    const counts = ['added', 'modified', 'deleted'].map(key => summaryRecord[key]);
    if (counts.some(count => typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)) {
        return undefined;
    }
    const filesPreview = Array.isArray(source.filesPreview)
        ? source.filesPreview.slice(0, 100).flatMap(item => {
            if (!item || typeof item !== 'object' || Array.isArray(item))
                return [];
            const file = item;
            const relativePath = readNonEmptyString(file.relativePath)?.replace(/\\/g, '/');
            const changeType = file.changeType === 'added' ||
                file.changeType === 'modified' ||
                file.changeType === 'deleted'
                ? file.changeType
                : undefined;
            const diffMode = file.diffMode === 'text' ||
                file.diffMode === 'binary' ||
                file.diffMode === 'unsupported' ||
                file.diffMode === 'too_large'
                ? file.diffMode
                : undefined;
            if (!relativePath ||
                path_1.default.posix.isAbsolute(relativePath) ||
                relativePath
                    .split('/')
                    .some(segment => !segment || segment === '.' || segment === '..') ||
                !changeType ||
                !diffMode) {
                return [];
            }
            return [{ relativePath, changeType, diffMode }];
        })
        : [];
    const artifactRevisions = Array.isArray(source.artifactRevisions)
        ? source.artifactRevisions.slice(0, 100).flatMap(item => {
            if (!item || typeof item !== 'object' || Array.isArray(item))
                return [];
            const revision = item;
            const artifactId = readNonEmptyString(revision.artifactId);
            const artifactRevisionId = readNonEmptyString(revision.artifactRevisionId);
            const relativePath = readNonEmptyString(revision.relativePath)?.replace(/\\/g, '/');
            if (!artifactId ||
                !artifactRevisionId ||
                (relativePath &&
                    (path_1.default.posix.isAbsolute(relativePath) ||
                        relativePath
                            .split('/')
                            .some(segment => !segment || segment === '.' || segment === '..')))) {
                return [];
            }
            const sha256 = readNonEmptyString(revision.sha256)?.toLowerCase();
            return [
                {
                    artifactId,
                    artifactRevisionId,
                    ...(readNonEmptyString(revision.taskId)
                        ? { taskId: readNonEmptyString(revision.taskId) }
                        : {}),
                    ...(relativePath ? { relativePath } : {}),
                    ...(sha256 && /^[a-f0-9]{64}$/.test(sha256) ? { sha256 } : {}),
                },
            ];
        })
        : [];
    return {
        operationId,
        sessionId,
        ...(readNonEmptyString(source.taskId) ? { taskId: readNonEmptyString(source.taskId) } : {}),
        ...(artifactRevisions.length ? { artifactRevisions } : {}),
        summary: {
            added: counts[0],
            modified: counts[1],
            deleted: counts[2],
        },
        filesPreview,
        checkpointCreated: source.checkpointCreated,
        createdAt,
    };
}
function createEmptyProfile(now = new Date()) {
    return (0, localProfileData_1.createEmptyLocalProfile)(now);
}
async function getStoredProfile(db) {
    const now = new Date();
    let storedProfile = await db.profile.findOne({ id: LOCAL_PROFILE_ID });
    if (!storedProfile) {
        storedProfile = await db.profile.insert(createEmptyProfile(now));
    }
    return storedProfile;
}
async function buildProfile(db, client) {
    const now = new Date();
    const storedProfile = await getStoredProfile(db);
    const [profileSource, fileCount, memoryCount] = await Promise.all([
        client.getProfileSourceData(),
        db.files.count({}),
        db.memories.count({}),
    ]);
    return (0, localProfileData_1.buildLocalProfileView)({
        storedProfile: storedProfile,
        sessions: profileSource.sessions,
        messageDocuments: profileSource.messageDocuments,
        fileCount,
        memoryCount,
        now,
    });
}
async function handleLocalProfile(request, url, client) {
    const profileDb = { profile: getProfileDb() };
    if (request.method === 'GET') {
        if (url.searchParams.get('summary') === 'true') {
            return json({ code: 0, message: 'success', data: await getStoredProfile(profileDb) });
        }
        return json({
            code: 0,
            message: 'success',
            data: await buildProfile({
                ...profileDb,
                files: getFilesDb(),
                memories: getMemoriesDb(),
            }, client),
        });
    }
    if (request.method === 'PATCH') {
        const body = await readJsonBody(request);
        const patch = {};
        for (const key of ['displayName', 'username', 'avatarColor']) {
            if (typeof body[key] === 'string')
                patch[key] = body[key];
        }
        try {
            await (0, safetyReview_1.reviewFields)([
                { name: 'displayName', value: patch.displayName },
                { name: 'username', value: patch.username },
            ], 'nickname');
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return errorResponse(message, 400);
        }
        const existing = await profileDb.profile.findOne({ id: LOCAL_PROFILE_ID });
        if (!existing)
            await profileDb.profile.insert(createEmptyProfile());
        await profileDb.profile.update({ id: LOCAL_PROFILE_ID }, { $set: { ...patch, updated_at: new Date() } }, { upsert: true });
        return json({
            code: 0,
            message: 'success',
            data: await buildProfile({
                ...profileDb,
                files: getFilesDb(),
                memories: getMemoriesDb(),
            }, client),
        });
    }
    return errorResponse('Method not allowed', 405);
}
function toLocalFilePreviewUrl(filePath) {
    return `/api/local-file?filePath=${encodeURIComponent(filePath)}`;
}
async function pathExists(filePath) {
    try {
        await fs_1.default.promises.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
async function resolveAvailablePath(directory, fileName) {
    const extension = path_1.default.extname(fileName);
    const baseName = path_1.default.basename(fileName, extension);
    let candidate = path_1.default.join(directory, fileName);
    let counter = 1;
    while (await pathExists(candidate)) {
        candidate = path_1.default.join(directory, `${baseName} (${counter})${extension}`);
        counter += 1;
    }
    return candidate;
}
async function uploadTemporaryFile(request, batchId, db, uploadDirectory = path_1.default.join(getUserDataPath(), 'mnt')) {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string')
        return errorResponse('没有找到文件', 400);
    await fs_1.default.promises.mkdir(uploadDirectory, { recursive: true });
    const fileName = path_1.default.basename(file.name);
    const originalPath = path_1.default.join(uploadDirectory, fileName);
    const existingRecords = await db.files.find({ file_path: originalPath });
    const temporaryRecords = existingRecords.filter(record => record.batch_id || !record.session_id);
    if (temporaryRecords.length) {
        await fs_1.default.promises.unlink(originalPath).catch(() => undefined);
        await db.files.remove({ id: { $in: temporaryRecords.map(record => record.id) } }, { multi: true });
    }
    const filePath = existingRecords.length > temporaryRecords.length
        ? await resolveAvailablePath(uploadDirectory, fileName)
        : originalPath;
    await fs_1.default.promises.writeFile(filePath, Buffer.from(await file.arrayBuffer()));
    const now = new Date().toISOString();
    const record = {
        id: (0, crypto_1.randomUUID)(),
        file_name: fileName,
        name: fileName,
        description: '',
        status: 'UPLOADED',
        created_at: now,
        updated_at: now,
        batch_id: batchId,
        file_path: filePath,
        session_id: '',
        file_size: file.size,
        preview_url: toLocalFilePreviewUrl(filePath),
    };
    await db.files.insert(record);
    return json({ code: 0, data: { file_list: [record] }, message: 'success' });
}
async function handleDefaultSessionFiles(request, batchId, db) {
    if (request.method === 'POST')
        return uploadTemporaryFile(request, batchId, db);
    return errorResponse('Method not allowed', 405);
}
async function deleteTemporaryFile(fileId, db) {
    const file = await db.files.findOne({ id: fileId });
    if (!file)
        return { removed: false, file: null };
    if (!file.batch_id && file.session_id)
        return { removed: false, file };
    if (file.file_path)
        await fs_1.default.promises.unlink(file.file_path).catch(() => undefined);
    await db.files.remove({ id: fileId }, {});
    return { removed: true, file };
}
async function handleDefaultSessionFile(request, fileId, db) {
    if (request.method !== 'DELETE')
        return errorResponse('Method not allowed', 405);
    const result = await deleteTemporaryFile(fileId, db);
    return result.removed
        ? json({ code: 0, message: 'success', data: result })
        : errorResponse('当前文件不是临时文件，无法删除', 400);
}
async function handleRecentDefaultFiles(request, db) {
    if (request.method !== 'GET')
        return errorResponse('Method not allowed', 405);
    const latest = await db.files.findOne({}).sort({ created_at: -1 });
    const files = latest?.batch_id ? await db.files.find({ batch_id: latest.batch_id }) : [];
    return json({
        code: 0,
        message: 'success',
        data: {
            file_list: files.map(file => ({
                ...file,
                preview_url: toLocalFilePreviewUrl(file.file_path),
            })),
        },
    });
}
async function materializeFiles(request, sessionId, db) {
    if (request.method !== 'POST')
        return errorResponse('Method not allowed', 405);
    const body = await readJsonBody(request);
    const fileIds = Array.isArray(body.file_ids) ? body.file_ids.map(String) : [];
    if (!fileIds.length) {
        return json({ code: 0, message: 'success', data: { file_list: [] } });
    }
    const files = await db.files.find({ id: { $in: fileIds } });
    const requestedWorkspace = typeof body.workspace_dir === 'string' && path_1.default.isAbsolute(body.workspace_dir.trim())
        ? path_1.default.resolve(body.workspace_dir.trim())
        : '';
    const workspaceDirectory = requestedWorkspace || path_1.default.join(getUserDataPath(), 'mnt', sessionId);
    await fs_1.default.promises.mkdir(workspaceDirectory, { recursive: true });
    const materialized = [];
    for (const file of files) {
        let targetPath = path_1.default.join(workspaceDirectory, path_1.default.basename(file.file_name));
        const sourcePath = path_1.default.resolve(file.file_path);
        if (sourcePath !== path_1.default.resolve(targetPath) && (await pathExists(sourcePath))) {
            if (await pathExists(targetPath)) {
                targetPath = await resolveAvailablePath(workspaceDirectory, path_1.default.basename(file.file_name));
            }
            try {
                await fs_1.default.promises.rename(sourcePath, targetPath);
            }
            catch (error) {
                if (error.code !== 'EXDEV')
                    throw error;
                await fs_1.default.promises.copyFile(sourcePath, targetPath);
                await fs_1.default.promises.unlink(sourcePath).catch(() => undefined);
            }
        }
        else if (!(await pathExists(targetPath))) {
            continue;
        }
        const updatedAt = new Date().toISOString();
        await db.files.update({ id: file.id }, {
            $set: {
                batch_id: '',
                session_id: sessionId,
                file_path: targetPath,
                updated_at: updatedAt,
            },
        });
        materialized.push({
            ...file,
            batch_id: '',
            session_id: sessionId,
            file_path: targetPath,
            updated_at: updatedAt,
        });
    }
    return json({ code: 0, message: 'success', data: { file_list: materialized } });
}
/** Native Lab host adapter; file bytes and DB semantics stay in the existing upload path. */
async function uploadDesktopTemporaryFile(request, batchId) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(batchId))
        throw new Error('Invalid desktop attachment batch');
    return uploadTemporaryFile(request, batchId, { files: getFilesDb() }, path_1.default.join(getUserDataPath(), 'mnt', 'drafts', batchId));
}
async function materializeDesktopSessionFiles(sessionId, fileIds, workspaceDir) {
    return materializeFiles(new Request('http://desktop.invalid/materialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_ids: fileIds, workspace_dir: workspaceDir }),
    }), sessionId, { files: getFilesDb() });
}
async function removeDesktopTemporaryFile(fileId) {
    return deleteTemporaryFile(fileId, { files: getFilesDb() });
}
/** Native-only ownership: a renderer cache must never grant access to a file ID or path. */
async function registerDesktopAttachmentDraft(sessionId, fileId) {
    const changed = await getFilesDb().update({ id: fileId, session_id: '', desktop_client_session_id: { $exists: false } }, { $set: { desktop_client_session_id: sessionId, desktop_client_pending: true } }, {});
    if (changed !== 1)
        throw new Error('附件草稿归属保存失败');
}
async function getDesktopAttachmentRecords(sessionId, fileIds) {
    return getFilesDb().find({
        desktop_client_session_id: sessionId,
        ...(fileIds ? { id: { $in: fileIds } } : { desktop_client_pending: true }),
    });
}
/** Native-only: preserve verified historical file ownership before replacing its source message. */
async function registerDesktopSessionAttachment(sessionId, file) {
    const db = getFilesDb();
    const matches = (record) => record?.desktop_client_session_id === sessionId &&
        record.session_id === sessionId &&
        !record.batch_id &&
        record.file_path === file.file_path;
    const existing = await db.findOne({ id: file.id });
    if (existing) {
        if (!matches(existing))
            throw new Error('当前会话无权使用这些附件');
        return;
    }
    const now = new Date().toISOString();
    try {
        await db.insert({
            ...file,
            _id: `desktop-history:${file.id}`,
            session_id: sessionId,
            desktop_client_session_id: sessionId,
            desktop_client_pending: false,
            batch_id: '',
            created_at: now,
            updated_at: now,
        });
    }
    catch (error) {
        // A concurrent preparation of the same historical file is idempotent.
        if (!matches(await db.findOne({ id: file.id })))
            throw error;
    }
}
async function setDesktopAttachmentDraftPending(sessionId, fileIds, pending) {
    await getFilesDb().update({ desktop_client_session_id: sessionId, id: { $in: fileIds } }, { $set: { desktop_client_pending: pending } }, { multi: true });
}
async function handleFileInfo(request, url, sessionId, db) {
    if (request.method !== 'GET')
        return errorResponse('Method not allowed', 405);
    const filePath = url.searchParams.get('file_path');
    if (!filePath)
        return errorResponse('file_path is required', 400);
    const fileName = path_1.default.basename(filePath);
    const file = await db.files.findOne({ session_id: sessionId, file_name: fileName });
    return json({
        code: 0,
        message: 'success',
        data: file ? { ...file, preview_url: toLocalFilePreviewUrl(file.file_path) } : null,
    });
}
async function handleSessionFiles(request, url, sessionId, db) {
    if (request.method === 'GET') {
        const requestedPath = url.searchParams.get('file_path');
        if (requestedPath) {
            const resolvedPath = path_1.default.resolve(requestedPath.replace(/^sandbox:/, ''));
            try {
                const body = await fs_1.default.promises.readFile(resolvedPath);
                return new Response(Uint8Array.from(body).buffer, {
                    headers: {
                        'Content-Type': mime_types_1.default.lookup(resolvedPath) || 'application/octet-stream',
                        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path_1.default.basename(resolvedPath))}`,
                    },
                });
            }
            catch {
                return errorResponse('文件不存在', 404);
            }
        }
        return json({ files: await db.files.find({ session_id: sessionId }) });
    }
    if (request.method === 'POST') {
        const formData = await request.formData();
        const file = formData.get('file');
        if (!file || typeof file === 'string')
            return errorResponse('没有找到文件', 400);
        const workspaceDirectory = path_1.default.join(getUserDataPath(), 'mnt', sessionId);
        await fs_1.default.promises.mkdir(workspaceDirectory, { recursive: true });
        const fileName = path_1.default.basename(file.name);
        const filePath = await resolveAvailablePath(workspaceDirectory, fileName);
        await fs_1.default.promises.writeFile(filePath, Buffer.from(await file.arrayBuffer()));
        const now = new Date().toISOString();
        const record = {
            id: (0, crypto_1.randomUUID)(),
            file_name: fileName,
            name: fileName,
            description: '',
            status: 'UPLOADED',
            created_at: now,
            updated_at: now,
            session_id: sessionId,
            batch_id: sessionId,
            file_path: filePath,
            file_size: file.size,
        };
        await db.files.insert(record);
        return json(record);
    }
    return errorResponse('Method not allowed', 405);
}
async function handleLocalFile(request, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return errorResponse('Method not allowed', 405);
    }
    const requestedPath = url.searchParams.get('filePath');
    if (!requestedPath || !path_1.default.isAbsolute(requestedPath)) {
        return errorResponse('filePath is required', 400);
    }
    try {
        const stats = await fs_1.default.promises.stat(requestedPath);
        if (!stats.isFile())
            return errorResponse('文件不存在', 404);
        const body = request.method === 'HEAD'
            ? null
            : Uint8Array.from(await fs_1.default.promises.readFile(requestedPath)).buffer;
        return new Response(body, {
            headers: {
                'Cache-Control': 'no-store',
                'Content-Length': String(stats.size),
                'Content-Type': mime_types_1.default.lookup(requestedPath) || 'application/octet-stream',
            },
        });
    }
    catch {
        return errorResponse('文件不存在', 404);
    }
}
function isExternalSessionId(value) {
    return /^remote-(weixin|wecom|lark|dingtalk|local_http)-[a-f0-9]+$/i.test(value);
}
function isMobileRelaySessionId(value) {
    return /^remote-mobile-[a-z0-9-]+$/i.test(value);
}
async function handleExternalSessions(request, url, client) {
    if (request.method !== 'GET')
        return errorResponse('Method not allowed', 405);
    const idsOnly = url.searchParams.get('ids_only') === 'true';
    const limit = Math.max(1, parsePositiveInteger(url.searchParams.get('paging.limit'), idsOnly ? 5000 : 100));
    const offset = parsePositiveInteger(url.searchParams.get('paging.offset'), 0);
    const sessionId = url.searchParams.get('session_id')?.trim() || '';
    if (sessionId) {
        if (!isExternalSessionId(sessionId))
            return errorResponse('无效的外部 session id', 400);
    }
    const source = url.searchParams.get('source')?.trim();
    const accountId = url.searchParams.get('account_id')?.trim();
    const externalConversationId = url.searchParams.get('external_conversation_id')?.trim();
    const title = url.searchParams.get('query_title')?.trim();
    const page = await client.listExternalSessions({
        limit,
        offset,
        sessionId: sessionId || undefined,
        source: source || undefined,
        accountId: accountId || undefined,
        externalConversationId: externalConversationId || undefined,
        title: title || undefined,
    });
    return json({
        code: 0,
        message: 'success',
        data: idsOnly
            ? {
                sessionIds: page.sessions.map(session => String(session.id || '')).filter(Boolean),
                paging: page.paging,
            }
            : page,
    });
}
function serializeExternalMessage(message) {
    return {
        messageSeq: Number(message.messageSeq) || 0,
        messageId: String(message.messageId || message.externalMessageId || message.turn_id || ''),
        externalMessageId: message.externalMessageId,
        runId: message.runId,
        role: message.role,
        type: message.type || 'text',
        status: message.status || 'done',
        content: message.content || '',
        ...(message.citationSources !== undefined
            ? { citationSources: (0, citations_1.readCitationSources)(message.citationSources) }
            : {}),
        source: message.source,
        createdAt: message.createdAt,
        updatedAt: message.updatedAt,
    };
}
function buildExternalHistoryContext(messages, excludeRunId) {
    return messages
        .filter(message => message.role === 'user' || message.role === 'assistant')
        .filter(message => !excludeRunId || message.runId !== excludeRunId)
        .filter(message => message.status !== 'streaming')
        .filter(message => message.content != null && String(message.content).trim())
        .slice(-6)
        .map(message => {
        const role = message.role === 'user' ? '用户' : '助手';
        const content = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
        return `${role}:\n${message.type || 'text'}: ${content}`;
    })
        .join('\n\n');
}
function processExternalMessages(messages) {
    return messages
        .filter(message => message?.role !== 'tool' && !(message?.role === 'assistant' && message?.tool_calls))
        .map(message => ({
        ...message,
        messageSeq: Number(message.messageSeq) || 0,
        messageId: message.messageId || message.externalMessageId || message.turn_id || '',
        status: message.status || 'done',
        contents: Array.isArray(message.contents)
            ? message.contents
            : message.content != null
                ? [
                    {
                        content: message.content,
                        type: message.type || 'text',
                        turn_id: message.turn_id,
                        uuid: message.uuid,
                        file_status: message.file_status,
                    },
                ]
                : undefined,
    }));
}
async function handleExternalMessages(request, url, client) {
    if (request.method !== 'GET')
        return errorResponse('Method not allowed', 405);
    const idempotencyKey = url.searchParams.get('external_idempotency_key')?.trim();
    if (idempotencyKey) {
        return json({
            code: 0,
            message: 'success',
            data: { exists: await client.hasExternalIdempotencyKey(idempotencyKey) },
        });
    }
    const source = url.searchParams.get('source')?.trim();
    const accountId = url.searchParams.get('account_id')?.trim();
    const externalConversationId = url.searchParams.get('external_conversation_id')?.trim();
    const lastSyncedMessageSeq = parsePositiveInteger(url.searchParams.get('last_synced_message_seq'), 0);
    if (source && externalConversationId) {
        const sessionPage = await client.listExternalSessions({
            limit: 1,
            offset: 0,
            source,
            externalConversationId,
            accountId: accountId || undefined,
        });
        const session = sessionPage.sessions[0];
        if (!session?.id) {
            return json({
                code: 0,
                message: 'success',
                data: { sessionId: '', messages: [], latestMessageSeq: lastSyncedMessageSeq },
            });
        }
        const page = await client.listExternalMessages({
            sessionId: String(session.id),
            afterMessageSeq: lastSyncedMessageSeq,
        });
        const messages = processExternalMessages(page.messages)
            .sort((left, right) => left.messageSeq - right.messageSeq)
            .map(serializeExternalMessage);
        return json({
            code: 0,
            message: 'success',
            data: {
                sessionId: session.id,
                messages,
                latestMessageSeq: messages.reduce((max, message) => Math.max(max, message.messageSeq), lastSyncedMessageSeq),
            },
        });
    }
    const sessionId = url.searchParams.get('session_id')?.trim() || '';
    if (!sessionId || !isExternalSessionId(sessionId)) {
        return errorResponse('无效的外部 session id', 400);
    }
    if (url.searchParams.get('history_context') === 'true') {
        const historyMessages = await client.getExternalHistoryMessages(sessionId, url.searchParams.get('exclude_run_id') || undefined);
        return json({
            code: 0,
            message: 'success',
            data: {
                context: buildExternalHistoryContext(historyMessages),
            },
        });
    }
    const limit = Math.max(1, parsePositiveInteger(url.searchParams.get('paging.limit'), 100));
    const offset = parsePositiveInteger(url.searchParams.get('paging.offset'), 0);
    const page = await client.listExternalMessages({ sessionId, limit, offset });
    return json({
        code: 0,
        message: 'success',
        data: {
            messages: processExternalMessages(page.messages),
            paging: { total: page.total, limit, offset },
        },
    });
}
async function handleExternalSessionUpsert(request, client) {
    return handleReservedSessionUpsert(request, client, isExternalSessionId);
}
async function handleMobileRelaySessionUpsert(request, client) {
    return handleReservedSessionUpsert(request, client, isMobileRelaySessionId);
}
async function handleReservedSessionUpsert(request, client, isValidSessionId) {
    if (request.method !== 'POST')
        return errorResponse('Method not allowed', 405);
    const body = await readJsonBody(request);
    const id = String(body.id || '');
    if (!isValidSessionId(id))
        return errorResponse('无效的保留 session id', 400);
    const existing = await client.getSession(id);
    if (existing) {
        return json({ code: 0, message: 'already_exists', data: existing });
    }
    const record = {
        ...body,
        created_at: dateOrUndefined(body.created_at) || body.created_at,
        updated_at: dateOrUndefined(body.updated_at) || body.updated_at,
        last_chatted_at: dateOrUndefined(body.last_chatted_at) || body.last_chatted_at,
    };
    const created = await client.createSession(record);
    (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'session_created', sessionIds: [id] });
    return json({
        code: 0,
        message: 'success',
        data: created,
    });
}
function isDesktopLocalApiRequest(requestUrl) {
    try {
        const url = new URL(requestUrl);
        return (url.protocol === 'app:' &&
            url.hostname === 'raccoon' &&
            (url.pathname === '/api/local-file' || url.pathname.startsWith(`${LOCAL_API_PREFIX}/`)));
    }
    catch {
        return false;
    }
}
async function handleDesktopLocalApiRequest(request) {
    if (!isDesktopLocalApiRequest(request.url))
        return null;
    const url = new URL(request.url);
    if (url.pathname === '/api/local-file')
        return handleLocalFile(request, url);
    const relativePath = url.pathname.slice(LOCAL_API_PREFIX.length);
    if (relativePath === '/local_chat_migration/status') {
        if (request.method !== 'GET' && request.method !== 'POST') {
            return errorResponse('Method not allowed', 405);
        }
        const userDataPath = getUserDataPath();
        if (request.method === 'POST') {
            electron_log_1.default.info('[local-chat-migration] retry:started', {
                previousStatus: localChatMigrationStatuses.get(userDataPath)?.state || 'missing',
                previousFailureStage: localChatMigrationStatuses.get(userDataPath)?.failureStage || 'unknown',
            });
            const existingClient = localChatStorageClients.get(userDataPath);
            if (existingClient) {
                await existingClient.then(client => client.close()).catch(() => undefined);
                localChatStorageClients.delete(userDataPath);
            }
            localChatMigrationStatuses.delete(userDataPath);
        }
        if (!localChatStorageClients.has(userDataPath)) {
            void getLocalChatStorageClient(request.method === 'POST' ? 'user-retry' : 'startup-status').catch(() => undefined);
        }
        return json({
            code: 0,
            message: 'success',
            data: localChatMigrationStatuses.get(userDataPath) ||
                {
                    state: 'idle',
                    percent: 0,
                    processedBytes: 0,
                    totalBytes: 0,
                    sourceBytes: 0,
                    migrationRequired: false,
                },
        });
    }
    try {
        const sqliteClient = await getLocalChatStorageClient('data-api');
        if (relativePath === '/local_chat_storage/health') {
            if (request.method !== 'GET')
                return errorResponse('Method not allowed', 405);
            return json({
                code: 0,
                message: 'success',
                data: await sqliteClient.checkHealth(),
            });
        }
        if (relativePath === '/local_profile')
            return handleLocalProfile(request, url, sqliteClient);
        if (relativePath === '/sessions') {
            return handleSqliteSessionsRoot(request, url, sqliteClient);
        }
        if (relativePath === '/sessions/batch_delete') {
            if (request.method !== 'DELETE')
                return errorResponse('Method not allowed', 405);
            const body = await readJsonBody(request);
            const sessionIds = Array.isArray(body.session_ids) ? body.session_ids.map(String) : [];
            const sessions = await Promise.all(sessionIds.map(sessionId => sqliteClient.getSession(sessionId)));
            await sqliteClient.deleteSessions(sessionIds);
            await (0, localConversationDeletionStore_1.recordLocalConversationDeletions)(mobileRelayDeletionPath(), sessions
                .filter((session) => Boolean(session))
                .filter(mobileRelayConversationExport_1.isRelayEligibleSession)
                .map(session => String(session.id)));
            if (sessionIds.length) {
                (0, localChatMutationEvents_1.notifyLocalChatMutation)({ kind: 'sessions_deleted', sessionIds });
            }
            return json({ code: 0, message: 'success' });
        }
        if (relativePath === '/sessions/files') {
            return handleRecentDefaultFiles(request, { files: getFilesDb() });
        }
        if (relativePath === '/sessions/external') {
            return handleExternalSessions(request, url, sqliteClient);
        }
        if (relativePath === '/sessions/external/messages') {
            return handleExternalMessages(request, url, sqliteClient);
        }
        if (relativePath === '/sessions/upsert') {
            return handleExternalSessionUpsert(request, sqliteClient);
        }
        if (relativePath === '/sessions/mobile-relay/export') {
            return handleMobileRelayExport(request, url, sqliteClient);
        }
        if (relativePath === '/sessions/mobile-relay/upsert') {
            return handleMobileRelaySessionUpsert(request, sqliteClient);
        }
        if (relativePath === '/sessions/mobile-relay/history') {
            return handleMobileRelayHistory(request, sqliteClient);
        }
        if (relativePath === '/sessions/mobile-relay/deletions') {
            return handleMobileRelayDeletions(request, url, sqliteClient);
        }
        const defaultFilesMatch = relativePath.match(/^\/sessions\/default_session\/([^/]+)\/files$/);
        if (defaultFilesMatch) {
            return handleDefaultSessionFiles(request, decodeURIComponent(defaultFilesMatch[1]), {
                files: getFilesDb(),
            });
        }
        const defaultFileMatch = relativePath.match(/^\/sessions\/default_session\/([^/]+)$/);
        if (defaultFileMatch) {
            return handleDefaultSessionFile(request, decodeURIComponent(defaultFileMatch[1]), {
                files: getFilesDb(),
            });
        }
        const messagesMatch = relativePath.match(/^\/sessions\/([^/]+)\/messages$/);
        if (messagesMatch) {
            return handleSqliteSessionMessages(request, url, decodeURIComponent(messagesMatch[1]), sqliteClient);
        }
        const materializeMatch = relativePath.match(/^\/sessions\/([^/]+)\/materialize-files$/);
        if (materializeMatch) {
            return materializeFiles(request, decodeURIComponent(materializeMatch[1]), {
                files: getFilesDb(),
            });
        }
        const fileInfoMatch = relativePath.match(/^\/sessions\/([^/]+)\/file_info$/);
        if (fileInfoMatch) {
            return handleFileInfo(request, url, decodeURIComponent(fileInfoMatch[1]), {
                files: getFilesDb(),
            });
        }
        const sessionFilesMatch = relativePath.match(/^\/sessions\/([^/]+)\/files$/);
        if (sessionFilesMatch) {
            return handleSessionFiles(request, url, decodeURIComponent(sessionFilesMatch[1]), {
                files: getFilesDb(),
            });
        }
        const sessionMatch = relativePath.match(/^\/sessions\/([^/]+)$/);
        if (sessionMatch) {
            return handleSqliteSession(request, decodeURIComponent(sessionMatch[1]), sqliteClient);
        }
        return null;
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResponse(message, message === 'invalid JSON body' ? 400 : 500);
    }
}
async function requestDesktopLocalApi(pathname, init = {}) {
    const response = await handleDesktopLocalApiRequest(new Request(`app://raccoon${pathname}`, init));
    if (!response) {
        throw new Error(`Unsupported desktop local API route: ${pathname}`);
    }
    return response;
}
async function resetDesktopLocalApiForTests() {
    const clientPromises = [...localChatStorageClients.values()];
    localChatStorageClients.clear();
    localChatMigrationStatuses.clear();
    localChatStorageAttempts.clear();
    databasesByUserDataPath.clear();
    await Promise.all(clientPromises.map(clientPromise => clientPromise.then(client => client.close()).catch(() => undefined)));
}
//# sourceMappingURL=localApi.js.map