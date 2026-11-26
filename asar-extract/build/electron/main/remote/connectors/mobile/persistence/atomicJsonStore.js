"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AtomicJsonStore = void 0;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
class AtomicJsonStore {
    filePath;
    defaultValue;
    queue = Promise.resolve();
    constructor(filePath, defaultValue) {
        this.filePath = filePath;
        this.defaultValue = defaultValue;
    }
    read() {
        return this.enqueue(async () => this.readFromDisk());
    }
    update(mutator) {
        return this.enqueue(async () => {
            const current = await this.readFromDisk();
            const next = await mutator(current);
            await this.writeToDisk(next);
            return structuredClone(next);
        });
    }
    enqueue(operation) {
        const result = this.queue.then(operation, operation);
        this.queue = result.then(() => undefined, () => undefined);
        return result;
    }
    async readFromDisk() {
        try {
            return JSON.parse(await promises_1.default.readFile(this.filePath, 'utf8'));
        }
        catch (error) {
            if (error.code === 'ENOENT') {
                return structuredClone(this.defaultValue);
            }
            throw error;
        }
    }
    async writeToDisk(value) {
        await promises_1.default.mkdir(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
        try {
            await promises_1.default.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
            await promises_1.default.rename(tempPath, this.filePath);
        }
        finally {
            await promises_1.default.rm(tempPath, { force: true }).catch(() => undefined);
        }
    }
}
exports.AtomicJsonStore = AtomicJsonStore;
//# sourceMappingURL=atomicJsonStore.js.map