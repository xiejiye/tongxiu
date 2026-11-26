"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.externalSessionBinding = externalSessionBinding;
const node_path_1 = __importDefault(require("node:path"));
const external_session_1 = require("../../../../shared/client/external-session");
/** Restore the native binding written by external history, as Office's session loader does. */
function externalSessionBinding(value) {
    if (!(0, external_session_1.isExternalSessionRecord)(value))
        return undefined;
    const record = value;
    const stored = record.workspace_binding;
    if (stored !== undefined &&
        (!stored || typeof stored !== 'object' || Array.isArray(stored) || stored.version !== 1))
        throw new Error('外部会话工作区绑定无效');
    const workspace = stored?.workspaceDir ?? record.workspace_dir ?? record.clientBinding?.workspaceDir;
    if (workspace === undefined)
        return undefined;
    if (typeof workspace !== 'string' ||
        !node_path_1.default.isAbsolute(workspace) ||
        (record.workspace_dir !== undefined &&
            (typeof record.workspace_dir !== 'string' ||
                !node_path_1.default.isAbsolute(record.workspace_dir) ||
                node_path_1.default.relative(workspace, record.workspace_dir) !== '')))
        throw new Error('外部会话工作区绑定无效');
    return {
        ...record.clientBinding,
        ...stored,
        version: 1,
        workspaceDir: node_path_1.default.resolve(workspace),
        workspaceInputKind: stored?.workspaceInputKind === 'project_workspace'
            ? 'project_workspace'
            : 'session_workspace',
    };
}
//# sourceMappingURL=externalSessionBinding.js.map