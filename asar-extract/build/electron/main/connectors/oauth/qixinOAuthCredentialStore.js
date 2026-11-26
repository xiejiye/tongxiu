"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.clearQixinOAuthState = exports.clearQixinOAuthCredential = exports.writeQixinOAuthCredential = exports.readQixinOAuthCredential = exports.writeQixinOAuthRegistration = exports.readQixinOAuthRegistration = void 0;
const oauthCredentialStore_1 = require("../oauthCredentialStore");
// Compatibility exports retain the existing credential path and callers.
const store = (0, oauthCredentialStore_1.createOAuthCredentialStore)('qixin', '启信', false);
exports.readQixinOAuthRegistration = store.readRegistration;
exports.writeQixinOAuthRegistration = store.writeRegistration;
exports.readQixinOAuthCredential = store.readCredential;
exports.writeQixinOAuthCredential = store.writeCredential;
exports.clearQixinOAuthCredential = store.clearCredential;
exports.clearQixinOAuthState = store.clearState;
exports.__test__ = {
    getQixinOAuthStatePath: store.getStatePath,
    isCredential: store.isCredential,
    isRegistration: store.isRegistration,
};
//# sourceMappingURL=qixinOAuthCredentialStore.js.map