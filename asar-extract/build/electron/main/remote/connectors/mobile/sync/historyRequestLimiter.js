"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HistoryRequestLimiter = exports.HistoryRateLimitCooldownError = void 0;
exports.resolveHistoryRequestSchedule = resolveHistoryRequestSchedule;
exports.isHistoryRateLimitError = isHistoryRateLimitError;
class HistoryRateLimitCooldownError extends Error {
    retryAfterMs;
    name = 'HistoryRateLimitCooldownError';
    constructor(retryAfterMs) {
        super('HISTORY_SYNC_RATE_LIMIT_COOLDOWN');
        this.retryAfterMs = retryAfterMs;
    }
}
exports.HistoryRateLimitCooldownError = HistoryRateLimitCooldownError;
class HistoryRequestLimiter {
    options;
    nextRequestAt = new Map();
    rateLimitedUntil = new Map();
    requestTails = new Map();
    constructor(options = {}) {
        this.options = options;
    }
    isRateLimited(accountScope) {
        return this.retryAfterMs(accountScope) > 0;
    }
    retryAfterMs(accountScope) {
        return Math.max((this.rateLimitedUntil.get(accountScope) || 0) - Date.now(), 0);
    }
    async run(accountScope, signal, request) {
        const previous = this.requestTails.get(accountScope) || Promise.resolve();
        let release;
        const current = new Promise(resolve => {
            release = resolve;
        });
        const tail = previous.catch(() => undefined).then(() => current);
        this.requestTails.set(accountScope, tail);
        try {
            await previous.catch(() => undefined);
            const retryAfterMs = this.retryAfterMs(accountScope);
            if (retryAfterMs)
                throw new HistoryRateLimitCooldownError(retryAfterMs);
            await this.waitForRequestSlot(accountScope, signal);
            try {
                return await request();
            }
            catch (error) {
                if (isHistoryRateLimitError(error)) {
                    const until = Date.now() + this.backoffMs;
                    const previousUntil = this.rateLimitedUntil.get(accountScope) || 0;
                    this.rateLimitedUntil.set(accountScope, Math.max(previousUntil, until));
                    if (until > previousUntil)
                        this.options.onRateLimited?.(accountScope, this.backoffMs);
                }
                throw error;
            }
            finally {
                this.nextRequestAt.set(accountScope, Date.now() + this.minimumIntervalMs);
            }
        }
        finally {
            release();
            if (this.requestTails.get(accountScope) === tail)
                this.requestTails.delete(accountScope);
        }
    }
    get minimumIntervalMs() {
        return this.options.minimumIntervalMs ?? (process.env.NODE_ENV === 'test' ? 0 : 500);
    }
    get backoffMs() {
        return this.options.backoffMs ?? 5_000;
    }
    async waitForRequestSlot(accountScope, signal) {
        const delayMs = Math.max((this.nextRequestAt.get(accountScope) || 0) - Date.now(), 0);
        if (delayMs)
            await abortableDelay(delayMs, signal);
    }
}
exports.HistoryRequestLimiter = HistoryRequestLimiter;
function resolveHistoryRequestSchedule(limiter, accountScope, normalDelayMs) {
    const retryAfterMs = limiter.retryAfterMs(accountScope);
    return retryAfterMs > 0
        ? { kind: 'rate_limit_retry', delayMs: retryAfterMs }
        : { kind: 'sync', delayMs: normalDelayMs };
}
function isHistoryRateLimitError(error) {
    if (error instanceof HistoryRateLimitCooldownError)
        return true;
    if (error instanceof Error && /HTTP_429|CODE_200103/.test(error.message))
        return true;
    if (!error || typeof error !== 'object')
        return false;
    const record = error;
    const details = record.details && typeof record.details === 'object'
        ? record.details
        : {};
    return (Number(record.status ?? details.status) === 429 ||
        String(record.code ?? details.code ?? '') === '200103');
}
function abortableDelay(delayMs, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('The operation was aborted', 'AbortError'));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('The operation was aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, delayMs);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
//# sourceMappingURL=historyRequestLimiter.js.map