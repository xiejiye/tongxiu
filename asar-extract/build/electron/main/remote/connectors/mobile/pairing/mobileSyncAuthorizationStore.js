"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MobileSyncAuthorizationStore = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class MobileSyncAuthorizationStore {
    now;
    store;
    constructor(filePath, now = () => new Date()) {
        this.now = now;
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, {});
    }
    async isAuthorized(sessionId) {
        const normalizedSessionId = sessionId.trim();
        if (!normalizedSessionId)
            return false;
        const authorization = (await this.store.read()).authorization;
        return authorization?.sessionId === normalizedSessionId;
    }
    async restore(sessionId, options) {
        if (!sessionId.trim() || !options.isCurrent())
            return false;
        const authorized = await this.isAuthorized(sessionId);
        if (!options.isCurrent())
            return false;
        if (!authorized) {
            // A login session can rotate while the server-side QR link remains valid.
            // Renew this local receipt only after the native host verifies that link
            // using the current authenticated, trusted desktop context.
            if (!options.verifiedLink)
                return false;
            await this.authorize(sessionId, options.isCurrent);
        }
        return options.isCurrent();
    }
    async authorize(sessionId, isCurrent = () => true) {
        const normalizedSessionId = sessionId.trim();
        if (!normalizedSessionId)
            throw new Error('MOBILE_SYNC_SESSION_ID_REQUIRED');
        await this.store.update(current => isCurrent()
            ? {
                authorization: {
                    sessionId: normalizedSessionId,
                    confirmedAt: this.now().toISOString(),
                },
            }
            : current);
    }
    async clear() {
        await this.store.update(() => ({}));
    }
}
exports.MobileSyncAuthorizationStore = MobileSyncAuthorizationStore;
//# sourceMappingURL=mobileSyncAuthorizationStore.js.map