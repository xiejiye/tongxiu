"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createExternalTemporaryFile = createExternalTemporaryFile;
exports.createExternalTemporaryFileFromStream = createExternalTemporaryFileFromStream;
exports.deleteExternalTemporaryFiles = deleteExternalTemporaryFiles;
exports.materializeExternalTemporaryFiles = materializeExternalTemporaryFiles;
const crypto_1 = require("crypto");
const electron_1 = require("electron");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const nedb_promises_1 = __importDefault(require("nedb-promises"));
const security_1 = require("../security");
let filesDbPromise = null;
function getUserDataPath() {
    return process.env.ELECTRON_USER_DATA_PATH || electron_1.app.getPath('userData');
}
function getFilesDb() {
    if (!filesDbPromise) {
        filesDbPromise = Promise.resolve(nedb_promises_1.default.create({
            filename: path_1.default.join(getUserDataPath(), 'files.db'),
            autoload: true,
        })).catch(error => {
            filesDbPromise = null;
            throw error;
        });
    }
    return filesDbPromise;
}
async function pathExists(filePath) {
    try {
        await promises_1.default.access(filePath);
        return true;
    }
    catch (_error) {
        return false;
    }
}
async function resolveAvailablePath(dir, fileName) {
    const ext = path_1.default.extname(fileName);
    const base = path_1.default.basename(fileName, ext);
    let candidate = path_1.default.join(dir, fileName);
    let counter = 1;
    while (await pathExists(candidate)) {
        candidate = path_1.default.join(dir, `${base} (${counter})${ext}`);
        counter += 1;
    }
    return candidate;
}
async function moveFile(sourcePath, targetPath) {
    try {
        await promises_1.default.rename(sourcePath, targetPath);
    }
    catch (error) {
        if (error?.code !== 'EXDEV') {
            throw error;
        }
        await promises_1.default.copyFile(sourcePath, targetPath);
        await promises_1.default.unlink(sourcePath).catch(() => undefined);
    }
}
async function createExternalTemporaryFile(params) {
    const fileName = (0, security_1.sanitizeExternalFilename)(params.fileName, 'external-file');
    if (!(0, security_1.isSafeExternalFilename)(fileName)) {
        throw new Error('暂不支持该附件类型');
    }
    const fileId = (0, crypto_1.randomUUID)();
    const uploadDir = path_1.default.join(getUserDataPath(), 'mnt');
    await promises_1.default.mkdir(uploadDir, { recursive: true });
    const tempPath = await resolveAvailablePath(uploadDir, `${fileId}-${fileName}`);
    await promises_1.default.writeFile(tempPath, params.buffer);
    const now = new Date().toISOString();
    const fileDoc = {
        id: fileId,
        file_name: fileName,
        name: fileName,
        description: '',
        status: 'UPLOADED',
        created_at: now,
        updated_at: now,
        batch_id: params.batchId,
        file_path: tempPath,
        session_id: '',
        file_size: params.buffer.length,
    };
    const db = await getFilesDb();
    await db.insert(fileDoc);
    return fileDoc;
}
async function createExternalTemporaryFileFromStream(params) {
    const fileName = (0, security_1.sanitizeExternalFilename)(params.fileName, 'external-file');
    if (!(0, security_1.isSafeExternalFilename)(fileName))
        throw new Error('暂不支持该附件类型');
    if (!Number.isSafeInteger(params.maxBytes) || params.maxBytes <= 0) {
        throw new Error('附件超过大小限制');
    }
    const fileId = (0, crypto_1.randomUUID)();
    const uploadDir = path_1.default.join(getUserDataPath(), 'mnt');
    await promises_1.default.mkdir(uploadDir, { recursive: true });
    const tempPath = await resolveAvailablePath(uploadDir, `${fileId}-${fileName}`);
    const handle = await promises_1.default.open(tempPath, 'wx');
    const reader = params.stream.getReader();
    const hash = (0, crypto_1.createHash)('sha256');
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            if (!value?.byteLength)
                continue;
            size += value.byteLength;
            if (size > params.maxBytes)
                throw new Error('附件超过大小限制');
            hash.update(value);
            await handle.write(value);
        }
    }
    catch (error) {
        await reader.cancel().catch(() => undefined);
        await handle.close().catch(() => undefined);
        await promises_1.default.unlink(tempPath).catch(() => undefined);
        throw error;
    }
    await handle.close();
    const now = new Date().toISOString();
    const fileDoc = {
        id: fileId,
        file_name: fileName,
        name: fileName,
        description: '',
        status: 'UPLOADED',
        created_at: now,
        updated_at: now,
        batch_id: params.batchId,
        file_path: tempPath,
        session_id: '',
        file_size: size,
    };
    try {
        const db = await getFilesDb();
        await db.insert(fileDoc);
    }
    catch (error) {
        await promises_1.default.unlink(tempPath).catch(() => undefined);
        throw error;
    }
    return { ...fileDoc, sha256: hash.digest('hex') };
}
async function deleteExternalTemporaryFiles(fileIds) {
    if (!fileIds.length)
        return;
    const db = await getFilesDb();
    const files = await db.find({ id: { $in: fileIds } });
    await Promise.all(files.map(file => promises_1.default.unlink(file.file_path).catch(() => undefined)));
    await db.remove({ id: { $in: fileIds } }, { multi: true });
}
async function materializeExternalTemporaryFiles(params) {
    if (!params.fileIds.length)
        return [];
    const db = await getFilesDb();
    const files = await db.find({ id: { $in: params.fileIds } });
    if (!files.length)
        return [];
    await promises_1.default.mkdir(params.workspaceDir, { recursive: true });
    const materializedFiles = [];
    for (const file of files) {
        let targetPath = path_1.default.join(params.workspaceDir, file.file_name);
        const currentPath = file.file_path;
        const samePath = path_1.default.resolve(currentPath) === path_1.default.resolve(targetPath);
        if (!samePath) {
            const currentExists = await pathExists(currentPath);
            if (currentExists && (await pathExists(targetPath))) {
                targetPath = await resolveAvailablePath(params.workspaceDir, file.file_name);
            }
            const targetExists = await pathExists(targetPath);
            if (!currentExists && !targetExists) {
                continue;
            }
            if (currentExists) {
                await moveFile(currentPath, targetPath);
            }
        }
        const updatedAt = new Date().toISOString();
        const updates = {
            batch_id: '',
            session_id: params.sessionId,
            file_path: targetPath,
            updated_at: updatedAt,
        };
        await db.update({ id: file.id }, { $set: updates });
        materializedFiles.push({
            ...file,
            ...updates,
        });
    }
    return materializedFiles;
}
//# sourceMappingURL=externalFileStore.js.map