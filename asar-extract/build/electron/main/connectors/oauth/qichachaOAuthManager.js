"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QichachaOAuthManager = exports.QICHACHA_PROTECTED_RESOURCE_METADATA_URL = exports.QICHACHA_OAUTH_SCOPE = exports.QICHACHA_OAUTH_REDIRECT_URI = exports.QICHACHA_OAUTH_PROVIDER = exports.QICHACHA_OAUTH_METADATA_URL = exports.QICHACHA_OAUTH_ISSUER = exports.QICHACHA_OAUTH_CLIENT_NAME = exports.QICHACHA_MCP_SERVER_NAMES = exports.QICHACHA_MCP_RESOURCES = exports.QICHACHA_CREDENTIAL_REF = exports.QICHACHA_CONNECTOR_ID = void 0;
exports.isQichachaOAuthCallbackUrl = isQichachaOAuthCallbackUrl;
exports.findQichachaOAuthCallbackUrl = findQichachaOAuthCallbackUrl;
exports.redactQichachaOAuthUrlForLog = redactQichachaOAuthUrlForLog;
exports.applyQichachaAccessTokenToMcpContent = applyQichachaAccessTokenToMcpContent;
exports.setQichachaMcpEnabledInContent = setQichachaMcpEnabledInContent;
exports.removeQichachaMcpServersFromContent = removeQichachaMcpServersFromContent;
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const oauthConnectorManager_1 = require("../oauthConnectorManager");
const oauthProviders_1 = require("../oauthProviders");
const qichachaOAuthCredentialStore_1 = require("./qichachaOAuthCredentialStore");
var oauthProviders_2 = require("../oauthProviders");
Object.defineProperty(exports, "QICHACHA_CONNECTOR_ID", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_CONNECTOR_ID; } });
Object.defineProperty(exports, "QICHACHA_CREDENTIAL_REF", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_CREDENTIAL_REF; } });
Object.defineProperty(exports, "QICHACHA_MCP_RESOURCES", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_MCP_RESOURCES; } });
Object.defineProperty(exports, "QICHACHA_MCP_SERVER_NAMES", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_MCP_SERVER_NAMES; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_CLIENT_NAME", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_CLIENT_NAME; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_ISSUER", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_ISSUER; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_METADATA_URL", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_METADATA_URL; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_PROVIDER", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_PROVIDER; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_REDIRECT_URI", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_REDIRECT_URI; } });
Object.defineProperty(exports, "QICHACHA_OAUTH_SCOPE", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_OAUTH_SCOPE; } });
Object.defineProperty(exports, "QICHACHA_PROTECTED_RESOURCE_METADATA_URL", { enumerable: true, get: function () { return oauthProviders_2.QICHACHA_PROTECTED_RESOURCE_METADATA_URL; } });
class QichachaOAuthManager extends oauthConnectorManager_1.OAuthConnectorManager {
    constructor(dependencies) {
        super(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, {
            readRegistration: qichachaOAuthCredentialStore_1.readQichachaOAuthRegistration,
            writeRegistration: qichachaOAuthCredentialStore_1.writeQichachaOAuthRegistration,
            readCredential: qichachaOAuthCredentialStore_1.readQichachaOAuthCredential,
            writeCredential: qichachaOAuthCredentialStore_1.writeQichachaOAuthCredential,
            clearCredential: qichachaOAuthCredentialStore_1.clearQichachaOAuthCredential,
            readMcpConfig: boxAgentConfig_1.readBoxAgentMcpConfig,
            writeMcpConfig: boxAgentConfig_1.writeBoxAgentMcpConfig,
            ...dependencies,
        });
    }
}
exports.QichachaOAuthManager = QichachaOAuthManager;
function isQichachaOAuthCallbackUrl(rawUrl) {
    return (0, oauthConnectorManager_1.isOAuthConnectorCallbackUrl)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, rawUrl);
}
function findQichachaOAuthCallbackUrl(commandLine) {
    return (0, oauthConnectorManager_1.findOAuthConnectorCallbackUrl)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, commandLine);
}
function redactQichachaOAuthUrlForLog(value) {
    return (0, oauthConnectorManager_1.redactOAuthConnectorUrlForLog)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, value);
}
function applyQichachaAccessTokenToMcpContent(content, accessToken, enable = true) {
    return (0, oauthConnectorManager_1.applyOAuthAccessTokenToMcpContent)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, content, accessToken, enable);
}
function setQichachaMcpEnabledInContent(content, enabled) {
    return (0, oauthConnectorManager_1.setOAuthMcpEnabledInContent)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, content, enabled);
}
function removeQichachaMcpServersFromContent(content) {
    return (0, oauthConnectorManager_1.removeOAuthMcpServersFromContent)(oauthProviders_1.QICHACHA_OAUTH_PROVIDER, content);
}
//# sourceMappingURL=qichachaOAuthManager.js.map