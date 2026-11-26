"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getStorageErrorCode = getStorageErrorCode;
exports.isRetryableSqliteBusy = isRetryableSqliteBusy;
exports.retrySqliteBusy = retrySqliteBusy;
function getStorageErrorCode(error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith('LOCAL_')) {
        return message.match(/^LOCAL_[A-Z0-9_]+/)?.[0] || 'LOCAL_CHAT_STORAGE_UNAVAILABLE';
    }
    if (error && typeof error === 'object') {
        const sqliteResultCode = Number(error.errcode);
        if (Number.isInteger(sqliteResultCode)) {
            const primaryResultCode = sqliteResultCode & 0xff;
            if (primaryResultCode === 5)
                return 'SQLITE_BUSY';
            if (primaryResultCode === 6)
                return 'SQLITE_LOCKED';
        }
        const nativeCode = error.code;
        if (typeof nativeCode === 'string' && nativeCode)
            return nativeCode;
    }
    return (message.match(/SQLITE_(?:BUSY|LOCKED)(?:_[A-Z0-9_]+)?/)?.[0] || 'LOCAL_CHAT_STORAGE_UNAVAILABLE');
}
function isRetryableSqliteBusy(error) {
    return getStorageErrorCode(error).startsWith('SQLITE_BUSY');
}
async function retrySqliteBusy(operation, options) {
    let lastError;
    for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
        try {
            return await operation(attempt);
        }
        catch (error) {
            lastError = error;
            if (!isRetryableSqliteBusy(error) || attempt >= options.maxAttempts)
                throw error;
            const delayMs = options.retryDelayMs(attempt);
            options.onRetry?.({ attempt, delayMs, error });
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }
    }
    throw lastError;
}
//# sourceMappingURL=errors.js.map