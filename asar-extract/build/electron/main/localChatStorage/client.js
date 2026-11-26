"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalChatStorageClient = void 0;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const worker_threads_1 = require("worker_threads");
const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
const DEFAULT_OPEN_TIMEOUT_MS = 60_000;
const DEFAULT_OPEN_SLOW_AFTER_MS = 5_000;
class LocalChatStorageClient {
    pending = new Map();
    timedOutRequests = new Map();
    requestTimeoutMs;
    openTimeoutMs;
    openSlowAfterMs;
    workerPath;
    workerFactory;
    worker = null;
    hasStarted = false;
    workerRestartCount = 0;
    closing = false;
    onMigrationProgress;
    onLifecycleEvent;
    constructor(options = {}) {
        this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
        this.openTimeoutMs = options.openTimeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS;
        this.openSlowAfterMs = options.openSlowAfterMs ?? DEFAULT_OPEN_SLOW_AFTER_MS;
        this.onMigrationProgress = options.onMigrationProgress;
        this.onLifecycleEvent = options.onLifecycleEvent;
        this.workerFactory = options.workerFactory || (workerPath => new worker_threads_1.Worker(workerPath));
        const colocatedWorkerPath = path_1.default.join(__dirname, 'worker.js');
        this.workerPath =
            options.workerPath ||
                (fs_1.default.existsSync(colocatedWorkerPath)
                    ? colocatedWorkerPath
                    : path_1.default.resolve(__dirname, '../../../../build/electron/main/localChatStorage/worker.js'));
    }
    async open(databasePath) {
        const data = await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'open',
            params: { databasePath },
        }, {
            timeoutMs: this.openTimeoutMs,
            slowAfterMs: this.openSlowAfterMs,
        });
        return data;
    }
    async getStatus() {
        const data = await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'status',
            params: {},
        });
        return data;
    }
    async checkHealth() {
        const data = await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'health',
            params: {},
        });
        return data;
    }
    async listSessions(params) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'listSessions',
            params,
        }));
    }
    async getSession(sessionId) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'getSession',
            params: { sessionId },
        }));
    }
    async createSessionWithMessages(session, messages) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'createSessionWithMessages',
            params: { session, messages },
        }));
    }
    async createSession(session) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'createSession',
            params: { session },
        }));
    }
    async resetModelPresetBindings(params) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'resetModelPresetBindings',
            params,
        }));
    }
    async updateSession(sessionId, updates) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'updateSession',
            params: { sessionId, updates },
        }));
    }
    async getMessagePage(sessionId, limit, offset) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'getMessagePage',
            params: { sessionId, limit, offset },
        }));
    }
    async appendMessages(sessionId, messages, assignMessageSeq = false, options = {}) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'appendMessages',
            params: {
                sessionId,
                messages,
                assignMessageSeq,
                replaceFromTurnId: options.replaceFromTurnId,
                skipExistingExternalIdempotencyKeys: options.skipExistingExternalIdempotencyKeys,
            },
        }));
    }
    async updateAssistantByRunId(sessionId, runId, updates) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'updateAssistantByRunId',
            params: { sessionId, runId, updates },
        }));
    }
    async deleteSessions(sessionIds) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'deleteSessions',
            params: { sessionIds },
        }));
    }
    async listExternalSessions(params) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'listExternalSessions',
            params,
        }));
    }
    async listExternalMessages(params) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'listExternalMessages',
            params,
        }));
    }
    async listRelayMessages(sessionId) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'listRelayMessages',
            params: { sessionId },
        }));
    }
    async hasExternalIdempotencyKey(externalIdempotencyKey) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'hasExternalIdempotencyKey',
            params: { externalIdempotencyKey },
        }));
    }
    async getExternalHistoryMessages(sessionId, excludeRunId) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'getExternalHistoryMessages',
            params: { sessionId, excludeRunId },
        }));
    }
    async getProfileSourceData() {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'getProfileSourceData',
            params: {},
        }));
    }
    async migrateLegacy(sessionsPath, messagesPath) {
        return (await this.request({
            id: (0, crypto_1.randomUUID)(),
            method: 'migrateLegacy',
            params: { sessionsPath, messagesPath },
        }, { timeoutMs: 30 * 60 * 1000 }));
    }
    async close() {
        if (!this.worker)
            return;
        this.closing = true;
        try {
            await this.request({
                id: (0, crypto_1.randomUUID)(),
                method: 'close',
                params: {},
            });
        }
        finally {
            const worker = this.worker;
            this.worker = null;
            await worker?.terminate();
            this.closing = false;
        }
    }
    request(request, timing = {}) {
        const worker = this.ensureWorker();
        const startedAt = Date.now();
        const timeoutMs = timing.timeoutMs ?? this.requestTimeoutMs;
        const workerThreadId = worker.threadId;
        this.emitLifecycleEvent({
            event: 'request:start',
            requestId: request.id,
            method: request.method,
            durationMs: 0,
            workerThreadId,
        });
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                const pending = this.pending.get(request.id);
                if (!pending)
                    return;
                this.clearPendingTimers(pending);
                this.pending.delete(request.id);
                if (request.method === 'open') {
                    this.timedOutRequests.set(request.id, {
                        method: pending.method,
                        startedAt: pending.startedAt,
                    });
                }
                this.emitLifecycleEvent({
                    event: 'request:timeout',
                    requestId: request.id,
                    method: request.method,
                    durationMs: Date.now() - startedAt,
                    workerThreadId,
                });
                reject(new Error(`LOCAL_CHAT_STORAGE_TIMEOUT:${request.method}`));
            }, timeoutMs);
            const pending = {
                method: request.method,
                resolve,
                reject,
                timeout,
                startedAt,
            };
            if (timing.slowAfterMs !== undefined && timing.slowAfterMs < timeoutMs) {
                pending.slowTimeout = setTimeout(() => {
                    if (!this.pending.has(request.id))
                        return;
                    this.emitLifecycleEvent({
                        event: 'request:slow',
                        requestId: request.id,
                        method: request.method,
                        durationMs: Date.now() - startedAt,
                        workerThreadId,
                    });
                }, timing.slowAfterMs);
            }
            this.pending.set(request.id, pending);
            worker.postMessage(request);
        });
    }
    ensureWorker() {
        if (this.worker)
            return this.worker;
        if (this.hasStarted) {
            this.workerRestartCount += 1;
            if (this.workerRestartCount > 1) {
                throw new Error('LOCAL_CHAT_STORAGE_UNAVAILABLE');
            }
        }
        this.hasStarted = true;
        const worker = this.workerFactory(this.workerPath);
        this.worker = worker;
        worker.on('message', response => {
            if (response && typeof response === 'object' && response.type === 'migration-progress') {
                this.onMigrationProgress?.(response.progress);
                return;
            }
            if (response && typeof response === 'object' && response.type === 'lifecycle') {
                const lifecycle = response;
                this.emitLifecycleEvent({
                    event: 'worker:phase',
                    requestId: lifecycle.requestId,
                    method: lifecycle.method,
                    phase: lifecycle.phase,
                    state: lifecycle.state,
                    durationMs: lifecycle.durationMs,
                    workerThreadId: worker.threadId,
                    attempt: lifecycle.attempt,
                    errorCode: lifecycle.errorCode,
                });
                return;
            }
            this.handleResponse(response);
        });
        worker.on('error', error => {
            if (this.worker !== worker)
                return;
            this.worker = null;
            this.handleWorkerFailure(error, worker.threadId);
        });
        worker.on('exit', code => {
            if (this.worker !== worker)
                return;
            this.worker = null;
            if (!this.closing && code !== 0)
                this.handleWorkerFailure(new Error(`Local chat storage worker exited with code ${code}`), worker.threadId);
        });
        return worker;
    }
    handleResponse(response) {
        const pending = this.pending.get(response.id);
        if (!pending) {
            const timedOut = this.timedOutRequests.get(response.id);
            if (timedOut) {
                this.timedOutRequests.delete(response.id);
                this.emitLifecycleEvent({
                    event: 'response:late',
                    requestId: response.id,
                    method: timedOut.method,
                    durationMs: Date.now() - timedOut.startedAt,
                    workerThreadId: this.worker?.threadId ?? -1,
                });
            }
            return;
        }
        this.clearPendingTimers(pending);
        this.pending.delete(response.id);
        const durationMs = Date.now() - pending.startedAt;
        if (response.ok) {
            this.emitLifecycleEvent({
                event: 'request:completed',
                requestId: response.id,
                method: pending.method,
                durationMs,
                workerThreadId: this.worker?.threadId ?? -1,
                ok: true,
            });
            pending.resolve(response.data);
            return;
        }
        this.emitLifecycleEvent({
            event: 'request:completed',
            requestId: response.id,
            method: pending.method,
            durationMs,
            workerThreadId: this.worker?.threadId ?? -1,
            ok: false,
            errorCode: response.error.code,
        });
        pending.reject(new Error(`${response.error.code}:${response.error.message}`));
    }
    handleWorkerFailure(error, workerThreadId = this.worker?.threadId ?? -1) {
        for (const pending of this.pending.values()) {
            this.clearPendingTimers(pending);
            pending.reject(error);
        }
        this.pending.clear();
        this.emitLifecycleEvent({
            event: 'worker:failure',
            durationMs: 0,
            workerThreadId,
            error: error.message,
        });
    }
    clearPendingTimers(pending) {
        clearTimeout(pending.timeout);
        if (pending.slowTimeout)
            clearTimeout(pending.slowTimeout);
    }
    emitLifecycleEvent(event) {
        try {
            this.onLifecycleEvent?.(event);
        }
        catch {
            // Diagnostics must never interrupt storage operations.
        }
    }
}
exports.LocalChatStorageClient = LocalChatStorageClient;
//# sourceMappingURL=client.js.map