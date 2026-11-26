"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.readCheckpointDiff = readCheckpointDiff;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const localAgentWorkspaceText_1 = require("../../workspace/localAgentWorkspaceText");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
/** Read the existing Office checkpoint layout through the client's verified file reader. */
async function readCheckpointDiff(userData, operationId, file) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(operationId))
        throw new Error('变更记录 ID 无效');
    if (file.diffMode !== 'text')
        return {
            kind: 'unavailable',
            relativePath: file.relativePath,
            message: file.diffMode === 'too_large' ? '文件过大，暂不展示全文差异。' : '此文件暂不支持文本对比。',
        };
    async function read(bucket, hash) {
        if (!hash || !/^[a-f0-9]{64}$/i.test(hash))
            throw new Error('历史快照缺少校验信息');
        const root = await (0, workspaceFiles_1.resolveWorkspaceEntry)(userData, node_path_1.default.join('change-checkpoints', operationId, bucket));
        if (root.path !== node_path_1.default.resolve(userData, 'change-checkpoints', operationId, bucket))
            throw new Error('历史快照目录已发生变化');
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root.path, file.relativePath);
        if (entry.path !== node_path_1.default.resolve(root.path, file.relativePath))
            throw new Error('历史快照文件不能是链接');
        if (entry.stat.size > 1024 * 1024)
            throw new Error('历史快照过大');
        const value = await (0, workspaceFiles_1.readClientWorkspaceFile)(root.path, file.relativePath);
        const bytes = Buffer.from(value.bytes);
        if (bytes.length > 1024 * 1024 ||
            (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex') !== hash.toLowerCase())
            throw new Error('历史快照已发生变化');
        return (0, localAgentWorkspaceText_1.decodeLocalAgentWorkspaceText)(bytes).content;
    }
    const beforeText = file.changeType === 'added' ? '' : await read('before', file.hashBefore);
    const afterText = file.changeType === 'deleted' ? '' : await read('after', file.hashAfter);
    return { kind: 'text', relativePath: file.relativePath, beforeText, afterText };
}
//# sourceMappingURL=changeDiff.js.map