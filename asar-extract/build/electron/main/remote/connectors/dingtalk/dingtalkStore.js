"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.dingtalkStore = void 0;
const electron_1 = require("electron");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
function getStorePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'dingtalk_bot_connector.json');
}
function readStore() {
    try {
        const parsed = JSON.parse(fs_1.default.readFileSync(getStorePath(), 'utf8'));
        return parsed.config?.clientId && parsed.config.encryptedClientSecret ? parsed : {};
    }
    catch {
        return {};
    }
}
function writeStore(data) {
    const filePath = getStorePath();
    fs_1.default.mkdirSync(path_1.default.dirname(filePath), { recursive: true });
    fs_1.default.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
    });
    try {
        fs_1.default.chmodSync(filePath, 0o600);
    }
    catch {
        // Windows does not implement POSIX file modes. The credential itself remains encrypted.
    }
}
class DingtalkStore {
    hasStoredConfig() {
        return Boolean(readStore().config);
    }
    getConfig() {
        const stored = readStore().config;
        if (!stored || !electron_1.safeStorage.isEncryptionAvailable())
            return undefined;
        try {
            const clientSecret = electron_1.safeStorage.decryptString(Buffer.from(stored.encryptedClientSecret, 'base64'));
            if (!clientSecret)
                return undefined;
            return {
                clientId: stored.clientId,
                clientSecret,
                ownerAccountId: stored.ownerAccountId,
                createdAt: stored.createdAt,
                updatedAt: stored.updatedAt,
            };
        }
        catch {
            return undefined;
        }
    }
    saveConfig(params) {
        if (!electron_1.safeStorage.isEncryptionAvailable()) {
            throw new Error('当前系统无法安全保存钉钉 Client Secret');
        }
        const existing = this.getConfig();
        const now = Date.now();
        const config = {
            clientId: params.clientId,
            clientSecret: params.clientSecret,
            ownerAccountId: params.ownerAccountId || existing?.ownerAccountId,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        writeStore({
            config: {
                clientId: config.clientId,
                encryptedClientSecret: electron_1.safeStorage.encryptString(config.clientSecret).toString('base64'),
                ownerAccountId: config.ownerAccountId,
                createdAt: config.createdAt,
                updatedAt: config.updatedAt,
            },
        });
        return config;
    }
    clearConfig() {
        writeStore({});
    }
}
exports.dingtalkStore = new DingtalkStore();
exports.__test__ = { getStorePath };
//# sourceMappingURL=dingtalkStore.js.map