"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.desktopPairing = void 0;
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const scheduleAuth_1 = require("../../../../schedules/scheduleAuth");
const device_1 = require("../device");
const aiGlassesPairingApi_1 = require("./aiGlassesPairingApi");
const aiGlassesPairingManager_1 = require("./aiGlassesPairingManager");
const aiGlassesPairingRecoveryStore_1 = require("./aiGlassesPairingRecoveryStore");
const pairingApi_1 = require("./pairingApi");
const pairingManager_1 = require("./pairingManager");
const auth = {
    getAccessToken(options = {}) {
        return options.refreshIfNeeded ? (0, scheduleAuth_1.getFreshDesktopAccessToken)() : (0, scheduleAuth_1.getDesktopAccessToken)();
    },
};
const mobileManager = new pairingManager_1.DesktopPairingManager({
    getTrustedDeviceState: () => device_1.desktopTrustedDevice.getState(),
    getIdentity: device_1.getDesktopDeviceIdentity,
    auth,
    api: new pairingApi_1.DesktopPairingApi(),
});
const aiGlassesManager = new aiGlassesPairingManager_1.DesktopAIGlassesPairingManager({
    getTrustedDeviceState: () => device_1.desktopTrustedDevice.getState(),
    getIdentity: device_1.getDesktopDeviceIdentity,
    auth,
    api: new aiGlassesPairingApi_1.DesktopAIGlassesPairingApi(),
    recoveryStore: new aiGlassesPairingRecoveryStore_1.AIGlassesPairingRecoveryStore(node_path_1.default.join(electron_1.app.getPath('userData'), 'mobile-relay', 'ai-glasses-pairing.json')),
});
let state = { status: 'idle' };
let activeTarget;
let lastMobileTarget = 'mobile_app';
let recovery;
let resetting;
let genericCleanupRequired = false;
let coordinationGeneration = 0;
const listeners = new Set();
function publish(nextState, source) {
    if (activeTarget !== source)
        return;
    state = { ...nextState, target: source };
    for (const listener of listeners) {
        try {
            listener({ ...state });
        }
        catch {
            // One observer cannot interrupt the shared pairing lifecycle.
        }
    }
}
mobileManager.subscribe(nextState => {
    publish(nextState, nextState.scanClientKind || lastMobileTarget);
});
aiGlassesManager.subscribe(nextState => publish(nextState, 'ai_glasses'));
async function create(target = 'mobile_app') {
    if (resetting)
        await resetting;
    if (recovery)
        await recovery;
    if (!activeTarget && state.status === 'idle')
        await getState();
    const generation = ++coordinationGeneration;
    if (target === 'ai_glasses' && activeTarget !== 'ai_glasses') {
        genericCleanupRequired = true;
    }
    if (activeTarget && activeTarget !== target) {
        if (state.status === 'processing')
            return { ...state };
        const previousTarget = activeTarget;
        activeTarget = target;
        const cancellation = previousTarget === 'ai_glasses'
            ? await aiGlassesManager.cancel()
            : await mobileManager.cancel();
        if (generation !== coordinationGeneration)
            return { ...state };
        if (cancellation.status === 'processing' ||
            cancellation.status === 'confirmed' ||
            cancellation.status === 'error') {
            activeTarget = previousTarget;
            publish(cancellation, previousTarget);
            return { ...state };
        }
    }
    else {
        activeTarget = target;
    }
    if (target === 'ai_glasses' && genericCleanupRequired) {
        const genericCancellation = await mobileManager.cancelCurrent();
        if (generation !== coordinationGeneration || activeTarget !== target)
            return { ...state };
        if (genericCancellation.status === 'confirmed') {
            genericCleanupRequired = false;
            activeTarget = lastMobileTarget;
            publish({
                ...genericCancellation,
                target: lastMobileTarget,
                scanClientKind: lastMobileTarget,
            }, lastMobileTarget);
            return { ...state };
        }
        if (genericCancellation.status === 'error' ||
            genericCancellation.status === 'trusted_device_required') {
            state = { ...genericCancellation, target };
            return { ...state };
        }
        genericCleanupRequired = false;
    }
    if (target !== 'ai_glasses')
        lastMobileTarget = target;
    const nextState = target === 'ai_glasses' ? await aiGlassesManager.create() : await mobileManager.create(target);
    if (generation !== coordinationGeneration || activeTarget !== target)
        return { ...state };
    state = { ...nextState, target };
    return { ...state };
}
async function getState() {
    if (resetting) {
        await resetting;
        return { ...state };
    }
    if (activeTarget || state.status !== 'idle')
        return { ...state };
    if (!recovery) {
        const generation = coordinationGeneration;
        recovery = aiGlassesManager.recoverCurrent().then(recovered => {
            if (generation === coordinationGeneration &&
                !activeTarget &&
                state.status === 'idle' &&
                recovered.status !== 'idle') {
                activeTarget = 'ai_glasses';
                publish(recovered, 'ai_glasses');
            }
            return { ...state };
        });
        void recovery.finally(() => {
            recovery = undefined;
        });
    }
    return recovery;
}
exports.desktopPairing = {
    create,
    getState,
    async cancel() {
        if (resetting)
            await resetting;
        if (recovery)
            await recovery;
        const generation = ++coordinationGeneration;
        genericCleanupRequired = false;
        const target = activeTarget;
        if (activeTarget === 'ai_glasses') {
            const nextState = await aiGlassesManager.cancel();
            if (generation !== coordinationGeneration || activeTarget !== target)
                return { ...state };
            state = { ...nextState, target: 'ai_glasses' };
            return { ...state };
        }
        if (activeTarget) {
            const nextState = await mobileManager.cancel();
            if (generation !== coordinationGeneration || activeTarget !== target)
                return { ...state };
            state = { ...nextState, target: activeTarget };
            return { ...state };
        }
        return { ...state };
    },
    async reset() {
        if (resetting)
            return resetting;
        const generation = ++coordinationGeneration;
        genericCleanupRequired = false;
        activeTarget = undefined;
        state = { status: 'idle' };
        const operation = Promise.all([mobileManager.reset(), aiGlassesManager.reset()]).then(() => {
            if (generation !== coordinationGeneration)
                return;
            activeTarget = undefined;
            state = { status: 'idle' };
            for (const listener of listeners) {
                try {
                    listener({ ...state });
                }
                catch {
                    // Reset must reach every observer even if one window is stale.
                }
            }
        });
        let resetPromise;
        resetPromise = operation.finally(() => {
            if (resetting === resetPromise)
                resetting = undefined;
        });
        resetting = resetPromise;
        return resetting;
    },
    dispose() {
        coordinationGeneration += 1;
        genericCleanupRequired = false;
        mobileManager.dispose();
        aiGlassesManager.dispose();
        listeners.clear();
    },
    subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    },
};
//# sourceMappingURL=index.js.map