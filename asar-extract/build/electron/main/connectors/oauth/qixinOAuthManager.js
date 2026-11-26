"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QixinOAuthManager = exports.createPkceCodeChallenge = exports.QIXIN_OAUTH_SCOPE = exports.QIXIN_OAUTH_REDIRECT_URI = exports.QIXIN_OAUTH_PROVIDER = exports.QIXIN_OAUTH_PROTOCOL = exports.QIXIN_OAUTH_METADATA_URL = exports.QIXIN_OAUTH_ISSUER = exports.QIXIN_OAUTH_CLIENT_NAME = exports.QIXIN_MCP_URL = exports.QIXIN_MCP_SERVER_NAME = exports.QIXIN_CREDENTIAL_REF = void 0;
exports.isQixinOAuthCallbackUrl = isQixinOAuthCallbackUrl;
exports.findQixinOAuthCallbackUrl = findQixinOAuthCallbackUrl;
exports.redactQixinOAuthUrlForLog = redactQixinOAuthUrlForLog;
exports.applyQixinAccessTokenToMcpContent = applyQixinAccessTokenToMcpContent;
exports.setQixinMcpEnabledInContent = setQixinMcpEnabledInContent;
exports.removeQixinMcpServerFromContent = removeQixinMcpServerFromContent;
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const oauthConnectorManager_1 = require("../oauthConnectorManager");
Object.defineProperty(exports, "createPkceCodeChallenge", { enumerable: true, get: function () { return oauthConnectorManager_1.createPkceCodeChallenge; } });
const oauthProviders_1 = require("../oauthProviders");
const qixinOAuthCredentialStore_1 = require("./qixinOAuthCredentialStore");
var oauthProviders_2 = require("../oauthProviders");
Object.defineProperty(exports, "QIXIN_CREDENTIAL_REF", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_CREDENTIAL_REF; } });
Object.defineProperty(exports, "QIXIN_MCP_SERVER_NAME", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_MCP_SERVER_NAME; } });
Object.defineProperty(exports, "QIXIN_MCP_URL", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_MCP_URL; } });
Object.defineProperty(exports, "QIXIN_OAUTH_CLIENT_NAME", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_CLIENT_NAME; } });
Object.defineProperty(exports, "QIXIN_OAUTH_ISSUER", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_ISSUER; } });
Object.defineProperty(exports, "QIXIN_OAUTH_METADATA_URL", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_METADATA_URL; } });
Object.defineProperty(exports, "QIXIN_OAUTH_PROTOCOL", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_PROTOCOL; } });
Object.defineProperty(exports, "QIXIN_OAUTH_PROVIDER", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_PROVIDER; } });
Object.defineProperty(exports, "QIXIN_OAUTH_REDIRECT_URI", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_REDIRECT_URI; } });
Object.defineProperty(exports, "QIXIN_OAUTH_SCOPE", { enumerable: true, get: function () { return oauthProviders_2.QIXIN_OAUTH_SCOPE; } });
class QixinOAuthManager extends oauthConnectorManager_1.OAuthConnectorManager {
    constructor(dependencies) {
        super(oauthProviders_1.QIXIN_OAUTH_PROVIDER, {
            readRegistration: qixinOAuthCredentialStore_1.readQixinOAuthRegistration,
            writeRegistration: qixinOAuthCredentialStore_1.writeQixinOAuthRegistration,
            readCredential: qixinOAuthCredentialStore_1.readQixinOAuthCredential,
            writeCredential: qixinOAuthCredentialStore_1.writeQixinOAuthCredential,
            clearCredential: qixinOAuthCredentialStore_1.clearQixinOAuthCredential,
            readMcpConfig: boxAgentConfig_1.readBoxAgentMcpConfig,
            writeMcpConfig: boxAgentConfig_1.writeBoxAgentMcpConfig,
            ...dependencies,
        });
    }
}
exports.QixinOAuthManager = QixinOAuthManager;
function isQixinOAuthCallbackUrl(rawUrl) {
    return (0, oauthConnectorManager_1.isOAuthConnectorCallbackUrl)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, rawUrl);
}
function findQixinOAuthCallbackUrl(commandLine) {
    return (0, oauthConnectorManager_1.findOAuthConnectorCallbackUrl)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, commandLine);
}
function redactQixinOAuthUrlForLog(value) {
    return (0, oauthConnectorManager_1.redactOAuthConnectorUrlForLog)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, value);
}
function applyQixinAccessTokenToMcpContent(content, accessToken, enable = true) {
    return (0, oauthConnectorManager_1.applyOAuthAccessTokenToMcpContent)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, content, accessToken, enable);
}
function setQixinMcpEnabledInContent(content, enabled) {
    return (0, oauthConnectorManager_1.setOAuthMcpEnabledInContent)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, content, enabled);
}
function removeQixinMcpServerFromContent(content) {
    return (0, oauthConnectorManager_1.removeOAuthMcpServersFromContent)(oauthProviders_1.QIXIN_OAUTH_PROVIDER, content);
}
//# sourceMappingURL=qixinOAuthManager.js.map