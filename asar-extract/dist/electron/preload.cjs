"use strict";

// src/preload/index.ts
var import_electron = require("electron");

// src/shared/conversation/conversationSessions.ts
var MAX_CONVERSATION_SESSIONS = 50;
var MAX_SESSION_TITLE_LENGTH = 80;
var validSessionRequestId = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
var validSessionId = (value) => value === "scratch" || value === "history" || typeof value === "string" && value.startsWith("session-") && validSessionRequestId(value.slice(8));
function sessionIdForRequest(requestId2) {
  if (!validSessionRequestId(requestId2)) throw new Error("Invalid session creation key");
  return `session-${requestId2}`;
}
function normalizeSessionTitle(value) {
  if (typeof value !== "string" || value.length > MAX_SESSION_TITLE_LENGTH || [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
    return null;
  return value.trim() || null;
}
function validSessionSummary(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record4 = value;
  return Object.keys(record4).length === 2 && Object.hasOwn(record4, "id") && Object.hasOwn(record4, "title") && validSessionId(record4.id) && typeof record4.title === "string" && normalizeSessionTitle(record4.title) === record4.title;
}

// src/shared/conversation/liveConversationHistory.ts
var record = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys = (v, required, optional = []) => required.every((k) => Object.hasOwn(v, k)) && Object.keys(v).every((k) => required.includes(k) || optional.includes(k));
function validLiveHistory(value) {
  if (!record(value) || !keys(value, ["activeSessionId", "sessions"]) || value.activeSessionId !== "scratch" || !Array.isArray(value.sessions) || value.sessions.length < 2 || value.sessions.length > MAX_CONVERSATION_SESSIONS || Object.keys(value.sessions).length !== value.sessions.length)
    return false;
  let count = 0;
  const ids = /* @__PURE__ */ new Set();
  const sessions = /* @__PURE__ */ new Set();
  return Array.from(value.sessions).every((session, index) => {
    if (!record(session) || !keys(session, ["id", "title", "turns", "draft"]) || !validSessionId(session.id) || index < 2 && session.id !== (index === 0 ? "scratch" : "history") || sessions.has(session.id) || typeof session.title !== "string" || normalizeSessionTitle(session.title) !== session.title || session.draft !== null || !Array.isArray(session.turns) || session.turns.length > 100 || Object.keys(session.turns).length !== session.turns.length)
      return false;
    sessions.add(session.id);
    count += session.turns.length;
    return count <= 100 && Array.from(session.turns).every((turn) => {
      if (!record(turn) || !keys(turn, ["id", "user", "assistant", "status"], ["error"]) || typeof turn.id !== "string" || !/^[a-zA-Z0-9_.-]{1,160}$/.test(turn.id) || ids.has(turn.id) || typeof turn.user !== "string" || !turn.user.trim() || turn.user.length > 8e3 || typeof turn.assistant !== "string" || turn.assistant.length > 64e3 || !["streaming", "complete", "stopped", "failed"].includes(turn.status) || Object.hasOwn(turn, "error") && (typeof turn.error !== "string" || turn.error.length > 500))
        return false;
      ids.add(turn.id);
      return true;
    });
  });
}

// src/shared/preview/previewContract.ts
var PREVIEW_CHANNELS = {
  connect: "desktop-preview:connect",
  send: "desktop-preview:send",
  cancel: "desktop-preview:cancel",
  close: "desktop-preview:close",
  createSession: "desktop-preview:create-session",
  renameSession: "desktop-preview:rename-session",
  event: "desktop-preview:event"
};
var record2 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys2 = (v, names) => Object.keys(v).length === names.length && Object.keys(v).every((k) => names.includes(k));
var lease = (v) => typeof v.leaseId === "string" && /^[a-f0-9-]{36}$/.test(v.leaseId);
var identity = (v) => lease(v) && validSessionId(v.sessionId) && typeof v.turnId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v.turnId);
var validCreateSession = (v) => record2(v) && keys2(v, ["leaseId", "requestId", "title"]) && lease(v) && validSessionRequestId(v.requestId) && normalizeSessionTitle(v.title) !== null;
var validRenameSession = (v) => record2(v) && keys2(v, ["leaseId", "sessionId", "title"]) && lease(v) && validSessionId(v.sessionId) && normalizeSessionTitle(v.title) !== null;
var validPreviewConnection = (v) => record2(v) && lease(v) && (v.mode === "mock-acp" && keys2(v, ["leaseId", "mode"]) || v.mode === "live-acp" && keys2(v, ["leaseId", "mode", "model", "history"]) && typeof v.model === "string" && /^[A-Za-z0-9_.:/-]{1,200}$/.test(v.model) && validLiveHistory(v.history));
function validPreviewEvent(v) {
  if (!record2(v) || !identity(v)) return false;
  const base = ["leaseId", "sessionId", "turnId", "type"];
  if (v.type === "delta")
    return keys2(v, [...base, "text"]) && typeof v.text === "string" && v.text.length <= 16e3;
  if (v.type === "error")
    return keys2(v, [...base, "message"]) && typeof v.message === "string" && v.message.length <= 500;
  return (v.type === "complete" || v.type === "stopped") && keys2(v, base);
}

// src/preload/preview/conversation.ts
function createConversationAPI(ipc) {
  return Object.freeze({
    connect: async () => {
      const result = await ipc.invoke(PREVIEW_CHANNELS.connect);
      if (!validPreviewConnection(result)) throw new Error("Invalid native connection");
      return result;
    },
    send: (request) => ipc.invoke(PREVIEW_CHANNELS.send, {
      leaseId: request.leaseId,
      sessionId: request.sessionId,
      turnId: request.turnId,
      text: request.text,
      scenario: request.scenario
    }),
    cancel: (request) => ipc.invoke(PREVIEW_CHANNELS.cancel, {
      leaseId: request.leaseId,
      sessionId: request.sessionId,
      turnId: request.turnId
    }),
    close: (request) => ipc.invoke(PREVIEW_CHANNELS.close, { leaseId: request.leaseId }),
    createSession: async (request) => {
      const value = {
        leaseId: request.leaseId,
        requestId: request.requestId,
        title: request.title
      };
      if (!validCreateSession(value)) throw new Error("Invalid session creation");
      const result = await ipc.invoke(PREVIEW_CHANNELS.createSession, value);
      if (!validSessionSummary(result) || result.id !== sessionIdForRequest(value.requestId))
        throw new Error("Invalid session creation reply");
      return result;
    },
    renameSession: async (request) => {
      const value = {
        leaseId: request.leaseId,
        sessionId: request.sessionId,
        title: request.title
      };
      if (!validRenameSession(value)) throw new Error("Invalid session rename");
      const result = await ipc.invoke(PREVIEW_CHANNELS.renameSession, value);
      if (!validSessionSummary(result) || result.id !== value.sessionId || result.title !== normalizeSessionTitle(value.title))
        throw new Error("Invalid session rename reply");
      return result;
    },
    onEvent: (callback) => {
      const listener = (_event, payload) => {
        if (validPreviewEvent(payload)) callback(payload);
      };
      ipc.on(PREVIEW_CHANNELS.event, listener);
      return () => {
        ipc.off(PREVIEW_CHANNELS.event, listener);
      };
    }
  });
}

// src/shared/references/referenceSearchContract.ts
var REFERENCE_SEARCH_MODE = "temporary-metadata";
var SELECTED_REFERENCE_MODE = "selected-directory-metadata";
var REFERENCE_SEARCH_CHANNELS = {
  search: "desktop-reference:search",
  cancel: "desktop-reference:cancel",
  chooseDirectory: "desktop-reference:choose-directory",
  revokeDirectory: "desktop-reference:revoke-directory"
};
var REFERENCE_SEARCH_LIMIT = 20;
var record3 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys3 = (v, expected) => Object.keys(v).length === expected.length && expected.every((k) => Object.hasOwn(v, k));
var requestId = (v) => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
var validReferenceQuery = (v) => typeof v === "string" && v.length <= 200 && !v.includes("\0");
var validReferenceRelativePath = (v) => typeof v === "string" && v.length > 0 && v.length <= 1024 && !/[\\:]/.test(v) && !Array.from(v).some((char) => char.charCodeAt(0) < 32) && v.split("/").every((s) => !!s && s !== "." && s !== "..");
var validReferenceSearchRequest = (v) => record3(v) && (keys3(v, ["requestId", "query"]) || keys3(v, ["requestId", "query", "sourceId"]) && requestId(v.sourceId)) && requestId(v.requestId) && validReferenceQuery(v.query);
var validReferenceSearchCancel = (v) => record3(v) && keys3(v, ["requestId"]) && requestId(v.requestId);
var validReferenceDirectorySource = (v) => record3(v) && keys3(v, ["sourceId", "name"]) && requestId(v.sourceId) && validReferenceRelativePath(v.name) && !v.name.includes("/") && v.name.length <= 255;
var validReferenceDirectoryRevoke = (v) => record3(v) && keys3(v, ["sourceId"]) && requestId(v.sourceId);
var validReferenceSearchEntry = (v) => record3(v) && keys3(v, ["fileName", "relativePath", "size", "modifiedAt"]) && validReferenceRelativePath(v.relativePath) && typeof v.fileName === "string" && v.fileName.length <= 255 && v.fileName === v.relativePath.split("/").at(-1) && typeof v.size === "number" && Number.isSafeInteger(v.size) && v.size >= 0 && typeof v.modifiedAt === "string" && v.modifiedAt.length <= 40 && Number.isFinite(Date.parse(v.modifiedAt));
var validReferenceSearchResponse = (v) => record3(v) && (keys3(v, ["mode", "requestId", "entries"]) && v.mode === REFERENCE_SEARCH_MODE || keys3(v, ["mode", "requestId", "entries", "source", "truncated"]) && v.mode === SELECTED_REFERENCE_MODE && validReferenceDirectorySource(v.source) && typeof v.truncated === "boolean") && requestId(v.requestId) && Array.isArray(v.entries) && v.entries.length <= REFERENCE_SEARCH_LIMIT && Object.keys(v.entries).length === v.entries.length && Array.from(v.entries).every(validReferenceSearchEntry);
var referenceResponseMatchesRequest = (response, request) => response.requestId === request.requestId && (request.sourceId ? response.mode === SELECTED_REFERENCE_MODE && response.source.sourceId === request.sourceId : response.mode === REFERENCE_SEARCH_MODE);

// src/preload/preview/reference-search.ts
function createReferenceSearchAPI(ipc) {
  return Object.freeze({
    mode: REFERENCE_SEARCH_MODE,
    search: async (request) => {
      const payload = {
        requestId: request.requestId,
        query: request.query,
        ...request.sourceId === void 0 ? {} : { sourceId: request.sourceId }
      };
      if (!validReferenceSearchRequest(payload)) throw new Error("Invalid reference request");
      const result = await ipc.invoke(REFERENCE_SEARCH_CHANNELS.search, payload);
      if (!validReferenceSearchResponse(result) || !referenceResponseMatchesRequest(result, payload))
        throw new Error("Invalid reference response");
      return result;
    },
    cancel: async (request) => {
      const payload = { requestId: request.requestId };
      if (!validReferenceSearchCancel(payload)) throw new Error("Invalid reference cancel");
      await ipc.invoke(REFERENCE_SEARCH_CHANNELS.cancel, payload);
    },
    chooseDirectory: async () => {
      const result = await ipc.invoke(REFERENCE_SEARCH_CHANNELS.chooseDirectory);
      if (result !== null && !validReferenceDirectorySource(result))
        throw new Error("Invalid directory response");
      return result;
    },
    revokeDirectory: async (request) => {
      const payload = { sourceId: request.sourceId };
      if (!validReferenceDirectoryRevoke(payload)) throw new Error("Invalid directory revoke");
      await ipc.invoke(REFERENCE_SEARCH_CHANNELS.revokeDirectory, payload);
    }
  });
}

// src/shared/shell/contracts.ts
var SHELL_SCHEME = "raccoon-desktop";
var SHELL_HOST = "shell";
var SHELL_URL = `${SHELL_SCHEME}://${SHELL_HOST}/`;
var STATUS_CHANNEL = "desktop-shell:status";

// src/preload/index.ts
var api = Object.freeze({ getStatus: () => import_electron.ipcRenderer.invoke(STATUS_CHANNEL) });
import_electron.contextBridge.exposeInMainWorld("desktopShell", api);
import_electron.contextBridge.exposeInMainWorld("desktopConversation", createConversationAPI(import_electron.ipcRenderer));
import_electron.contextBridge.exposeInMainWorld("desktopReferenceSearch", createReferenceSearchAPI(import_electron.ipcRenderer));
