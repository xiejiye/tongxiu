"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.externalConversationStore = void 0;
exports.getExternalConversationKey = getExternalConversationKey;
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const security_1 = require("../security");
let bindingsDbPromise = null;
function getUserDataPath() {
    return process.env.ELECTRON_USER_DATA_PATH || electron_1.app.getPath('userData');
}
function getBindingsDb() {
    if (!bindingsDbPromise) {
        bindingsDbPromise = Promise.resolve(nedb_promises_1.default.create({
            filename: path_1.default.join(getUserDataPath(), 'external_conversation_bindings.db'),
            autoload: true,
        })).catch(error => {
            bindingsDbPromise = null;
            throw error;
        });
    }
    return bindingsDbPromise;
}
function getExternalConversationKey(request) {
    return (0, security_1.createExternalConversationKey)(request);
}
function getDesktopSessionId(request) {
    const rawKey = getExternalConversationKey(request);
    const digest = (0, security_1.stableDigest)(rawKey);
    return `remote-${request.source}-${digest}`;
}
class ExternalConversationStore {
    bindings = new Map();
    async resolveBinding(request) {
        const key = getExternalConversationKey(request);
        const now = new Date().toISOString();
        const existing = this.bindings.get(key);
        if (existing) {
            existing.updatedAt = now;
            void this.touchBinding(key, now);
            return existing;
        }
        const db = await getBindingsDb();
        const persisted = await db.findOne({ key });
        if (persisted) {
            persisted.updatedAt = now;
            this.bindings.set(key, persisted);
            void this.touchBinding(key, now);
            return persisted;
        }
        const binding = {
            key,
            source: request.source,
            accountId: request.accountId,
            connectorAccountId: request.connectorAccountId,
            externalTenantId: request.externalTenantId,
            externalConversationId: request.externalConversationId,
            desktopSessionId: getDesktopSessionId(request),
            readonly: true,
            createdAt: now,
            updatedAt: now,
        };
        this.bindings.set(key, binding);
        await db.insert(binding);
        return binding;
    }
    clear() {
        this.bindings.clear();
    }
    async listBindings(params) {
        const db = await getBindingsDb();
        const query = { source: params.source };
        if (params.accountId)
            query.accountId = params.accountId;
        if (params.connectorAccountId)
            query.connectorAccountId = params.connectorAccountId;
        return db.find(query);
    }
    async touchBinding(key, updatedAt) {
        try {
            const db = await getBindingsDb();
            await db.update({ key }, { $set: { updatedAt } });
        }
        catch {
            // best-effort only
        }
    }
}
exports.externalConversationStore = new ExternalConversationStore();
//# sourceMappingURL=externalConversationStore.js.map