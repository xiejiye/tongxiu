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
Object.defineProperty(exports, "__esModule", { value: true });
exports.__setBrowserLauncherForTest = __setBrowserLauncherForTest;
exports.startBrowserConnectorDaemon = startBrowserConnectorDaemon;
exports.getDaemonConnectionInfo = getDaemonConnectionInfo;
exports.getDaemonStatus = getDaemonStatus;
exports.stopBrowserConnectorDaemon = stopBrowserConnectorDaemon;
const http = __importStar(require("http"));
const crypto_1 = require("crypto");
const child_process_1 = require("child_process");
const ws_1 = require("ws");
/**
 * Browser Connector Daemon (Phase 1) — the local I/O layer.
 *
 * Runs inside Electron main: a loopback HTTP server (the MCP Gateway calls it)
 * plus a WebSocket endpoint `/ext` the MV3 extension connects back to. The daemon does NO
 * business policy — it relays an allowlisted command set to the extension and returns
 * structured results. All policy (routing/clean/chunk/audit) lives in the
 * Gateway (browser-gateway MCP server).
 *
 * Security boundary:
 *  - bind 127.0.0.1 only
 *  - HTTP /command requires the per-session Bearer token (handed to the gateway
 *    via env, never to web pages)
 *  - WS /ext upgrade requires an `Origin: chrome-extension://<id>` (rejects
 *    http(s)/null so a local web page can't impersonate the extension)
 *  - every extension reply is schema- + extractor-identity-validated before the
 *    gateway is allowed to trust it
 */
// Single deterministic loopback port. Both the daemon and the extension use it,
// so they always agree — no per-instance port negotiation. A multi-port probe
// was tried earlier but it (a) lets the two sides disagree on a port and (b)
// spams the extension console with ERR_CONNECTION_REFUSED for every dead port.
const DAEMON_PORT = 47615;
const BIND_RETRY_DELAYS_MS = [200, 500, 1000]; // brief retries if a prior instance is still releasing the port
const READ_COMMAND_TIMEOUT_MS = 35_000;
const OPEN_URL_COMMAND_TIMEOUT_MS = 75_000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const STALE_AFTER_MS = 90_000;
const ALLOWED_COMMAND_ACTIONS = new Set([
    'read_current_page',
    'open_url_and_read',
    'snapshot',
    'click',
    'fill',
    'submit',
]);
const BROWSER_ACTIONS = new Set(['snapshot', 'click', 'fill', 'submit']);
function isBrowserAction(action) {
    return BROWSER_ACTIONS.has(action);
}
// Known extractors the daemon will accept identities for (mirrors the gateway
// registry). Guards against stale/unknown extractor reports.
const KNOWN_EXTRACTORS = {
    wechat_article: '1.0.0',
    generic_article: '1.0.0',
};
let server = null;
let wss = null;
let activePort = null;
let token = null;
let extSocket = null;
let lastSeenAt = 0;
let extensionVersion = null;
let browserName = null;
let extensionPaused = false;
let lastError = null;
let lastRead = null;
let allowedExtensionIds = [];
let allowAnyExtension = false;
let heartbeatTimer = null;
const pending = new Map();
// ── helpers ──────────────────────────────────────────────────────────────────
function isExtensionConnected() {
    return (!!extSocket &&
        extSocket.readyState === ws_1.WebSocket.OPEN &&
        Date.now() - lastSeenAt < STALE_AFTER_MS);
}
function recordError(code, detail) {
    lastError = { code, detail, at: new Date().toISOString() };
}
function hostFromUrl(url) {
    if (!url)
        return undefined;
    try {
        return new URL(url).host;
    }
    catch {
        return undefined;
    }
}
function numberField(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
function boolField(value) {
    return typeof value === 'boolean' ? value : undefined;
}
function extractionDiagnostics(metadata) {
    const value = metadata?.extractionDiagnostics;
    return value && typeof value === 'object' ? value : {};
}
function argsUrl(args) {
    return typeof args.url === 'string' ? args.url : undefined;
}
function recordLastReadSuccess(action, args, reply, durationMs) {
    const diag = extractionDiagnostics(reply.metadata);
    const actionData = reply.data ?? {};
    const actionUrl = typeof actionData.url === 'string' ? actionData.url : undefined;
    const actionFinalUrl = typeof actionData.finalUrl === 'string' ? actionData.finalUrl : undefined;
    const actionTitle = typeof actionData.title === 'string' ? actionData.title : undefined;
    const finalUrl = actionFinalUrl ?? actionUrl ?? reply.finalUrl ?? reply.url ?? argsUrl(args);
    const contentChars = numberField(diag.contentChars) ?? reply.content?.length;
    lastRead = {
        ok: true,
        action,
        url: reply.url ?? argsUrl(args),
        finalUrl,
        host: hostFromUrl(finalUrl),
        title: actionTitle ?? reply.title,
        extractorId: reply.extractorId ?? (typeof diag.extractorId === 'string' ? diag.extractorId : undefined),
        contentChars,
        sampleCount: numberField(diag.sampleCount),
        isLikelyPartial: boolField(diag.isLikelyPartial),
        durationMs,
        at: new Date().toISOString(),
    };
}
function recordLastReadFailure(action, args, error, detail, durationMs) {
    const url = argsUrl(args);
    lastRead = {
        ok: false,
        action,
        url,
        finalUrl: url,
        host: hostFromUrl(url),
        error,
        detail,
        durationMs,
        at: new Date().toISOString(),
    };
}
/**
 * Decide whether a WS upgrade Origin may connect. Must be a chrome-extension://
 * origin AND pass the allowlist policy:
 *  - allowAnyExtension → accept any (development default / packaged opt-in)
 *  - else allowedExtensionIds non-empty → accept only those
 *  - else (production, unconfigured) → reject all, record extension_id_not_configured
 */
function isAllowedExtensionOrigin(origin) {
    if (typeof origin !== 'string')
        return false;
    const m = /^chrome-extension:\/\/([a-p]{32})$/i.exec(origin);
    if (!m)
        return false;
    if (allowAnyExtension)
        return true;
    if (allowedExtensionIds.length > 0)
        return allowedExtensionIds.includes(m[1].toLowerCase());
    recordError('extension_id_not_configured', 'no allowed extension id configured (production)');
    return false;
}
function sendJson(res, status, body) {
    const payload = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(payload);
}
function readBody(req) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', c => {
            data += c;
            if (data.length > 1_000_000)
                reject(new Error('payload too large'));
        });
        req.on('end', () => resolve(data));
        req.on('error', reject);
    });
}
/** Minimal envelope every reply must satisfy (ok-true or ok-false). */
function hasValidEnvelope(reply) {
    return !!reply && typeof reply.request_id === 'string' && typeof reply.ok === 'boolean';
}
/** Content + extractor-identity validation — applied ONLY to ok:true replies.
 *  Returns an error code if the success payload is malformed or the extractor
 *  identity doesn't match what we requested, else null. */
function validateOkReply(reply, requestedId, requestedVersion, action) {
    if (isBrowserAction(action)) {
        const data = reply.data;
        if (!data ||
            typeof data !== 'object' ||
            Array.isArray(data) ||
            data.ok !== true ||
            data.action !== action ||
            typeof data.url !== 'string' ||
            typeof data.title !== 'string') {
            return 'connector_protocol_error';
        }
        return null;
    }
    if (typeof reply.extractorId !== 'string' ||
        typeof reply.version !== 'string' ||
        typeof reply.title !== 'string' ||
        typeof reply.content !== 'string') {
        return 'connector_protocol_error';
    }
    // open_url_and_read must report where the browser actually landed.
    if (action === 'open_url_and_read' && typeof reply.finalUrl !== 'string') {
        return 'connector_protocol_error';
    }
    const id = reply.extractorId;
    const version = reply.version;
    if (requestedId === 'auto') {
        // extension chose by URL; must be a known extractor at the known version
        if (!(id in KNOWN_EXTRACTORS) || KNOWN_EXTRACTORS[id] !== version) {
            return 'extractor_version_mismatch';
        }
    }
    else if (id !== requestedId || version !== requestedVersion) {
        return 'extractor_version_mismatch';
    }
    return null;
}
// ── browser launcher + wait-for-connect ────────────────────────────────────
const DEFAULT_CONNECT_TIMEOUT_MS = 12_000;
const EXTENSION_POLL_INTERVAL_MS = 300;
function connectTimeoutMs() {
    const override = Number(process.env.BROWSER_CONNECTOR_CONNECT_TIMEOUT_MS);
    return Number.isFinite(override) && override > 0 ? override : DEFAULT_CONNECT_TIMEOUT_MS;
}
/** Spawn a detached process and resolve once we know whether it started.
 *  ALWAYS attaches an `error` listener — a missing binary (ENOENT) fires an
 *  async `error` event, not a sync throw, and an unhandled one can crash the
 *  Electron main process. Resolves true on `spawn`, false on `error`. */
function spawnDetached(command, args) {
    return new Promise(resolve => {
        let settled = false;
        const settle = (ok, child) => {
            if (settled)
                return;
            settled = true;
            if (ok && child) {
                try {
                    child.unref();
                }
                catch {
                    /* ignore */
                }
            }
            resolve(ok);
        };
        let child;
        try {
            child = (0, child_process_1.spawn)(command, args, { stdio: 'ignore', detached: true });
        }
        catch {
            settle(false);
            return;
        }
        child.once('error', () => settle(false)); // ENOENT / spawn failure
        child.once('spawn', () => settle(true, child));
        // Belt-and-suspenders: if neither event fires promptly, assume it started.
        setTimeout(() => settle(true, child), 1500);
    });
}
/** Launch the user's default-supported browser (Chrome) so its MV3 extension
 *  service worker wakes and connects back. We launch the BROWSER ONLY (no URL) — the
 *  extension opens the tab itself. NOT remote-debugging; the valid signal is
 *  the extension connection, never process existence. Returns true if a launch command
 *  successfully started. */
async function ensureBrowserLaunched() {
    if (process.platform === 'darwin') {
        return spawnDetached('open', ['-a', 'Google Chrome']);
    }
    if (process.platform === 'win32') {
        // `start` is a cmd builtin; launch Chrome by name (resolved from App Paths).
        return spawnDetached('cmd', ['/c', 'start', '', 'chrome']);
    }
    // linux: try the common binaries in order — each candidate's ENOENT is handled
    // by spawnDetached's error listener, so we genuinely fall through to the next.
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
        if (await spawnDetached(bin, []))
            return true;
    }
    return false;
}
let launchBrowser = ensureBrowserLaunched;
function __setBrowserLauncherForTest(fn) {
    launchBrowser = fn ?? ensureBrowserLaunched;
}
function waitForExtensionConnected(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    return new Promise(resolve => {
        const tick = () => {
            if (isExtensionConnected())
                return resolve(true);
            if (Date.now() >= deadline)
                return resolve(false);
            setTimeout(tick, EXTENSION_POLL_INTERVAL_MS);
        };
        tick();
    });
}
// ── command relay ─────────────────────────────────────────────────────────────
async function handleCommand(req, res) {
    const auth = req.headers['authorization'];
    if (!token || auth !== `Bearer ${token}`) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' });
        return;
    }
    let parsed;
    try {
        parsed = JSON.parse(await readBody(req));
    }
    catch {
        sendJson(res, 400, { ok: false, error: 'bad_request' });
        return;
    }
    const action = parsed.action ?? 'read_current_page';
    const startedAt = Date.now();
    const args = parsed.args ?? {};
    if (!ALLOWED_COMMAND_ACTIONS.has(action)) {
        recordError('unknown_action', action);
        sendJson(res, 400, { ok: false, error: 'unknown_action', detail: action });
        return;
    }
    // Connection gate (spec §11.1): for an open-URL request we may start the
    // browser and wait for the extension to connect; for read_current_page we can't
    // fabricate a "current page", so require an already-connected extension.
    if (!isExtensionConnected()) {
        if (action === 'open_url_and_read') {
            const launched = await launchBrowser();
            if (!launched) {
                recordError('browser_launch_failed');
                recordLastReadFailure(action, args, 'browser_launch_failed', undefined, Date.now() - startedAt);
                sendJson(res, 502, { ok: false, error: 'browser_launch_failed' });
                return;
            }
            const connected = await waitForExtensionConnected(connectTimeoutMs());
            if (!connected) {
                recordError('extension_not_connected');
                recordLastReadFailure(action, args, 'extension_not_connected', undefined, Date.now() - startedAt);
                sendJson(res, 409, { ok: false, error: 'extension_not_connected' });
                return;
            }
        }
        else {
            recordError('extension_not_connected');
            recordLastReadFailure(action, args, 'extension_not_connected', undefined, Date.now() - startedAt);
            sendJson(res, 409, { ok: false, error: 'extension_not_connected' });
            return;
        }
    }
    const requestId = typeof parsed.request_id === 'string' ? parsed.request_id : (0, crypto_1.randomUUID)();
    const requestedId = typeof args.extractorId === 'string' ? args.extractorId : 'auto';
    const requestedVersion = typeof args.version === 'string' ? args.version : '*';
    try {
        const reply = await relayToExtension({ request_id: requestId, action, args }, requestedId, requestedVersion, action === 'open_url_and_read' ? OPEN_URL_COMMAND_TIMEOUT_MS : READ_COMMAND_TIMEOUT_MS);
        // 1) envelope must be well-formed regardless of ok.
        if (!hasValidEnvelope(reply)) {
            recordError('connector_protocol_error');
            recordLastReadFailure(action, args, 'connector_protocol_error', undefined, Date.now() - startedAt);
            sendJson(res, 422, { ok: false, error: 'connector_protocol_error' });
            return;
        }
        // 2) the extension reported a real, structured failure — pass it through
        //    (don't mask it as a protocol error). 502 = upstream extension error.
        if (!reply.ok) {
            const err = typeof reply.error === 'string' && reply.error ? reply.error : 'connector_protocol_error';
            const detail = typeof reply.message === 'string' ? reply.message : undefined;
            recordError(err, detail);
            recordLastReadFailure(action, args, err, detail, Date.now() - startedAt);
            sendJson(res, 502, { ok: false, error: err, detail });
            return;
        }
        // 3) only success payloads get content + extractor-identity validation.
        //    open_url_and_read additionally requires a finalUrl (where we landed).
        const invalid = validateOkReply(reply, requestedId, requestedVersion, action);
        if (invalid) {
            recordError(invalid);
            recordLastReadFailure(action, args, invalid, undefined, Date.now() - startedAt);
            sendJson(res, 422, { ok: false, error: invalid });
            return;
        }
        lastError = null; // clear on success
        recordLastReadSuccess(action, args, reply, Date.now() - startedAt);
        sendJson(res, 200, isBrowserAction(action)
            ? { ok: true, data: reply.data ?? {} }
            : {
                ok: true,
                data: {
                    url: reply.url,
                    finalUrl: reply.finalUrl ?? reply.url,
                    title: reply.title,
                    author: reply.author,
                    publishedAt: reply.publishedAt,
                    content: reply.content,
                    metadata: reply.metadata ?? {},
                },
            });
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message === 'timeout') {
            recordError('timeout');
            recordLastReadFailure(action, args, 'timeout', undefined, Date.now() - startedAt);
            sendJson(res, 504, { ok: false, error: 'timeout' });
        }
        else {
            recordError('connector_protocol_error', message);
            recordLastReadFailure(action, args, 'connector_protocol_error', message, Date.now() - startedAt);
            sendJson(res, 502, { ok: false, error: 'connector_protocol_error' });
        }
    }
}
function relayToExtension(command, requestedExtractorId, requestedVersion, timeoutMs) {
    return new Promise((resolve, reject) => {
        if (!extSocket || extSocket.readyState !== ws_1.WebSocket.OPEN) {
            reject(new Error('extension_not_connected'));
            return;
        }
        const timer = setTimeout(() => {
            pending.delete(command.request_id);
            reject(new Error('timeout'));
        }, timeoutMs);
        pending.set(command.request_id, {
            resolve,
            reject,
            timer,
            requestedExtractorId,
            requestedVersion,
        });
        extSocket.send(JSON.stringify({ type: 'command', ...command }));
    });
}
// ── WS lifecycle ────────────────────────────────────────────────────────────
function attachExtension(socket) {
    // Single active extension socket (Phase 1). Replace any stale one.
    if (extSocket && extSocket !== socket) {
        try {
            extSocket.close();
        }
        catch {
            /* ignore */
        }
    }
    extSocket = socket;
    lastSeenAt = Date.now();
    socket.on('message', raw => {
        lastSeenAt = Date.now();
        let msg;
        try {
            msg = JSON.parse(raw.toString());
        }
        catch {
            return;
        }
        if (msg.type === 'hello') {
            extensionVersion = typeof msg.version === 'string' ? msg.version : null;
            browserName = typeof msg.browser === 'string' ? msg.browser : null;
            if (typeof msg.paused === 'boolean')
                extensionPaused = msg.paused;
            return;
        }
        // The extension pushes a state update (e.g. pause toggled) without a command.
        if (msg.type === 'state') {
            if (typeof msg.paused === 'boolean')
                extensionPaused = msg.paused;
            return;
        }
        if (msg.type === 'pong')
            return;
        if (msg.type === 'reply' && typeof msg.request_id === 'string') {
            const entry = pending.get(msg.request_id);
            if (entry) {
                clearTimeout(entry.timer);
                pending.delete(msg.request_id);
                entry.resolve(msg);
            }
        }
    });
    const onGone = () => {
        if (extSocket === socket) {
            extSocket = null;
            // No stale state once disconnected.
            extensionPaused = false;
            extensionVersion = null;
            browserName = null;
        }
    };
    socket.on('close', onGone);
    socket.on('error', onGone);
}
function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
        if (extSocket && extSocket.readyState === ws_1.WebSocket.OPEN) {
            try {
                extSocket.send(JSON.stringify({ type: 'ping' }));
            }
            catch {
                /* ignore */
            }
        }
    }, HEARTBEAT_INTERVAL_MS);
    // Don't keep the event loop alive solely for the heartbeat.
    heartbeatTimer.unref?.();
}
function stopHeartbeat() {
    if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }
}
function listenOnce(httpServer, port) {
    return new Promise((resolve, reject) => {
        const onError = (err) => {
            httpServer.removeListener('listening', onListening);
            reject(err);
        };
        const onListening = () => {
            httpServer.removeListener('error', onError);
            resolve();
        };
        httpServer.once('error', onError);
        httpServer.once('listening', onListening);
        httpServer.listen(port, '127.0.0.1');
    });
}
/** Bind the desired loopback port, with a few brief retries if a prior instance
 *  is still releasing it (EADDRINUSE). Returns the actually-bound port (handles
 *  port 0 = OS-assigned ephemeral, used by tests). */
async function bindDaemonPort(httpServer, desiredPort) {
    let lastErr;
    for (let attempt = 0; attempt <= BIND_RETRY_DELAYS_MS.length; attempt++) {
        try {
            await listenOnce(httpServer, desiredPort);
            const addr = httpServer.address();
            return addr && typeof addr === 'object' ? addr.port : desiredPort;
        }
        catch (err) {
            lastErr = err;
            if (err.code !== 'EADDRINUSE')
                break;
            const delay = BIND_RETRY_DELAYS_MS[attempt];
            if (delay)
                await new Promise(r => setTimeout(r, delay));
        }
    }
    throw lastErr ?? new Error('failed to bind browser-connector daemon port');
}
// ── public API ─────────────────────────────────────────────────────────────
async function startBrowserConnectorDaemon(opts = {}) {
    if (server && activePort && token) {
        return { url: `http://127.0.0.1:${activePort}`, token };
    }
    // Origin allowlist policy (computed by the caller; see Electron main).
    allowedExtensionIds = (opts.allowedExtensionIds ?? []).map(id => id.toLowerCase());
    allowAnyExtension = opts.allowAnyExtension ?? false;
    // Port resolution: explicit override (tests) → env → the default fixed port.
    const envPort = Number(process.env.BROWSER_CONNECTOR_PORT);
    const desiredPort = opts.port ?? (Number.isInteger(envPort) && envPort >= 0 ? envPort : DAEMON_PORT);
    token = (0, crypto_1.randomBytes)(24).toString('hex');
    server = http.createServer((req, res) => {
        if (req.method === 'POST' && req.url === '/command') {
            void handleCommand(req, res);
            return;
        }
        if (req.method === 'GET' && req.url === '/status') {
            sendJson(res, 200, getDaemonStatus());
            return;
        }
        sendJson(res, 404, { ok: false, error: 'not_found' });
    });
    wss = new ws_1.WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => {
        if (req.url !== '/ext') {
            socket.destroy();
            return;
        }
        // Hardening: only an allowlisted chrome-extension origin may connect.
        if (!isAllowedExtensionOrigin(req.headers['origin'])) {
            socket.destroy();
            return;
        }
        wss.handleUpgrade(req, socket, head, ws => attachExtension(ws));
    });
    try {
        activePort = await bindDaemonPort(server, desiredPort);
    }
    catch (err) {
        process.stderr.write(`[browser-connector-daemon] failed to bind 127.0.0.1:${desiredPort}: ${err?.message ?? err}\n`);
        server = null;
        wss = null;
        token = null;
        return null;
    }
    startHeartbeat();
    return { url: `http://127.0.0.1:${activePort}`, token };
}
function getDaemonConnectionInfo() {
    if (!activePort || !token)
        return null;
    return { url: `http://127.0.0.1:${activePort}`, token };
}
function getDaemonStatus() {
    const connected = isExtensionConnected();
    return {
        daemonRunning: server !== null,
        extensionConnected: connected,
        // Disconnected takes priority — never report "未连接 但 已暂停".
        paused: connected ? extensionPaused : false,
        lastSeenAt: lastSeenAt ? new Date(lastSeenAt).toISOString() : null,
        extensionVersion: connected ? extensionVersion : null,
        browser: connected ? browserName : null,
        port: activePort,
        lastError,
        lastRead,
    };
}
async function stopBrowserConnectorDaemon() {
    stopHeartbeat();
    for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('daemon_stopping'));
    }
    pending.clear();
    try {
        extSocket?.close();
    }
    catch {
        /* ignore */
    }
    extSocket = null;
    extensionPaused = false;
    extensionVersion = null;
    browserName = null;
    lastSeenAt = 0;
    lastError = null;
    lastRead = null;
    await new Promise(resolve => {
        if (!server)
            return resolve();
        server.close(() => resolve());
    });
    wss = null;
    server = null;
    activePort = null;
    token = null;
}
//# sourceMappingURL=browserConnectorDaemon.js.map