"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateConversationWorkspace = validateConversationWorkspace;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const workspaceFiles_1 = require("./workspaceFiles");
const agentBoundary_1 = require("../agent/agentBoundary");
/** Missing bound directories may be recreated by the Agent; file access stays strict. */
async function validateConversationWorkspace(workspace, authorizedRoot) {
    (0, agentBoundary_1.assertBoundWorkspace)(authorizedRoot, workspace);
    try {
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(authorizedRoot, workspace);
        if (!entry.stat.isDirectory())
            throw new Error('工作区目录不可用');
        return;
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    // A missing path is allowed, but a replaced file/link or inaccessible ancestor is not.
    let current = node_path_1.default.resolve(workspace);
    while (current !== undefined) {
        try {
            const stat = await promises_1.default.lstat(current);
            if (!stat.isDirectory() || stat.isSymbolicLink())
                throw new Error('工作区目录已变化');
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        const parent = node_path_1.default.dirname(current);
        current = parent === current ? undefined : parent;
    }
}
//# sourceMappingURL=validateConversationWorkspace.js.map