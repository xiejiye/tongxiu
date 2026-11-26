"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createOAuthCredentialStore = createOAuthCredentialStore;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const localCredentialEncryption_1 = require("./localCredentialEncryption");
function createOAuthCredentialStore(connectorId, label, validateResources = true) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(connectorId)) {
        throw new Error('OAuth connector id 非法');
    }
    function getStatePath() {
        return path.join(electron_1.app.getPath('userData'), 'connectors', connectorId, 'oauth.json');
    }
    function isRegistration(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return false;
        const registration = value;
        return Boolean(typeof registration.clientId === 'string' &&
            registration.clientId.trim() &&
            typeof registration.clientName === 'string' &&
            registration.clientName.trim() &&
            typeof registration.redirectUri === 'string' &&
            registration.redirectUri.trim() &&
            typeof registration.registeredAt === 'string' &&
            registration.registeredAt.trim());
    }
    function isCredential(value) {
        if (!isRegistration(value))
            return false;
        const credential = value;
        return Boolean(typeof credential.accessToken === 'string' &&
            credential.accessToken.trim() &&
            typeof credential.tokenType === 'string' &&
            credential.tokenType.trim() &&
            (!validateResources ||
                credential.authorizedResources === undefined ||
                (Array.isArray(credential.authorizedResources) &&
                    credential.authorizedResources.every(item => typeof item === 'string'))));
    }
    function readState() {
        try {
            const decrypted = (0, localCredentialEncryption_1.readLocalCredential)(getStatePath());
            if (decrypted === null)
                return null;
            const state = JSON.parse(decrypted);
            return isRegistration(state) ? state : null;
        }
        catch {
            return null;
        }
    }
    function writeState(state) {
        if (!isRegistration(state))
            throw new Error(`${label} OAuth 客户端信息不完整`);
        (0, localCredentialEncryption_1.writeLocalCredential)(getStatePath(), JSON.stringify(state));
    }
    function readRegistration() {
        const state = readState();
        if (!state)
            return null;
        return {
            clientId: state.clientId,
            clientName: state.clientName,
            redirectUri: state.redirectUri,
            registeredAt: state.registeredAt,
        };
    }
    function writeRegistration(registration) {
        writeState(registration);
    }
    function readCredential() {
        const state = readState();
        return isCredential(state) ? state : null;
    }
    function writeCredential(credential) {
        if (!isCredential(credential))
            throw new Error(`${label} OAuth 凭证不完整`);
        writeState(credential);
    }
    function clearCredential() {
        const registration = readRegistration();
        if (!registration) {
            clearState();
            return;
        }
        writeState(registration);
    }
    function clearState() {
        try {
            fs.unlinkSync(getStatePath());
        }
        catch (error) {
            if (error?.code !== 'ENOENT')
                throw error;
        }
    }
    return {
        readRegistration,
        writeRegistration,
        readCredential,
        writeCredential,
        clearCredential,
        clearState,
        getStatePath,
        isCredential,
        isRegistration,
    };
}
//# sourceMappingURL=oauthCredentialStore.js.map