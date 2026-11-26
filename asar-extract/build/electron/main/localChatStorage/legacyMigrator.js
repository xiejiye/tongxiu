"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrateLegacyChatStorage = migrateLegacyChatStorage;
const fs_1 = __importDefault(require("fs"));
const crypto_1 = require("crypto");
const node_sqlite_1 = require("node:sqlite");
const stream_chain_1 = require("stream-chain");
const stream_json_1 = require("stream-json");
const Pick_1 = require("stream-json/filters/Pick");
const StreamArray_1 = require("stream-json/streamers/StreamArray");
const StreamValues_1 = require("stream-json/streamers/StreamValues");
const serialization_1 = require("./serialization");
const READ_CHUNK_BYTES = 1024 * 1024;
const STREAMING_RECORD_THRESHOLD_BYTES = 8 * 1024 * 1024;
const MESSAGE_INSERT_BATCH_SIZE = 100;
async function snapshotFile(filePath) {
    try {
        await fs_1.default.promises.access(filePath, fs_1.default.constants.F_OK);
    }
    catch {
        return { exists: false, size: 0, mtimeMs: 0, sha256: '' };
    }
    const before = await fs_1.default.promises.stat(filePath);
    const hash = (0, crypto_1.createHash)('sha256');
    for await (const chunk of fs_1.default.createReadStream(filePath)) {
        hash.update(chunk);
    }
    const after = await fs_1.default.promises.stat(filePath);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
        throw new Error('LOCAL_HISTORY_SOURCE_CHANGED');
    }
    return {
        exists: true,
        size: after.size,
        mtimeMs: after.mtimeMs,
        sha256: hash.digest('hex'),
    };
}
async function scanNedbRecordRanges(filePath, onRecord, onProgress) {
    const handle = await fs_1.default.promises.open(filePath, 'r');
    const chunk = Buffer.allocUnsafe(READ_CHUNK_BYTES);
    let fileOffset = 0;
    let recordOffset = 0;
    let previousByte;
    try {
        while (true) {
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
            if (!bytesRead)
                break;
            for (let index = 0; index < bytesRead; index += 1) {
                if (chunk[index] !== 0x0a)
                    continue;
                const absoluteEnd = fileOffset + index;
                const byteBeforeNewline = index > 0 ? chunk[index - 1] : previousByte;
                const rawLength = absoluteEnd -
                    recordOffset -
                    (byteBeforeNewline === 0x0d && absoluteEnd > recordOffset ? 1 : 0);
                if (rawLength > 0)
                    await onRecord(recordOffset, rawLength);
                recordOffset = absoluteEnd + 1;
            }
            fileOffset += bytesRead;
            previousByte = chunk[bytesRead - 1];
            onProgress?.(fileOffset);
        }
        const trailingLength = fileOffset - recordOffset;
        if (trailingLength > 0)
            await onRecord(recordOffset, trailingLength);
        onProgress?.(fileOffset);
    }
    finally {
        await handle.close();
    }
}
async function readRecord(filePath, offset, rawLength) {
    const handle = await fs_1.default.promises.open(filePath, 'r');
    try {
        const buffer = Buffer.allocUnsafe(rawLength);
        const { bytesRead } = await handle.read(buffer, 0, rawLength, offset);
        if (bytesRead !== rawLength)
            throw new Error('LOCAL_HISTORY_SOURCE_CHANGED');
        return JSON.parse(buffer.toString('utf8'));
    }
    finally {
        await handle.close();
    }
}
function reviveNedbValue(value) {
    if (value instanceof Date)
        return value;
    if (Array.isArray(value))
        return value.map(reviveNedbValue);
    if (!value || typeof value !== 'object')
        return value;
    const record = value;
    if (typeof record.$$date === 'number' && Number.isFinite(record.$$date)) {
        return new Date(record.$$date);
    }
    return Object.fromEntries(Object.entries(record).map(([key, nestedValue]) => [key, reviveNedbValue(nestedValue)]));
}
function reviveNedbRecord(value) {
    return reviveNedbValue(value);
}
function getOptionalTimestamp(value) {
    const timestamp = (0, serialization_1.toTimestamp)(reviveNedbValue(value), Number.NaN);
    return Number.isFinite(timestamp) ? timestamp : undefined;
}
function getRecoveredSessionTimes(document) {
    const messages = Array.isArray(document.messages) ? document.messages : [];
    const messageTimestamps = messages.flatMap(message => {
        if (!message || typeof message !== 'object')
            return [];
        const candidate = message;
        const timestamp = getOptionalTimestamp(candidate.updated_at) ??
            getOptionalTimestamp(candidate.created_at) ??
            getOptionalTimestamp(candidate.timestamp);
        return timestamp === undefined ? [] : [timestamp];
    });
    const firstMessageTimestamp = messageTimestamps.length > 0 ? Math.min(...messageTimestamps) : undefined;
    const lastMessageTimestamp = messageTimestamps.length > 0 ? Math.max(...messageTimestamps) : undefined;
    const createdTimestamp = getOptionalTimestamp(document.created_at) ?? firstMessageTimestamp ?? 0;
    const updatedTimestamp = getOptionalTimestamp(document.updated_at) ?? lastMessageTimestamp ?? createdTimestamp;
    return {
        created_at: new Date(createdTimestamp).toISOString(),
        updated_at: new Date(updatedTimestamp).toISOString(),
        last_chatted_at: new Date(updatedTimestamp).toISOString(),
    };
}
function updateMessageDigest(hash, message) {
    const payload = (0, serialization_1.serializeLocalChatPayload)(message);
    hash.update(String(Buffer.byteLength(payload, 'utf8')));
    hash.update(':');
    hash.update(payload);
}
function createRecordStream(filePath, offset, rawLength) {
    return fs_1.default.createReadStream(filePath, {
        start: offset,
        end: offset + rawLength - 1,
    });
}
async function readStreamedRecordValue(filePath, offset, rawLength, filter) {
    const pipeline = (0, stream_chain_1.chain)([
        createRecordStream(filePath, offset, rawLength),
        (0, stream_json_1.parser)(),
        (0, Pick_1.pick)({ filter }),
        (0, StreamValues_1.streamValues)(),
    ]);
    for await (const item of pipeline) {
        return item.value;
    }
    return undefined;
}
async function streamRecordMessages(filePath, offset, rawLength, onMessage) {
    const pipeline = (0, stream_chain_1.chain)([
        createRecordStream(filePath, offset, rawLength),
        (0, stream_json_1.parser)(),
        (0, Pick_1.pick)({ filter: 'messages' }),
        (0, StreamArray_1.streamArray)(),
    ]);
    for await (const item of pipeline) {
        onMessage(item.value);
    }
}
function createStagingDatabase(stagingPath) {
    const database = new node_sqlite_1.DatabaseSync(stagingPath);
    database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE legacy_documents (
      source TEXT NOT NULL,
      document_id TEXT NOT NULL,
      source_offset INTEGER NOT NULL,
      source_length INTEGER NOT NULL,
      session_id TEXT,
      payload_json TEXT,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (source, document_id)
    );
  `);
    return database;
}
async function stageSource(database, source, filePath, streamingRecordThresholdBytes, onProgress) {
    if (!fs_1.default.existsSync(filePath))
        return;
    const upsert = database.prepare(`
    INSERT INTO legacy_documents (
      source, document_id, source_offset, source_length, session_id, payload_json, deleted
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source, document_id) DO UPDATE SET
      source_offset = excluded.source_offset,
      source_length = excluded.source_length,
      session_id = excluded.session_id,
      payload_json = excluded.payload_json,
      deleted = excluded.deleted
  `);
    await scanNedbRecordRanges(filePath, async (offset, rawLength) => {
        const shouldStream = source === 'messages' && rawLength >= streamingRecordThresholdBytes;
        const record = shouldStream ? null : await readRecord(filePath, offset, rawLength);
        const documentId = shouldStream
            ? await readStreamedRecordValue(filePath, offset, rawLength, '_id')
            : record?._id;
        const deleted = shouldStream
            ? (await readStreamedRecordValue(filePath, offset, rawLength, '$$deleted')) === true
            : record?.$$deleted === true;
        const sessionId = shouldStream && !deleted
            ? await readStreamedRecordValue(filePath, offset, rawLength, 'session_id')
            : record?.session_id;
        if (typeof documentId !== 'string' || !documentId) {
            throw new Error('LOCAL_HISTORY_RECORD_INVALID');
        }
        upsert.run(source, documentId, offset, rawLength, sessionId == null ? null : String(sessionId), deleted || shouldStream ? null : JSON.stringify(record), deleted ? 1 : 0);
    }, onProgress);
}
function countSpecialSeparators(value) {
    return [...value].filter(character => character === '\u0085' || character === '\u2028' || character === '\u2029').length;
}
async function migrateLegacyChatStorage(params) {
    const { sessionsPath, messagesPath, targetDatabasePath, target, onProgress, streamingRecordThresholdBytes = STREAMING_RECORD_THRESHOLD_BYTES, } = params;
    const initialCounts = target.getStorageCounts();
    if (initialCounts.sessions || initialCounts.messages) {
        target.resetForLegacyMigration();
    }
    const [sessionsBefore, messagesBefore] = await Promise.all([
        snapshotFile(sessionsPath),
        snapshotFile(messagesPath),
    ]);
    const sourceFingerprint = (0, crypto_1.createHash)('sha256')
        .update(JSON.stringify({ sessionsBefore, messagesBefore }))
        .digest('hex');
    const sourceBytes = sessionsBefore.size + messagesBefore.size;
    const report = (phase, percent, processedBytes, current, total) => {
        onProgress?.({
            phase,
            percent: Math.max(0, Math.min(100, Math.round(percent))),
            processedBytes,
            totalBytes: sourceBytes,
            sourceBytes,
            current,
            total,
        });
    };
    report('preparing', 0, 0);
    const stagingPath = `${targetDatabasePath}.migration-staging`;
    await fs_1.default.promises.rm(`${targetDatabasePath}.migration.json`, { force: true });
    await fs_1.default.promises.rm(stagingPath, { force: true });
    await fs_1.default.promises.rm(`${stagingPath}-wal`, { force: true });
    await fs_1.default.promises.rm(`${stagingPath}-shm`, { force: true });
    const staging = createStagingDatabase(stagingPath);
    let sourceSessions = 0;
    let sourceMessageDocuments = 0;
    let sourceMessages = 0;
    let recoveredOrphanSessions = 0;
    let specialSeparatorCount = 0;
    const expectedSessions = new Map();
    const expectedMessageHashes = new Map();
    const appendMigratedMessages = (sessionId, messages, legacyDocumentId, legacyArrayOffset) => {
        let expected = expectedMessageHashes.get(sessionId);
        if (!expected) {
            expected = { count: 0, hash: (0, crypto_1.createHash)('sha256') };
            expectedMessageHashes.set(sessionId, expected);
        }
        for (const message of messages) {
            updateMessageDigest(expected.hash, message);
            expected.count += 1;
        }
        target.appendMessages(sessionId, messages, false, {
            touchSession: false,
            legacyDocumentId,
            legacyArrayOffset,
        });
        sourceMessages += messages.length;
    };
    try {
        await stageSource(staging, 'sessions', sessionsPath, streamingRecordThresholdBytes, processedBytes => {
            const ratio = sourceBytes > 0 ? processedBytes / sourceBytes : 1;
            report('scanning-sessions', ratio * 60, processedBytes);
        });
        await stageSource(staging, 'messages', messagesPath, streamingRecordThresholdBytes, processedBytes => {
            const totalProcessed = sessionsBefore.size + processedBytes;
            const ratio = sourceBytes > 0 ? totalProcessed / sourceBytes : 1;
            report('scanning-messages', ratio * 60, totalProcessed);
        });
        const sessionRows = staging
            .prepare("SELECT payload_json FROM legacy_documents WHERE source = 'sessions' AND deleted = 0 ORDER BY document_id")
            .all();
        let importedSessionRows = 0;
        for (const row of sessionRows) {
            const session = reviveNedbRecord(JSON.parse(String(row.payload_json)));
            const sessionId = String(session.id || session._id || '');
            if (!sessionId)
                throw new Error('LOCAL_HISTORY_SESSION_INVALID');
            session.id = sessionId;
            target.createSession(session);
            expectedSessions.set(sessionId, (0, serialization_1.serializeLocalChatPayload)(session));
            sourceSessions += 1;
            importedSessionRows += 1;
            report('importing-sessions', 60 + (sessionRows.length ? (importedSessionRows / sessionRows.length) * 10 : 10), sourceBytes, importedSessionRows, sessionRows.length);
        }
        const messageDocumentTotal = Number(staging
            .prepare("SELECT COUNT(*) AS count FROM legacy_documents WHERE source = 'messages' AND deleted = 0")
            .get()?.count || 0);
        let lastRowId = 0;
        while (true) {
            const row = staging
                .prepare(`SELECT rowid, document_id, source_offset, source_length, session_id, payload_json
           FROM legacy_documents
           WHERE source = 'messages' AND deleted = 0 AND rowid > ?
           ORDER BY rowid LIMIT 1`)
                .get(lastRowId);
            if (!row)
                break;
            lastRowId = Number(row.rowid);
            const rawPayload = row.payload_json == null ? null : String(row.payload_json);
            const document = rawPayload
                ? reviveNedbRecord(JSON.parse(rawPayload))
                : null;
            const sessionId = String(document?.session_id || row.session_id || '');
            const legacyDocumentId = String(row.document_id || '');
            if (!sessionId) {
                throw new Error('LOCAL_HISTORY_SESSION_INVALID');
            }
            if (!target.getSession(sessionId)) {
                const recoveredSource = document ||
                    reviveNedbRecord({
                        created_at: await readStreamedRecordValue(messagesPath, Number(row.source_offset), Number(row.source_length), 'created_at'),
                        updated_at: await readStreamedRecordValue(messagesPath, Number(row.source_offset), Number(row.source_length), 'updated_at'),
                    });
                const recoveredSession = {
                    id: sessionId,
                    title: '恢复的历史会话',
                    chat_type: 'agent',
                    available: true,
                    migration_status: 'recovered',
                    ...getRecoveredSessionTimes(recoveredSource),
                    legacy_recovery_reason: 'missing_session_metadata',
                };
                target.createSession(recoveredSession);
                expectedSessions.set(sessionId, (0, serialization_1.serializeLocalChatPayload)(recoveredSession));
                recoveredOrphanSessions += 1;
            }
            if (document) {
                const messages = Array.isArray(document.messages)
                    ? document.messages.map(message => reviveNedbRecord(message))
                    : [];
                specialSeparatorCount += countSpecialSeparators(rawPayload || '');
                appendMigratedMessages(sessionId, messages, legacyDocumentId, 0);
            }
            else {
                let batch = [];
                let legacyArrayOffset = 0;
                await streamRecordMessages(messagesPath, Number(row.source_offset), Number(row.source_length), message => {
                    const revivedMessage = reviveNedbRecord(message);
                    specialSeparatorCount += countSpecialSeparators(JSON.stringify(revivedMessage));
                    batch.push(revivedMessage);
                    if (batch.length >= MESSAGE_INSERT_BATCH_SIZE) {
                        appendMigratedMessages(sessionId, batch, legacyDocumentId, legacyArrayOffset);
                        legacyArrayOffset += batch.length;
                        batch = [];
                    }
                });
                if (batch.length) {
                    appendMigratedMessages(sessionId, batch, legacyDocumentId, legacyArrayOffset);
                }
            }
            sourceMessageDocuments += 1;
            report('importing-messages', 70 + (messageDocumentTotal ? (sourceMessageDocuments / messageDocumentTotal) * 25 : 25), sourceBytes, sourceMessageDocuments, messageDocumentTotal);
        }
    }
    finally {
        staging.close();
    }
    report('validating', 97, sourceBytes);
    const [sessionsAfter, messagesAfter] = await Promise.all([
        snapshotFile(sessionsPath),
        snapshotFile(messagesPath),
    ]);
    if (JSON.stringify(sessionsBefore) !== JSON.stringify(sessionsAfter) ||
        JSON.stringify(messagesBefore) !== JSON.stringify(messagesAfter)) {
        throw new Error('LOCAL_HISTORY_SOURCE_CHANGED');
    }
    const migratedCounts = target.getStorageCounts();
    if (migratedCounts.sessions !== sourceSessions + recoveredOrphanSessions ||
        migratedCounts.messages !== sourceMessages) {
        throw new Error('LOCAL_HISTORY_MIGRATION_COUNT_MISMATCH');
    }
    for (const [sessionId, expectedPayload] of expectedSessions) {
        const migratedSession = target.getSession(sessionId);
        if (!migratedSession || (0, serialization_1.serializeLocalChatPayload)(migratedSession) !== expectedPayload) {
            throw new Error('LOCAL_HISTORY_MIGRATION_SESSION_MISMATCH');
        }
    }
    for (const [sessionId, expected] of expectedMessageHashes) {
        const migrated = target.getMessageValidation(sessionId);
        if (migrated.count !== expected.count || migrated.digest !== expected.hash.digest('hex')) {
            throw new Error('LOCAL_HISTORY_MIGRATION_MESSAGE_MISMATCH');
        }
    }
    target.assertHealthy();
    target.setStorageGeneration('sqlite-v1');
    const manifestPath = `${targetDatabasePath}.migration.json`;
    await fs_1.default.promises.writeFile(manifestPath, `${JSON.stringify({
        sourceFingerprint,
        sessions: sourceSessions,
        messageDocuments: sourceMessageDocuments,
        messages: sourceMessages,
        recoveredOrphanSessions,
        specialSeparatorCount,
        completedAt: new Date().toISOString(),
    }, null, 2)}\n`, 'utf8');
    await fs_1.default.promises.rm(stagingPath, { force: true });
    await fs_1.default.promises.rm(`${stagingPath}-wal`, { force: true });
    await fs_1.default.promises.rm(`${stagingPath}-shm`, { force: true });
    report('completed', 100, sourceBytes);
    return {
        sourceSessions,
        sourceMessageDocuments,
        sourceMessages,
        recoveredOrphanSessions,
        migratedSessions: migratedCounts.sessions,
        migratedMessages: migratedCounts.messages,
        specialSeparatorCount,
        sourceFingerprint,
    };
}
//# sourceMappingURL=legacyMigrator.js.map