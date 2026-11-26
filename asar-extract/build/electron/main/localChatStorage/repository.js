"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalChatRepository = void 0;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const node_sqlite_1 = require("node:sqlite");
const path_1 = __importDefault(require("path"));
const schema_1 = require("./schema");
const serialization_1 = require("./serialization");
const sessionTitleSearch_1 = require("../../../src/lib/sessionTitleSearch");
const LOCAL_CHAT_SQLITE_BUSY_TIMEOUT_MS = 5_000;
function escapeSqliteLikeTerm(term) {
    return term.replace(/[\\%_]/g, character => `\\${character}`);
}
function appendTitleSearchConditions(conditions, values, title) {
    for (const term of (0, sessionTitleSearch_1.splitSessionTitleSearchTerms)(title)) {
        conditions.push("title LIKE ? ESCAPE '\\'");
        values.push(`%${escapeSqliteLikeTerm(term)}%`);
    }
}
function readPragmaValue(database, pragma) {
    const row = database.prepare(`PRAGMA ${pragma}`).get();
    return row ? Object.values(row)[0] : undefined;
}
class LocalChatRepository {
    database;
    databasePath;
    closed = false;
    lastHealth = null;
    constructor(databasePath, database) {
        this.database = database;
        this.databasePath = databasePath;
    }
    static open(databasePath, onPhase) {
        const resolvedPath = path_1.default.resolve(databasePath);
        let phaseStartedAt = Date.now();
        onPhase?.('database-open', 'start', 0);
        fs_1.default.mkdirSync(path_1.default.dirname(resolvedPath), { recursive: true });
        const database = new node_sqlite_1.DatabaseSync(resolvedPath, {
            enableForeignKeyConstraints: true,
            timeout: LOCAL_CHAT_SQLITE_BUSY_TIMEOUT_MS,
        });
        onPhase?.('database-open', 'completed', Date.now() - phaseStartedAt);
        try {
            phaseStartedAt = Date.now();
            onPhase?.('configure-pragmas', 'start', 0);
            database.exec('PRAGMA journal_mode = WAL');
            database.exec('PRAGMA foreign_keys = ON');
            database.exec('PRAGMA synchronous = NORMAL');
            database.exec(`PRAGMA busy_timeout = ${LOCAL_CHAT_SQLITE_BUSY_TIMEOUT_MS}`);
            database.exec('PRAGMA wal_autocheckpoint = 1000');
            onPhase?.('configure-pragmas', 'completed', Date.now() - phaseStartedAt);
            phaseStartedAt = Date.now();
            onPhase?.('initialize-schema', 'start', 0);
            (0, schema_1.initializeLocalChatSchema)(database);
            onPhase?.('initialize-schema', 'completed', Date.now() - phaseStartedAt);
            const repository = new LocalChatRepository(resolvedPath, database);
            phaseStartedAt = Date.now();
            onPhase?.('health-check', 'start', 0);
            repository.assertHealthy();
            onPhase?.('health-check', 'completed', Date.now() - phaseStartedAt);
            return repository;
        }
        catch (error) {
            database.close();
            throw error;
        }
    }
    getStatus() {
        this.assertOpen();
        return {
            databasePath: this.databasePath,
            schemaVersion: (0, schema_1.readLocalChatSchemaVersion)(this.database),
            journalMode: String(readPragmaValue(this.database, 'journal_mode') || ''),
            foreignKeysEnabled: Number(readPragmaValue(this.database, 'foreign_keys')) === 1,
            activeStorageGeneration: String(this.database
                .prepare("SELECT value FROM schema_meta WHERE key = 'active_storage_generation'")
                .get()?.value || 'pending'),
            health: this.lastHealth || this.checkHealth(),
        };
    }
    checkHealth() {
        this.assertOpen();
        const quickCheck = this.database
            .prepare('PRAGMA quick_check(1)')
            .all()
            .flatMap(row => Object.values(row).map(String));
        const foreignKeyViolations = Number(this.database.prepare('SELECT COUNT(*) AS count FROM pragma_foreign_key_check').get()
            ?.count || 0);
        const orphanedMessages = Number(this.database
            .prepare(`SELECT COUNT(*) AS count
           FROM messages
           LEFT JOIN sessions ON sessions.id = messages.session_id
           WHERE sessions.id IS NULL`)
            .get()?.count || 0);
        const invalidSessionPayloads = Number(this.database
            .prepare('SELECT COUNT(*) AS count FROM sessions WHERE json_valid(payload_json) = 0')
            .get()?.count || 0);
        const invalidMessagePayloads = Number(this.database
            .prepare('SELECT COUNT(*) AS count FROM messages WHERE json_valid(payload_json) = 0')
            .get()?.count || 0);
        const health = {
            healthy: quickCheck.length === 1 &&
                quickCheck[0] === 'ok' &&
                foreignKeyViolations === 0 &&
                orphanedMessages === 0 &&
                invalidSessionPayloads === 0 &&
                invalidMessagePayloads === 0,
            quickCheck,
            foreignKeyViolations,
            orphanedMessages,
            invalidSessionPayloads,
            invalidMessagePayloads,
            checkedAt: Date.now(),
        };
        this.lastHealth = health;
        return health;
    }
    assertHealthy() {
        const health = this.checkHealth();
        if (!health.healthy) {
            throw new Error(`LOCAL_CHAT_DATABASE_UNHEALTHY:${JSON.stringify({
                quickCheck: health.quickCheck,
                foreignKeyViolations: health.foreignKeyViolations,
                orphanedMessages: health.orphanedMessages,
                invalidSessionPayloads: health.invalidSessionPayloads,
                invalidMessagePayloads: health.invalidMessagePayloads,
            })}`);
        }
        return health;
    }
    listSessions(params) {
        this.assertOpen();
        const conditions = ['available = 1'];
        const values = [];
        appendTitleSearchConditions(conditions, values, params.title);
        if (params.docUid) {
            conditions.push('doc_uid = ?');
            values.push(params.docUid);
        }
        if (params.chatTypes?.length) {
            conditions.push(`chat_type IN (${params.chatTypes.map(() => '?').join(', ')})`);
            values.push(...params.chatTypes);
        }
        const where = conditions.join(' AND ');
        const total = Number(this.database.prepare(`SELECT COUNT(*) AS count FROM sessions WHERE ${where}`).get(...values)
            ?.count || 0);
        const rows = this.database
            .prepare(`SELECT payload_json FROM sessions
         WHERE ${where}
         ORDER BY last_chatted_at_ms DESC, id
         LIMIT ? OFFSET ?`)
            .all(...values, params.limit, params.offset);
        return {
            sessions: rows.map(row => (0, serialization_1.parseLocalChatPayload)(row.payload_json)),
            paging: { total, limit: params.limit, offset: params.offset },
        };
    }
    listExternalSessions(params) {
        this.assertOpen();
        const conditions = [
            'available = 1',
            'json_valid(payload_json) = 1',
            "json_extract(payload_json, '$.readonly') = 1",
            "json_type(payload_json, '$.source') = 'text'",
        ];
        const values = [];
        if (params.sessionId) {
            conditions.push('id = ?');
            values.push(params.sessionId);
        }
        if (params.source) {
            conditions.push("json_extract(payload_json, '$.source') = ?");
            values.push(params.source);
        }
        if (params.accountId) {
            conditions.push('user_id = ?');
            values.push(params.accountId);
        }
        if (params.externalConversationId) {
            conditions.push("json_extract(payload_json, '$.externalConversationId') = ?");
            values.push(params.externalConversationId);
        }
        appendTitleSearchConditions(conditions, values, params.title);
        const where = conditions.join(' AND ');
        const total = Number(this.database.prepare(`SELECT COUNT(*) AS count FROM sessions WHERE ${where}`).get(...values)
            ?.count || 0);
        const rows = this.database
            .prepare(`SELECT payload_json
         FROM sessions
         WHERE ${where}
         ORDER BY last_chatted_at_ms DESC, updated_at_ms DESC, id
         LIMIT ? OFFSET ?`)
            .all(...values, params.limit, params.offset);
        return {
            sessions: rows.map(row => (0, serialization_1.parseLocalChatPayload)(row.payload_json)),
            paging: { total, limit: params.limit, offset: params.offset },
        };
    }
    listExternalMessages(params) {
        this.assertOpen();
        const conditions = ['session_id = ?', 'active = 1', 'visible = 1'];
        const values = [params.sessionId];
        if (params.afterMessageSeq !== undefined) {
            conditions.push('seq > ?');
            values.push(Math.max(0, Math.floor(params.afterMessageSeq)));
        }
        const where = conditions.join(' AND ');
        const total = Number(this.database.prepare(`SELECT COUNT(*) AS count FROM messages WHERE ${where}`).get(...values)
            ?.count || 0);
        const limitClause = params.limit === undefined ? '' : ' LIMIT ? OFFSET ?';
        const pagingValues = params.limit === undefined
            ? []
            : [Math.max(1, Math.floor(params.limit)), Math.max(0, Math.floor(params.offset || 0))];
        const rows = this.database
            .prepare(`SELECT seq, turn_id, payload_json
         FROM messages
         WHERE ${where}
         ORDER BY seq ASC${limitClause}`)
            .all(...values, ...pagingValues);
        return {
            messages: rows.map(row => withSqliteMessageIdentity(row)),
            total,
        };
    }
    listRelayMessages(sessionId) {
        this.assertOpen();
        const rows = this.database
            .prepare(`SELECT seq, turn_id, payload_json
         FROM messages
         WHERE session_id = ? AND active = 1
         ORDER BY seq ASC`)
            .all(sessionId);
        return {
            messages: rows.map(row => withSqliteMessageIdentity(row)),
            total: rows.length,
        };
    }
    hasExternalIdempotencyKey(externalIdempotencyKey) {
        this.assertOpen();
        return Boolean(this.database
            .prepare(`SELECT 1
           FROM messages
           WHERE active = 1 AND external_idempotency_key = ?
           LIMIT 1`)
            .get(externalIdempotencyKey));
    }
    getExternalHistoryMessages(sessionId, excludeRunId) {
        this.assertOpen();
        const rows = this.database
            .prepare(`SELECT payload_json
         FROM messages
         WHERE session_id = ?
           AND active = 1
           AND role IN ('user', 'assistant')
           AND (? IS NULL OR run_id IS NULL OR run_id <> ?)
           AND COALESCE(json_extract(payload_json, '$.status'), 'done') <> 'streaming'
           AND LENGTH(TRIM(CAST(json_extract(payload_json, '$.content') AS TEXT))) > 0
         ORDER BY seq DESC
         LIMIT 6`)
            .all(sessionId, excludeRunId ?? null, excludeRunId ?? null);
        return rows.reverse().map(row => (0, serialization_1.parseLocalChatPayload)(row.payload_json));
    }
    getSession(sessionId) {
        this.assertOpen();
        const row = this.database
            .prepare('SELECT payload_json FROM sessions WHERE id = ?')
            .get(sessionId);
        return row ? (0, serialization_1.parseLocalChatPayload)(row.payload_json) : null;
    }
    createSessionWithMessages(session, messages) {
        return this.transaction(() => {
            const created = this.createSession(session);
            this.appendMessages(String(created.id), messages);
            return created;
        });
    }
    createSession(session) {
        this.assertOpen();
        const id = String(session.id || '');
        if (!id)
            throw new Error('LOCAL_CHAT_SESSION_INVALID');
        const now = Date.now();
        const payload = (0, serialization_1.serializeLocalChatPayload)(session);
        return this.transaction(() => {
            const result = this.database
                .prepare(`INSERT INTO sessions (
            id, title, chat_type, available, project_uuid, doc_uid, user_id, workspace_dir,
            created_at_ms, updated_at_ms, last_chatted_at_ms, migration_status, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(id, String(session.title || ''), String(session.chat_type || 'agent'), session.available === false ? 0 : 1, session.project_uuid == null ? null : String(session.project_uuid), session.doc_uid == null ? null : String(session.doc_uid), session.user_id == null ? null : String(session.user_id), session.workspace_dir == null ? null : String(session.workspace_dir), (0, serialization_1.toTimestamp)(session.created_at, now), (0, serialization_1.toTimestamp)(session.updated_at, now), (0, serialization_1.toTimestamp)(session.last_chatted_at, now), String(session.migration_status || 'native'), payload);
            const storedPayload = this.database
                .prepare('SELECT payload_json FROM sessions WHERE id = ?')
                .get(id)?.payload_json;
            if (Number(result.changes) !== 1 || storedPayload !== payload) {
                throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
            }
            return session;
        });
    }
    resetModelPresetBindings({ deleted, fallback }) {
        this.assertOpen();
        const matches = (binding, choice) => binding?.source === 'profile' &&
            deleted.some(item => binding.profileId === item.presetId ||
                (!item.profileId.startsWith('hosted:') &&
                    binding.profileId === item.profileId &&
                    binding.profileRevision === item.profileRevision) ||
                (choice?.presetId === item.presetId &&
                    choice.profileId === binding.profileId &&
                    choice.profileRevision === binding.profileRevision &&
                    choice.model === binding.model));
        return this.transaction(() => {
            const changed = [];
            // Include unloaded/archived tasks; model removal is independent of the visible history page.
            for (const row of this.database.prepare('SELECT id, payload_json FROM sessions').all()) {
                const record = (0, serialization_1.parseLocalChatPayload)(row.payload_json);
                const updates = {};
                let boundDeleted = false;
                for (const key of ['clientBinding', 'workspace_binding']) {
                    if (matches(record[key]?.modelBinding, record.modelPresetChoice)) {
                        updates[key] = { ...record[key], modelBinding: fallback };
                        boundDeleted = true;
                    }
                }
                const pendingDeleted = matches(record.pendingModelBinding, record.modelPresetChoice);
                if (pendingDeleted || (boundDeleted && !record.pendingModelBinding)) {
                    // Use the established next-round rebind path, including for a running task.
                    updates.pendingModelBinding = fallback;
                    updates.modelPresetChoice = null;
                }
                if (Object.keys(updates).length) {
                    if (!this.updateSession(String(row.id), updates))
                        throw new Error('MODEL_PRESET_RESET_FAILED');
                    changed.push(String(row.id));
                }
            }
            return changed;
        });
    }
    updateSession(sessionId, updates) {
        this.assertOpen();
        const existing = this.getSession(sessionId);
        if (!existing)
            return false;
        const merged = { ...existing, ...updates };
        const payload = (0, serialization_1.serializeLocalChatPayload)(merged);
        return this.transaction(() => {
            const result = this.database
                .prepare(`UPDATE sessions SET
            title = ?, chat_type = ?, available = ?, project_uuid = ?, doc_uid = ?, user_id = ?,
            workspace_dir = ?, updated_at_ms = ?, last_chatted_at_ms = ?, payload_json = ?
           WHERE id = ?`)
                .run(String(merged.title || ''), String(merged.chat_type || 'agent'), merged.available === false ? 0 : 1, merged.project_uuid == null ? null : String(merged.project_uuid), merged.doc_uid == null ? null : String(merged.doc_uid), merged.user_id == null ? null : String(merged.user_id), merged.workspace_dir == null ? null : String(merged.workspace_dir), (0, serialization_1.toTimestamp)(merged.updated_at), (0, serialization_1.toTimestamp)(merged.last_chatted_at), payload, sessionId);
            const storedPayload = this.database
                .prepare('SELECT payload_json FROM sessions WHERE id = ?')
                .get(sessionId)?.payload_json;
            if (Number(result.changes) !== 1 || storedPayload !== payload) {
                throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
            }
            return true;
        });
    }
    appendMessages(sessionId, incomingMessages, assignMessageSeq = false, options = {}) {
        this.assertOpen();
        const sessionPayload = this.getSession(sessionId);
        if (!sessionPayload)
            throw new Error('LOCAL_CHAT_SESSION_NOT_FOUND');
        return this.transaction(() => {
            if (options.replaceFromTurnId !== undefined) {
                const turn = options.replaceFromTurnId;
                const replacement = incomingMessages[0];
                if (!turn ||
                    incomingMessages.length !== 2 ||
                    replacement?.role !== 'user' ||
                    incomingMessages[1]?.role !== 'assistant' ||
                    !replacement.runId ||
                    replacement.turn_id !== replacement.runId ||
                    incomingMessages[1].turn_id !== replacement.turn_id)
                    throw new Error('INVALID_MESSAGE_EDIT');
                // A lost storage acknowledgement must not replace the same history twice.
                const existing = this.database
                    .prepare("SELECT 1 FROM messages WHERE session_id = ? AND run_id = ? AND role = 'user' AND active = 1")
                    .get(sessionId, String(replacement.runId));
                if (existing)
                    return {
                        total: Number(this.database
                            .prepare('SELECT raw_message_count FROM sessions WHERE id = ?')
                            .get(sessionId)?.raw_message_count || 0),
                    };
                const target = this.database
                    .prepare("SELECT MIN(seq) AS seq FROM messages WHERE session_id = ? AND turn_id = ? AND role = 'user' AND active = 1")
                    .get(sessionId, turn);
                if (target?.seq == null)
                    throw new Error('MESSAGE_EDIT_TARGET_NOT_FOUND');
                const pendingEdit = sessionPayload.clientBinding?.historyEdit;
                if (pendingEdit) {
                    if (pendingEdit.fromTurnId !== turn || pendingEdit.runId !== replacement.runId)
                        throw new Error('INVALID_MESSAGE_EDIT');
                    const binding = { ...sessionPayload.clientBinding };
                    delete binding.historyEdit;
                    sessionPayload.clientBinding = {
                        ...binding,
                        historyEditApplied: { fromTurnId: turn, runId: replacement.runId },
                    };
                    this.updateSession(sessionId, { clientBinding: sessionPayload.clientBinding });
                }
                // Keep raw audit records while replacing the effective business history.
                this.database
                    .prepare('UPDATE messages SET active = 0 WHERE session_id = ? AND seq >= ? AND active = 1')
                    .run(sessionId, Number(target.seq));
                this.database
                    .prepare(`UPDATE sessions SET display_message_count =
           (SELECT COUNT(DISTINCT display_group_seq) FROM messages
            WHERE session_id = ? AND active = 1 AND visible = 1) WHERE id = ?`)
                    .run(sessionId, sessionId);
            }
            const state = this.database
                .prepare(`SELECT raw_message_count, display_message_count
           FROM sessions WHERE id = ?`)
                .get(sessionId);
            const lastVisibleRow = this.database
                .prepare(`SELECT role, turn_id, display_group_seq
           FROM messages
           WHERE session_id = ? AND active = 1 AND visible = 1
           ORDER BY seq DESC LIMIT 1`)
                .get(sessionId);
            let seq = Number(this.database
                .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM messages WHERE session_id = ?')
                .get(sessionId)?.seq || 0);
            let displayGroupSeq = Number(state?.display_message_count || 0);
            let previousVisible = lastVisibleRow
                ? { role: String(lastVisibleRow.role), turn_id: lastVisibleRow.turn_id }
                : null;
            let newDisplayGroups = 0;
            let userMessages = 0;
            let assistantMessages = 0;
            let insertedMessages = 0;
            const findExistingIdempotencyKey = options.skipExistingExternalIdempotencyKeys
                ? this.database.prepare(`SELECT 1 FROM messages
             WHERE active = 1 AND external_idempotency_key = ?
             LIMIT 1`)
                : undefined;
            const insert = this.database.prepare(`INSERT INTO messages (
          session_id, seq, display_group_seq, role, type, turn_id, uuid, run_id,
          external_idempotency_key, visible, active, created_at_ms, updated_at_ms, payload_json,
          legacy_document_id, legacy_array_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`);
            for (const [incomingIndex, originalMessage] of incomingMessages.entries()) {
                const externalIdempotencyKey = originalMessage.externalIdempotencyKey == null
                    ? undefined
                    : String(originalMessage.externalIdempotencyKey);
                if (externalIdempotencyKey && findExistingIdempotencyKey?.get(externalIdempotencyKey)) {
                    continue;
                }
                seq += 1;
                const message = assignMessageSeq
                    ? { ...originalMessage, messageSeq: seq }
                    : { ...originalMessage };
                const visible = (0, serialization_1.isVisibleHistoryMessage)(message);
                if (visible) {
                    if (!previousVisible ||
                        !(0, serialization_1.belongsToSameDisplayGroup)(previousVisible, {
                            role: message.role,
                            turn_id: message.turn_id,
                        })) {
                        displayGroupSeq += 1;
                        newDisplayGroups += 1;
                    }
                    previousVisible = { role: message.role, turn_id: message.turn_id };
                }
                if (message.role === 'user')
                    userMessages += 1;
                if (message.role === 'assistant')
                    assistantMessages += 1;
                insert.run(sessionId, seq, visible ? displayGroupSeq : null, String(message.role || ''), message.type == null ? null : String(message.type), message.turn_id == null ? null : String(message.turn_id), message.uuid == null ? null : String(message.uuid), message.runId == null ? null : String(message.runId), externalIdempotencyKey ?? null, visible ? 1 : 0, (0, serialization_1.toTimestamp)(message.created_at ?? message.createdAt), (0, serialization_1.toTimestamp)(message.updated_at ?? message.updatedAt), (0, serialization_1.serializeLocalChatPayload)(message), options.legacyDocumentId ?? null, options.legacyDocumentId ? (options.legacyArrayOffset ?? 0) + incomingIndex : null);
                insertedMessages += 1;
            }
            if (options.touchSession === false) {
                this.database
                    .prepare(`UPDATE sessions SET
              raw_message_count = raw_message_count + ?,
              display_message_count = display_message_count + ?,
              user_message_count = user_message_count + ?,
              assistant_message_count = assistant_message_count + ?
             WHERE id = ?`)
                    .run(insertedMessages, newDisplayGroups, userMessages, assistantMessages, sessionId);
            }
            else {
                const now = Date.now();
                const updatedSessionPayload = {
                    ...sessionPayload,
                    updated_at: new Date(now).toISOString(),
                    last_chatted_at: new Date(now).toISOString(),
                };
                this.database
                    .prepare(`UPDATE sessions SET
              raw_message_count = raw_message_count + ?,
              display_message_count = display_message_count + ?,
              user_message_count = user_message_count + ?,
              assistant_message_count = assistant_message_count + ?,
              updated_at_ms = ?, last_chatted_at_ms = ?, payload_json = ?
             WHERE id = ?`)
                    .run(insertedMessages, newDisplayGroups, userMessages, assistantMessages, now, now, (0, serialization_1.serializeLocalChatPayload)(updatedSessionPayload), sessionId);
            }
            const expectedTotal = Number(state?.raw_message_count || 0) + insertedMessages;
            const verification = this.database
                .prepare(`SELECT sessions.raw_message_count,
                  (SELECT COUNT(*) FROM messages WHERE session_id = sessions.id) AS message_count
           FROM sessions
           WHERE sessions.id = ?`)
                .get(sessionId);
            if (Number(verification?.raw_message_count) !== expectedTotal ||
                Number(verification?.message_count) !== expectedTotal) {
                throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
            }
            return options.skipExistingExternalIdempotencyKeys
                ? { total: expectedTotal, added: insertedMessages }
                : { total: expectedTotal };
        });
    }
    getMessagePage(sessionId, limit, offset) {
        this.assertOpen();
        const session = this.database
            .prepare('SELECT display_message_count FROM sessions WHERE id = ?')
            .get(sessionId);
        if (!session)
            throw new Error('LOCAL_CHAT_SESSION_NOT_FOUND');
        const total = Number(session.display_message_count || 0);
        const safeLimit = Math.max(1, Math.floor(limit));
        const safeOffset = Math.max(0, Math.floor(offset));
        const high = Math.max(total - safeOffset, 0);
        const low = Math.max(high - safeLimit + 1, 1);
        const rows = high < low
            ? []
            : this.database
                .prepare(`SELECT display_group_seq, payload_json
               FROM messages
               WHERE session_id = ? AND active = 1 AND visible = 1
                 AND display_group_seq BETWEEN ? AND ?
               ORDER BY seq ASC`)
                .all(sessionId, low, high);
        const groups = new Map();
        for (const row of rows) {
            const groupSequence = Number(row.display_group_seq);
            const group = groups.get(groupSequence) || [];
            group.push((0, serialization_1.parseLocalChatPayload)(row.payload_json));
            groups.set(groupSequence, group);
        }
        return {
            messages: [...groups.values()].map(serialization_1.buildHistoryDisplayGroup).filter(Boolean),
            paging: { total, limit: safeLimit, offset: safeOffset },
        };
    }
    updateAssistantByRunId(sessionId, runId, updates) {
        this.assertOpen();
        const rows = this.database
            .prepare(`SELECT id, payload_json FROM messages
         WHERE session_id = ? AND run_id = ? AND role = 'assistant'`)
            .all(sessionId, runId);
        const update = this.database.prepare('UPDATE messages SET type = ?, updated_at_ms = ?, payload_json = ? WHERE id = ?');
        const now = Date.now();
        return this.transaction(() => {
            let changedRows = 0;
            for (const row of rows) {
                const merged = { ...(0, serialization_1.parseLocalChatPayload)(row.payload_json), ...updates };
                changedRows += Number(update.run(merged.type == null ? null : String(merged.type), now, (0, serialization_1.serializeLocalChatPayload)(merged), Number(row.id)).changes);
            }
            if (changedRows !== rows.length) {
                throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
            }
            if (rows.length) {
                const sessionPayload = this.getSession(sessionId);
                if (sessionPayload) {
                    const updatedSessionPayload = {
                        ...sessionPayload,
                        updated_at: new Date(now).toISOString(),
                        last_chatted_at: new Date(now).toISOString(),
                    };
                    const sessionUpdate = this.database
                        .prepare(`UPDATE sessions
               SET updated_at_ms = ?, last_chatted_at_ms = ?, payload_json = ?
               WHERE id = ?`)
                        .run(now, now, (0, serialization_1.serializeLocalChatPayload)(updatedSessionPayload), sessionId);
                    if (Number(sessionUpdate.changes) !== 1) {
                        throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
                    }
                }
            }
            return { changed: rows.length > 0 };
        });
    }
    deleteSessions(sessionIds) {
        this.assertOpen();
        if (!sessionIds.length)
            return 0;
        const placeholders = sessionIds.map(() => '?').join(', ');
        return this.transaction(() => {
            const result = this.database
                .prepare(`DELETE FROM sessions WHERE id IN (${placeholders})`)
                .run(...sessionIds);
            const remainingMessages = Number(this.database
                .prepare(`SELECT COUNT(*) AS count FROM messages WHERE session_id IN (${placeholders})`)
                .get(...sessionIds)?.count || 0);
            if (remainingMessages !== 0) {
                throw new Error('LOCAL_CHAT_WRITE_VERIFICATION_FAILED');
            }
            return Number(result.changes);
        });
    }
    getStorageCounts() {
        this.assertOpen();
        return {
            sessions: Number(this.database.prepare('SELECT COUNT(*) AS count FROM sessions').get()?.count || 0),
            messages: Number(this.database.prepare('SELECT COUNT(*) AS count FROM messages').get()?.count || 0),
        };
    }
    getMessageValidation(sessionId) {
        this.assertOpen();
        const hash = (0, crypto_1.createHash)('sha256');
        let count = 0;
        let lastSequence = 0;
        const readBatch = this.database.prepare(`SELECT seq, payload_json FROM messages
       WHERE session_id = ? AND active = 1 AND seq > ?
       ORDER BY seq
       LIMIT 500`);
        for (;;) {
            const rows = readBatch.all(sessionId, lastSequence);
            if (!rows.length)
                break;
            for (const row of rows) {
                const payload = String(row.payload_json);
                hash.update(String(Buffer.byteLength(payload, 'utf8')));
                hash.update(':');
                hash.update(payload);
                count += 1;
                lastSequence = Number(row.seq);
            }
        }
        return { count, digest: hash.digest('hex') };
    }
    resetForLegacyMigration() {
        this.assertOpen();
        this.transaction(() => {
            this.database.exec(`
        DELETE FROM messages;
        DELETE FROM sessions;
        DELETE FROM migration_errors;
        DELETE FROM migration_state;
      `);
            this.database
                .prepare(`INSERT INTO schema_meta (key, value) VALUES ('active_storage_generation', 'pending')
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
                .run();
        });
    }
    getProfileSourceData() {
        this.assertOpen();
        const sessions = this.database
            .prepare('SELECT payload_json FROM sessions WHERE available = 1')
            .all()
            .map(row => (0, serialization_1.parseLocalChatPayload)(row.payload_json));
        const documents = new Map();
        const rows = this.database
            .prepare(`SELECT messages.session_id, messages.payload_json AS message_payload,
                sessions.payload_json AS session_payload
         FROM messages
         INNER JOIN sessions ON sessions.id = messages.session_id
         WHERE messages.active = 1
         ORDER BY messages.session_id, messages.seq`)
            .all();
        for (const row of rows) {
            const sessionId = String(row.session_id);
            let document = documents.get(sessionId);
            if (!document) {
                const session = (0, serialization_1.parseLocalChatPayload)(row.session_payload);
                document = {
                    session_id: sessionId,
                    messages: [],
                    created_at: session.created_at,
                    updated_at: session.updated_at,
                };
                documents.set(sessionId, document);
            }
            document.messages.push((0, serialization_1.parseLocalChatPayload)(row.message_payload));
        }
        return { sessions, messageDocuments: [...documents.values()] };
    }
    setStorageGeneration(generation) {
        this.assertOpen();
        this.database
            .prepare(`INSERT INTO schema_meta (key, value) VALUES ('active_storage_generation', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
            .run(generation);
    }
    checkpoint() {
        this.assertOpen();
        this.database.exec('PRAGMA wal_checkpoint(PASSIVE)');
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.database.close();
    }
    assertOpen() {
        if (this.closed) {
            throw new Error('LOCAL_CHAT_STORAGE_UNAVAILABLE');
        }
    }
    transactionDepth = 0;
    transaction(operation) {
        // Synchronous repository operations join their enclosing atomic write.
        if (this.transactionDepth > 0)
            return operation();
        this.database.exec('BEGIN IMMEDIATE');
        this.transactionDepth++;
        try {
            const result = operation();
            this.database.exec('COMMIT');
            return result;
        }
        catch (error) {
            this.database.exec('ROLLBACK');
            throw error;
        }
        finally {
            this.transactionDepth--;
        }
    }
}
exports.LocalChatRepository = LocalChatRepository;
function withSqliteMessageIdentity(row) {
    const payload = (0, serialization_1.parseLocalChatPayload)(row.payload_json);
    return {
        ...payload,
        messageSeq: Number(row.seq),
        ...(payload.turn_id || !row.turn_id ? {} : { turn_id: String(row.turn_id) }),
    };
}
//# sourceMappingURL=repository.js.map