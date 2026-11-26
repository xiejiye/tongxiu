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
exports.TmeetConnector = exports.CliAccountConnector = void 0;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const cliManager_1 = require("../data-sources/cliManager");
const DEFAULT_COMMANDS = {
    check: () => (0, cliManager_1.checkCli)('tmeet'),
    install: () => (0, cliManager_1.installCli)('tmeet'),
    auth: signal => (0, cliManager_1.authCli)('tmeet', undefined, undefined, { signal }),
    logout: () => (0, cliManager_1.disconnectCli)('tmeet'),
};
class CliAccountConnector {
    connectorId;
    label;
    commands;
    statePath;
    saved;
    cliState = null;
    phase = null;
    error = null;
    authorization = null;
    refreshInFlight = null;
    refreshTimer = null;
    polling = false;
    stableTicks = 0;
    disposed = false;
    revision = 0;
    onChanged = () => { };
    constructor(connectorId, label, commands, statePath = path.join(electron_1.app.getPath('userData'), 'connectors', connectorId, 'connection.json')) {
        this.connectorId = connectorId;
        this.label = label;
        this.commands = commands;
        this.statePath = statePath;
        this.saved = this.readSaved();
    }
    setOnChanged(callback) {
        this.onChanged = callback;
    }
    readSaved() {
        try {
            const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
            return {
                bound: parsed.bound === true,
                enabled: parsed.bound === true && parsed.enabled === true,
            };
        }
        catch {
            return { bound: false, enabled: false };
        }
    }
    persist(saved) {
        fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
        const temp = `${this.statePath}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(saved), { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(temp, this.statePath);
        this.saved = saved;
        this.onChanged();
    }
    getState() {
        const configured = this.saved.bound;
        const enabled = configured && this.saved.enabled;
        const status = this.phase ??
            (!configured || !enabled
                ? 'disconnected'
                : this.error
                    ? 'error'
                    : this.cliState === 'ready'
                        ? 'connected'
                        : this.cliState === 'not_authenticated'
                            ? 'unauthorized'
                            : this.cliState === 'not_installed'
                                ? 'error'
                                : 'connecting');
        return {
            connectorId: this.connectorId,
            status,
            configured,
            enabled,
            ...(this.error ? { error: { code: 'CLI', message: this.error } } : {}),
        };
    }
    refresh(installMissing = false) {
        return this.probe(false, installMissing);
    }
    startPolling() {
        if (this.disposed || this.polling)
            return;
        this.polling = true;
        this.scheduleNextPoll();
    }
    scheduleNextPoll() {
        if (this.disposed || !this.polling || this.refreshTimer)
            return;
        // WorkBuddy CLI refresh: 1 minute, then 5/10 minutes after 3/6 stable ticks.
        const delay = this.stableTicks >= 6 ? 600_000 : this.stableTicks >= 3 ? 300_000 : 60_000;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = null;
            void this.poll()
                .catch(() => console.warn(`[connectors] ${this.connectorId} background status refresh failed`))
                .finally(() => this.scheduleNextPoll());
        }, delay);
        this.refreshTimer.unref?.();
    }
    async poll() {
        if (!this.saved.bound || !this.saved.enabled || this.phase || this.disposed)
            return;
        const revision = this.revision;
        const before = this.getState().status;
        await this.probe(true);
        if (revision !== this.revision)
            return;
        this.stableTicks = this.getState().status === before ? this.stableTicks + 1 : 0;
    }
    resetPolling() {
        this.stableTicks = 0;
        if (this.refreshTimer)
            clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        this.scheduleNextPoll();
    }
    probe(background, installMissing = false) {
        if (this.disposed ||
            !this.saved.bound ||
            !this.saved.enabled ||
            this.phase ||
            this.authorization)
            return Promise.resolve(this.getState());
        if (this.refreshInFlight)
            return installMissing
                ? this.refreshInFlight.then(() => this.probe(false, true))
                : this.refreshInFlight;
        const revision = this.revision;
        const pending = (async () => {
            try {
                let status = await this.commands.check();
                if (revision !== this.revision)
                    return this.getState();
                // 后台轮询始终只读；用户主动重试才补装升级后缺失的 CLI，不重新发起授权。
                if (installMissing && status.state === 'not_installed') {
                    const installed = await this.commands.install();
                    if (revision !== this.revision || this.disposed)
                        return this.getState();
                    if (!installed.success)
                        throw new Error(installed.error || 'CLI_RESOURCE_INSTALL_FAILED');
                    status = installed.status;
                }
                // Like WorkBuddy, a missing runtime on a background tick does not revoke a saved connection.
                if (background && (status.state === 'not_installed' || status.error))
                    return this.getState();
                const changed = this.cliState !== status.state || this.error !== status.error;
                this.cliState = status.state;
                this.error = status.error;
                if (changed)
                    this.onChanged();
            }
            catch (error) {
                if (revision !== this.revision)
                    return this.getState();
                if (background) {
                    console.warn(`[connectors] ${this.connectorId} background status refresh failed`);
                    return this.getState();
                }
                this.cliState = 'not_installed';
                this.error = error instanceof Error ? error.message : `${this.label} CLI 状态读取失败`;
                this.onChanged();
            }
            return this.getState();
        })();
        this.refreshInFlight = pending;
        const clear = () => {
            if (this.refreshInFlight === pending)
                this.refreshInFlight = null;
        };
        void pending.then(clear, clear);
        return pending;
    }
    async connect() {
        ++this.revision;
        this.phase = 'connecting';
        this.error = null;
        this.onChanged();
        const authorization = new AbortController();
        this.authorization = authorization;
        try {
            await this.refreshInFlight;
            if (authorization.signal.aborted || this.disposed)
                throw new Error('认证已取消');
            let status = await this.commands.check();
            if (authorization.signal.aborted)
                throw new Error('认证已取消');
            if (status.state === 'not_installed') {
                const installed = await this.commands.install();
                if (!installed.success || installed.status.state === 'not_installed')
                    throw new Error(installed.error || `${this.label} CLI 安装失败`);
                status = installed.status;
            }
            if (authorization.signal.aborted)
                throw new Error('认证已取消');
            // KDocs exposes "重新授权" for a saved connection. A ready status must not
            // short-circuit its explicit browser authorization request.
            if (status.state !== 'ready' || (this.connectorId === 'kdocs' && this.saved.bound)) {
                this.phase = 'authorizing';
                this.onChanged();
                const result = await this.commands.auth(authorization.signal);
                if (!result.success || result.status.state !== 'ready') {
                    throw new Error(result.error || `${this.label}授权未完成`);
                }
                status = result.status;
            }
            if (authorization.signal.aborted)
                throw new Error('认证已取消');
            this.cliState = status.state;
            this.phase = null;
            this.persist({ bound: true, enabled: true });
            return this.getState();
        }
        catch (error) {
            this.error = authorization.signal.aborted
                ? null
                : error instanceof Error
                    ? error.message
                    : `${this.label}连接失败`;
            throw error;
        }
        finally {
            if (this.authorization === authorization)
                this.authorization = null;
            this.phase = null;
            this.onChanged();
            this.resetPolling();
        }
    }
    cancelAuthorization() {
        this.authorization?.abort();
    }
    async setEnabled(enabled) {
        ++this.revision;
        if (!this.saved.bound)
            throw new Error(`${this.label}尚未连接`);
        this.phase = 'connecting';
        try {
            if (enabled) {
                await this.refreshInFlight;
                if (this.disposed)
                    return this.getState();
                let status = await this.commands.check();
                if (this.disposed)
                    return this.getState();
                if (status.state === 'not_installed') {
                    const installed = await this.commands.install();
                    if (this.disposed)
                        return this.getState();
                    if (!installed.success)
                        throw new Error(installed.error || 'CLI_RESOURCE_INSTALL_FAILED');
                    status = installed.status;
                }
                this.cliState = status.state;
                this.error = status.error;
                if (status.state !== 'ready')
                    throw new Error(`${this.label}授权已失效，请重新授权`);
            }
            if (!this.disposed)
                this.persist({ bound: true, enabled });
        }
        finally {
            this.phase = null;
            this.onChanged();
            this.resetPolling();
        }
        return this.getState();
    }
    async unbind() {
        ++this.revision;
        this.cancelAuthorization();
        this.phase = 'disconnecting';
        try {
            await this.refreshInFlight;
            if (this.disposed)
                return this.getState();
            if (this.saved.bound) {
                const status = await this.commands.logout();
                if (this.disposed)
                    return this.getState();
                if (status.state === 'ready' || status.error)
                    throw new Error(`${this.label}登出未完成`);
                this.cliState = status.state;
            }
            this.persist({ bound: false, enabled: false });
        }
        finally {
            this.phase = null;
            this.onChanged();
            this.resetPolling();
        }
        return this.getState();
    }
    dispose() {
        this.disposed = true;
        this.polling = false;
        ++this.revision;
        if (this.refreshTimer)
            clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        this.cancelAuthorization();
        this.onChanged = () => { };
    }
    async settled() {
        await this.refreshInFlight;
    }
}
exports.CliAccountConnector = CliAccountConnector;
class TmeetConnector extends CliAccountConnector {
    constructor(commands = DEFAULT_COMMANDS, statePath = path.join(electron_1.app.getPath('userData'), 'connectors', 'tmeet', 'connection.json')) {
        super('tmeet', '腾讯会议', commands, statePath);
    }
}
exports.TmeetConnector = TmeetConnector;
//# sourceMappingURL=tmeetConnector.js.map