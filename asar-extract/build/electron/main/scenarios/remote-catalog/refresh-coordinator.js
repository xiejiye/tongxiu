"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createScenarioExamplesSyncCoordinator = createScenarioExamplesSyncCoordinator;
function createScenarioExamplesSyncCoordinator(options) {
    let activeSyncPromise = null;
    const runSync = () => {
        if (activeSyncPromise)
            return activeSyncPromise;
        let syncResult;
        try {
            syncResult = options.sync();
        }
        catch (error) {
            syncResult = Promise.reject(error);
        }
        const currentSyncPromise = syncResult
            .then(result => {
            if (result.status === 'updated' || result.status === 'partial') {
                const snapshot = options.getSnapshot();
                if (snapshot)
                    options.onUpdated(snapshot);
            }
            options.onFinished?.(result);
            return result;
        })
            .catch((error) => {
            options.onError?.(error);
            return {
                status: 'failed',
                error: error instanceof Error ? error.message : String(error),
            };
        })
            .finally(() => {
            if (activeSyncPromise === currentSyncPromise)
                activeSyncPromise = null;
        });
        activeSyncPromise = currentSyncPromise;
        return currentSyncPromise;
    };
    return { refresh: runSync };
}
//# sourceMappingURL=refresh-coordinator.js.map