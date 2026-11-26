"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OfficePreviewRequestRegistry = void 0;
exports.waitForSharedOfficePreviewJob = waitForSharedOfficePreviewJob;
const officePreviewTaskQueue_1 = require("./officePreviewTaskQueue");
class OfficePreviewRequestRegistry {
    activeRequests = new Map();
    start(ownerWebContentsId, requestId) {
        const key = this.key(ownerWebContentsId, requestId);
        const controller = new AbortController();
        this.activeRequests.get(key)?.abort();
        this.activeRequests.set(key, controller);
        return {
            key,
            signal: controller.signal,
            finish: () => {
                if (this.activeRequests.get(key) === controller)
                    this.activeRequests.delete(key);
            },
        };
    }
    cancel(requestId, ownerWebContentsId) {
        const key = this.key(ownerWebContentsId, requestId);
        const controller = this.activeRequests.get(key);
        if (controller) {
            controller.abort();
            this.activeRequests.delete(key);
            return true;
        }
        return false;
    }
    cancelOwner(ownerWebContentsId) {
        let cancelled = 0;
        const prefix = `${ownerWebContentsId}:`;
        for (const [key, controller] of this.activeRequests) {
            if (!key.startsWith(prefix))
                continue;
            controller.abort();
            this.activeRequests.delete(key);
            cancelled += 1;
        }
        return cancelled;
    }
    key(ownerWebContentsId, requestId) {
        return `${ownerWebContentsId}:${requestId}`;
    }
}
exports.OfficePreviewRequestRegistry = OfficePreviewRequestRegistry;
function waitForSharedOfficePreviewJob(job, consumerId, signal) {
    job.consumers.add(consumerId);
    return new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
            signal.removeEventListener('abort', handleAbort);
            job.consumers.delete(consumerId);
        };
        const handleAbort = () => {
            if (settled)
                return;
            settled = true;
            cleanup();
            if (!job.consumers.size)
                job.controller.abort();
            reject(new officePreviewTaskQueue_1.OfficePreviewTaskError('Office preview request was cancelled', 'cancelled'));
        };
        signal.addEventListener('abort', handleAbort, { once: true });
        if (signal.aborted) {
            handleAbort();
            return;
        }
        void job.promise.then(value => {
            if (settled)
                return;
            settled = true;
            cleanup();
            resolve(value);
        }, error => {
            if (settled)
                return;
            settled = true;
            cleanup();
            reject(error);
        });
    });
}
//# sourceMappingURL=officePreviewRequestRegistry.js.map