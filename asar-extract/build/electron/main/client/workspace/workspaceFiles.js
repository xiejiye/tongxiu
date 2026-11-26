"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_CLIENT_WORKSPACE_FILE_BYTES = exports.resolveWorkspaceEntry = void 0;
exports.listClientWorkspace = listClientWorkspace;
exports.readClientWorkspaceFile = readClientWorkspaceFile;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const localFileAccess_1 = require("../../workspace/localFileAccess");
var localFileAccess_2 = require("../../workspace/localFileAccess");
Object.defineProperty(exports, "resolveWorkspaceEntry", { enumerable: true, get: function () { return localFileAccess_2.resolveWorkspaceEntry; } });
exports.MAX_CLIENT_WORKSPACE_FILE_BYTES = 128 * 1024 * 1024;
async function listClientWorkspace(root, relative = '') {
    const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, relative);
    if (!entry.stat.isDirectory())
        throw new Error('所选位置不是文件夹');
    const entries = await promises_1.default.readdir(entry.path, { withFileTypes: true });
    const verified = [];
    // readdir is path-based: an ABA replacement can restore the same directory
    // inode after enumeration. Publish only names/types independently present in
    // the authorized directory, never the cached Dirent metadata or raw count.
    for (const item of entries) {
        const candidate = node_path_1.default.join(entry.path, item.name);
        try {
            const stat = await promises_1.default.lstat(candidate);
            if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1)))
                continue;
            const current = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, candidate);
            if (current.root !== entry.root ||
                current.path !== candidate ||
                current.stat.dev !== stat.dev ||
                current.stat.ino !== stat.ino)
                throw new Error('changed');
            verified.push({
                name: item.name,
                kind: current.stat.isDirectory() ? 'directory' : 'file',
                relativePath: node_path_1.default.relative(entry.root, candidate).split(node_path_1.default.sep).join('/'),
                ...(current.stat.isFile()
                    ? { size: current.stat.size, modifiedAt: current.stat.mtime.toISOString() }
                    : {}),
            });
            if (verified.length > 500)
                break;
        }
        catch {
            // Do not reflect an unverified external filename through filesystem errors.
            throw new Error('工作区目录在枚举时发生变化，请重试');
        }
    }
    const current = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, relative);
    if (current.root !== entry.root ||
        current.path !== entry.path ||
        current.stat.dev !== entry.stat.dev ||
        current.stat.ino !== entry.stat.ino)
        throw new Error('工作区目录在枚举时发生变化，请重试');
    return {
        partial: verified.length > 500,
        entries: verified.slice(0, 500),
    };
}
async function readClientWorkspaceFile(root, requested, maxBytes = 16 * 1024 * 1024) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > exports.MAX_CLIENT_WORKSPACE_FILE_BYTES)
        throw new Error('文件读取上限无效');
    const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, requested);
    if (!entry.stat.isFile() || entry.stat.nlink !== 1)
        throw new Error('只支持读取工作区内的普通文件');
    if (entry.stat.size > maxBytes)
        throw new Error(`文件超过 ${maxBytes / 1024 / 1024} MB，请在文件夹中查看`);
    const handle = await promises_1.default.open(entry.path, 'r');
    try {
        const opened = await handle.stat();
        const current = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, requested);
        if (opened.dev !== entry.stat.dev ||
            opened.ino !== entry.stat.ino ||
            current.path !== entry.path ||
            current.stat.ino !== opened.ino ||
            current.stat.dev !== opened.dev ||
            opened.nlink !== 1 ||
            opened.size > maxBytes)
            throw new Error('读取前文件已发生变化，请重试');
        const bytes = Buffer.alloc(opened.size + 1);
        let offset = 0;
        while (offset < bytes.length) {
            const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
            if (bytesRead === 0)
                break;
            offset += bytesRead;
        }
        const after = await handle.stat();
        if (offset !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs)
            throw new Error('文件在读取时发生变化，请重试');
        return {
            name: node_path_1.default.basename(entry.path),
            bytes: new Uint8Array(bytes.subarray(0, offset)).buffer,
        };
    }
    finally {
        await handle.close();
    }
}
//# sourceMappingURL=workspaceFiles.js.map