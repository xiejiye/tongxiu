"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractCuaArchive = extractCuaArchive;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const promises_2 = require("node:stream/promises");
const tar = __importStar(require("tar"));
const yauzl = __importStar(require("yauzl"));
const cuaRelease_1 = require("./cuaRelease");
const MAX_BYTES = 500 * 1024 * 1024;
async function extractCuaArchive(file, directory, signal) {
    let bytes = 0;
    let count = 0;
    const check = (name, size, mode) => {
        signal.throwIfAborted();
        (0, cuaRelease_1.safeArchivePath)(name);
        bytes += size;
        if (++count > 5000 || bytes > MAX_BYTES || !Number.isSafeInteger(size) || size < 0)
            throw new Error('CUA archive exceeds extraction limits');
        if (mode && mode !== 0o100000 && mode !== 0o040000)
            throw new Error('CUA archive links and special files are not allowed');
    };
    if (file.endsWith('.tar.gz')) {
        let validationError;
        await tar.x({
            file,
            cwd: directory,
            strict: true,
            preservePaths: false,
            filter: (name, entry) => {
                if (validationError)
                    return false;
                try {
                    if (!('type' in entry) || !['File', 'Directory', 'OldFile'].includes(entry.type))
                        throw new Error('CUA archive links and special files are not allowed');
                    check(name, entry.size, entry.type === 'Directory' ? 0o040000 : 0o100000);
                    return true;
                }
                catch (error) {
                    validationError = error;
                    return false;
                }
            },
        });
        if (validationError)
            throw validationError;
        signal.throwIfAborted();
        return;
    }
    const zip = await yauzl.openPromise(file, { lazyEntries: true });
    await new Promise((resolve, reject) => {
        const abort = () => fail(signal.reason || new Error('Installation cancelled'));
        const cleanup = () => signal.removeEventListener('abort', abort);
        const fail = (error) => {
            cleanup();
            zip.close();
            reject(error);
        };
        signal.addEventListener('abort', abort, { once: true });
        zip.on('error', fail);
        zip.on('end', () => {
            cleanup();
            resolve();
        });
        zip.on('entry', async (entry) => {
            try {
                const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
                check(entry.fileName, entry.uncompressedSize, mode);
                if (entry.generalPurposeBitFlag & 1)
                    throw new Error('Encrypted CUA archives are not allowed');
                const target = node_path_1.default.join(directory, (0, cuaRelease_1.safeArchivePath)(entry.fileName));
                if (entry.fileName.endsWith('/'))
                    await (0, promises_1.mkdir)(target, { recursive: true });
                else {
                    await (0, promises_1.mkdir)(node_path_1.default.dirname(target), { recursive: true });
                    const stream = await zip.openReadStreamPromise(entry);
                    await (0, promises_2.pipeline)(stream, (0, node_fs_1.createWriteStream)(target, { flags: 'wx', mode: 0o700 }), {
                        signal,
                    });
                }
                zip.readEntry();
            }
            catch (error) {
                fail(error);
            }
        });
        if (signal.aborted)
            abort();
        else
            zip.readEntry();
    });
}
//# sourceMappingURL=cuaArchive.js.map