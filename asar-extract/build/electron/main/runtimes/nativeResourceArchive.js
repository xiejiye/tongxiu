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
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractNativeResource = extractNativeResource;
const node_fs_1 = require("node:fs");
const fs = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_stream_1 = require("node:stream");
const promises_1 = require("node:stream/promises");
const node_zlib_1 = require("node:zlib");
const yauzl = __importStar(require("yauzl"));
const nativeResourceContent_cjs_1 = require("./nativeResourceContent.cjs");
/** Only for SHA256-verified native archives, into an empty, private staging directory. */
async function extractNativeResource(archive, directory, resource, signal) {
    if ((await fs.stat(archive)).size !== resource.sizeBytes)
        throw new Error('RENDER_RUNTIME_SIZE');
    if ((await fs.readdir(directory)).length)
        throw new Error('RENDER_RUNTIME_STAGING_NOT_EMPTY');
    const zip = await new Promise((resolve, reject) => yauzl.open(archive, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, file) => (error ? reject(error) : resolve(file))));
    const links = [];
    const names = new Map();
    let total = 0;
    let count = 0;
    let zipError;
    zip.on('error', error => {
        zipError = error;
    });
    try {
        for (;;) {
            signal?.throwIfAborted();
            if (zipError)
                throw zipError;
            const entry = await new Promise((resolve, reject) => {
                const cleanup = () => {
                    zip.off('entry', onEntry);
                    zip.off('end', onEnd);
                    zip.off('error', onError);
                };
                const onEntry = (item) => {
                    cleanup();
                    resolve(item);
                };
                const onEnd = () => {
                    cleanup();
                    resolve(null);
                };
                const onError = (error) => {
                    cleanup();
                    reject(error);
                };
                zip.once('entry', onEntry);
                zip.once('end', onEnd);
                zip.once('error', onError);
                zip.readEntry();
            });
            if (!entry)
                break;
            const mode = entry.externalFileAttributes >>> 16;
            const type = mode & 0o170000;
            const isDirectory = entry.fileName.endsWith('/');
            const name = isDirectory ? entry.fileName.slice(0, -1) : entry.fileName;
            if (!(0, nativeResourceContent_cjs_1.nativePath)(name) ||
                name === '.resource-receipt.json' ||
                names.has(name.toLowerCase()) ||
                entry.generalPurposeBitFlag & 1 ||
                ![0, 0o100000, 0o040000, 0o120000].includes(type) ||
                (type === 0o040000 && !isDirectory) ||
                (isDirectory && type && type !== 0o040000))
                throw new Error('RENDER_RUNTIME_UNSAFE_ARCHIVE');
            names.set(name.toLowerCase(), isDirectory);
            if (++count > resource.entryCount ||
                entry.uncompressedSize > resource.maxFileBytes ||
                total + entry.uncompressedSize > resource.unpackedBytes)
                throw new Error('RENDER_RUNTIME_ARCHIVE_LIMIT');
            const destination = path.join(directory, name);
            if (isDirectory) {
                await fs.mkdir(destination, { recursive: true });
                continue;
            }
            await fs.mkdir(path.dirname(destination), { recursive: true });
            const stream = await new Promise((resolve, reject) => zip.openReadStream(entry, (error, input) => (error ? reject(error) : resolve(input))));
            let size = 0;
            let crc = 0;
            const chunks = [];
            const check = new node_stream_1.Transform({
                transform(chunk, _encoding, callback) {
                    size += chunk.length;
                    total += chunk.length;
                    if (size > entry.uncompressedSize ||
                        total > resource.unpackedBytes ||
                        (type === 0o120000 && size > 4096))
                        return callback(new Error('RENDER_RUNTIME_ARCHIVE_LIMIT'));
                    crc = (0, node_zlib_1.crc32)(chunk, crc);
                    callback(null, chunk);
                },
            });
            if (type === 0o120000) {
                if (process.platform === 'win32')
                    throw new Error('RENDER_RUNTIME_UNSAFE_LINK');
                const collect = new node_stream_1.Transform({
                    transform(chunk, _encoding, callback) {
                        chunks.push(chunk);
                        callback();
                    },
                });
                await (0, promises_1.pipeline)(stream, check, collect, { signal });
                const target = Buffer.concat(chunks).toString('utf8');
                if (!target ||
                    /[\\:]/.test(target) ||
                    Array.from(target).some(character => character.charCodeAt(0) < 32) ||
                    path.isAbsolute(target) ||
                    !(0, nativeResourceContent_cjs_1.inside)(directory, path.resolve(path.dirname(destination), target)))
                    throw new Error('RENDER_RUNTIME_UNSAFE_LINK');
                links.push({ name, target });
            }
            else {
                await (0, promises_1.pipeline)(stream, check, (0, node_fs_1.createWriteStream)(destination, { flags: 'wx', mode: mode & 0o111 ? 0o755 : 0o644 }), { signal });
                if (process.platform !== 'win32')
                    await fs.chmod(destination, mode & 0o777 || 0o644);
            }
            if (size !== entry.uncompressedSize || crc !== entry.crc32)
                throw new Error('RENDER_RUNTIME_ARCHIVE_CRC');
        }
        // Extract regular files first. No archive entry may write through a symlink parent.
        for (const { name } of links)
            if ([...names.keys()].some(other => other.startsWith(`${name.toLowerCase()}/`)))
                throw new Error('RENDER_RUNTIME_UNSAFE_LINK');
        for (const { name, target } of links) {
            signal?.throwIfAborted();
            await fs.symlink(target, path.join(directory, name));
        }
        for (const { name } of links)
            if (!(0, nativeResourceContent_cjs_1.inside)(await fs.realpath(directory), await fs.realpath(path.join(directory, name))))
                throw new Error('RENDER_RUNTIME_UNSAFE_LINK');
    }
    finally {
        zip.close();
    }
}
//# sourceMappingURL=nativeResourceArchive.js.map