"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationDispatcher = void 0;
class ConversationDispatcher {
    concurrency;
    tails = new Map();
    permitWaiters = [];
    activeCount = 0;
    constructor(concurrency = 3) {
        this.concurrency = concurrency;
        if (!Number.isInteger(concurrency) || concurrency < 1) {
            throw new Error('dispatcher concurrency must be a positive integer');
        }
    }
    dispatch(conversationKey, task) {
        const previous = this.tails.get(conversationKey) || Promise.resolve();
        const result = previous.catch(() => undefined).then(() => this.withPermit(task));
        const tail = result.then(() => undefined, () => undefined);
        this.tails.set(conversationKey, tail);
        void tail.then(() => {
            if (this.tails.get(conversationKey) === tail)
                this.tails.delete(conversationKey);
        });
        return result;
    }
    async waitForIdle() {
        while (this.tails.size > 0) {
            await Promise.all(Array.from(this.tails.values()));
        }
    }
    async withPermit(task) {
        await this.acquirePermit();
        try {
            return await task();
        }
        finally {
            this.releasePermit();
        }
    }
    acquirePermit() {
        if (this.activeCount < this.concurrency) {
            this.activeCount += 1;
            return Promise.resolve();
        }
        return new Promise(resolve => {
            this.permitWaiters.push(() => {
                this.activeCount += 1;
                resolve();
            });
        });
    }
    releasePermit() {
        this.activeCount -= 1;
        this.permitWaiters.shift()?.();
    }
}
exports.ConversationDispatcher = ConversationDispatcher;
//# sourceMappingURL=conversationDispatcher.js.map