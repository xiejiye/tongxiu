"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inputHistoryStore = exports.InputHistoryStore = exports.INPUT_HISTORY_MAX_MESSAGES = exports.INPUT_HISTORY_FILE_NAME = exports.normalizeInputHistoryScope = exports.normalizeInputHistoryContent = void 0;
exports.getDefaultInputHistoryPath = getDefaultInputHistoryPath;
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const inputHistoryValidation_1 = require("./inputHistoryValidation");
Object.defineProperty(exports, "normalizeInputHistoryContent", { enumerable: true, get: function () { return inputHistoryValidation_1.normalizeInputHistoryContent; } });
Object.defineProperty(exports, "normalizeInputHistoryScope", { enumerable: true, get: function () { return inputHistoryValidation_1.normalizeInputHistoryScope; } });
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
exports.INPUT_HISTORY_FILE_NAME = 'input-history.json';
exports.INPUT_HISTORY_MAX_MESSAGES = 5;
const INPUT_HISTORY_VERSION = 1;
function createEmptyFile() {
    return { version: INPUT_HISTORY_VERSION, scopes: {} };
}
function createEmptyScope() {
    return { messages: [], draft: null };
}
function messagesEqual(left, right) {
    return (left.length === right.length &&
        left.every((message, index) => message.content === right[index].content && message.createdAt === right[index].createdAt));
}
function getDefaultInputHistoryPath() {
    return node_path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(node_os_1.default.homedir()), 'config', exports.INPUT_HISTORY_FILE_NAME);
}
class InputHistoryStore {
    filePath;
    now;
    state = createEmptyFile();
    initializedScopes = new Set();
    pendingSnapshot = null;
    activeWrite = null;
    lastPersistedSnapshot = JSON.stringify(createEmptyFile(), null, 2);
    acceptingWrites = true;
    constructor(options = {}) {
        this.filePath = options.filePath ?? getDefaultInputHistoryPath();
        this.now = options.now ?? Date.now;
    }
    initialize() {
        this.acceptingWrites = true;
        this.state = createEmptyFile();
        this.initializedScopes.clear();
        this.pendingSnapshot = null;
        this.lastPersistedSnapshot = JSON.stringify(this.state, null, 2);
        this.deleteFileSync();
    }
    get(scopeValue) {
        const scope = (0, inputHistoryValidation_1.normalizeInputHistoryScope)(scopeValue);
        const state = this.state.scopes[scope] ?? createEmptyScope();
        return {
            messages: state.messages.map(message => ({ ...message })),
            draft: state.draft ? { ...state.draft } : null,
        };
    }
    async recordSent(scopeValue, contentValue, preserveDraft = false) {
        this.assertWritable();
        const scope = (0, inputHistoryValidation_1.normalizeInputHistoryScope)(scopeValue);
        const content = (0, inputHistoryValidation_1.normalizeInputHistoryContent)(contentValue);
        if (!content.trim())
            return this.get(scope);
        const current = this.state.scopes[scope] ?? createEmptyScope();
        this.state.scopes[scope] = {
            ...current,
            messages: [...current.messages, { content, createdAt: this.now() }].slice(-exports.INPUT_HISTORY_MAX_MESSAGES),
            draft: preserveDraft ? current.draft : null,
        };
        await this.enqueueWrite();
        return this.get(scope);
    }
    async initializeMessages(scopeValue, messagesValue) {
        this.assertWritable();
        const scope = (0, inputHistoryValidation_1.normalizeInputHistoryScope)(scopeValue);
        if (this.initializedScopes.has(scope))
            return this.get(scope);
        const messages = Array.isArray(messagesValue)
            ? messagesValue
                .map(inputHistoryValidation_1.normalizeInputHistoryMessage)
                .filter((item) => !!item)
            : [];
        const current = this.state.scopes[scope] ?? createEmptyScope();
        const nextMessages = messages.slice(-exports.INPUT_HISTORY_MAX_MESSAGES);
        this.initializedScopes.add(scope);
        try {
            if (!messagesEqual(current.messages, nextMessages)) {
                this.state.scopes[scope] = { ...current, messages: nextMessages };
            }
            await this.enqueueWrite();
            return this.get(scope);
        }
        catch (error) {
            this.initializedScopes.delete(scope);
            throw error;
        }
    }
    async saveDraft(scopeValue, contentValue) {
        this.assertWritable();
        const scope = (0, inputHistoryValidation_1.normalizeInputHistoryScope)(scopeValue);
        const content = (0, inputHistoryValidation_1.normalizeInputHistoryContent)(contentValue);
        const current = this.state.scopes[scope];
        if (!current) {
            if (!content) {
                await this.enqueueWrite();
                return;
            }
            this.state.scopes[scope] = {
                messages: [],
                draft: { content, updatedAt: this.now() },
            };
            await this.enqueueWrite();
            return;
        }
        if ((current.draft?.content ?? '') === content) {
            await this.enqueueWrite();
            return;
        }
        if (!content && !current.messages.length) {
            delete this.state.scopes[scope];
            await this.enqueueWrite();
            return;
        }
        this.state.scopes[scope] = {
            ...current,
            draft: content ? { content, updatedAt: this.now() } : null,
        };
        await this.enqueueWrite();
    }
    async shutdownAndDelete() {
        this.acceptingWrites = false;
        this.pendingSnapshot = null;
        await this.activeWrite?.catch(() => undefined);
        this.state = createEmptyFile();
        this.initializedScopes.clear();
        this.lastPersistedSnapshot = JSON.stringify(this.state, null, 2);
        this.deleteFileSync();
    }
    deleteFileNow() {
        this.acceptingWrites = false;
        this.pendingSnapshot = null;
        this.state = createEmptyFile();
        this.initializedScopes.clear();
        this.lastPersistedSnapshot = JSON.stringify(this.state, null, 2);
        this.deleteFileSync();
    }
    assertWritable() {
        if (!this.acceptingWrites) {
            throw new Error('input history store is shutting down');
        }
    }
    enqueueWrite() {
        const snapshot = JSON.stringify(this.state, null, 2);
        if (snapshot === this.lastPersistedSnapshot && this.pendingSnapshot === null) {
            return this.activeWrite ?? Promise.resolve();
        }
        this.pendingSnapshot = snapshot;
        if (!this.activeWrite)
            this.activeWrite = this.drainWrites();
        return this.activeWrite;
    }
    async drainWrites() {
        try {
            while (this.acceptingWrites && this.pendingSnapshot !== null) {
                const snapshot = this.pendingSnapshot;
                this.pendingSnapshot = null;
                await this.writeSnapshot(snapshot);
            }
        }
        finally {
            this.activeWrite = null;
        }
    }
    async writeSnapshot(snapshot) {
        if (!this.acceptingWrites)
            return;
        await node_fs_1.default.promises.mkdir(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.${process.pid}.tmp`;
        await node_fs_1.default.promises.writeFile(tempPath, snapshot, { encoding: 'utf8', mode: 0o600 });
        if (!this.acceptingWrites) {
            await node_fs_1.default.promises.rm(tempPath, { force: true });
            return;
        }
        await node_fs_1.default.promises.rename(tempPath, this.filePath);
        this.lastPersistedSnapshot = snapshot;
    }
    deleteFileSync() {
        try {
            node_fs_1.default.rmSync(this.filePath, { force: true });
        }
        catch {
            // The feature is best-effort and must never block application startup/quit.
        }
        try {
            const directory = node_path_1.default.dirname(this.filePath);
            const prefix = `${node_path_1.default.basename(this.filePath)}.`;
            for (const entry of node_fs_1.default.readdirSync(directory, { withFileTypes: true })) {
                if ((entry.isFile() || entry.isSymbolicLink()) &&
                    entry.name.startsWith(prefix) &&
                    entry.name.endsWith('.tmp') &&
                    entry.name.length > prefix.length + '.tmp'.length) {
                    node_fs_1.default.rmSync(node_path_1.default.join(directory, entry.name), { force: true });
                }
            }
        }
        catch {
            // The config directory may not exist yet, or cleanup may be unavailable during shutdown.
        }
    }
}
exports.InputHistoryStore = InputHistoryStore;
exports.inputHistoryStore = new InputHistoryStore();
//# sourceMappingURL=inputHistoryStore.js.map