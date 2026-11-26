"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createOfficePreviewSourceSnapshot = createOfficePreviewSourceSnapshot;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = require("fs");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const libreOfficeRunner_1 = require("./libreOfficeRunner");
const officePreviewTaskQueue_1 = require("./officePreviewTaskQueue");
const COPY_CHUNK_BYTES = 1024 * 1024;
function sameFileIdentity(left, right) {
    return left.dev === right.dev && left.ino === right.ino;
}
function sourceChanged(before, after) {
    return (before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs ||
        before.ctimeMs !== after.ctimeMs);
}
async function createOfficePreviewSourceSnapshot(params) {
    const [realWorkspaceRoot, originalRealPath] = await Promise.all([
        promises_1.default.realpath(params.workspaceRoot),
        promises_1.default.realpath(params.sourcePath),
    ]);
    if (!(0, libreOfficeRunner_1.isPathInsideOrEqual)(realWorkspaceRoot, originalRealPath)) {
        throw new Error('Office preview source resolves outside workspace');
    }
    await promises_1.default.mkdir(params.snapshotRoot, { recursive: true });
    const temporaryDirectory = await promises_1.default.mkdtemp(path_1.default.join(params.snapshotRoot, '.tmp-source-'));
    const extension = path_1.default.extname(originalRealPath).toLowerCase();
    const temporaryPath = path_1.default.join(temporaryDirectory, `source${extension}`);
    const cleanup = () => promises_1.default.rm(temporaryDirectory, { recursive: true, force: true });
    let sourceHandle;
    let targetHandle;
    try {
        const noFollow = process.platform === 'win32' ? 0 : fs_1.constants.O_NOFOLLOW || 0;
        sourceHandle = await promises_1.default.open(originalRealPath, fs_1.constants.O_RDONLY | noFollow);
        const before = await sourceHandle.stat();
        if (!before.isFile() || before.size <= 0 || before.size > params.maxBytes) {
            throw new Error('Office preview source exceeds the snapshot limit');
        }
        const [realPathAfterOpen, pathStats] = await Promise.all([
            promises_1.default.realpath(originalRealPath),
            promises_1.default.stat(originalRealPath),
        ]);
        if (realPathAfterOpen !== originalRealPath ||
            !(0, libreOfficeRunner_1.isPathInsideOrEqual)(realWorkspaceRoot, realPathAfterOpen) ||
            !sameFileIdentity(before, pathStats)) {
            throw new Error('Office preview source changed during authorization');
        }
        targetHandle = await promises_1.default.open(temporaryPath, 'wx');
        const hash = crypto_1.default.createHash('sha256');
        let offset = 0;
        while (offset < before.size) {
            if (params.signal?.aborted) {
                throw new officePreviewTaskQueue_1.OfficePreviewTaskError('Office preview snapshot was cancelled', 'cancelled');
            }
            const chunk = Buffer.allocUnsafe(Math.min(COPY_CHUNK_BYTES, before.size - offset));
            const { bytesRead } = await sourceHandle.read(chunk, 0, chunk.byteLength, offset);
            if (!bytesRead)
                throw new Error('Office preview source ended during snapshot');
            const retained = chunk.subarray(0, bytesRead);
            await targetHandle.write(retained);
            hash.update(retained);
            offset += bytesRead;
        }
        await targetHandle.sync();
        const after = await sourceHandle.stat();
        if (sourceChanged(before, after)) {
            throw new Error('Office preview source changed while snapshotting');
        }
        return {
            cleanup,
            originalRealPath,
            sha256: hash.digest('hex'),
            size: before.size,
            sourceMtimeMs: before.mtimeMs,
            temporaryDirectory,
            temporaryPath,
        };
    }
    catch (error) {
        await cleanup().catch(() => undefined);
        throw error;
    }
    finally {
        await targetHandle?.close().catch(() => undefined);
        await sourceHandle?.close().catch(() => undefined);
    }
}
//# sourceMappingURL=officePreviewSourceSnapshot.js.map