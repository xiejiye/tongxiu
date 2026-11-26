"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dingtalkInboxStore = void 0;
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
let inboxDbPromise = null;
function getUserDataPath() {
    return process.env.ELECTRON_USER_DATA_PATH || electron_1.app.getPath('userData');
}
async function getInboxDb() {
    if (!inboxDbPromise) {
        inboxDbPromise = Promise.resolve(nedb_promises_1.default.create({
            filename: path_1.default.join(getUserDataPath(), 'dingtalk_bot_inbox.db'),
            autoload: true,
        }))
            .then(async (db) => {
            await db.ensureIndex({ fieldName: 'id', unique: true });
            return db;
        })
            .catch(error => {
            inboxDbPromise = null;
            throw error;
        });
    }
    return inboxDbPromise;
}
function buildRecordId(connectorAccountId, messageId) {
    return `${connectorAccountId}:${messageId}`;
}
class DingtalkInboxStore {
    async enqueue(params) {
        const messageId = String(params.downstream.headers.messageId || '').trim();
        if (!messageId)
            throw new Error('钉钉回调缺少 messageId');
        const db = await getInboxDb();
        const id = buildRecordId(params.connectorAccountId, messageId);
        const existing = await db.findOne({ id });
        if (existing)
            return { record: existing, created: false };
        const now = new Date().toISOString();
        const record = {
            id,
            connectorAccountId: params.connectorAccountId,
            ownerAccountId: params.ownerAccountId,
            messageId,
            downstream: params.downstream,
            status: 'queued',
            attempts: 0,
            createdAt: now,
            updatedAt: now,
        };
        try {
            await db.insert(record);
            return { record, created: true };
        }
        catch (error) {
            if (error?.errorType === 'uniqueViolated') {
                const duplicate = await db.findOne({ id });
                if (duplicate)
                    return { record: duplicate, created: false };
            }
            throw error;
        }
    }
    async listRecoverable(params) {
        const db = await getInboxDb();
        return db.find({
            connectorAccountId: params.connectorAccountId,
            ownerAccountId: params.ownerAccountId,
            status: { $in: ['queued', 'processing'] },
        });
    }
    async markProcessing(id) {
        const db = await getInboxDb();
        await db.update({ id }, {
            $set: { status: 'processing', updatedAt: new Date().toISOString() },
            $inc: { attempts: 1 },
            $unset: { lastError: true },
        });
    }
    async markCompleted(id) {
        const db = await getInboxDb();
        await db.update({ id }, {
            $set: { status: 'completed', updatedAt: new Date().toISOString() },
            $unset: { lastError: true },
        });
    }
    async markQueued(id, error) {
        const db = await getInboxDb();
        await db.update({ id }, {
            $set: {
                status: 'queued',
                lastError: error,
                updatedAt: new Date().toISOString(),
            },
        });
    }
}
exports.dingtalkInboxStore = new DingtalkInboxStore();
//# sourceMappingURL=dingtalkInboxStore.js.map