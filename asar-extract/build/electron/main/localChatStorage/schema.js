"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_CHAT_SCHEMA_VERSION = void 0;
exports.initializeLocalChatSchema = initializeLocalChatSchema;
exports.readLocalChatSchemaVersion = readLocalChatSchemaVersion;
exports.LOCAL_CHAT_SCHEMA_VERSION = 1;
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  chat_type TEXT NOT NULL DEFAULT 'agent',
  available INTEGER NOT NULL DEFAULT 1,
  project_uuid TEXT,
  doc_uid TEXT,
  user_id TEXT,
  workspace_dir TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  last_chatted_at_ms INTEGER NOT NULL,
  raw_message_count INTEGER NOT NULL DEFAULT 0,
  display_message_count INTEGER NOT NULL DEFAULT 0,
  user_message_count INTEGER NOT NULL DEFAULT 0,
  assistant_message_count INTEGER NOT NULL DEFAULT 0,
  migration_status TEXT NOT NULL DEFAULT 'native',
  payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  display_group_seq INTEGER,
  role TEXT NOT NULL,
  type TEXT,
  turn_id TEXT,
  uuid TEXT,
  run_id TEXT,
  external_idempotency_key TEXT,
  visible INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at_ms INTEGER,
  updated_at_ms INTEGER,
  payload_json TEXT NOT NULL,
  legacy_document_id TEXT,
  legacy_array_index INTEGER,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  UNIQUE (session_id, seq),
  UNIQUE (legacy_document_id, legacy_array_index)
);

CREATE TABLE IF NOT EXISTS migration_state (
  source_key TEXT PRIMARY KEY,
  source_path TEXT NOT NULL,
  source_size INTEGER NOT NULL,
  source_mtime_ms INTEGER NOT NULL,
  source_fingerprint TEXT NOT NULL,
  phase TEXT NOT NULL,
  scan_offset INTEGER NOT NULL DEFAULT 0,
  scanned_records INTEGER NOT NULL DEFAULT 0,
  migrated_sessions INTEGER NOT NULL DEFAULT 0,
  migrated_messages INTEGER NOT NULL DEFAULT 0,
  started_at_ms INTEGER,
  updated_at_ms INTEGER,
  completed_at_ms INTEGER,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS migration_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL,
  source_offset INTEGER,
  legacy_document_id TEXT,
  session_id TEXT,
  error_code TEXT NOT NULL,
  error_message TEXT NOT NULL,
  raw_length INTEGER,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_list
ON sessions(available, last_chatted_at_ms DESC, id);

CREATE INDEX IF NOT EXISTS idx_sessions_title
ON sessions(title);

CREATE INDEX IF NOT EXISTS idx_messages_session_seq
ON messages(session_id, active, seq DESC);

CREATE INDEX IF NOT EXISTS idx_messages_display_group
ON messages(session_id, active, display_group_seq, seq);

CREATE INDEX IF NOT EXISTS idx_messages_run
ON messages(session_id, run_id)
WHERE run_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_uuid
ON messages(session_id, uuid)
WHERE uuid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_external_idempotency
ON messages(external_idempotency_key)
WHERE external_idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_external_lookup
ON sessions(
  (CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.readonly') END),
  (CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.source') END),
  user_id,
  (CASE
    WHEN json_valid(payload_json)
    THEN json_extract(payload_json, '$.externalConversationId')
  END),
  last_chatted_at_ms DESC
);
`;
function setMetaIfMissing(database, key, value) {
    database.prepare('INSERT OR IGNORE INTO schema_meta (key, value) VALUES (?, ?)').run(key, value);
}
function initializeLocalChatSchema(database, now = Date.now()) {
    database.exec('BEGIN IMMEDIATE');
    try {
        database.exec(SCHEMA_SQL);
        setMetaIfMissing(database, 'schema_version', String(exports.LOCAL_CHAT_SCHEMA_VERSION));
        setMetaIfMissing(database, 'created_at', String(now));
        setMetaIfMissing(database, 'active_storage_generation', 'pending');
        const schemaVersion = readLocalChatSchemaVersion(database);
        if (schemaVersion !== exports.LOCAL_CHAT_SCHEMA_VERSION) {
            throw new Error('LOCAL_CHAT_SCHEMA_UNSUPPORTED');
        }
        database.exec('COMMIT');
    }
    catch (error) {
        database.exec('ROLLBACK');
        throw error;
    }
}
function readLocalChatSchemaVersion(database) {
    const row = database.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get();
    const version = Number(row?.value);
    if (!Number.isInteger(version) || version <= 0) {
        throw new Error('LOCAL_CHAT_SCHEMA_UNSUPPORTED');
    }
    return version;
}
//# sourceMappingURL=schema.js.map