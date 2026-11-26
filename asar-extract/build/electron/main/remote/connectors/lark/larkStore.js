"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.larkStore = void 0;
const electron_1 = require("electron");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
function getStorePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'lark_connector.json');
}
function readStore() {
    try {
        const raw = fs_1.default.readFileSync(getStorePath(), 'utf-8');
        const parsed = JSON.parse(raw);
        const config = parsed.config;
        if (!config?.appId || !config?.appSecret)
            return {};
        return { config };
    }
    catch {
        return {};
    }
}
function toRuntimeConfig(config) {
    if (!config?.appId)
        return undefined;
    const appSecret = String(config.appSecret || '');
    if (!appSecret)
        return undefined;
    return {
        appId: config.appId,
        appSecret,
        ownerAccountId: config.ownerAccountId,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
    };
}
function toStoredConfig(config) {
    return {
        appId: config.appId,
        appSecret: config.appSecret,
        ownerAccountId: config.ownerAccountId,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
    };
}
function writeStore(data) {
    const filePath = getStorePath();
    fs_1.default.mkdirSync(path_1.default.dirname(filePath), { recursive: true });
    fs_1.default.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}
class LarkStore {
    getConfig() {
        return toRuntimeConfig(readStore().config);
    }
    saveConfig(params) {
        const existing = this.getConfig();
        const now = Date.now();
        const config = {
            appId: params.appId,
            appSecret: params.appSecret,
            ownerAccountId: params.ownerAccountId || existing?.ownerAccountId,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        writeStore({ config: toStoredConfig(config) });
        return config;
    }
    clearConfig() {
        writeStore({});
    }
}
exports.larkStore = new LarkStore();
//# sourceMappingURL=larkStore.js.map