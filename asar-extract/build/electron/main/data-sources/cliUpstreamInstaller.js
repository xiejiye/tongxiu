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
exports.installCliFromUpstream = installCliFromUpstream;
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const cliUpstreamArchive_1 = require("./cliUpstreamArchive");
const runtimeResourceDownload_1 = require("../runtimes/runtimeResourceDownload");
async function installCliFromUpstream(options) {
    const { catalog, signal } = options;
    const pending = new Map();
    const sourceFile = (id) => {
        let task = pending.get(id);
        if (!task) {
            task = (async () => {
                signal.throwIfAborted();
                const source = catalog.sources[id];
                const destination = path.join(options.cache, `${source.sha256}.${source.format}`);
                if (!source.parent)
                    return (0, runtimeResourceDownload_1.downloadVerifiedResource)(source, { destination, fetch: options.fetch, signal });
                const stat = await fs.lstat(destination).catch(() => null);
                if (stat?.isFile() &&
                    stat.size === source.sizeBytes &&
                    (await (0, runtimeResourceDownload_1.sha256File)(destination)) === source.sha256)
                    return destination;
                const parentFile = await sourceFile(source.parent);
                await fs.mkdir(options.cache, { recursive: true });
                await (0, cliUpstreamArchive_1.readCliUpstreamArchive)(parentFile, catalog.sources[source.parent], new Set([source.member]), async (_name, bytes) => {
                    if (bytes.length !== source.sizeBytes ||
                        (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex') !== source.sha256)
                        throw new Error('CLI_RESOURCE_UPSTREAM_HASH_MISMATCH');
                    const temporary = `${destination}.${(0, node_crypto_1.randomUUID)()}.part`;
                    try {
                        await fs.writeFile(temporary, bytes);
                        await fs.rename(temporary, destination);
                    }
                    finally {
                        await fs.rm(temporary, { force: true });
                    }
                }, signal);
                return destination;
            })();
            pending.set(id, task);
        }
        return task;
    };
    const write = async (file, original) => {
        signal.throwIfAborted();
        const recipe = catalog.files[file.sha256];
        let bytes = original;
        // 补丁只来自随包清单，按原始字节位置逆序应用；最终摘要必须与锁定清单一致。
        for (const patch of [...(recipe.patches ?? [])].reverse()) {
            if (patch.offset < 0 || patch.remove < 0 || patch.offset + patch.remove > bytes.length)
                throw new Error('CLI_RESOURCE_INVALID_PATCH');
            bytes = Buffer.concat([
                bytes.subarray(0, patch.offset),
                Buffer.from(patch.insert, 'base64'),
                bytes.subarray(patch.offset + patch.remove),
            ]);
        }
        if (bytes.length !== file.sizeBytes ||
            (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex') !== file.sha256)
            throw new Error('CLI_RESOURCE_CONTENT_MISMATCH');
        const destination = path.join(options.directory, file.path);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.writeFile(destination, bytes, { flag: 'wx', mode: file.mode });
        if (process.platform !== 'win32')
            await fs.chmod(destination, file.mode);
    };
    const groups = new Map();
    for (const file of options.files) {
        const recipe = catalog.files[file.sha256];
        if (recipe.text !== undefined) {
            await write(file, Buffer.from(recipe.text));
            continue;
        }
        if (!groups.has(recipe.source))
            groups.set(recipe.source, new Map());
        const entries = groups.get(recipe.source);
        entries.set(recipe.entry, [...(entries.get(recipe.entry) ?? []), file]);
    }
    for (const [id, entries] of groups) {
        const archive = await sourceFile(id);
        await (0, cliUpstreamArchive_1.readCliUpstreamArchive)(archive, catalog.sources[id], new Set(entries.keys()), async (name, bytes) => {
            for (const file of entries.get(name))
                await write(file, bytes);
        }, signal);
    }
}
//# sourceMappingURL=cliUpstreamInstaller.js.map