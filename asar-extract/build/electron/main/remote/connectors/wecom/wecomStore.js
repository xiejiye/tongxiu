"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.wecomStore = void 0;
const electron_1 = require("electron");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
function getStorePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'wecom_connector.json');
}
function readStore() {
    try {
        const raw = fs_1.default.readFileSync(getStorePath(), 'utf-8');
        const parsed = JSON.parse(raw);
        const config = parsed.config;
        if (!config?.botId || !config?.secretEncrypted)
            return {};
        return { config };
    }
    catch {
        return {};
    }
}
function writeStore(data) {
    const filePath = getStorePath();
    fs_1.default.mkdirSync(path_1.default.dirname(filePath), { recursive: true });
    fs_1.default.writeFileSync(filePath, JSON.stringify(data, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
    });
}
function requireEncryptionAvailable() {
    if (!electron_1.safeStorage.isEncryptionAvailable()) {
        throw new Error('系统安全存储当前不可用，无法保存企业微信机器人凭据');
    }
}
function encryptSecret(secret) {
    requireEncryptionAvailable();
    return electron_1.safeStorage.encryptString(secret).toString('base64');
}
function decryptSecret(secretEncrypted) {
    requireEncryptionAvailable();
    return electron_1.safeStorage.decryptString(Buffer.from(secretEncrypted, 'base64'));
}
class WecomStore {
    getMetadata() {
        const config = readStore().config;
        if (!config)
            return undefined;
        return {
            botId: config.botId,
            ownerAccountId: config.ownerAccountId,
            createdAt: config.createdAt,
            updatedAt: config.updatedAt,
        };
    }
    getConfig() {
        const config = readStore().config;
        if (!config)
            return undefined;
        const secret = decryptSecret(config.secretEncrypted);
        if (!secret)
            return undefined;
        return {
            botId: config.botId,
            secret,
            ownerAccountId: config.ownerAccountId,
            createdAt: config.createdAt,
            updatedAt: config.updatedAt,
        };
    }
    saveConfig(params) {
        const existing = this.getMetadata();
        const now = Date.now();
        const config = {
            botId: params.botId,
            secretEncrypted: encryptSecret(params.secret),
            ownerAccountId: params.ownerAccountId || existing?.ownerAccountId,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        writeStore({ config });
        return this.getMetadata();
    }
    clearConfig() {
        writeStore({});
    }
}
exports.wecomStore = new WecomStore();
//# sourceMappingURL=wecomStore.js.map