"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OfficePreviewTaskQueue = exports.OfficePreviewTaskError = void 0;
class OfficePreviewTaskError extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.code = code;
        this.name = 'OfficePreviewTaskError';
    }
}
exports.OfficePreviewTaskError = OfficePreviewTaskError;
class OfficePreviewTaskQueue {
    concurrency;
    maxQueued;
    activeCount = 0;
    queuedTasks = [];
    constructor(concurrency, maxQueued) {
        this.concurrency = concurrency;
        this.maxQueued = maxQueued;
    }
    run(task, signal) {
        if (signal?.aborted) {
            return Promise.reject(new OfficePreviewTaskError('Office preview task was cancelled', 'cancelled'));
        }
        if (this.activeCount >= this.concurrency && this.queuedTasks.length >= this.maxQueued) {
            return Promise.reject(new OfficePreviewTaskError('Office preview queue is full', 'busy'));
        }
        return new Promise((resolve, reject) => {
            const queuedTask = {
                started: false,
                signal,
                run: task,
                resolve,
                reject,
                removeAbortListener: () => undefined,
            };
            const handleAbort = () => {
                if (queuedTask.started)
                    return;
                const index = this.queuedTasks.indexOf(queuedTask);
                if (index >= 0)
                    this.queuedTasks.splice(index, 1);
                queuedTask.removeAbortListener();
                reject(new OfficePreviewTaskError('Office preview task was cancelled', 'cancelled'));
            };
            signal?.addEventListener('abort', handleAbort, { once: true });
            queuedTask.removeAbortListener = () => signal?.removeEventListener('abort', handleAbort);
            if (this.activeCount < this.concurrency)
                this.start(queuedTask);
            else
                this.queuedTasks.push(queuedTask);
        });
    }
    start(task) {
        task.started = true;
        task.removeAbortListener();
        if (task.signal?.aborted) {
            task.reject(new OfficePreviewTaskError('Office preview task was cancelled', 'cancelled'));
            this.drain();
            return;
        }
        this.activeCount += 1;
        void task
            .run()
            .then(task.resolve, task.reject)
            .finally(() => {
            this.activeCount -= 1;
            this.drain();
        });
    }
    drain() {
        while (this.activeCount < this.concurrency && this.queuedTasks.length) {
            const task = this.queuedTasks.shift();
            if (task)
                this.start(task);
        }
    }
}
exports.OfficePreviewTaskQueue = OfficePreviewTaskQueue;
//# sourceMappingURL=officePreviewTaskQueue.js.map