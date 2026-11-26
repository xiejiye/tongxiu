"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAgentBrowserEnvOverrides = getAgentBrowserEnvOverrides;
exports.registerAgentBrowserOwner = registerAgentBrowserOwner;
exports.getAgentBrowserTurn = getAgentBrowserTurn;
exports.beginAgentBrowserTurn = beginAgentBrowserTurn;
exports.endAgentBrowserTurn = endAgentBrowserTurn;
exports.verifyAgentBrowserDescriptor = verifyAgentBrowserDescriptor;
exports.publishAgentBrowserResult = publishAgentBrowserResult;
exports.requestAgentBrowser = requestAgentBrowser;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_http_1 = __importDefault(require("node:http"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const webviewBrowserHost_1 = require("./webviewBrowserHost");
const signingKey = (0, node_crypto_1.randomBytes)(32).toString('hex');
const owners = new Map();
const turns = new Map();
// Per-turn capabilities stay in the native process and ACP transport, never
// renderer state. Ending/replacing a turn revokes its capability immediately.
const turnBindings = new Map();
const turnKey = (ownerId, sessionId) => JSON.stringify([ownerId, sessionId]);
const bindings = new Map();
let keyDirectory;
let hostedServer;
const viewerAuth = (id, port) => (0, node_crypto_1.createHmac)('sha256', signingKey).update(`viewer-auth:${id}:${port}`).digest('hex');
const descriptorSignature = (id, port) => (0, node_crypto_1.createHmac)('sha256', signingKey).update(`webview-descriptor:${id}:${port}`).digest();
function startHostedServer() {
    if (hostedServer || !keyDirectory || ![...owners.values()].some(owner => owner.createHosted))
        return;
    const file = node_path_1.default.join(keyDirectory, 'host.json');
    const starting = (0, webviewBrowserHost_1.createWebviewBrowserServer)({
        key: signingKey,
        auth: viewerAuth,
        descriptor: (id, port) => ({
            version: 2,
            id,
            port,
            signature: descriptorSignature(id, port).toString('hex'),
        }),
        create: (descriptor, options) => {
            const candidates = [...owners.values()].filter(owner => owner.createHosted);
            // This phase supports one owning window; never guess a window when several exist.
            if (candidates.length !== 1)
                throw new Error('BROWSER_WINDOW_AMBIGUOUS');
            return candidates[0].createHosted(descriptor, options);
        },
        bind: async (descriptor, binding) => {
            if (typeof binding !== 'string' || !/^[a-f0-9]{64}$/.test(binding))
                throw new Error('BROWSER_BINDING_INVALID');
            const key = [...turnBindings].find(([, value]) => value === binding)?.[0];
            if (!key)
                throw new Error('BROWSER_BINDING_EXPIRED');
            const [ownerId, sessionId] = JSON.parse(key);
            const owner = owners.get(ownerId);
            const turn = turns.get(key);
            if (!owner || !turn?.active)
                throw new Error('BROWSER_BINDING_EXPIRED');
            const prior = bindings.get(descriptor.id);
            if (prior && (prior.ownerId !== ownerId || prior.sessionId !== sessionId))
                throw new Error('BROWSER_BINDING_CONFLICT');
            if (!prior && bindings.size >= 65536)
                throw new Error('BROWSER_BINDING_LIMIT');
            bindings.set(descriptor.id, { ownerId, sessionId });
            await owner.attach(sessionId, descriptor, turn);
            if (turnBindings.get(key) !== binding || turns.get(key) !== turn)
                throw new Error('BROWSER_BINDING_EXPIRED');
        },
    });
    hostedServer = starting;
    void starting
        .then(server => {
        if (hostedServer !== starting) {
            server.close();
            return;
        }
        try {
            node_fs_1.default.writeFileSync(file, JSON.stringify({ port: server.port }), { mode: 0o600 });
        }
        catch (error) {
            server.close();
            throw error;
        }
    })
        .catch(() => {
        if (hostedServer === starting)
            hostedServer = undefined;
    });
}
function getAgentBrowserEnvOverrides() {
    if (!keyDirectory) {
        keyDirectory = node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'raccoon-browser-view-'));
        node_fs_1.default.chmodSync(keyDirectory, 0o700);
        node_fs_1.default.writeFileSync(node_path_1.default.join(keyDirectory, 'key'), signingKey, { mode: 0o600 });
        process.once('exit', () => {
            try {
                node_fs_1.default.rmSync(keyDirectory, { recursive: true, force: true });
            }
            catch {
                /* OS cleanup */
            }
        });
    }
    startHostedServer();
    return {
        RACCOON_BROWSER_VIEW_KEY_FILE: node_path_1.default.join(keyDirectory, 'key'),
        RACCOON_BROWSER_HOST_FILE: node_path_1.default.join(keyDirectory, 'host.json'),
    };
}
function registerAgentBrowserOwner(ownerId, attach, turnChanged, createHosted) {
    const owner = { attach, turnChanged, createHosted };
    owners.set(ownerId, owner);
    if (createHosted)
        startHostedServer();
    return () => {
        if (owners.get(ownerId) !== owner)
            return;
        owners.delete(ownerId);
        if (![...owners.values()].some(owner => owner.createHosted)) {
            const pending = hostedServer;
            hostedServer = undefined;
            void pending?.then(server => server.close()).catch(() => { });
            try {
                node_fs_1.default.unlinkSync(node_path_1.default.join(keyDirectory, 'host.json'));
            }
            catch {
                /* Already retired. */
            }
        }
        for (const key of turns.keys())
            if (JSON.parse(key)[0] === ownerId) {
                turns.delete(key);
                turnBindings.delete(key);
            }
    };
}
function getAgentBrowserTurn(ownerId, sessionId) {
    return turns.get(turnKey(ownerId, sessionId));
}
async function beginAgentBrowserTurn(ownerId, sessionId, id) {
    const turn = { id, active: true };
    const key = turnKey(ownerId, sessionId);
    const binding = (0, node_crypto_1.randomBytes)(32).toString('hex');
    turns.set(key, turn);
    turnBindings.set(key, binding);
    // Browser cleanup must not prevent an unrelated Agent task from starting.
    await owners
        .get(ownerId)
        ?.turnChanged?.(sessionId, turn)
        .catch(error => console.warn('[agent-browser] turn start synchronization failed', error));
    return binding;
}
function endAgentBrowserTurn(ownerId, sessionId, id) {
    const turn = getAgentBrowserTurn(ownerId, sessionId);
    if (!turn?.active || turn.id !== id)
        return;
    const ended = { id, active: false };
    turns.set(turnKey(ownerId, sessionId), ended);
    turnBindings.delete(turnKey(ownerId, sessionId));
    void owners
        .get(ownerId)
        ?.turnChanged?.(sessionId, ended)
        .catch(error => console.warn('[agent-browser] turn end synchronization failed', error));
}
function verifyAgentBrowserDescriptor(value) {
    if (!value || typeof value !== 'object')
        return null;
    const d = value;
    if (d.version !== 2 ||
        !/^[a-f0-9-]{36}$/.test(d.id) ||
        !Number.isInteger(d.port) ||
        d.port < 1 ||
        d.port > 65535 ||
        !/^[a-f0-9]{64}$/.test(d.signature))
        return null;
    const signature = descriptorSignature(d.id, d.port);
    if (!(0, node_crypto_1.timingSafeEqual)(signature, Buffer.from(d.signature, 'hex')))
        return null;
    return {
        version: d.version,
        id: d.id,
        port: d.port,
        signature: d.signature,
        closed: d.closed === true,
        ...(Number.isSafeInteger(d.selected) ? { selected: d.selected } : {}),
    };
}
function publishAgentBrowserResult(ownerId, sessionId, update, turnId) {
    if (update?.sessionUpdate !== 'tool_call_update')
        return update;
    const descriptor = verifyAgentBrowserDescriptor(update.rawOutput?.mcp_structured_content?.raccoonBrowser);
    if (update.rawOutput?.mcp_structured_content?.raccoonBrowser) {
        const { raccoonBrowser: _private, ...publicContent } = update.rawOutput.mcp_structured_content;
        update = {
            ...update,
            rawOutput: { ...update.rawOutput, mcp_structured_content: publicContent },
        };
    }
    const owner = ownerId === undefined ? undefined : owners.get(ownerId);
    if (!descriptor || !owner || ownerId === undefined)
        return update;
    const turn = getAgentBrowserTurn(ownerId, sessionId);
    if (!descriptor.closed && turn && (!turn.active || turn.id !== turnId)) {
        // A page first reported after its turn ended was never presented to the user.
        if (!turn.active && !bindings.has(descriptor.id))
            void requestAgentBrowser(descriptor, 'close').catch(() => { });
        return update;
    }
    const prior = bindings.get(descriptor.id);
    if (prior && (prior.ownerId !== ownerId || prior.sessionId !== sessionId))
        return update;
    if (!prior && bindings.size >= 65536)
        return update;
    bindings.set(descriptor.id, { ownerId, sessionId });
    void owner.attach(sessionId, descriptor, turn).catch(() => { });
    return update;
}
function requestAgentBrowser(descriptor, method, params = {}) {
    return new Promise((resolve, reject) => {
        const request = node_http_1.default.request({
            hostname: '127.0.0.1',
            port: descriptor.port,
            method: 'POST',
            path: `/job/${descriptor.id}`,
            headers: {
                Authorization: `Bearer ${viewerAuth(descriptor.id, descriptor.port)}`,
                'Content-Type': 'application/json',
            },
            agent: false,
        }, response => {
            const chunks = [];
            let size = 0;
            response.on('data', chunk => {
                size += chunk.length;
                if (size > 12 * 1024 * 1024) {
                    response.destroy();
                    reject(new Error('BROWSER_VIEW_RESPONSE_LIMIT'));
                }
                else
                    chunks.push(chunk);
            });
            response.on('error', () => reject(new Error('BROWSER_VIEW_UNAVAILABLE')));
            response.on('end', () => {
                try {
                    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    if (response.statusCode !== 200 || result.error)
                        throw new Error();
                    resolve(result.result);
                }
                catch {
                    reject(new Error('BROWSER_VIEW_UNAVAILABLE'));
                }
            });
        });
        request.setTimeout(5000, () => request.destroy());
        request.on('error', () => reject(new Error('BROWSER_VIEW_UNAVAILABLE')));
        request.end(JSON.stringify({ method, params }));
    });
}
//# sourceMappingURL=agentBrowserSessions.js.map