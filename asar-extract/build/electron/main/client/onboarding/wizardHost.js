"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createOnboardingPreference = createOnboardingPreference;
exports.registerOnboardingWizardHandlers = registerOnboardingWizardHandlers;
const node_path_1 = __importDefault(require("node:path"));
const atomicJsonStore_1 = require("../../remote/connectors/mobile/persistence/atomicJsonStore");
/** Window-independent client preference; never changes Box-Agent or user memory. */
function createOnboardingPreference(userData) {
    const store = new atomicJsonStore_1.AtomicJsonStore(node_path_1.default.join(userData, 'onboarding-settings.json'), { completed: false });
    return {
        async read() {
            return { completed: (await store.read())?.completed === true };
        },
        async complete(check) {
            check();
            await store.update(() => {
                check();
                return { completed: true };
            });
            check();
            return { completed: true };
        },
    };
}
function registerOnboardingWizardHandlers({ handle, userData, }) {
    const preference = createOnboardingPreference(userData);
    handle('desktop-client:get-onboarding-status', () => preference.read());
    handle('desktop-client:complete-onboarding', (_payload, check) => preference.complete(check));
}
//# sourceMappingURL=wizardHost.js.map