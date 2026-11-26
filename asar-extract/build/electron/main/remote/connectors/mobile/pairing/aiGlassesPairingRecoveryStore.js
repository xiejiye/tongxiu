"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AIGlassesPairingRecoveryStore = void 0;
const atomicJsonStore_1 = require("../persistence/atomicJsonStore");
class AIGlassesPairingRecoveryStore {
    store;
    constructor(filePath) {
        this.store = new atomicJsonStore_1.AtomicJsonStore(filePath, {});
    }
    async get() {
        const pairing = (await this.store.read()).pairing;
        if (!pairing?.pairingId?.trim())
            return undefined;
        return { ...pairing, pairingId: pairing.pairingId.trim() };
    }
    async save(pairing) {
        const pairingId = pairing.pairingId.trim();
        if (!pairingId)
            throw new Error('AI_GLASSES_PAIRING_ID_REQUIRED');
        await this.store.update(() => ({ pairing: { ...pairing, pairingId } }));
    }
    async clear() {
        await this.store.update(() => ({}));
    }
}
exports.AIGlassesPairingRecoveryStore = AIGlassesPairingRecoveryStore;
//# sourceMappingURL=aiGlassesPairingRecoveryStore.js.map