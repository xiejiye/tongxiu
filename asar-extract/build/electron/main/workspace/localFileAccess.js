"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveWorkspaceEntry = resolveWorkspaceEntry;
exports.assertWorkspaceWritePath = assertWorkspaceWritePath;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const localFileProtocol_1 = require("./localFileProtocol");
function inside(root, value) {
    const relative = node_path_1.default.relative(root, value);
    return (relative === '' ||
        (!node_path_1.default.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${node_path_1.default.sep}`)));
}
async function resolveWorkspaceEntry(root, requested) {
    if (!node_path_1.default.isAbsolute(root) || typeof requested !== 'string' || requested.includes('\0'))
        throw new Error('工作区路径无效');
    if (requested.startsWith('local-file:')) {
        const url = new URL(requested);
        if (url.username || url.password)
            throw new Error('文件地址无效');
        requested =
            process.platform === 'win32'
                ? (0, localFileProtocol_1.resolveWindowsLocalFilePath)(requested)
                : decodeURIComponent(url.pathname);
    }
    const rootStat = await promises_1.default.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
        throw new Error('工作区已移动或不可用');
    const canonicalRoot = await promises_1.default.realpath(root);
    const candidate = node_path_1.default.isAbsolute(requested)
        ? node_path_1.default.resolve(requested)
        : node_path_1.default.resolve(root, requested);
    if (!inside(node_path_1.default.resolve(root), candidate))
        throw new Error('文件不在当前会话工作区内');
    const resolved = await promises_1.default.realpath(candidate);
    if (!inside(canonicalRoot, resolved))
        throw new Error('文件链接超出当前会话工作区');
    const stat = await promises_1.default.stat(resolved);
    return { root: canonicalRoot, path: resolved, stat };
}
/** Check existing destination ancestors before mkdir/copy; not an atomic OS sandbox. */
async function assertWorkspaceWritePath(root, requested, kind) {
    if (!node_path_1.default.isAbsolute(requested))
        throw new Error('写入路径无效');
    const base = await resolveWorkspaceEntry(root, '');
    if (base.root !== node_path_1.default.resolve(root))
        throw new Error('工作区目录已变化');
    const relative = node_path_1.default.relative(node_path_1.default.resolve(root), node_path_1.default.resolve(requested));
    if (!relative ||
        node_path_1.default.isAbsolute(relative) ||
        relative === '..' ||
        relative.startsWith(`..${node_path_1.default.sep}`))
        throw new Error('写入路径不在当前工作区内');
    const parts = relative.split(node_path_1.default.sep);
    let current = root;
    for (let i = 0; i < parts.length; i++) {
        current = node_path_1.default.join(current, parts[i]);
        let stat;
        try {
            stat = await promises_1.default.lstat(current);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return;
            throw error;
        }
        const directory = i < parts.length - 1 || kind === 'directory';
        if (stat.isSymbolicLink() ||
            (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1))
            throw new Error('写入位置已被替换或不是普通文件目录');
    }
}
//# sourceMappingURL=localFileAccess.js.map