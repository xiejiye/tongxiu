"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.clearQichachaOAuthState = exports.clearQichachaOAuthCredential = exports.writeQichachaOAuthCredential = exports.readQichachaOAuthCredential = exports.writeQichachaOAuthRegistration = exports.readQichachaOAuthRegistration = void 0;
const oauthCredentialStore_1 = require("../oauthCredentialStore");
// Compatibility exports retain the existing credential path and callers.
const store = (0, oauthCredentialStore_1.createOAuthCredentialStore)('qichacha', '企查查');
exports.readQichachaOAuthRegistration = store.readRegistration;
exports.writeQichachaOAuthRegistration = store.writeRegistration;
exports.readQichachaOAuthCredential = store.readCredential;
exports.writeQichachaOAuthCredential = store.writeCredential;
exports.clearQichachaOAuthCredential = store.clearCredential;
exports.clearQichachaOAuthState = store.clearState;
exports.__test__ = {
    getQichachaOAuthStatePath: store.getStatePath,
    isCredential: store.isCredential,
    isRegistration: store.isRegistration,
};
//# sourceMappingURL=qichachaOAuthCredentialStore.js.map