"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const worker_threads_1 = require("worker_threads");
const errors_1 = require("./errors");
const legacyMigrator_1 = require("./legacyMigrator");
const repository_1 = require("./repository");
if (worker_threads_1.isMainThread || !worker_threads_1.parentPort) {
    throw new Error('Local chat storage worker must run in a Worker thread');
}
const workerPort = worker_threads_1.parentPort;
let repository = null;
function errorResponse(requestId, error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
        id: requestId,
        ok: false,
        error: {
            code: (0, errors_1.getStorageErrorCode)(error),
            message,
        },
    };
}
async function handleRequest(request) {
    try {
        if (request.method === 'open') {
            repository?.close();
            repository = null;
            const openedRepository = await (0, errors_1.retrySqliteBusy)(attempt => {
                let currentPhase = 'database-open';
                try {
                    return repository_1.LocalChatRepository.open(request.params.databasePath, (phase, state, durationMs) => {
                        currentPhase = phase;
                        workerPort.postMessage({
                            type: 'lifecycle',
                            requestId: request.id,
                            method: 'open',
                            phase,
                            state,
                            durationMs,
                            attempt,
                        });
                    });
                }
                catch (error) {
                    workerPort.postMessage({
                        type: 'lifecycle',
                        requestId: request.id,
                        method: 'open',
                        phase: currentPhase,
                        state: 'failed',
                        durationMs: 0,
                        attempt,
                        errorCode: (0, errors_1.getStorageErrorCode)(error),
                    });
                    throw error;
                }
            }, {
                maxAttempts: 3,
                retryDelayMs: attempt => 250 * 2 ** (attempt - 1),
                onRetry: ({ attempt, delayMs, error }) => {
                    workerPort.postMessage({
                        type: 'lifecycle',
                        requestId: request.id,
                        method: 'open',
                        phase: 'database-open',
                        state: 'retrying',
                        durationMs: delayMs,
                        attempt,
                        errorCode: (0, errors_1.getStorageErrorCode)(error),
                    });
                },
            });
            repository = openedRepository;
            return { id: request.id, ok: true, data: repository.getStatus() };
        }
        if (request.method === 'status') {
            if (!repository)
                throw new Error('LOCAL_CHAT_STORAGE_UNAVAILABLE');
            return { id: request.id, ok: true, data: repository.getStatus() };
        }
        if (request.method === 'health') {
            if (!repository)
                throw new Error('LOCAL_CHAT_STORAGE_UNAVAILABLE');
            return { id: request.id, ok: true, data: repository.checkHealth() };
        }
        if (!repository)
            throw new Error('LOCAL_CHAT_STORAGE_UNAVAILABLE');
        if (request.method === 'listSessions') {
            return { id: request.id, ok: true, data: repository.listSessions(request.params) };
        }
        if (request.method === 'getSession') {
            return {
                id: request.id,
                ok: true,
                data: repository.getSession(request.params.sessionId),
            };
        }
        if (request.method === 'createSessionWithMessages') {
            return {
                id: request.id,
                ok: true,
                data: repository.createSessionWithMessages(request.params.session, request.params.messages),
            };
        }
        if (request.method === 'createSession') {
            return {
                id: request.id,
                ok: true,
                data: repository.createSession(request.params.session),
            };
        }
        if (request.method === 'updateSession') {
            return {
                id: request.id,
                ok: true,
                data: repository.updateSession(request.params.sessionId, request.params.updates),
            };
        }
        if (request.method === 'resetModelPresetBindings') {
            return {
                id: request.id,
                ok: true,
                data: repository.resetModelPresetBindings(request.params),
            };
        }
        if (request.method === 'getMessagePage') {
            return {
                id: request.id,
                ok: true,
                data: repository.getMessagePage(request.params.sessionId, request.params.limit, request.params.offset),
            };
        }
        if (request.method === 'appendMessages') {
            return {
                id: request.id,
                ok: true,
                data: repository.appendMessages(request.params.sessionId, request.params.messages, request.params.assignMessageSeq, {
                    skipExistingExternalIdempotencyKeys: request.params.skipExistingExternalIdempotencyKeys,
                    replaceFromTurnId: request.params.replaceFromTurnId,
                }),
            };
        }
        if (request.method === 'updateAssistantByRunId') {
            return {
                id: request.id,
                ok: true,
                data: repository.updateAssistantByRunId(request.params.sessionId, request.params.runId, request.params.updates),
            };
        }
        if (request.method === 'deleteSessions') {
            return {
                id: request.id,
                ok: true,
                data: { deleted: repository.deleteSessions(request.params.sessionIds) },
            };
        }
        if (request.method === 'listExternalSessions') {
            return {
                id: request.id,
                ok: true,
                data: repository.listExternalSessions(request.params),
            };
        }
        if (request.method === 'listExternalMessages') {
            return {
                id: request.id,
                ok: true,
                data: repository.listExternalMessages(request.params),
            };
        }
        if (request.method === 'listRelayMessages') {
            return {
                id: request.id,
                ok: true,
                data: repository.listRelayMessages(request.params.sessionId),
            };
        }
        if (request.method === 'hasExternalIdempotencyKey') {
            return {
                id: request.id,
                ok: true,
                data: repository.hasExternalIdempotencyKey(request.params.externalIdempotencyKey),
            };
        }
        if (request.method === 'getExternalHistoryMessages') {
            return {
                id: request.id,
                ok: true,
                data: repository.getExternalHistoryMessages(request.params.sessionId, request.params.excludeRunId),
            };
        }
        if (request.method === 'getProfileSourceData') {
            return {
                id: request.id,
                ok: true,
                data: repository.getProfileSourceData(),
            };
        }
        if (request.method === 'migrateLegacy') {
            const result = await (0, legacyMigrator_1.migrateLegacyChatStorage)({
                sessionsPath: request.params.sessionsPath,
                messagesPath: request.params.messagesPath,
                targetDatabasePath: repository.databasePath,
                target: repository,
                onProgress: progress => {
                    workerPort.postMessage({ type: 'migration-progress', progress });
                },
            });
            return {
                id: request.id,
                ok: true,
                data: result,
            };
        }
        const currentRepository = repository;
        repository = null;
        try {
            currentRepository?.checkpoint();
        }
        finally {
            currentRepository?.close();
        }
        return { id: request.id, ok: true, data: { closed: true } };
    }
    catch (error) {
        return errorResponse(request.id, error);
    }
}
workerPort.on('message', async (request) => {
    workerPort.postMessage(await handleRequest(request));
});
//# sourceMappingURL=worker.js.map