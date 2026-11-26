"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createConversationArchives = createConversationArchives;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const archive_1 = require("../../../../shared/client/archive");
/** Serialize read-modify-write operations and atomically replace the account's index. */
function createConversationArchives(directory) {
    let tail = Promise.resolve();
    const filename = (scope) => node_path_1.default.join(directory, `${(0, node_crypto_1.createHash)('sha256').update(scope).digest('hex')}.json`);
    async function read(scope) {
        try {
            const value = JSON.parse(await (0, promises_1.readFile)(filename(scope), 'utf8'));
            if (!Array.isArray(value) || !value.every(archive_1.isArchivedConversation))
                throw new Error('Invalid archive index');
            return value;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return [];
            throw error;
        }
    }
    return {
        async list(scope) {
            await tail;
            return read(scope);
        },
        set(scope, id, source, record, check) {
            const operation = tail.then(async () => {
                check();
                const records = (await read(scope)).filter(item => item.id !== id || item.source !== source);
                if (record)
                    records.push(record);
                await (0, promises_1.mkdir)(directory, { recursive: true });
                const target = filename(scope);
                await (0, promises_1.writeFile)(`${target}.tmp`, JSON.stringify(records), { mode: 0o600 });
                check();
                await (0, promises_1.rename)(`${target}.tmp`, target);
                return records;
            });
            tail = operation.catch(() => undefined);
            return operation;
        },
    };
}
//# sourceMappingURL=conversationArchives.js.map