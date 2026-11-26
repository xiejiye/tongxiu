"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.readArtifactFile = readArtifactFile;
exports.saveArtifactCopy = saveArtifactCopy;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const artifactTypes_1 = require("./artifactTypes");
const localFileProtocol_1 = require("../../workspace/localFileProtocol");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
/** Office's same-folder companion ranking: PDF, HTML, image; then exact/.preview/-preview/_preview. */
async function readArtifactFile(root, requested) {
    const source = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, requested);
    if (!source.stat.isFile() || source.stat.nlink !== 1)
        throw new Error('预览文件不可用');
    const name = node_path_1.default.basename(source.path), kind = (0, artifactTypes_1.clientPreviewKind)(name);
    let selected = source.path;
    let partial = false;
    if (kind === 'office') {
        const folder = node_path_1.default.dirname(source.path), base = name.slice(0, -node_path_1.default.extname(name).length);
        const entries = await (0, workspaceFiles_1.listClientWorkspace)(source.root, node_path_1.default.relative(source.root, folder));
        partial = entries.partial;
        const names = [base, `${base}.preview`, `${base}-preview`, `${base}_preview`];
        const kinds = ['pdf', 'html', 'image'];
        const candidates = entries.entries
            .filter(entry => entry.kind === 'file')
            .map((entry, index) => ({
            entry,
            index,
            kind: kinds.indexOf((0, artifactTypes_1.clientPreviewKind)(entry.name)),
            name: names.indexOf(entry.name.slice(0, -node_path_1.default.extname(entry.name).length)),
        }))
            .filter(item => item.kind >= 0 && item.name >= 0)
            .sort((a, b) => a.kind - b.kind || a.name - b.name || a.index - b.index);
        if (!candidates.length)
            return {
                sourceName: name,
                name,
                kind,
                partial,
                bytes: null,
                relativePath: node_path_1.default.relative(source.root, source.path).split(node_path_1.default.sep).join('/'),
            };
        selected = node_path_1.default.resolve(source.root, candidates[0].entry.relativePath);
    }
    const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(source.root, selected);
    return {
        ...file,
        mimeType: (0, localFileProtocol_1.getLocalFileContentType)(selected, process.platform),
        sourceName: name,
        kind: (0, artifactTypes_1.clientPreviewKind)(file.name),
        partial,
        relativePath: node_path_1.default.relative(source.root, selected).split(node_path_1.default.sep).join('/'),
    };
}
/** Save only a new file selected in the native dialog; never overwrite an existing destination. */
async function saveArtifactCopy(root, requested, choose, check) {
    const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, requested);
    if (!entry.stat.isFile() || entry.stat.nlink !== 1)
        throw new Error('只支持保存普通文件副本');
    const destination = await choose(node_path_1.default.basename(entry.path));
    check();
    if (!destination)
        return { saved: false };
    if (!node_path_1.default.isAbsolute(destination))
        throw new Error('保存位置无效');
    const input = await promises_1.default.open(entry.path, 'r');
    let output;
    let outputIdentity;
    try {
        const before = await input.stat(), current = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, requested);
        if (before.dev !== entry.stat.dev ||
            before.ino !== entry.stat.ino ||
            before.nlink !== 1 ||
            current.path !== entry.path ||
            current.stat.ino !== before.ino ||
            current.stat.dev !== before.dev)
            throw new Error('源文件已变化，请重试');
        output = await promises_1.default.open(destination, 'wx', 0o600);
        outputIdentity = await output.stat();
        const chunk = Buffer.alloc(1024 * 1024);
        let offset = 0;
        while (offset < before.size) {
            check();
            const { bytesRead } = await input.read(chunk, 0, Math.min(chunk.length, before.size - offset), offset);
            if (!bytesRead)
                throw new Error('源文件读取未完成');
            let written = 0;
            while (written < bytesRead) {
                const result = await output.write(chunk, written, bytesRead - written, offset + written);
                if (!result.bytesWritten)
                    throw new Error('副本写入未完成');
                written += result.bytesWritten;
            }
            offset += bytesRead;
        }
        const after = await input.stat(), saved = await promises_1.default.lstat(destination);
        if (after.size !== before.size ||
            after.mtimeMs !== before.mtimeMs ||
            saved.isSymbolicLink() ||
            saved.ino !== outputIdentity.ino ||
            saved.dev !== outputIdentity.dev ||
            saved.size !== before.size)
            throw new Error('保存期间文件发生变化');
        check();
        return { saved: true };
    }
    catch (error) {
        if (outputIdentity) {
            await output?.close();
            output = undefined;
            const current = await promises_1.default.lstat(destination).catch(() => undefined);
            if (current?.ino === outputIdentity.ino &&
                current.dev === outputIdentity.dev &&
                !current.isSymbolicLink())
                await promises_1.default.unlink(destination);
        }
        if (error.code === 'EEXIST')
            throw new Error('目标文件已存在，请选择新的文件名');
        throw error;
    }
    finally {
        await input.close();
        await output?.close();
    }
}
//# sourceMappingURL=artifactFiles.js.map