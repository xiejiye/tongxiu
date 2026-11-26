"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// scripts/runtime/runtime-probe-support.mjs
var runtime_probe_support_exports = {};
__export(runtime_probe_support_exports, {
  assertRuntimeTreeContained: () => assertRuntimeTreeContained,
  createProbeEnvironment: () => createProbeEnvironment,
  runtimeDigest: () => runtimeDigest,
  sandboxPolicy: () => sandboxPolicy,
  verifyRuntime: () => verifyRuntime
});
function createProbeEnvironment(profile2, inherited) {
  const env = {};
  for (const key of ["HOME", "USER", "LOGNAME", "LANG", "LC_ALL"]) {
    if (inherited[key] !== void 0) env[key] = inherited[key];
  }
  return {
    ...env,
    PATH: "/usr/bin:/bin",
    BOX_AGENT_HOME: profile2,
    TMPDIR: import_node_path.default.join(profile2, "tmp"),
    PYTHONDONTWRITEBYTECODE: "1",
    BOX_AGENT_SESSION_TRACE_ENABLED: "0"
  };
}
function sandboxPolicy(profile2, home) {
  return `(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath ${JSON.stringify(profile2)}) (literal "/dev/null"))
(deny file-read-data (subpath ${JSON.stringify(home)}))`;
}
function visitRuntimeFiles(directory, onFile) {
  const root = import_node_fs.default.realpathSync(directory);
  function visit(current) {
    for (const name of import_node_fs.default.readdirSync(current).sort()) {
      const file = import_node_path.default.join(current, name);
      const stat = import_node_fs.default.lstatSync(file);
      const relative = import_node_path.default.relative(root, file).split(import_node_path.default.sep).join("/");
      if (stat.isSymbolicLink()) {
        import_strict.default.ok(inside(root, import_node_fs.default.realpathSync(file)), "Symlink points outside runtime");
      } else if (stat.isDirectory()) visit(file);
      else import_strict.default.ok(stat.isFile(), "Runtime contains a non-file entry");
      if (!stat.isDirectory()) onFile?.(file, stat, relative);
    }
  }
  visit(root);
}
function assertRuntimeTreeContained(directory) {
  visitRuntimeFiles(directory);
}
function runtimeDigest(directory) {
  const hash = (0, import_node_crypto2.createHash)("sha256");
  visitRuntimeFiles(directory, (file, stat, relative) => {
    hash.update(
      JSON.stringify(
        stat.isSymbolicLink() ? [relative, "link", import_node_fs.default.readlinkSync(file)] : [
          relative,
          "file",
          stat.mode & 511,
          (0, import_node_crypto2.createHash)("sha256").update(import_node_fs.default.readFileSync(file)).digest("hex")
        ]
      )
    );
  });
  return hash.digest("hex");
}
function verifyRuntime(directory, expectedDigest) {
  import_strict.default.ok(import_node_path.default.isAbsolute(directory), "Runtime directory must be absolute");
  import_strict.default.match(
    expectedDigest ?? "",
    /^[a-f0-9]{64}$/,
    "An explicit runtime fingerprint is required"
  );
  import_strict.default.equal(runtimeDigest(directory), expectedDigest, "Runtime fingerprint mismatch");
  const root = import_node_fs.default.realpathSync(directory);
  const manifest = JSON.parse(import_node_fs.default.readFileSync(import_node_path.default.join(root, "manifest.json"), "utf8"));
  import_strict.default.ok(
    manifest.platform === "darwin" && manifest.arch === process.arch,
    "Runtime platform mismatch"
  );
  import_strict.default.ok(
    manifest.name === "box-agent" && manifest.mode === "standalone" && manifest.entry === "bin/box-agent-acp",
    "Unexpected runtime manifest"
  );
  import_strict.default.equal(manifest.version, "0.9.8", "This probe is scoped to Box 0.9.8");
  import_strict.default.equal(import_node_fs.default.readFileSync(import_node_path.default.join(root, "VERSION"), "utf8").trim(), manifest.version);
  const entry = import_node_fs.default.realpathSync(import_node_path.default.join(root, manifest.entry));
  import_strict.default.ok(inside(root, entry), "Entry points outside runtime");
  import_node_fs.default.accessSync(entry, import_node_fs.default.constants.X_OK);
  return { root, entry, version: manifest.version };
}
var import_strict, import_node_crypto2, import_node_fs, import_node_path, inside;
var init_runtime_probe_support = __esm({
  "scripts/runtime/runtime-probe-support.mjs"() {
    "use strict";
    import_strict = __toESM(require("node:assert/strict"), 1);
    import_node_crypto2 = require("node:crypto");
    import_node_fs = __toESM(require("node:fs"), 1);
    import_node_path = __toESM(require("node:path"), 1);
    inside = (root, candidate) => {
      const relative = import_node_path.default.relative(root, candidate);
      return relative === "" || !relative.startsWith(`..${import_node_path.default.sep}`) && relative !== ".." && !import_node_path.default.isAbsolute(relative);
    };
  }
});

// src/main/index.ts
var import_node_fs4 = require("node:fs");
var import_promises5 = require("node:fs/promises");
var import_node_os3 = require("node:os");
var import_node_path10 = __toESM(require("node:path"));
var import_electron2 = require("electron");

// src/main/preview/liveWorkspace.ts
var import_node_crypto5 = require("node:crypto");
var import_node_path5 = __toESM(require("node:path"));

// src/main/preview/hostedModelRelay.ts
var import_node_crypto = require("node:crypto");
var import_node_http = require("node:http");
var import_node_https = require("node:https");
var UPSTREAM = "https://xiaohuanxiong.com/api/web/llm/v2/chat/completions";
var MAX_BYTES = 1024 * 1024;
function reply(response, status, type = "relay-error") {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, { "content-type": "application/json" });
  response.end(
    JSON.stringify({ error: { message: `Approved model request failed (HTTP ${status})`, type } })
  );
}
function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks2 = [];
    let size = 0;
    const cleanup = () => {
      request.off("data", data);
      request.off("end", end);
      request.off("aborted", abort);
      request.off("error", abort);
    };
    const data = (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        cleanup();
        request.resume();
        reject(new Error("too-large"));
      } else chunks2.push(chunk);
    };
    const end = () => {
      cleanup();
      resolve(Buffer.concat(chunks2));
    };
    const abort = () => {
      cleanup();
      reject(new Error("aborted"));
    };
    request.on("data", data);
    request.once("end", end);
    request.once("aborted", abort);
    request.once("error", abort);
  });
}
async function startHostedModelRelay(config, requestUpstream = import_node_https.request) {
  if (!/^[A-Za-z0-9_.:/-]{1,200}$/.test(config.model) || !config.token || /[\r\n]/.test(config.token))
    throw new Error("Invalid hosted model credentials");
  const model = config.model, upstreamToken = config.token;
  const token = (0, import_node_crypto.randomBytes)(32).toString("hex");
  const agent = new import_node_https.Agent({ keepAlive: false });
  const expectedAuthorization = Buffer.from(`Bearer ${token}`);
  const upstreams = /* @__PURE__ */ new Set();
  const tasks = /* @__PURE__ */ new Set();
  let closing = false, disposal;
  async function serve(incoming, response) {
    const authorization = Buffer.from(incoming.headers.authorization || "");
    if (closing || authorization.length !== expectedAuthorization.length || !(0, import_node_crypto.timingSafeEqual)(authorization, expectedAuthorization)) {
      incoming.resume();
      reply(response, 401);
      return;
    }
    if (incoming.headers.origin || incoming.method !== "POST" || incoming.url !== "/v1/chat/completions") {
      incoming.resume();
      reply(response, 404);
      return;
    }
    if (upstreams.size >= 2) {
      incoming.resume();
      reply(response, 429);
      return;
    }
    let body;
    try {
      body = await readBody(incoming);
    } catch (error) {
      reply(response, error instanceof Error && error.message === "too-large" ? 413 : 400);
      return;
    }
    if (closing || response.destroyed) return;
    if (upstreams.size >= 2) {
      reply(response, 429);
      return;
    }
    try {
      const value = JSON.parse(body.toString());
      if (!value || value.model !== model) {
        reply(response, 400, "model-mismatch");
        return;
      }
      if (!Array.isArray(value.messages)) {
        reply(response, 400, "invalid-messages");
        return;
      }
      if (value.tools !== void 0 && (!Array.isArray(value.tools) || value.tools.length !== 0)) {
        reply(response, 400, "tools-disabled");
        return;
      }
    } catch {
      reply(response, 400);
      return;
    }
    await new Promise((resolve) => {
      const upstream = requestUpstream(
        UPSTREAM,
        {
          method: "POST",
          agent,
          headers: { "content-type": "application/json", authorization: `Bearer ${upstreamToken}` }
        },
        (result) => {
          const status = result.statusCode ?? 502;
          if (status !== 200) {
            reply(response, status >= 400 && status <= 599 ? status : 502, "provider-http-error");
            result.resume();
          } else {
            response.writeHead(200, {
              "content-type": result.headers["content-type"] || "application/json",
              "cache-control": "no-store"
            });
            let bytes = 0;
            result.on("data", (chunk) => {
              bytes += chunk.length;
              if (bytes > MAX_BYTES) {
                upstream.destroy();
                response.destroy();
              }
            });
            result.pipe(response);
          }
          result.once("error", () => {
            response.destroy();
          });
          result.once("close", resolve);
        }
      );
      upstreams.add(upstream);
      const close = () => {
        if (!response.writableEnded) upstream.destroy();
      };
      response.once("close", close);
      upstream.on("error", () => {
        reply(response, 502);
        resolve();
      });
      upstream.once("close", () => {
        upstreams.delete(upstream);
        response.off("close", close);
        resolve();
      });
      upstream.setTimeout(65e3, () => upstream.destroy(new Error("Hosted model timeout")));
      upstream.end(body);
    });
  }
  const server = (0, import_node_http.createServer)((request, response) => {
    const task = serve(request, response).catch(() => {
      reply(response, 502);
    });
    tasks.add(task);
    void task.finally(() => tasks.delete(task));
  });
  server.requestTimeout = 1e4;
  server.headersTimeout = 5e3;
  server.maxConnections = 4;
  await new Promise((resolve, reject) => {
    const error = (cause) => reject(cause);
    server.once("error", error);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", error);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback address");
  return {
    apiBase: `http://127.0.0.1:${address.port}/v1`,
    token,
    port: address.port,
    close() {
      closing = true;
      disposal ??= (async () => {
        const closed = new Promise(
          (resolve, reject) => server.close((error) => error ? reject(error) : resolve())
        );
        for (const request of upstreams) request.destroy();
        server.closeAllConnections();
        await Promise.all([closed, Promise.allSettled([...tasks])]);
        agent.destroy();
      })();
      return disposal;
    }
  };
}

// src/main/preview/liveProfile.ts
var import_node_crypto3 = require("node:crypto");
var import_node_fs2 = __toESM(require("node:fs"));
var import_node_os = __toESM(require("node:os"));
var import_node_path2 = __toESM(require("node:path"));
var uuid = (value) => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
function readPrivateLiveFile(file) {
  const before = import_node_fs2.default.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size > 1024n * 1024n || (before.mode & 0o077n) !== 0n || before.uid !== BigInt(process.getuid()))
    throw new Error("Invalid private live file");
  const bytes = import_node_fs2.default.readFileSync(file);
  const after = import_node_fs2.default.lstatSync(file, { bigint: true });
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs)
    throw new Error("Live file changed while reading");
  return bytes;
}
async function liveNetworkPolicy(agentRoot, profile2, home, port) {
  const { sandboxPolicy: sandboxPolicy2 } = await Promise.resolve().then(() => (init_runtime_probe_support(), runtime_probe_support_exports));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid relay port");
  return `${sandboxPolicy2(agentRoot, home)}
(deny file-read-data (subpath ${JSON.stringify(profile2)}))
(allow file-read-data (subpath ${JSON.stringify(agentRoot)}))
(allow network-outbound (remote tcp ${JSON.stringify(`localhost:${port}`)}))`;
}
async function loadLiveProfile(profilePath) {
  const { createProbeEnvironment: createProbeEnvironment2, verifyRuntime: verifyRuntime2 } = await Promise.resolve().then(() => (init_runtime_probe_support(), runtime_probe_support_exports));
  if (process.platform !== "darwin")
    throw new Error("Isolated live preview currently requires macOS");
  if (!import_node_path2.default.isAbsolute(profilePath)) throw new Error("Explicit live profile required");
  const identity2 = import_node_fs2.default.lstatSync(profilePath);
  const profile2 = import_node_fs2.default.realpathSync(profilePath), home = import_node_fs2.default.realpathSync(import_node_os.default.homedir());
  if (!identity2.isDirectory() || identity2.isSymbolicLink() || (identity2.mode & 63) !== 0 || identity2.uid !== process.getuid() || profile2 === import_node_path2.default.parse(profile2).root || profile2 === home || profile2.startsWith(`${home}${import_node_path2.default.sep}`))
    throw new Error("A new private test profile outside the personal home is required");
  let descriptor;
  try {
    descriptor = JSON.parse(
      readPrivateLiveFile(import_node_path2.default.join(profile2, "desktop-live.json")).toString()
    );
  } catch {
    throw new Error("Invalid live profile descriptor");
  }
  const keys4 = [
    "schema",
    "apiBase",
    "model",
    "runtimeDirectory",
    "runtimeDigest",
    "credentialDigest",
    "sessions"
  ];
  if (!descriptor || Object.keys(descriptor).length !== keys4.length || !keys4.every((key) => Object.hasOwn(descriptor, key)) || descriptor.schema !== 1 || descriptor.apiBase !== "https://xiaohuanxiong.com/api/web/llm/v2" || typeof descriptor.model !== "string" || !/^[A-Za-z0-9_.:/-]{1,200}$/.test(descriptor.model) || !uuid(descriptor.sessions?.scratch) || !uuid(descriptor.sessions?.history) || descriptor.sessions.scratch === descriptor.sessions.history || Object.keys(descriptor.sessions).length !== 2)
    throw new Error("Invalid live profile descriptor");
  const secretBytes = readPrivateLiveFile(import_node_path2.default.join(profile2, "host-model.json"));
  if ((0, import_node_crypto3.createHash)("sha256").update(secretBytes).digest("hex") !== descriptor.credentialDigest)
    throw new Error("Live credentials changed");
  let credentials;
  try {
    credentials = JSON.parse(secretBytes.toString());
  } catch {
    throw new Error("Invalid live credentials");
  }
  if (credentials?.model !== descriptor.model || typeof credentials.token !== "string" || !credentials.token || /[\r\n]/.test(credentials.token))
    throw new Error("Invalid live credentials");
  const agentRoot = import_node_path2.default.join(profile2, "agent");
  for (const item of [
    agentRoot,
    ...["config", "workspace", "tmp"].map((name) => import_node_path2.default.join(agentRoot, name))
  ]) {
    const stat = import_node_fs2.default.lstatSync(item);
    if (!stat.isDirectory() || stat.isSymbolicLink() || import_node_fs2.default.realpathSync(item) !== item || (stat.mode & 63) !== 0)
      throw new Error("Invalid isolated agent directory");
  }
  const runtime = verifyRuntime2(descriptor.runtimeDirectory, descriptor.runtimeDigest);
  if (runtime.root.startsWith(`${home}${import_node_path2.default.sep}`))
    throw new Error("Test runtime cannot read from personal home");
  import_node_fs2.default.accessSync("/usr/bin/sandbox-exec", import_node_fs2.default.constants.X_OK);
  const lock = import_node_path2.default.join(profile2, "desktop.lock");
  const fd = import_node_fs2.default.openSync(lock, "wx", 384);
  const lockIdentity = import_node_fs2.default.fstatSync(fd);
  import_node_fs2.default.writeFileSync(fd, String(process.pid));
  let released = false;
  return {
    profile: profile2,
    agentRoot,
    home,
    runtime,
    model: descriptor.model,
    token: credentials.token,
    sessions: descriptor.sessions,
    environment: createProbeEnvironment2(agentRoot, process.env),
    release() {
      if (released) return;
      released = true;
      import_node_fs2.default.closeSync(fd);
      const current = import_node_fs2.default.lstatSync(lock);
      if (current.dev !== lockIdentity.dev || current.ino !== lockIdentity.ino || !current.isFile())
        throw new Error("Live profile lock replaced");
      import_node_fs2.default.unlinkSync(lock);
    }
  };
}
function writeLiveAgentConfig(profile2, relay) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(relay.apiBase) || !/^[a-f0-9]{64}$/.test(relay.token))
    throw new Error("Invalid owned relay");
  const config = {
    api_base: relay.apiBase,
    api_key: relay.token,
    model: profile2.model,
    provider: "openai",
    max_output_tokens: 2048,
    context_window: 32e3,
    timeout: 60,
    enable_memory: false,
    enable_memory_extraction: false,
    memory_maintainer_enabled: false,
    hooks: [],
    tools: {
      enable_file_tools: false,
      enable_bash: false,
      enable_todo: false,
      enable_plan: false,
      enable_sub_agent: false,
      enable_skills: false,
      enable_mcp: false,
      allow_full_access: false
    }
  };
  const target = import_node_path2.default.join(profile2.agentRoot, "config", "config.yaml");
  if (import_node_fs2.default.existsSync(target)) readPrivateLiveFile(target);
  const fd = import_node_fs2.default.openSync(
    target,
    import_node_fs2.default.constants.O_WRONLY | import_node_fs2.default.constants.O_CREAT | import_node_fs2.default.constants.O_TRUNC | import_node_fs2.default.constants.O_NOFOLLOW,
    384
  );
  try {
    import_node_fs2.default.writeFileSync(fd, JSON.stringify(config));
    import_node_fs2.default.fsyncSync(fd);
  } finally {
    import_node_fs2.default.closeSync(fd);
  }
}

// src/main/preview/liveTranscript.ts
var import_node_crypto4 = require("node:crypto");
var import_node_fs3 = __toESM(require("node:fs"));
var import_node_path3 = __toESM(require("node:path"));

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

// src/shared/conversation/liveConversationHistory.ts
function emptyLiveHistory() {
  return {
    activeSessionId: "scratch",
    sessions: [
      { id: "scratch", title: "\u672C\u5730\u4F1A\u8BDD A", turns: [], draft: null },
      { id: "history", title: "\u672C\u5730\u4F1A\u8BDD B", turns: [], draft: null }
    ]
  };
}
var record = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys = (v, required, optional = []) => required.every((k) => Object.hasOwn(v, k)) && Object.keys(v).every((k) => required.includes(k) || optional.includes(k));
function validLiveHistory(value) {
  if (!record(value) || !keys(value, ["activeSessionId", "sessions"]) || value.activeSessionId !== "scratch" || !Array.isArray(value.sessions) || value.sessions.length < 2 || value.sessions.length > MAX_CONVERSATION_SESSIONS || Object.keys(value.sessions).length !== value.sessions.length)
    return false;
  let count = 0;
  const ids = /* @__PURE__ */ new Set();
  const sessions = /* @__PURE__ */ new Set();
  return Array.from(value.sessions).every((session2, index) => {
    if (!record(session2) || !keys(session2, ["id", "title", "turns", "draft"]) || !validSessionId(session2.id) || index < 2 && session2.id !== (index === 0 ? "scratch" : "history") || sessions.has(session2.id) || typeof session2.title !== "string" || normalizeSessionTitle(session2.title) !== session2.title || session2.draft !== null || !Array.isArray(session2.turns) || session2.turns.length > 100 || Object.keys(session2.turns).length !== session2.turns.length)
      return false;
    sessions.add(session2.id);
    count += session2.turns.length;
    return count <= 100 && Array.from(session2.turns).every((turn) => {
      if (!record(turn) || !keys(turn, ["id", "user", "assistant", "status"], ["error"]) || typeof turn.id !== "string" || !/^[a-zA-Z0-9_.-]{1,160}$/.test(turn.id) || ids.has(turn.id) || typeof turn.user !== "string" || !turn.user.trim() || turn.user.length > 8e3 || typeof turn.assistant !== "string" || turn.assistant.length > 64e3 || !["streaming", "complete", "stopped", "failed"].includes(turn.status) || Object.hasOwn(turn, "error") && (typeof turn.error !== "string" || turn.error.length > 500))
        return false;
      ids.add(turn.id);
      return true;
    });
  });
}

// src/main/preview/liveTranscript.ts
function createLiveTranscript(profile2) {
  const file = import_node_path3.default.join(profile2.profile, "ui-history.json");
  let history = emptyLiveHistory();
  let bindings = { ...profile2.sessions };
  let uncertain = false;
  const requireHealthy = () => {
    if (uncertain) throw new Error("Display commit was not confirmed; restart this test profile");
  };
  const validBindings = (value, snapshot) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record6 = value;
    return record6.scratch === profile2.sessions.scratch && record6.history === profile2.sessions.history && Object.keys(record6).length === snapshot.sessions.length && new Set(Object.values(record6)).size === snapshot.sessions.length && snapshot.sessions.every(
      (s) => Object.hasOwn(record6, s.id) && typeof record6[s.id] === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
        record6[s.id]
      )
    );
  };
  if (!validBindings(bindings, history)) throw new Error("Invalid initial session bindings");
  const agentSessions = import_node_path3.default.join(profile2.profile, "agent", "sessions");
  if (!import_node_fs3.default.existsSync(file) && import_node_fs3.default.existsSync(agentSessions)) {
    const stat = import_node_fs3.default.lstatSync(agentSessions);
    if (stat.isSymbolicLink() || !stat.isDirectory() || import_node_fs3.default.realpathSync(agentSessions) !== agentSessions || import_node_fs3.default.readdirSync(agentSessions).length)
      throw new Error("Agent context exists without display history; use a new test profile");
  }
  if (import_node_fs3.default.existsSync(file)) {
    let saved;
    try {
      saved = JSON.parse(readPrivateLiveFile(file).toString());
    } catch {
      throw new Error("Invalid isolated display history");
    }
    if (!saved || Object.keys(saved).length !== 3 || saved.schema !== 1 || !validLiveHistory(saved.history) || !validBindings(saved.bindings, saved.history))
      throw new Error("Display history does not match this profile");
    history = saved.history;
    bindings = saved.bindings;
  }
  const save = (next, nextBindings = bindings) => {
    requireHealthy();
    if (!validLiveHistory(next) || !validBindings(nextBindings, next))
      throw new Error("Display history limit or shape rejected");
    const data = JSON.stringify({ schema: 1, bindings: nextBindings, history: next });
    if (Buffer.byteLength(data) > 1024 * 1024) throw new Error("Display history is full");
    if (import_node_fs3.default.existsSync(file)) readPrivateLiveFile(file);
    const temporary = import_node_path3.default.join(profile2.profile, `.ui-history-${(0, import_node_crypto4.randomUUID)()}.tmp`);
    let renamed = false;
    let temporaryOwned = false;
    try {
      const fd = import_node_fs3.default.openSync(temporary, "wx", 384);
      temporaryOwned = true;
      try {
        import_node_fs3.default.writeFileSync(fd, data);
        import_node_fs3.default.fsyncSync(fd);
      } finally {
        import_node_fs3.default.closeSync(fd);
      }
      import_node_fs3.default.renameSync(temporary, file);
      renamed = true;
      const directory = import_node_fs3.default.openSync(profile2.profile, "r");
      try {
        import_node_fs3.default.fsyncSync(directory);
      } finally {
        import_node_fs3.default.closeSync(directory);
      }
      history = next;
      bindings = nextBindings;
    } catch (error) {
      if (renamed) uncertain = true;
      throw error;
    } finally {
      if (temporaryOwned && import_node_fs3.default.existsSync(temporary)) import_node_fs3.default.unlinkSync(temporary);
    }
  };
  const active = (id) => {
    requireHealthy();
    const turn = history.sessions.flatMap((s) => s.turns).find((t) => t.id === id);
    if (!turn || turn.status !== "streaming") throw new Error("Unknown active display turn");
    return turn;
  };
  const catalog = {
    get(id) {
      requireHealthy();
      const session2 = history.sessions.find((s) => s.id === id);
      return session2 ? { id: session2.id, title: session2.title } : void 0;
    },
    create(requestId2, title) {
      requireHealthy();
      const id = sessionIdForRequest(requestId2), name = normalizeSessionTitle(title);
      if (!name) throw new Error("Invalid session title");
      const existing = catalog.get(id);
      if (existing) return existing;
      if (history.sessions.length >= MAX_CONVERSATION_SESSIONS)
        throw new Error("Session limit reached");
      const next = structuredClone(history);
      next.sessions.push({ id, title: name, turns: [], draft: null });
      save(next, { ...bindings, [id]: (0, import_node_crypto4.randomUUID)() });
      return { id, title: name };
    },
    rename(id, title) {
      requireHealthy();
      const existing = catalog.get(id), name = normalizeSessionTitle(title);
      if (!existing || !name) throw new Error("Unknown session or invalid title");
      if (existing.title === name) return existing;
      const next = structuredClone(history);
      next.sessions.find((s) => s.id === id).title = name;
      save(next);
      return { id: existing.id, title: name };
    }
  };
  return {
    catalog,
    productSessionId(id) {
      if (!catalog.get(id)) throw new Error("Unknown live session");
      return bindings[id];
    },
    begin(sessionId, id, user) {
      if (!catalog.get(sessionId)) throw new Error("Unknown live session");
      const next = structuredClone(history);
      next.sessions.find((s) => s.id === sessionId).turns.push({ id, user, assistant: "", status: "streaming" });
      save(next);
    },
    append(id, text) {
      const turn = active(id);
      if (typeof text !== "string" || turn.assistant.length + text.length > 64e3)
        throw new Error("Display text limit exceeded");
      turn.assistant += text;
    },
    finish(id, status) {
      active(id);
      const next = structuredClone(history), turn = next.sessions.flatMap((s) => s.turns).find((t) => t.id === id);
      turn.status = status;
      if (status === "failed") turn.error = "\u672C\u5730\u8BF7\u6C42\u672A\u6B63\u5E38\u5B8C\u6210\uFF0C\u5DF2\u6536\u5230\u7684\u5185\u5BB9\u4FDD\u7559\u3002";
      save(next);
    },
    rollback(id) {
      active(id);
      const next = structuredClone(history);
      for (const session2 of next.sessions) session2.turns = session2.turns.filter((t) => t.id !== id);
      save(next);
    },
    snapshot() {
      requireHealthy();
      const snapshot = structuredClone(history);
      for (const session2 of snapshot.sessions)
        for (const turn of session2.turns)
          if (turn.status === "streaming") {
            turn.status = "failed";
            turn.error = "\u4E0A\u6B21\u8BF7\u6C42\u672A\u786E\u8BA4\u7ED3\u675F\uFF1B\u6B64\u5904\u4EC5\u6062\u590D\u754C\u9762\u8BB0\u5F55\u3002";
          }
      return snapshot;
    }
  };
}

// src/main/agent/acpJsonLines.ts
var import_node_util = require("node:util");
var AcpJsonLines = class {
  constructor(maxBytes) {
    this.maxBytes = maxBytes;
  }
  buffer = Buffer.alloc(0);
  length = 0;
  decoder = new import_node_util.TextDecoder("utf-8", { fatal: true });
  get hasPartialFrame() {
    return this.length > 0;
  }
  reset() {
    this.buffer = Buffer.alloc(0);
    this.length = 0;
  }
  feed(chunk, consume) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? chunk.length : newline;
      const size = this.length + end - start;
      if (size > this.maxBytes) throw new Error("ACP frame exceeds byte limit");
      if (size > this.buffer.length) {
        const capacity = Math.min(this.maxBytes, Math.max(size, this.buffer.length * 2, 4096));
        const next = Buffer.allocUnsafe(capacity);
        this.buffer.copy(next, 0, 0, this.length);
        this.buffer = next;
      }
      chunk.copy(this.buffer, this.length, start, end);
      this.length = size;
      if (newline < 0) return;
      let text;
      try {
        text = this.decoder.decode(this.buffer.subarray(0, this.length));
      } catch {
        throw new Error("Invalid ACP UTF-8 frame");
      }
      this.length = 0;
      if (text.trim()) {
        let message;
        try {
          message = JSON.parse(text);
        } catch {
          throw new Error("Invalid ACP JSON frame");
        }
        if (!consume(message)) return;
      }
      start = newline + 1;
    }
  }
};

// src/shared/agent/acpTextAdapter.ts
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function normalizeErrorCode(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return void 0;
  const text = value.trim();
  const numeric = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(numeric) ? numeric : text;
}
function resolveAcpPromptOutcome(result) {
  if (!isRecord(result)) return { status: "unknown" };
  if (result._meta != null && !isRecord(result._meta)) return { status: "unknown" };
  const meta = isRecord(result._meta) ? result._meta : {};
  const last = meta.lastStopReason;
  const stop = result.stopReason;
  if (meta.ok === false || meta.runStatus === "error" || last === "error") {
    const code = normalizeErrorCode(meta.errorCode ?? meta.error_code);
    const rawCategory = meta.errorCategory ?? meta.error_category;
    const category = typeof rawCategory === "string" ? rawCategory.trim() : "";
    return {
      status: "failed",
      source: "agent",
      message: typeof meta.error === "string" && meta.error.trim() ? meta.error.trim() : "\u672C\u5730 Agent \u6267\u884C\u5931\u8D25",
      ...code !== void 0 ? { code } : {},
      ...category ? { category } : {}
    };
  }
  if (stop === "cancelled" || last === "cancelled") return { status: "cancelled" };
  if (stop === "max_tokens" || stop === "max_turn_requests")
    return { status: "limited", reason: stop };
  if (last === "max_tokens") return { status: "limited", reason: "max_tokens" };
  if (last === "max_steps") return { status: "limited", reason: "max_turn_requests" };
  if (stop === "refusal") return { status: "refused" };
  const paused = meta.paused === true || meta.runStatus === "paused" || last === "checkpoint_paused";
  const waiting = meta.runStatus === "waiting_for_user" || last === "waiting_for_user";
  if (paused && waiting) return { status: "unknown" };
  if (paused) return { status: "paused" };
  if (waiting) return { status: "waiting_for_user" };
  const noError = meta.error == null || typeof meta.error === "string" && !meta.error.trim();
  if (stop === "end_turn" && meta.ok === true && meta.completed === true && meta.runStatus === "completed" && last === "end_turn" && meta.paused === false && noError) {
    return { status: "completed" };
  }
  return { status: "unknown" };
}
function adaptAcpTextMessage(message, connectionEpoch, binding) {
  if (!binding || !Number.isSafeInteger(binding.epoch) || binding.epoch < 0 || connectionEpoch !== binding.epoch || !isNonEmptyString(binding.sessionId) || !isNonEmptyString(binding.acpSessionId) || !isNonEmptyString(binding.turnId) || !(isNonEmptyString(binding.requestId) || Number.isSafeInteger(binding.requestId)))
    return null;
  if (!isRecord(message) || message.jsonrpc !== "2.0") return null;
  const identity2 = { epoch: binding.epoch, sessionId: binding.sessionId, turnId: binding.turnId };
  if (Object.hasOwn(message, "method")) {
    if (Object.hasOwn(message, "id") || message.method !== "session/update") return null;
    const params = message.params;
    if (!isRecord(params) || params.sessionId !== binding.acpSessionId) return null;
    const update = params.update;
    if (!isRecord(update) || update.sessionUpdate !== "agent_message_chunk") return null;
    const content = update.content;
    if (!isRecord(content) || content.type !== "text" || typeof content.text !== "string")
      return null;
    return { ...identity2, kind: "text", text: content.text };
  }
  if (message.id !== binding.requestId) return null;
  const hasResult = Object.hasOwn(message, "result");
  const hasError = Object.hasOwn(message, "error");
  let outcome = { status: "unknown" };
  if (hasResult && !hasError) outcome = resolveAcpPromptOutcome(message.result);
  if (hasError && !hasResult) {
    const error = message.error;
    if (isRecord(error) && typeof error.code === "number" && Number.isSafeInteger(error.code) && typeof error.message === "string") {
      outcome = {
        status: "failed",
        source: "rpc",
        code: error.code,
        message: error.message.trim() || "ACP \u8BF7\u6C42\u5931\u8D25"
      };
    }
  }
  return { ...identity2, kind: "outcome", outcome };
}

// src/main/agent/acpConnection.ts
var isRecord2 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var isId = (value) => typeof value === "string" || Number.isSafeInteger(value);
var asError = (value) => value instanceof Error ? value : new Error("ACP connection failed");
var AcpConnection = class {
  epoch;
  options;
  maxBytes;
  requestTimeout;
  promptTimeout;
  cancelTimeout;
  lines;
  pending = /* @__PURE__ */ new Map();
  active = null;
  nextId = 0;
  failure = null;
  chunks = [];
  queuedBytes = 0;
  reading = false;
  constructor(options) {
    this.options = { ...options };
    this.epoch = options.epoch;
    this.maxBytes = options.maxFrameBytes ?? 32 * 1024 * 1024;
    this.requestTimeout = options.requestTimeoutMs ?? 3e4;
    this.promptTimeout = options.promptTimeoutMs ?? 36e5;
    this.cancelTimeout = options.cancelTimeoutMs ?? 8e3;
    if (!Number.isSafeInteger(this.epoch) || this.epoch < 0 || [this.maxBytes, this.requestTimeout, this.promptTimeout, this.cancelTimeout].some(
      (value) => !Number.isSafeInteger(value) || value <= 0
    ) || this.maxBytes > 32 * 1024 * 1024 || Math.max(this.requestTimeout, this.promptTimeout, this.cancelTimeout) > 2147483647) {
      throw new Error("Invalid ACP connection limits");
    }
    if (options.stdout.destroyed || options.stdout.readableEnded || !options.stdout.readable || options.stdin.destroyed || options.stdin.writableEnded || !options.stdin.writable || options.stderr && (options.stderr.destroyed || options.stderr.readableEnded || !options.stderr.readable)) {
      throw new Error("ACP pipes are closed");
    }
    this.lines = new AcpJsonLines(this.maxBytes);
    this.observe(options.stdout, this.readStdout, true);
    this.observe(options.stdin, void 0, true);
    if (options.stderr)
      this.observe(
        options.stderr,
        (chunk) => {
          if (this.failure) return;
          if (!(chunk instanceof Uint8Array))
            return this.close(new Error("ACP stderr must be bytes"));
          try {
            this.options.onStderr?.(chunk);
          } catch (error) {
            this.close(asError(error));
          }
        },
        false
      );
    options.stdout.once("end", this.stdoutEnded);
  }
  get status() {
    return this.failure ? "closed" : this.active ? this.active.cancelling ? "cancelling" : "running" : "idle";
  }
  get pendingCount() {
    return this.pending.size;
  }
  get closeError() {
    return this.failure;
  }
  async request(method, params) {
    this.assertAvailable();
    if (method !== "initialize" && method !== "session/new")
      throw new Error("Unsupported ACP request method");
    const id = ++this.nextId;
    const bytes = this.encode({ jsonrpc: "2.0", id, method, params });
    const result = this.register(id, this.requestTimeout, (message) => {
      if (isRecord2(message.error)) {
        throw Object.assign(new Error(message.error.message), {
          code: message.error.code
        });
      }
      return message.result;
    });
    this.write(bytes);
    return result;
  }
  startPrompt(params) {
    this.assertAvailable();
    if (this.active) throw new Error("ACP prompt already in flight");
    if ([params.sessionId, params.acpSessionId, params.turnId, params.text].some(
      (value) => typeof value !== "string" || !value.trim()
    )) {
      throw new Error("Invalid ACP prompt binding or text");
    }
    const requestId2 = ++this.nextId;
    const binding = {
      epoch: this.epoch,
      sessionId: params.sessionId,
      acpSessionId: params.acpSessionId,
      turnId: params.turnId,
      requestId: requestId2
    };
    const bytes = this.encode({
      jsonrpc: "2.0",
      id: requestId2,
      method: "session/prompt",
      params: {
        sessionId: binding.acpSessionId,
        prompt: [{ type: "text", text: params.text }],
        _meta: { turn_id: binding.turnId }
      }
    });
    const result = this.register(requestId2, this.promptTimeout, (message) => {
      const event = adaptAcpTextMessage(message, this.epoch, binding);
      if (!event || event.kind !== "outcome") throw new Error("Uncorrelated ACP prompt response");
      this.emit(event);
      return event.outcome;
    });
    this.active = { binding, result, cancelling: false };
    this.write(bytes);
    return { requestId: requestId2, result };
  }
  cancel() {
    if (this.failure) return Promise.reject(new Error("ACP connection is closed"));
    const run = this.active;
    if (!run) return Promise.resolve(null);
    if (!run.cancelling) {
      run.cancelling = true;
      run.cancelTimer = setTimeout(
        () => this.close(new Error("ACP cancel timed out")),
        this.cancelTimeout
      );
      this.write(
        this.encode({
          jsonrpc: "2.0",
          method: "session/cancel",
          params: { sessionId: run.binding.acpSessionId }
        })
      );
    }
    return run.result;
  }
  close(error = new Error("ACP connection is closed")) {
    if (this.failure) return;
    this.failure = error;
    if (this.active?.cancelTimer) clearTimeout(this.active.cancelTimer);
    this.active = null;
    this.lines.reset();
    this.chunks.length = 0;
    this.queuedBytes = 0;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(error);
    }
    this.pending.clear();
    for (const stream of [this.options.stdout, this.options.stdin, this.options.stderr])
      stream?.destroy();
    try {
      this.options.onClose?.(error);
    } catch {
    }
  }
  observe(stream, data, protocolPipe) {
    const failed = (error) => this.close(error);
    const closed = () => {
      stream.off("error", failed);
      if (data) stream.off("data", data);
      if (stream === this.options.stdout) stream.off("end", this.stdoutEnded);
      if (protocolPipe) this.close(new Error("ACP pipe closed"));
    };
    stream.on("error", failed);
    stream.once("close", closed);
    if (data) stream.on("data", data);
  }
  stdoutEnded = () => this.close(
    new Error(
      this.lines.hasPartialFrame ? "ACP stdout ended with a truncated frame" : "ACP stdout ended"
    )
  );
  readStdout = (chunk) => {
    if (this.failure) return;
    if (!(chunk instanceof Uint8Array)) return this.close(new Error("ACP stdout must be bytes"));
    if (this.queuedBytes + chunk.byteLength > 2 * this.maxBytes)
      return this.close(new Error("ACP receive queue exceeds byte limit"));
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    this.queuedBytes += chunk.byteLength;
    if (this.reading) return;
    this.reading = true;
    try {
      while (this.chunks.length && !this.failure) {
        const bytes = this.chunks.shift();
        this.queuedBytes -= bytes.length;
        this.lines.feed(bytes, (message) => {
          this.receive(message);
          return !this.failure;
        });
      }
    } catch (error) {
      this.close(asError(error));
    } finally {
      this.reading = false;
    }
  };
  receive(message) {
    if (!isRecord2(message) || message.jsonrpc !== "2.0") throw new Error("Invalid ACP RPC frame");
    if (Object.hasOwn(message, "method")) {
      if (typeof message.method !== "string" || !message.method)
        throw new Error("Invalid ACP RPC method");
      if (Object.hasOwn(message, "id")) {
        if (!isId(message.id)) throw new Error("Invalid ACP reverse request id");
        this.write(
          this.encode({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32601, message: "Unsupported ACP reverse request" }
          })
        );
      } else if (this.active && !this.active.cancelling) {
        const event = adaptAcpTextMessage(message, this.epoch, this.active.binding);
        if (event) this.emit(event);
      }
      return;
    }
    const hasResult = Object.hasOwn(message, "result"), hasError = Object.hasOwn(message, "error");
    if (!isId(message.id) || hasResult === hasError || hasError && (!isRecord2(message.error) || !Number.isSafeInteger(message.error.code) || typeof message.error.message !== "string")) {
      throw new Error("Invalid ACP RPC response");
    }
    const pending = typeof message.id === "number" ? this.pending.get(message.id) : void 0;
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (this.active?.binding.requestId === message.id) {
      clearTimeout(this.active.cancelTimer);
      this.active = null;
    }
    pending.receive(message);
  }
  emit(event) {
    if (this.failure) return;
    try {
      this.options.onEvent?.(event);
    } catch (error) {
      this.close(asError(error));
      throw error;
    }
  }
  register(id, timeout, convert) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close(new Error("ACP request timed out")), timeout);
      this.pending.set(id, {
        timer,
        reject,
        receive: (message) => {
          try {
            resolve(convert(message));
          } catch (error) {
            reject(asError(error));
          }
        }
      });
    });
  }
  assertAvailable() {
    if (this.failure) throw new Error("ACP connection is closed");
    if (this.pending.size >= 32) throw new Error("ACP pending request limit reached");
  }
  encode(message) {
    const bytes = Buffer.from(JSON.stringify(message));
    if (bytes.length > this.maxBytes) throw new Error("ACP frame exceeds byte limit");
    return Buffer.concat([bytes, Buffer.from("\n")]);
  }
  write(bytes) {
    if (this.failure) return;
    if (this.options.stdin.writableLength + bytes.length > 2 * (this.maxBytes + 1)) {
      this.close(new Error("ACP write buffer exceeds byte limit"));
      return;
    }
    try {
      this.options.stdin.write(bytes);
    } catch (error) {
      this.close(asError(error));
    }
  }
};

// src/main/agent/acpRuntimeSessions.ts
var record2 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var asError2 = (value) => value instanceof Error ? value : new Error("ACP turn failed");
var AcpRuntimeSessions = class {
  constructor(connection, host) {
    this.connection = connection;
    this.host = host;
  }
  handles = /* @__PURE__ */ new Map();
  usedTurns = /* @__PURE__ */ new Set();
  creating = false;
  disposed = false;
  active = null;
  get promptStatus() {
    return this.disposed ? "closed" : this.active ? this.active.cancelling ? "cancelling" : "running" : "idle";
  }
  async createSession(sessionId) {
    this.host.assertReady();
    if (typeof sessionId !== "string" || !sessionId.trim() || sessionId !== sessionId.trim())
      throw new Error("Invalid product session ID");
    this.assertIdle();
    this.creating = true;
    this.handles.delete(sessionId);
    try {
      const result = await this.connection.request("session/new", {
        cwd: this.host.cwd,
        mcpServers: [],
        _meta: { session_id: sessionId, ...this.host.textOnly ? { utility: true } : {} }
      });
      this.host.assertReady();
      if (!record2(result) || typeof result.sessionId !== "string" || !result.sessionId.trim() || [...this.handles.values()].includes(result.sessionId)) {
        const error = new Error("Invalid ACP session response");
        this.host.fail(error);
        throw error;
      }
      this.handles.set(sessionId, result.sessionId);
      return { epoch: this.host.epoch, sessionId, acpSessionId: result.sessionId };
    } finally {
      this.creating = false;
    }
  }
  startPrompt({ sessionId, turnId, text }) {
    this.host.assertReady();
    this.assertIdle();
    const acpSessionId = this.handles.get(sessionId);
    if (!acpSessionId) throw new Error("Unknown runtime session");
    if (typeof turnId !== "string" || !turnId.trim() || turnId !== turnId.trim() || typeof text !== "string" || !text.trim())
      throw new Error("Invalid turn ID or prompt text");
    if (this.usedTurns.has(turnId)) throw new Error("Runtime turn ID already used");
    let resolve, reject;
    const result = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    result.catch(() => {
    });
    const active = { sessionId, turnId, result, resolve, reject, cancelling: false };
    this.active = active;
    this.usedTurns.add(turnId);
    try {
      const wire = this.connection.startPrompt({ sessionId, acpSessionId, turnId, text });
      void wire.result.then(
        (outcome) => {
          try {
            this.host.assertReady();
          } catch (error) {
            void this.rejectAfterCleanup(active, asError2(error));
            return;
          }
          if (this.active === active) this.active = null;
          active.resolve(outcome);
        },
        (error) => this.rejectAfterCleanup(active, asError2(error))
      );
      return { epoch: this.host.epoch, sessionId, turnId, requestId: wire.requestId, result };
    } catch (error) {
      this.active = null;
      this.usedTurns.delete(turnId);
      active.reject(asError2(error));
      throw error;
    }
  }
  cancelPrompt({
    sessionId,
    turnId
  }) {
    this.host.assertReady();
    const active = this.active;
    if (!active) return Promise.resolve(null);
    if (active.sessionId !== sessionId || active.turnId !== turnId)
      throw new Error("Cancel does not match the active turn");
    if (!active.cancelling) {
      active.cancelling = true;
      void this.connection.cancel().catch(() => {
      });
    }
    return active.result;
  }
  receive(event) {
    const active = this.active;
    if (this.disposed || !active || active.cancelling || event.kind !== "text" || event.epoch !== this.host.epoch || event.sessionId !== active.sessionId || event.turnId !== active.turnId)
      return;
    this.host.assertReady();
    this.host.onText?.(event);
  }
  dispose() {
    this.disposed = true;
    this.handles.clear();
    this.usedTurns.clear();
  }
  assertIdle() {
    if (this.creating || this.active) throw new Error("ACP operation already in flight");
  }
  async rejectAfterCleanup(active, error) {
    this.host.fail(error);
    try {
      await this.host.closed;
    } catch (cleanupError) {
      error = asError2(cleanupError);
    }
    if (this.active === active) this.active = null;
    active.reject(error);
  }
};

// src/main/agent/ownedProcess.ts
var import_node_child_process = require("node:child_process");
var import_node_path4 = __toESM(require("node:path"));
var import_promises = require("node:timers/promises");
function validateProcessLaunch(launch) {
  const text = (value) => typeof value === "string" && !value.includes("\0");
  if (!launch || !text(launch.command) || !import_node_path4.default.isAbsolute(launch.command) || !text(launch.cwd) || !import_node_path4.default.isAbsolute(launch.cwd) || !Array.isArray(launch.args) || !launch.args.every(text) || !launch.env || typeof launch.env !== "object" || Array.isArray(launch.env) || !Object.entries(launch.env).every(
    ([key, value]) => text(key) && !key.includes("=") && (value === void 0 || text(value))
  )) {
    throw new Error("Invalid explicit process launch");
  }
}
async function within(promise, timeoutMs, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function startOwnedProcess(command, args, { cwd, env, graceMs = 1500 }) {
  validateProcessLaunch({ command, args, cwd, env });
  if (!Number.isSafeInteger(graceMs) || graceMs <= 0 || graceMs > 3e4)
    throw new Error("Invalid process grace period");
  if (process.platform !== "darwin" && process.platform !== "linux")
    throw new Error("Owned process groups require a POSIX platform");
  const child = (0, import_node_child_process.spawn)(command, [...args], {
    cwd,
    env: { ...env },
    detached: true,
    stdio: "pipe",
    shell: false
  });
  let failure;
  let didClose = false;
  let onSpawn;
  let onError;
  const started = new Promise((resolve, reject) => {
    onSpawn = resolve;
    onError = (error) => {
      failure = error;
      reject(error);
    };
    child.once("spawn", onSpawn);
    child.once("error", onError);
  });
  started.catch(() => {
  });
  const closed = new Promise(
    (resolve) => child.once("close", (code, signal) => {
      didClose = true;
      child.off("spawn", onSpawn);
      child.off("error", onError);
      resolve({ code, signal, error: failure });
    })
  );
  for (const stream of [child.stdin, child.stdout, child.stderr]) {
    const onStreamError = () => {
    };
    stream.on("error", onStreamError);
    stream.once("close", () => stream.off("error", onStreamError));
  }
  function groupExists() {
    if (!child.pid) return false;
    try {
      process.kill(-child.pid, 0);
      return true;
    } catch (error) {
      if (error.code === "ESRCH") return false;
      throw error;
    }
  }
  function signalGroup(signal) {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  let stopping;
  return {
    child,
    started,
    closed,
    stop() {
      stopping ??= (async () => {
        await started.catch(() => {
        });
        let cleanupFailure;
        const signal = (name) => {
          try {
            signalGroup(name);
          } catch (error) {
            cleanupFailure ??= error;
          }
        };
        const gone = () => {
          if (!didClose) return false;
          try {
            return !groupExists();
          } catch (error) {
            cleanupFailure ??= error;
            return false;
          }
        };
        signal("SIGTERM");
        const deadline = Date.now() + graceMs;
        while (!gone() && Date.now() < deadline) await (0, import_promises.setTimeout)(25);
        if (!gone()) signal("SIGKILL");
        const killDeadline = Date.now() + graceMs;
        while (!gone() && Date.now() < killDeadline) await (0, import_promises.setTimeout)(25);
        if (!gone())
          throw new Error(`Owned process group did not exit; retain profile containing ${cwd}`, {
            cause: cleanupFailure
          });
        return closed;
      })();
      return stopping;
    }
  };
}

// src/main/agent/acpRuntime.ts
var record3 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var asError3 = (value) => value instanceof Error ? value : new Error("ACP runtime failed");
var AcpRuntime = class {
  ready;
  closed;
  owner;
  connection;
  state = "starting";
  options;
  cleanupTimeout;
  startupTimer;
  sessions;
  failure = null;
  resolveReady;
  rejectReady;
  resolveClosed;
  rejectClosed;
  constructor(options, startProcess = startOwnedProcess) {
    validateProcessLaunch(options.launch);
    const timeout = options.requestTimeoutMs ?? 3e4;
    this.cleanupTimeout = options.cleanupTimeoutMs ?? 5e3;
    if (!Number.isSafeInteger(options.epoch) || options.epoch < 0 || typeof options.expectedVersion !== "string" || !options.expectedVersion.trim() || options.textOnly !== void 0 && typeof options.textOnly !== "boolean" || [
      timeout,
      this.cleanupTimeout,
      options.promptTimeoutMs ?? 36e5,
      options.cancelTimeoutMs ?? 8e3
    ].some((value) => !Number.isSafeInteger(value) || value <= 0 || value > 2147483647)) {
      throw new Error("Invalid ACP runtime options");
    }
    this.options = {
      ...options,
      launch: { ...options.launch, args: [...options.launch.args], env: { ...options.launch.env } }
    };
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.closed = new Promise((resolve, reject) => {
      this.resolveClosed = resolve;
      this.rejectClosed = reject;
    });
    this.ready.catch(() => {
    });
    this.closed.catch(() => {
    });
    const launch = this.options.launch;
    this.owner = startProcess(launch.command, launch.args, { cwd: launch.cwd, env: launch.env });
    this.startupTimer = setTimeout(() => this.finish(new Error("ACP startup timed out")), timeout);
    this.owner.child.stderr.on("data", this.readStderr);
    this.owner.child.stderr.on("error", this.stderrFailed);
    this.owner.child.stderr.once("close", this.detachStderr);
    void this.owner.closed.then(
      (exit) => {
        this.detachStderr();
        this.finish(
          exit.error ?? new Error(`ACP process exited unexpectedly (code=${exit.code}, signal=${exit.signal})`)
        );
      },
      (error) => this.finish(asError3(error))
    );
    try {
      this.connection = new AcpConnection({
        epoch: options.epoch,
        stdin: this.owner.child.stdin,
        stdout: this.owner.child.stdout,
        requestTimeoutMs: timeout,
        promptTimeoutMs: options.promptTimeoutMs,
        cancelTimeoutMs: options.cancelTimeoutMs,
        onEvent: (event) => this.sessions?.receive(event),
        // Drain stderr independently until actual process close, including diagnostics after stdout EOF.
        onClose: (error) => this.finish(error)
      });
      this.sessions = new AcpRuntimeSessions(this.connection, {
        epoch: this.options.epoch,
        cwd: launch.cwd,
        assertReady: () => this.assertReady(),
        fail: (error) => this.finish(error),
        closed: this.closed,
        onText: this.options.onText,
        textOnly: this.options.textOnly
      });
      void this.initialize();
    } catch (error) {
      this.finish(asError3(error));
    }
  }
  get status() {
    return this.state;
  }
  async initialize() {
    try {
      await this.owner.started;
      if (this.state !== "starting") return;
      const result = await this.connection.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: {}
      });
      if (this.state !== "starting") return;
      if (!record3(result) || result.protocolVersion !== 1 || !record3(result.agentInfo) || result.agentInfo.name !== "box-agent" || result.agentInfo.version !== this.options.expectedVersion || !record3(result.agentCapabilities) || result.agentCapabilities.loadSession !== false) {
        throw new Error("Unexpected ACP runtime handshake");
      }
      clearTimeout(this.startupTimer);
      this.state = "ready";
      this.resolveReady({
        protocolVersion: 1,
        name: "box-agent",
        version: this.options.expectedVersion,
        loadSession: false
      });
    } catch (error) {
      this.finish(asError3(error));
    }
  }
  createSession(sessionId) {
    if (!this.sessions) return Promise.reject(new Error("ACP runtime is not ready"));
    return this.sessions.createSession(sessionId);
  }
  get promptStatus() {
    return this.sessions?.promptStatus ?? "closed";
  }
  startPrompt(params) {
    this.assertReady();
    return this.sessions.startPrompt(params);
  }
  cancelPrompt(params) {
    this.assertReady();
    return this.sessions.cancelPrompt(params);
  }
  stop() {
    this.finish();
    return this.closed;
  }
  assertReady() {
    if (this.state !== "ready") throw new Error("ACP runtime is not ready");
  }
  readStderr = (bytes) => {
    if (this.state === "stopped" || this.state === "failed") return;
    try {
      if (!(bytes instanceof Uint8Array)) throw new Error("ACP stderr must be bytes");
      this.options.onStderr?.(bytes);
    } catch (error) {
      this.finish(asError3(error));
    }
  };
  stderrFailed = (error) => this.finish(error);
  detachStderr = () => {
    this.owner.child.stderr.off("data", this.readStderr);
    this.owner.child.stderr.off("error", this.stderrFailed);
    this.owner.child.stderr.off("close", this.detachStderr);
  };
  finish(error) {
    if (this.state === "stopping" || this.state === "stopped" || this.state === "failed") return;
    const wasStarting = this.state === "starting";
    this.state = "stopping";
    this.sessions?.dispose();
    this.failure = error ?? null;
    clearTimeout(this.startupTimer);
    const cause = error ?? new Error(wasStarting ? "ACP runtime stopped before ready" : "ACP runtime stopped");
    this.rejectReady(cause);
    this.connection?.close(cause);
    void this.cleanup();
  }
  async cleanup() {
    try {
      const exit = await within(this.owner.stop(), this.cleanupTimeout, "ACP cleanup");
      this.state = this.failure ? "failed" : "stopped";
      this.resolveClosed(
        this.failure ? { reason: "failed", error: this.failure, process: exit } : { reason: "stopped", process: exit }
      );
    } catch (error) {
      this.state = "failed";
      this.rejectClosed(
        this.failure ? new AggregateError([this.failure, asError3(error)], "ACP runtime and cleanup failed") : asError3(error)
      );
    } finally {
      this.detachStderr();
    }
  }
};

// src/main/preview/liveWorkspace.ts
async function createLiveWorkspace(profilePath, createRuntime = (options) => new AcpRuntime(options)) {
  const profile2 = await loadLiveProfile(profilePath);
  let relay;
  try {
    const transcript = createLiveTranscript(profile2);
    relay = await startHostedModelRelay({ model: profile2.model, token: profile2.token });
    writeLiveAgentConfig(profile2, relay);
    const policy = await liveNetworkPolicy(
      profile2.agentRoot,
      profile2.profile,
      profile2.home,
      relay.port
    );
    const cwd = import_node_path5.default.join(profile2.agentRoot, "workspace");
    const peers = /* @__PURE__ */ new Set();
    let closed = false, disposal;
    const createPeer = (_cwd, epoch, onText) => {
      if (closed) throw new Error("Live workspace closed");
      const prefix = (0, import_node_crypto5.randomUUID)();
      let active;
      const pending = /* @__PURE__ */ new Set();
      const agent = createRuntime({
        launch: {
          command: "/usr/bin/sandbox-exec",
          args: ["-p", policy, profile2.runtime.entry],
          cwd,
          env: profile2.environment
        },
        epoch,
        expectedVersion: profile2.runtime.version,
        textOnly: true,
        promptTimeoutMs: 9e4,
        onText(event) {
          if (!active || event.turnId !== active.turnId || event.sessionId !== active.productId)
            return;
          transcript.append(active.cacheId, event.text);
          for (let offset = 0; offset < event.text.length; offset += 16e3)
            onText({
              ...event,
              sessionId: active.slot,
              text: event.text.slice(offset, offset + 16e3)
            });
        }
      });
      const product = (id) => transcript.productSessionId(id);
      let stopping;
      const stop = () => stopping ??= (async () => {
        const exit = await agent.stop();
        await Promise.allSettled([...pending]);
        peers.delete(stop);
        return exit;
      })();
      peers.add(stop);
      return {
        setScenario() {
        },
        catalog: transcript.catalog,
        liveInfo: () => ({
          mode: "live-acp",
          model: profile2.model,
          history: transcript.snapshot()
        }),
        runtime: {
          ready: agent.ready,
          createSession: (id) => agent.createSession(product(id)),
          startPrompt(input) {
            if (active) throw new Error("Live turn already active");
            const sessionId = product(input.sessionId);
            const current = {
              slot: input.sessionId,
              productId: sessionId,
              turnId: input.turnId,
              cacheId: `${prefix}.${input.turnId}`
            };
            transcript.begin(current.slot, current.cacheId, input.text);
            active = current;
            let run;
            try {
              run = agent.startPrompt({ ...input, sessionId });
            } catch (error) {
              active = void 0;
              transcript.rollback(current.cacheId);
              throw error;
            }
            const result = run.result.then(
              (outcome) => {
                try {
                  transcript.finish(
                    current.cacheId,
                    outcome.status === "completed" ? "complete" : outcome.status === "cancelled" ? "stopped" : "failed"
                  );
                  return outcome;
                } finally {
                  if (active === current) active = void 0;
                }
              },
              (error) => {
                try {
                  transcript.finish(current.cacheId, "failed");
                } finally {
                  if (active === current) active = void 0;
                }
                throw error;
              }
            );
            pending.add(result);
            void result.then(
              () => pending.delete(result),
              () => pending.delete(result)
            );
            return { ...run, sessionId: input.sessionId, result };
          },
          cancelPrompt: (input) => agent.cancelPrompt({ ...input, sessionId: product(input.sessionId) }),
          stop
        }
      };
    };
    const ownedRelay = relay;
    return {
      cwd,
      model: profile2.model,
      createPeer,
      close() {
        closed = true;
        disposal ??= (async () => {
          await Promise.all([...peers].map((stop) => stop()));
          await ownedRelay.close();
          profile2.release();
        })();
        return disposal;
      }
    };
  } catch (error) {
    await relay?.close();
    profile2.release();
    throw error;
  }
}

// src/main/preview/previewConversationHost.ts
var import_node_crypto6 = require("node:crypto");

// src/main/preview/conversationSessionCatalog.ts
function createMemorySessionCatalog() {
  const sessions = /* @__PURE__ */ new Map([
    ["scratch", { id: "scratch", title: "\u6A21\u62DF\u4F1A\u8BDD" }],
    ["history", { id: "history", title: "\u56FA\u5B9A\u5386\u53F2" }]
  ]);
  return {
    get(id) {
      const item = sessions.get(id);
      return item ? { ...item } : void 0;
    },
    create(requestId2, title) {
      const id = sessionIdForRequest(requestId2), name = normalizeSessionTitle(title);
      if (!name) throw new Error("Invalid session title");
      const existing = sessions.get(id);
      if (existing) return { ...existing };
      if (sessions.size >= MAX_CONVERSATION_SESSIONS) throw new Error("Session limit reached");
      const item = { id, title: name };
      sessions.set(id, item);
      return { ...item };
    },
    rename(id, title) {
      const existing = sessions.get(id), name = normalizeSessionTitle(title);
      if (!existing || !name) throw new Error("Unknown session or invalid title");
      const item = { ...existing, title: name };
      sessions.set(id, item);
      return { ...item };
    }
  };
}

// src/main/preview/mockAcpRuntime.ts
var import_node_stream = require("node:stream");
var chunks = [
  "\u8FD9\u662F\u4E00\u6761**\u539F\u751F\u6865\u63A5\u6A21\u62DF\u56DE\u590D**\uFF0C\u6CA1\u6709\u8C03\u7528\u6A21\u578B\u3002\n\n",
  "- \u5DF2\u7ECF\u8FC7 preload\u3001\u4E3B\u8FDB\u7A0B\u548C ACP \u8FDE\u63A5\u5C42\u3002\n",
  "- \u53D6\u6D88\u4F1A\u7B49\u5F85\u5F53\u524D\u8F6E\u6B21\u6536\u5C3E\u3002\n\n",
  '```ts\nconst mode = "mock-acp";\n```\n\n',
  "\u672C\u8F6E\u6A21\u62DF\u5DF2\u5B8C\u6210\u3002"
];
function createMockAcpRuntime(cwd, epoch, onText, timing = { chunkMs: 700, cancelMs: 300 }) {
  const stdout = new import_node_stream.PassThrough(), stderr = new import_node_stream.PassThrough();
  let close;
  const closed = new Promise((resolve) => {
    close = resolve;
  });
  let stopped = false, sequence = 0;
  let scenario = "success";
  let active = null;
  let timer;
  const sessions = /* @__PURE__ */ new Set();
  const reply2 = (value) => {
    if (!stopped) stdout.write(`${JSON.stringify(value)}
`);
  };
  const finish = (reason, error) => {
    const run = active;
    active = null;
    clearTimeout(timer);
    if (run)
      reply2({
        jsonrpc: "2.0",
        id: run.id,
        result: {
          stopReason: reason,
          _meta: {
            ok: !error,
            error: error ?? null,
            runStatus: error ? "error" : "completed",
            completed: true,
            lastStopReason: error ? "error" : reason,
            paused: false
          }
        }
      });
  };
  const tick = () => {
    if (!active || stopped || active.cancelling) return;
    if (active.scenario === "error" && active.index === 2) {
      finish("end_turn", "\u6A21\u62DF\u4E2D\u65AD");
      return;
    }
    if (active.index === chunks.length) {
      finish("end_turn");
      return;
    }
    const run = active;
    reply2({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: active.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: chunks[active.index++] }
        }
      }
    });
    if (!stopped && active === run && !run.cancelling) timer = setTimeout(tick, timing.chunkMs);
  };
  const lines = new AcpJsonLines(64 * 1024);
  const stdin = new import_node_stream.Writable({
    write(bytes, _encoding, callback) {
      try {
        lines.feed(bytes, (value) => {
          const m = value;
          if (m.method === "initialize")
            reply2({
              jsonrpc: "2.0",
              id: m.id,
              result: {
                protocolVersion: 1,
                agentInfo: { name: "box-agent", version: "0.9.8" },
                agentCapabilities: { loadSession: false }
              }
            });
          else if (m.method === "session/new") {
            const sessionId = `mock-${++sequence}`;
            sessions.add(sessionId);
            reply2({ jsonrpc: "2.0", id: m.id, result: { sessionId } });
          } else if (m.method === "session/prompt" && sessions.has(m.params.sessionId) && !active) {
            active = {
              id: m.id,
              sessionId: m.params.sessionId,
              index: 0,
              scenario,
              cancelling: false
            };
            timer = setTimeout(tick, timing.chunkMs);
          } else if (m.method === "session/cancel" && active?.sessionId === m.params.sessionId) {
            active.cancelling = true;
            clearTimeout(timer);
            timer = setTimeout(() => finish("cancelled"), timing.cancelMs);
          } else
            reply2({
              jsonrpc: "2.0",
              id: m.id,
              error: { code: -32601, message: "Unsupported mock operation" }
            });
          return true;
        });
        callback();
      } catch (error) {
        callback(error);
      }
    }
  });
  let remainingStreams = 3;
  for (const stream of [stdin, stdout, stderr]) {
    const ignoreQueuedError = () => {
    };
    stream.on("error", ignoreQueuedError);
    stream.once("close", () => {
      stream.off("error", ignoreQueuedError);
      if (--remainingStreams === 0) close({ code: 0, signal: null });
    });
  }
  const runtime = new AcpRuntime(
    {
      launch: { command: process.execPath, args: [], cwd, env: {} },
      epoch,
      expectedVersion: "0.9.8",
      onText
    },
    () => ({
      child: { stdin, stdout, stderr },
      started: Promise.resolve(),
      closed,
      stop() {
        if (!stopped) {
          stopped = true;
          clearTimeout(timer);
          active = null;
          sessions.clear();
          lines.reset();
          stdin.destroy();
          stdout.destroy();
          stderr.destroy();
        }
        return closed;
      }
    })
  );
  return {
    runtime,
    setScenario(value) {
      scenario = value;
    }
  };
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
var record4 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys2 = (v, names) => Object.keys(v).length === names.length && Object.keys(v).every((k) => names.includes(k));
var lease = (v) => typeof v.leaseId === "string" && /^[a-f0-9-]{36}$/.test(v.leaseId);
var identity = (v) => lease(v) && validSessionId(v.sessionId) && typeof v.turnId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v.turnId);
var validLease = (v) => record4(v) && keys2(v, ["leaseId"]) && lease(v);
var validCreateSession = (v) => record4(v) && keys2(v, ["leaseId", "requestId", "title"]) && lease(v) && validSessionRequestId(v.requestId) && normalizeSessionTitle(v.title) !== null;
var validRenameSession = (v) => record4(v) && keys2(v, ["leaseId", "sessionId", "title"]) && lease(v) && validSessionId(v.sessionId) && normalizeSessionTitle(v.title) !== null;
var validCancel = (v) => record4(v) && keys2(v, ["leaseId", "sessionId", "turnId"]) && identity(v);
var validSend = (v) => record4(v) && keys2(v, ["leaseId", "sessionId", "turnId", "text", "scenario"]) && identity(v) && typeof v.text === "string" && !!v.text.trim() && v.text.length <= 8e3 && ["success", "reject", "error"].includes(v.scenario);

// src/main/preview/previewConversationHost.ts
var PreviewConversationHost = class {
  constructor(cwd, emit, createRuntime = createMockAcpRuntime, canUseDocument = () => true) {
    this.cwd = cwd;
    this.emit = emit;
    this.createRuntime = createRuntime;
    this.canUseDocument = canUseDocument;
  }
  current = null;
  epoch = 0;
  retiring = Promise.resolve();
  async connect() {
    const closing = this.reset();
    const epoch = this.epoch;
    await closing;
    if (epoch !== this.epoch) throw new Error("Stale preview lease");
    const id = (0, import_node_crypto6.randomUUID)();
    const peer = this.createRuntime(this.cwd, epoch, (event) => {
      const lease3 = this.current, turn = lease3?.active;
      if (lease3?.id === id && turn && !turn.cancelled && event.sessionId === turn.request.sessionId && event.turnId === turn.request.turnId)
        this.publish(lease3, turn, { type: "delta", text: event.text });
    });
    const lease2 = {
      ...peer,
      id,
      sessions: /* @__PURE__ */ new Set(),
      active: null,
      catalog: peer.catalog ?? createMemorySessionCatalog()
    };
    this.current = lease2;
    try {
      await peer.runtime.ready;
    } catch {
      if (this.current === lease2) await this.reset();
      throw new Error("Preview connection failed");
    }
    this.requireLease({ leaseId: id });
    return peer.liveInfo ? { leaseId: id, ...peer.liveInfo() } : { leaseId: id, mode: "mock-acp" };
  }
  createSession(value) {
    if (!validCreateSession(value)) throw new Error("Invalid session creation");
    const lease2 = this.requireLease(value);
    if (lease2.active) throw new Error("Conversation is busy");
    return lease2.catalog.create(value.requestId, value.title);
  }
  renameSession(value) {
    if (!validRenameSession(value)) throw new Error("Invalid session rename");
    const lease2 = this.requireLease(value);
    if (lease2.active) throw new Error("Conversation is busy");
    return lease2.catalog.rename(value.sessionId, value.title);
  }
  async send(value) {
    if (!validSend(value)) throw new Error("Invalid preview send");
    const request = { ...value };
    const lease2 = this.requireLease(request);
    if (lease2.active || !lease2.catalog.get(request.sessionId) || request.scenario === "reject" || lease2.liveInfo && request.scenario !== "success")
      return { accepted: false };
    let finish;
    const done = new Promise((resolve) => {
      finish = resolve;
    });
    const turn = { request, cancelled: false, done, finish };
    lease2.active = turn;
    try {
      if (!lease2.sessions.has(request.sessionId)) {
        await lease2.runtime.createSession(request.sessionId);
        this.requireLease(request);
        lease2.sessions.add(request.sessionId);
      }
      if (turn.cancelled) {
        this.release(lease2, turn);
        return { accepted: false };
      }
      lease2.setScenario(request.scenario === "error" ? "error" : "success");
      const run = lease2.runtime.startPrompt({
        sessionId: request.sessionId,
        turnId: request.turnId,
        text: request.text
      });
      turn.run = run;
      void run.result.then(
        (outcome) => {
          this.publish(
            lease2,
            turn,
            outcome.status === "completed" ? { type: "complete" } : outcome.status === "cancelled" ? { type: "stopped" } : {
              type: "error",
              message: lease2.liveInfo ? "\u771F\u5B9E\u8BF7\u6C42\u672A\u6B63\u5E38\u5B8C\u6210\uFF0C\u5DF2\u6536\u5230\u7684\u5185\u5BB9\u4FDD\u7559\u3002" : "\u6A21\u62DF\u8FD4\u56DE\u4E2D\u65AD\uFF0C\u5DF2\u6536\u5230\u7684\u5185\u5BB9\u4FDD\u7559\uFF0C\u53EF\u4EE5\u91CD\u8BD5\u3002"
            }
          );
          this.release(lease2, turn);
        },
        () => {
          this.publish(lease2, turn, {
            type: "error",
            message: lease2.liveInfo ? "\u672C\u5730\u8FDE\u63A5\u6216\u5386\u53F2\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002" : "\u6A21\u62DF\u8FDE\u63A5\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5237\u65B0\u9A8C\u8BC1\u9875\u3002"
          });
          this.release(lease2, turn);
        }
      );
      if (turn.cancelled) void lease2.runtime.cancelPrompt(request)?.catch(() => {
      });
      return { accepted: true };
    } catch {
      this.release(lease2, turn);
      return { accepted: false };
    }
  }
  async cancel(value) {
    if (!validCancel(value)) throw new Error("Invalid preview cancel");
    const lease2 = this.requireLease(value), turn = lease2.active;
    if (!lease2.catalog.get(value.sessionId)) throw new Error("Unknown conversation session");
    if (!turn) return;
    if (turn.request.sessionId !== value.sessionId || turn.request.turnId !== value.turnId)
      throw new Error("Preview cancel does not match active turn");
    if (!turn.cancelled) {
      turn.cancelled = true;
      if (turn.run) void lease2.runtime.cancelPrompt(value).catch(() => {
      });
    }
    await turn.done;
  }
  async close(value) {
    if (!validLease(value)) throw new Error("Invalid preview close");
    this.requireLease(value);
    await this.reset();
  }
  reset() {
    const previous = this.current;
    this.current = null;
    this.epoch++;
    if (previous) {
      this.retiring = Promise.all([this.retiring, previous.runtime.stop()]).then(() => {
        previous.active?.finish();
        previous.active = null;
        previous.sessions.clear();
      });
      this.retiring.catch(() => {
      });
    }
    return this.retiring;
  }
  requireLease({ leaseId }) {
    if (!this.current || this.current.id !== leaseId || !this.canUseDocument())
      throw new Error("Stale preview lease");
    return this.current;
  }
  release(lease2, turn) {
    if (lease2.active === turn) lease2.active = null;
    turn.finish();
  }
  publish(lease2, turn, body) {
    if (this.current !== lease2 || lease2.active !== turn) return;
    if (!this.canUseDocument()) {
      void this.reset().catch(() => {
      });
      return;
    }
    const { sessionId, turnId } = turn.request;
    try {
      this.emit({ leaseId: lease2.id, sessionId, turnId, ...body });
    } catch {
      void this.reset().catch(() => {
      });
    }
  }
};

// src/main/shell/security.ts
var import_node_path6 = __toESM(require("node:path"));

// src/shared/shell/contracts.ts
var SHELL_SCHEME = "raccoon-desktop";
var SHELL_HOST = "shell";
var SHELL_URL = `${SHELL_SCHEME}://${SHELL_HOST}/`;
var STATUS_CHANNEL = "desktop-shell:status";

// src/main/shell/security.ts
function isShellUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === `${SHELL_SCHEME}:` && url.host === SHELL_HOST && !url.username && !url.password;
  } catch {
    return false;
  }
}
function resolveRendererAsset(root, value, paths = import_node_path6.default) {
  if (!isShellUrl(value)) return null;
  try {
    const pathname = decodeURIComponent(new URL(value).pathname);
    if (pathname.includes("\\") || pathname.includes("\0")) return null;
    const relativeName = pathname.endsWith("/") ? `${pathname}index.html` : import_node_path6.default.posix.extname(pathname) ? pathname : `${pathname}/index.html`;
    const candidate = paths.resolve(root, `.${relativeName}`);
    const relative = paths.relative(root, candidate);
    if (!relative || paths.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${paths.sep}`))
      return null;
    return candidate;
  } catch {
    return null;
  }
}
function resolveLegacyWorkbenchRedirect(value) {
  if (!isShellUrl(value)) return null;
  try {
    const url = new URL(value);
    if (import_node_path6.default.posix.extname(url.pathname)) return null;
    const mappings = [
      { pattern: /^\/chat\/([^/]+)\/?$/, route: "chat", keys: ["id"] },
      { pattern: /^\/assets\/([^/]+)\/?$/, route: "assets", keys: ["uuid"] },
      {
        pattern: /^\/workspace\/([^/]+)\/([^/]+)\/?$/,
        route: "workspace",
        keys: ["workspaceId", "documentId"]
      }
    ];
    for (const mapping of mappings) {
      const match = url.pathname.match(mapping.pattern);
      if (!match) continue;
      const params = new URLSearchParams(url.search);
      mapping.keys.forEach((key, index) => params.set(key, decodeURIComponent(match[index + 1])));
      return `${SHELL_URL}${mapping.route}/?${params.toString()}`;
    }
    return null;
  } catch {
    return null;
  }
}
function resolveCloudAssetFallback(root, value, paths = import_node_path6.default) {
  if (!isShellUrl(value)) return null;
  try {
    const pathname = decodeURIComponent(new URL(value).pathname);
    if (pathname.includes("\\") || pathname.includes("\0") || pathname.split("/").includes("..") || pathname.startsWith("/_next/") || pathname.startsWith("/cloud-assets/") || pathname.startsWith("/api/") || !import_node_path6.default.posix.extname(pathname))
      return null;
    const candidate = paths.resolve(root, `./cloud-assets${pathname}`);
    const relative = paths.relative(root, candidate);
    if (!relative || paths.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${paths.sep}`))
      return null;
    return candidate;
  } catch {
    return null;
  }
}
function isTrustedStatusSender({
  senderId,
  windowId,
  senderFrame,
  mainFrame,
  url
}) {
  return senderId === windowId && senderFrame != null && senderFrame === mainFrame && isShellUrl(url);
}
function shellWebPreferences(preload) {
  return {
    preload,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true
  };
}
var SHELL_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; frame-ancestors 'none'";

// src/main/preview/registerPreviewBridge.ts
function trustedPreviewSender(event, window) {
  try {
    if (window.isDestroyed() || event.sender.isDestroyed()) return false;
    const url = event.senderFrame?.url || "";
    return isTrustedStatusSender({
      senderId: event.sender.id,
      windowId: window.webContents.id,
      senderFrame: event.senderFrame,
      mainFrame: window.webContents.mainFrame,
      url
    }) && new URL(url).pathname === "/conversation-preview/";
  } catch {
    return false;
  }
}
function registerPreviewBridge(ipc, window, cwd, createRuntime) {
  const contents = window.webContents;
  let frame = null;
  let disposed = false;
  const canUseDocument = () => !!frame && trustedPreviewSender({ sender: contents, senderFrame: frame }, window);
  const host = new PreviewConversationHost(
    cwd,
    (event) => {
      if (!frame || !trustedPreviewSender({ sender: contents, senderFrame: frame }, window)) return;
      frame.send(PREVIEW_CHANNELS.event, event);
    },
    createRuntime,
    canUseDocument
  );
  const authorize = (event) => {
    if (disposed || !trustedPreviewSender(event, window))
      throw new Error("Untrusted conversation preview caller");
  };
  ipc.handle(PREVIEW_CHANNELS.connect, async (event, payload) => {
    authorize(event);
    if (payload !== void 0) throw new Error("Invalid preview connect");
    frame = event.senderFrame;
    const lease2 = await host.connect();
    authorize(event);
    return lease2;
  });
  for (const method of ["send", "cancel", "close", "createSession", "renameSession"])
    ipc.handle(PREVIEW_CHANNELS[method], (event, payload) => {
      authorize(event);
      if (frame !== event.senderFrame) throw new Error("Stale preview document");
      return host[method](payload);
    });
  const reset = () => {
    frame = null;
    void host.reset().catch(() => console.error("[desktop-preview] cleanup failed"));
  };
  const navigating = (event, _url, _inPlace, isMainFrame) => {
    if (event.isMainFrame ?? isMainFrame) reset();
  };
  const inPage = (_event, _url, isMainFrame) => {
    if (isMainFrame) reset();
  };
  contents.on("did-start-navigation", navigating);
  contents.on("did-navigate-in-page", inPage);
  contents.on("render-process-gone", reset);
  return async () => {
    if (!disposed) {
      disposed = true;
      frame = null;
      for (const method of [
        "connect",
        "send",
        "cancel",
        "close",
        "createSession",
        "renameSession"
      ])
        ipc.removeHandler(PREVIEW_CHANNELS[method]);
      contents.off("did-start-navigation", navigating);
      contents.off("did-navigate-in-page", inPage);
      contents.off("render-process-gone", reset);
    }
    await host.reset();
  };
}

// src/main/references/registerReferenceSearchBridge.ts
var import_node_crypto7 = require("node:crypto");

// src/main/references/selectedReferenceDirectory.ts
var import_promises2 = require("node:fs/promises");
var import_node_path7 = __toESM(require("node:path"));

// src/shared/references/localReferenceSearch.ts
function normalizeSearchValue(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[\/_\-—–.,，。:：;；|｜()[\]{}<>《》【】「」『』“”‘’`~!！?？@#$%^&*+=、\\]+/g, " ").replace(/\s+/g, " ").trim();
}
function compactSearchValue(value) {
  return normalizeSearchValue(value).replace(/\s+/g, "");
}
function matchesLocalReferenceFile(file, keyword) {
  const normalizedKeyword = normalizeSearchValue(keyword);
  if (!normalizedKeyword) return true;
  const values = [
    file.fileName,
    file.parentPath,
    file.relativePath,
    file.displayPath,
    file.sourceName,
    file.searchText || ""
  ];
  const haystack = normalizeSearchValue(values.join(" "));
  const compactHaystack = compactSearchValue(haystack);
  const compactKeyword = compactSearchValue(normalizedKeyword);
  if (compactKeyword && compactHaystack.includes(compactKeyword)) return true;
  const tokens = normalizedKeyword.split(" ").filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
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
var record5 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var keys3 = (v, expected) => Object.keys(v).length === expected.length && expected.every((k) => Object.hasOwn(v, k));
var requestId = (v) => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
var validReferenceQuery = (v) => typeof v === "string" && v.length <= 200 && !v.includes("\0");
var validReferenceRelativePath = (v) => typeof v === "string" && v.length > 0 && v.length <= 1024 && !/[\\:]/.test(v) && !Array.from(v).some((char) => char.charCodeAt(0) < 32) && v.split("/").every((s) => !!s && s !== "." && s !== "..");
var validReferenceSearchRequest = (v) => record5(v) && (keys3(v, ["requestId", "query"]) || keys3(v, ["requestId", "query", "sourceId"]) && requestId(v.sourceId)) && requestId(v.requestId) && validReferenceQuery(v.query);
var validReferenceSearchCancel = (v) => record5(v) && keys3(v, ["requestId"]) && requestId(v.requestId);
var validReferenceDirectorySource = (v) => record5(v) && keys3(v, ["sourceId", "name"]) && requestId(v.sourceId) && validReferenceRelativePath(v.name) && !v.name.includes("/") && v.name.length <= 255;
var validReferenceDirectoryRevoke = (v) => record5(v) && keys3(v, ["sourceId"]) && requestId(v.sourceId);
var validReferenceSearchEntry = (v) => record5(v) && keys3(v, ["fileName", "relativePath", "size", "modifiedAt"]) && validReferenceRelativePath(v.relativePath) && typeof v.fileName === "string" && v.fileName.length <= 255 && v.fileName === v.relativePath.split("/").at(-1) && typeof v.size === "number" && Number.isSafeInteger(v.size) && v.size >= 0 && typeof v.modifiedAt === "string" && v.modifiedAt.length <= 40 && Number.isFinite(Date.parse(v.modifiedAt));
var validReferenceSearchResponse = (v) => record5(v) && (keys3(v, ["mode", "requestId", "entries"]) && v.mode === REFERENCE_SEARCH_MODE || keys3(v, ["mode", "requestId", "entries", "source", "truncated"]) && v.mode === SELECTED_REFERENCE_MODE && validReferenceDirectorySource(v.source) && typeof v.truncated === "boolean") && requestId(v.requestId) && Array.isArray(v.entries) && v.entries.length <= REFERENCE_SEARCH_LIMIT && Object.keys(v.entries).length === v.entries.length && Array.from(v.entries).every(validReferenceSearchEntry);

// src/main/references/selectedReferenceDirectory.ts
var SELECTED_SCAN_LIMITS = { depth: 8, entries: 2e3, milliseconds: 3e3 };
async function createSelectedReferenceDirectory(selectedPath) {
  if (!import_node_path7.default.isAbsolute(selectedPath)) throw new Error("Select an absolute directory");
  const identity2 = await (0, import_promises2.lstat)(selectedPath, { bigint: true });
  if (!identity2.isDirectory() || identity2.isSymbolicLink())
    throw new Error("Select a real directory");
  const root = await (0, import_promises2.realpath)(selectedPath);
  if (root === import_node_path7.default.parse(root).root) throw new Error("Select a specific directory, not a volume");
  const name = import_node_path7.default.basename(root);
  if (!validReferenceRelativePath(name) || name.includes("/") || name.length > 255)
    throw new Error("Unsupported directory name");
  const rootDirectory = { path: root, relative: "", depth: 0, identity: identity2 };
  async function assertDirectory(directory) {
    const current = await (0, import_promises2.lstat)(directory.path, { bigint: true });
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== directory.identity.dev || current.ino !== directory.identity.ino || await (0, import_promises2.realpath)(directory.path) !== directory.path)
      throw new Error("Selected directory changed");
  }
  await assertDirectory(rootDirectory);
  return {
    name,
    async search(query, signal) {
      const deadline = performance.now() + SELECTED_SCAN_LIMITS.milliseconds;
      const checkpoint = () => {
        if (signal.aborted || performance.now() >= deadline)
          throw new Error("Directory search cancelled or timed out");
      };
      if (!validReferenceQuery(query)) throw new Error("Invalid reference query");
      const entries = [];
      const inspected = [];
      let visited = 0, truncated = false, exhausted = false;
      async function scan(directory, ancestors) {
        checkpoint();
        for (const ancestor of ancestors) {
          await assertDirectory(ancestor);
          checkpoint();
        }
        await assertDirectory(directory);
        checkpoint();
        const stream = await (0, import_promises2.opendir)(directory.path);
        inspected.push(directory);
        try {
          for await (const item of stream) {
            checkpoint();
            if (++visited > SELECTED_SCAN_LIMITS.entries) {
              truncated = exhausted = true;
              break;
            }
            const relativePath = directory.relative ? `${directory.relative}/${item.name}` : item.name;
            if (!validReferenceRelativePath(relativePath) || item.isSymbolicLink()) continue;
            if (!item.isDirectory() && !item.isFile()) continue;
            await assertDirectory(directory);
            checkpoint();
            const target = import_node_path7.default.join(directory.path, item.name);
            let stat;
            try {
              stat = await (0, import_promises2.lstat)(target, { bigint: true });
            } catch (error) {
              if (error.code !== "ENOENT") throw error;
              truncated = true;
              continue;
            }
            checkpoint();
            if (stat.isSymbolicLink()) continue;
            if (stat.isDirectory() && item.isDirectory()) {
              if (directory.depth >= SELECTED_SCAN_LIMITS.depth) {
                truncated = true;
                continue;
              }
              try {
                await scan(
                  {
                    path: target,
                    relative: relativePath,
                    depth: directory.depth + 1,
                    identity: stat
                  },
                  [...ancestors, directory]
                );
              } catch (error) {
                if (!["EACCES", "EPERM"].includes(error.code || ""))
                  throw error;
                truncated = true;
              }
              if (exhausted) break;
            } else if (stat.isFile() && item.isFile() && stat.nlink === 1n) {
              const entry = {
                fileName: item.name,
                relativePath,
                size: Number(stat.size),
                modifiedAt: stat.mtime.toISOString()
              };
              if (!validReferenceSearchEntry(entry)) {
                truncated = true;
                continue;
              }
              if (matchesLocalReferenceFile(
                {
                  ...entry,
                  sourceName: name,
                  parentPath: directory.relative,
                  displayPath: relativePath
                },
                query
              ))
                entries.push(entry);
              if (entries.length >= REFERENCE_SEARCH_LIMIT) {
                truncated = exhausted = true;
                break;
              }
            }
          }
        } finally {
          await stream.close().catch((error) => {
            if (error.code !== "ERR_DIR_CLOSED") throw error;
          });
        }
        await assertDirectory(directory);
        checkpoint();
      }
      await scan(rootDirectory, []);
      for (const directory of inspected) {
        await assertDirectory(directory);
        checkpoint();
      }
      return { entries, truncated };
    }
  };
}

// src/main/references/temporaryReferenceSearch.ts
var import_promises3 = require("node:fs/promises");
var import_node_os2 = require("node:os");
var import_node_path8 = __toESM(require("node:path"));
async function createTemporaryReferenceSearch() {
  const root = await (0, import_promises3.mkdtemp)(import_node_path8.default.join((0, import_node_os2.tmpdir)(), "raccoon-reference-fixture-"));
  const rootIdentity = await (0, import_promises3.lstat)(root, { bigint: true });
  const folders = [];
  let closing = false;
  let disposal;
  const pending = /* @__PURE__ */ new Set();
  async function assertDirectory(target, identity2) {
    const current = await (0, import_promises3.lstat)(target, { bigint: true });
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== identity2.dev || current.ino !== identity2.ino || await (0, import_promises3.realpath)(target) !== target)
      throw new Error("Temporary reference directory changed");
  }
  const canonicalRoot = await (0, import_promises3.realpath)(root);
  async function removeOwnedRoot() {
    try {
      await assertDirectory(canonicalRoot, rootIdentity);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    await (0, import_promises3.rm)(canonicalRoot, { recursive: true });
  }
  try {
    await assertDirectory(canonicalRoot, rootIdentity);
    for (const relative of ["docs", "tables"]) {
      const folder = import_node_path8.default.join(canonicalRoot, relative);
      await (0, import_promises3.mkdir)(folder);
      folders.push({ path: folder, relative, identity: await (0, import_promises3.lstat)(folder, { bigint: true }) });
    }
    for (const relative of ["docs/\u539F\u751F\u62A5\u544A.txt", "docs/\u539F\u751F\u7B14\u8BB0.md", "tables/\u539F\u751F\u6570\u636E.csv"]) {
      await assertDirectory(canonicalRoot, rootIdentity);
      const parent = folders.find((folder) => folder.relative === relative.split("/")[0]);
      await assertDirectory(parent.path, parent.identity);
      await (0, import_promises3.writeFile)(import_node_path8.default.join(canonicalRoot, ...relative.split("/")), "", {
        flag: "wx",
        mode: 384
      });
    }
  } catch (error) {
    await removeOwnedRoot();
    throw error;
  }
  const checkpoint = (signal) => {
    if (closing || signal.aborted) throw new Error("Reference search cancelled");
  };
  async function scan(query, signal) {
    checkpoint(signal);
    await assertDirectory(canonicalRoot, rootIdentity);
    const entries = [];
    let visited = 0;
    outer: for (const folder of folders) {
      checkpoint(signal);
      await assertDirectory(folder.path, folder.identity);
      for await (const item of await (0, import_promises3.opendir)(folder.path)) {
        checkpoint(signal);
        if (++visited > 128) break outer;
        const relativePath = `${folder.relative}/${item.name}`;
        if (!item.isFile() || item.isSymbolicLink() || !validReferenceRelativePath(relativePath))
          continue;
        const stat = await (0, import_promises3.lstat)(import_node_path8.default.join(folder.path, item.name));
        checkpoint(signal);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) continue;
        const entry = {
          fileName: item.name,
          relativePath,
          size: stat.size,
          modifiedAt: stat.mtime.toISOString()
        };
        if (!validReferenceSearchEntry(entry)) continue;
        if (matchesLocalReferenceFile(
          {
            ...entry,
            parentPath: folder.relative,
            displayPath: relativePath,
            sourceName: "\u672C\u6B21\u4E34\u65F6\u6D4B\u8BD5\u76EE\u5F55"
          },
          query
        ))
          entries.push(entry);
        if (entries.length >= REFERENCE_SEARCH_LIMIT) break outer;
      }
    }
    await assertDirectory(canonicalRoot, rootIdentity);
    for (const folder of folders) await assertDirectory(folder.path, folder.identity);
    checkpoint(signal);
    return entries;
  }
  return {
    root: canonicalRoot,
    search(query, signal) {
      if (closing || !validReferenceQuery(query))
        return Promise.reject(new Error("Invalid reference search"));
      const task = scan(query, signal);
      pending.add(task);
      void task.then(
        () => pending.delete(task),
        () => pending.delete(task)
      );
      return task;
    },
    dispose() {
      closing = true;
      disposal ??= (async () => {
        await Promise.allSettled([...pending]);
        await removeOwnedRoot();
      })();
      return disposal;
    }
  };
}

// src/main/references/registerReferenceSearchBridge.ts
function registerReferenceSearchBridge(ipc, window, createService = createTemporaryReferenceSearch, pickDirectory) {
  const contents = window.webContents;
  let epoch = 0, disposed = false;
  let resource;
  let disposal;
  let selection;
  let selected;
  const pending = /* @__PURE__ */ new Map();
  const authorize = (event) => {
    const url = event.senderFrame?.url || "";
    if (disposed || window.isDestroyed() || contents.isDestroyed() || event.sender !== contents || !isTrustedStatusSender({
      senderId: event.sender.id,
      windowId: contents.id,
      senderFrame: event.senderFrame,
      mainFrame: contents.mainFrame,
      url
    }) || new URL(url).pathname !== "/editor-preview/")
      throw new Error("Untrusted reference search caller");
  };
  ipc.handle(REFERENCE_SEARCH_CHANNELS.search, async (event, payload) => {
    authorize(event);
    if (!validReferenceSearchRequest(payload) || pending.has(payload.requestId) || pending.size >= 4)
      throw new Error("Invalid or busy reference search");
    const generation = epoch;
    const grant = payload.sourceId ? selected : void 0;
    if (payload.sourceId && grant?.source.sourceId !== payload.sourceId)
      throw new Error("Directory is not authorized");
    const request = {
      abort: new AbortController(),
      task: void 0
    };
    pending.set(payload.requestId, request);
    const check = () => {
      authorize(event);
      if (generation !== epoch || request.abort.signal.aborted)
        throw new Error("Stale reference search");
    };
    const task = (async () => {
      try {
        if (grant) {
          const result = await grant.directory.search(payload.query, request.abort.signal);
          check();
          if (selected !== grant) throw new Error("Directory grant changed");
          const response2 = {
            mode: SELECTED_REFERENCE_MODE,
            requestId: payload.requestId,
            source: { ...grant.source },
            ...result
          };
          if (!validReferenceSearchResponse(response2))
            throw new Error("Invalid reference metadata");
          return {
            ...response2,
            entries: response2.entries.map(({ fileName, relativePath, size, modifiedAt }) => ({
              fileName,
              relativePath,
              size,
              modifiedAt
            }))
          };
        }
        resource ??= Promise.resolve().then(createService);
        const service = await resource;
        check();
        const entries = await service.search(payload.query, request.abort.signal);
        check();
        const response = { mode: REFERENCE_SEARCH_MODE, requestId: payload.requestId, entries };
        if (!validReferenceSearchResponse(response)) throw new Error("Invalid reference metadata");
        return {
          ...response,
          entries: response.entries.map(({ fileName, relativePath, size, modifiedAt }) => ({
            fileName,
            relativePath,
            size,
            modifiedAt
          }))
        };
      } catch {
        throw new Error("Reference search unavailable or cancelled");
      } finally {
        if (pending.get(payload.requestId) === request) pending.delete(payload.requestId);
      }
    })();
    request.task = task;
    return task;
  });
  ipc.handle(REFERENCE_SEARCH_CHANNELS.cancel, (event, payload) => {
    authorize(event);
    if (!validReferenceSearchCancel(payload)) throw new Error("Invalid reference cancel");
    pending.get(payload.requestId)?.abort.abort();
  });
  const reset = () => {
    epoch++;
    selected = void 0;
    for (const request of pending.values()) request.abort.abort();
  };
  ipc.handle(REFERENCE_SEARCH_CHANNELS.chooseDirectory, async (event, payload) => {
    authorize(event);
    if (payload !== void 0 || !pickDirectory || selection)
      throw new Error("Invalid or busy directory selection");
    const generation = epoch;
    const check = () => {
      authorize(event);
      if (generation !== epoch) throw new Error("Stale directory selection");
    };
    const task = Promise.resolve().then(async () => {
      check();
      const target = await pickDirectory();
      check();
      if (target === null) return null;
      const directory = await createSelectedReferenceDirectory(target);
      check();
      const source = { sourceId: (0, import_node_crypto7.randomUUID)(), name: directory.name };
      if (!validReferenceDirectorySource(source)) throw new Error("Invalid directory source");
      reset();
      selected = { source, directory };
      return { ...source };
    }).catch(() => {
      throw new Error("Directory selection unavailable or cancelled");
    });
    selection = task;
    try {
      return await task;
    } finally {
      if (selection === task) selection = void 0;
    }
  });
  ipc.handle(REFERENCE_SEARCH_CHANNELS.revokeDirectory, async (event, payload) => {
    authorize(event);
    if (!validReferenceDirectoryRevoke(payload) || selected?.source.sourceId !== payload.sourceId)
      throw new Error("Directory is not authorized");
    reset();
    await Promise.allSettled([...pending.values()].map((request) => request.task));
  });
  const navigating = (event, _url, _inPlace, isMainFrame) => {
    if (event.isMainFrame ?? isMainFrame) reset();
  };
  const inPage = (_event, _url, isMainFrame) => {
    if (isMainFrame) reset();
  };
  contents.on("did-start-navigation", navigating);
  contents.on("did-navigate-in-page", inPage);
  contents.on("render-process-gone", reset);
  return () => {
    if (!disposed) {
      disposed = true;
      reset();
      ipc.removeHandler(REFERENCE_SEARCH_CHANNELS.search);
      ipc.removeHandler(REFERENCE_SEARCH_CHANNELS.cancel);
      ipc.removeHandler(REFERENCE_SEARCH_CHANNELS.chooseDirectory);
      ipc.removeHandler(REFERENCE_SEARCH_CHANNELS.revokeDirectory);
      contents.off("did-start-navigation", navigating);
      contents.off("did-navigate-in-page", inPage);
      contents.off("render-process-gone", reset);
    }
    disposal ??= (async () => {
      await Promise.allSettled([selection, ...[...pending.values()].map((request) => request.task)]);
      if (resource) {
        const service = await resource.catch(() => void 0);
        await service?.dispose();
      }
    })();
    return disposal;
  };
}

// src/main/shell/rendererProtocol.ts
var import_promises4 = require("node:fs/promises");
var import_node_path9 = __toESM(require("node:path"));
var import_node_url = require("node:url");
var import_electron = require("electron");
async function fetchRendererAsset({
  request,
  rendererRoot,
  asset,
  csp
}) {
  const resolved = await (0, import_promises4.realpath)(asset);
  const relative = import_node_path9.default.relative(rendererRoot, resolved);
  if (import_node_path9.default.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${import_node_path9.default.sep}`))
    return new Response("Forbidden", { status: 403 });
  const response = await import_electron.net.fetch((0, import_node_url.pathToFileURL)(resolved).href);
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", csp);
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status,
    headers
  });
}
async function serveRendererRequest({
  request,
  rendererRoot,
  csp
}) {
  if (!["GET", "HEAD"].includes(request.method))
    return new Response("Method not allowed", { status: 405 });
  if (!rendererRoot) return new Response("Not found", { status: 404 });
  const redirect = resolveLegacyWorkbenchRedirect(request.url);
  if (redirect) return Response.redirect(redirect, 302);
  const requested = resolveRendererAsset(rendererRoot, request.url);
  if (!requested) return new Response("Forbidden", { status: 403 });
  try {
    return await fetchRendererAsset({ request, rendererRoot, asset: requested, csp });
  } catch {
    const fallback = resolveCloudAssetFallback(rendererRoot, request.url);
    if (fallback) {
      try {
        return await fetchRendererAsset({ request, rendererRoot, asset: fallback, csp });
      } catch {
      }
    }
    return new Response("Not found", { status: 404 });
  }
}

// src/main/index.ts
var liveFlag = process.argv.indexOf("--live-profile");
if (liveFlag !== process.argv.lastIndexOf("--live-profile") || liveFlag >= 0 && !process.argv[liveFlag + 1])
  throw new Error("Expected one explicit live profile");
var live;
var profile = (0, import_node_fs4.mkdtempSync)(import_node_path10.default.join((0, import_node_os3.tmpdir)(), "raccoon-lab-desktop-preview-"));
import_electron2.app.setName("Raccoon Lab Desktop Preview");
import_electron2.app.setPath("userData", profile);
import_electron2.protocol.registerSchemesAsPrivileged([
  { scheme: SHELL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);
import_electron2.app.whenReady().then(async () => {
  if (liveFlag >= 0) live = await createLiveWorkspace(process.argv[liveFlag + 1]);
  const rendererRoot = await (0, import_promises5.realpath)(import_node_path10.default.join(import_electron2.app.getAppPath(), "out"));
  import_electron2.protocol.handle(
    SHELL_SCHEME,
    (request) => serveRendererRequest({ request, rendererRoot, csp: SHELL_CSP })
  );
  import_electron2.session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false)
  );
  import_electron2.session.defaultSession.setPermissionCheckHandler(() => false);
  const window = new import_electron2.BrowserWindow({
    width: 1e3,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    title: "Raccoon Lab \xB7 \u684C\u9762\u8FC1\u79FB\u9A8C\u8BC1",
    webPreferences: shellWebPreferences(import_node_path10.default.join(import_electron2.app.getAppPath(), "dist/electron/preload.cjs"))
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!isShellUrl(url)) event.preventDefault();
  });
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  const disposePreview = registerPreviewBridge(
    import_electron2.ipcMain,
    window,
    live?.cwd ?? profile,
    live?.createPeer
  );
  const disposeReferenceSearch = registerReferenceSearchBridge(
    import_electron2.ipcMain,
    window,
    void 0,
    async () => {
      const result = await import_electron2.dialog.showOpenDialog(window, {
        title: "\u9009\u62E9\u53EA\u8BFB\u5143\u6570\u636E\u76EE\u5F55\uFF08\u4EC5\u5F53\u524D\u7A97\u53E3\u6709\u6548\uFF09",
        properties: ["openDirectory"]
      });
      return result.canceled || result.filePaths.length !== 1 ? null : result.filePaths[0];
    }
  );
  let closeReady = false;
  let closing;
  window.on("close", (event) => {
    if (closeReady) return;
    event.preventDefault();
    closing ??= Promise.all([disposePreview(), disposeReferenceSearch()]).then(async () => {
      await live?.close();
      closeReady = true;
      window.close();
    }).catch(() => console.error("[desktop-preview] window cleanup failed"));
  });
  window.on("closed", () => {
    void Promise.all([disposePreview(), disposeReferenceSearch()]).catch(() => {
    });
  });
  import_electron2.ipcMain.handle(STATUS_CHANNEL, (event) => {
    if (!isTrustedStatusSender({
      senderId: event.sender.id,
      windowId: window.webContents.id,
      senderFrame: event.senderFrame,
      mainFrame: window.webContents.mainFrame,
      url: event.senderFrame?.url || ""
    }))
      throw new Error("Untrusted desktop shell caller");
    return {
      version: import_electron2.app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
      profile: "temporary",
      capabilities: {
        localAgent: live ? "text-only" : false,
        files: false,
        referenceSearch: REFERENCE_SEARCH_MODE,
        directoryReferences: "window-metadata"
      }
    };
  });
  window.webContents.once(
    "did-finish-load",
    () => console.info("[desktop-shell] loaded with isolated temporary profile")
  );
  window.on("closed", () => import_electron2.ipcMain.removeHandler(STATUS_CHANNEL));
  await window.loadURL(SHELL_URL);
}).catch(async (error) => {
  await live?.close().catch(() => {
  });
  console.error("[desktop-shell] startup failed", error);
  import_electron2.app.exit(1);
});
import_electron2.app.on("window-all-closed", () => import_electron2.app.quit());
