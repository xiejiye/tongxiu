"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleDraftId = scheduleDraftId;
exports.createScheduleFileGrants = createScheduleFileGrants;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const scheduleManager_1 = require("../../schedules/scheduleManager");
const draftPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function scheduleDraftId(value) {
    if (typeof value !== 'string' || !draftPattern.test(value))
        throw new Error('任务草稿标识无效');
    return value;
}
/** The shared Lab upload queue supplies bytes; native paths never come from the renderer. */
function createScheduleFileGrants() {
    const files = new Map();
    let inFlight = 0;
    async function upload(payload, check) {
        const draft = scheduleDraftId(payload.sessionId);
        const { name, bytes } = payload;
        if (typeof name !== 'string' ||
            !name ||
            name.length > 255 ||
            name !== node_path_1.default.basename(name) ||
            /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name) ||
            name === '.' ||
            name === '..' ||
            !(bytes instanceof ArrayBuffer) ||
            bytes.byteLength > 100 * 1024 * 1024)
            throw new Error('附件名称或内容无效，单个文件最多 100 MB');
        if (inFlight >= 4 || files.size + inFlight >= 40)
            throw new Error('待保存附件过多，请先保存或移除');
        ++inFlight;
        try {
            const [file] = await (0, scheduleManager_1.cacheRemoteUploadedFiles)([{ name, bytes }]);
            try {
                check();
            }
            catch (error) {
                await promises_1.default.unlink(file.path);
                throw error;
            }
            const id = (0, node_crypto_1.randomUUID)();
            files.set(id, { draft, file });
            return { id, fileName: file.name, size: file.size || 0 };
        }
        finally {
            --inFlight;
        }
    }
    function resolve(draft, id) {
        const entry = files.get(id);
        if (!entry || entry.draft !== draft)
            throw new Error('附件不属于当前任务草稿，请重新添加');
        return entry.file;
    }
    async function remove(draft, id) {
        const file = resolve(draft, id);
        await promises_1.default.unlink(file.path).catch(error => {
            if (error.code !== 'ENOENT')
                throw error;
        });
        files.delete(id);
        return { removed: true };
    }
    async function dispose() {
        await Promise.allSettled([...files.entries()].map(([id, entry]) => remove(entry.draft, id)));
    }
    return { upload, resolve, remove, dispose };
}
//# sourceMappingURL=scheduleFiles.js.map