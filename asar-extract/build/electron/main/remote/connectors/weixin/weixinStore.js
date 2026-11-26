"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.weixinStore = void 0;
const electron_1 = require("electron");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const DEFAULT_DATA = {
    accounts: [],
    syncBufByAccountId: {},
    contextTokenByAccountAndUser: {},
};
function getStorePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'weixin_connector.json');
}
function readStore() {
    try {
        const raw = fs_1.default.readFileSync(getStorePath(), 'utf-8');
        const parsed = JSON.parse(raw);
        return {
            accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
            syncBufByAccountId: parsed.syncBufByAccountId || {},
            contextTokenByAccountAndUser: parsed.contextTokenByAccountAndUser || {},
        };
    }
    catch {
        return { ...DEFAULT_DATA };
    }
}
function writeStore(data) {
    const filePath = getStorePath();
    fs_1.default.mkdirSync(path_1.default.dirname(filePath), { recursive: true });
    fs_1.default.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}
function contextTokenKey(accountId, userId) {
    return `${accountId}:${userId}`;
}
function toRuntimeAccount(account) {
    return {
        ...account,
        token: String(account.token || ''),
    };
}
function toStoredAccount(account) {
    return {
        ...account,
        token: account.token,
    };
}
function decryptContextToken(value) {
    return String(value || '');
}
function encryptContextToken(value) {
    return String(value || '');
}
class WeixinStore {
    listAccounts() {
        return readStore()
            .accounts.map(toRuntimeAccount)
            .filter(account => account.token);
    }
    listAccountsByOwner(ownerAccountId) {
        const owner = String(ownerAccountId || '').trim();
        if (!owner)
            return [];
        return this.listAccounts().filter(account => account.ownerAccountId === owner);
    }
    upsertAccount(account) {
        const data = readStore();
        const existing = data.accounts.find(item => item.accountId === account.accountId);
        const storedAccount = toStoredAccount(account);
        if (existing) {
            Object.assign(existing, storedAccount, { updatedAt: Date.now() });
        }
        else {
            data.accounts.push({ ...storedAccount, createdAt: account.createdAt || Date.now() });
        }
        writeStore(data);
        return this.listAccounts();
    }
    removeAccount(accountId) {
        const data = readStore();
        data.accounts = data.accounts.filter(item => item.accountId !== accountId);
        delete data.syncBufByAccountId[accountId];
        for (const key of Object.keys(data.contextTokenByAccountAndUser)) {
            if (key.startsWith(`${accountId}:`)) {
                delete data.contextTokenByAccountAndUser[key];
            }
        }
        writeStore(data);
        return data.accounts;
    }
    removeAccountsByOwner(ownerAccountId) {
        const owner = String(ownerAccountId || '').trim();
        if (!owner)
            return this.listAccounts();
        const data = readStore();
        const removedAccountIds = new Set(data.accounts.filter(item => item.ownerAccountId === owner).map(item => item.accountId));
        data.accounts = data.accounts.filter(item => item.ownerAccountId !== owner);
        for (const accountId of removedAccountIds) {
            delete data.syncBufByAccountId[accountId];
            for (const key of Object.keys(data.contextTokenByAccountAndUser)) {
                if (key.startsWith(`${accountId}:`)) {
                    delete data.contextTokenByAccountAndUser[key];
                }
            }
        }
        writeStore(data);
        return this.listAccounts();
    }
    getSyncBuf(accountId) {
        return readStore().syncBufByAccountId[accountId] || '';
    }
    setSyncBuf(accountId, syncBuf) {
        const data = readStore();
        data.syncBufByAccountId[accountId] = syncBuf;
        writeStore(data);
    }
    getContextToken(accountId, userId) {
        return decryptContextToken(readStore().contextTokenByAccountAndUser[contextTokenKey(accountId, userId)]);
    }
    setContextToken(accountId, userId, contextToken) {
        const data = readStore();
        data.contextTokenByAccountAndUser[contextTokenKey(accountId, userId)] =
            encryptContextToken(contextToken);
        writeStore(data);
    }
}
exports.weixinStore = new WeixinStore();
//# sourceMappingURL=weixinStore.js.map