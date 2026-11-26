"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertBoundWorkspace = assertBoundWorkspace;
exports.clientPromptMeta = clientPromptMeta;
const node_path_1 = __importDefault(require("node:path"));
const responseMeta_1 = require("./responseMeta");
function assertBoundWorkspace(root, workspace) {
    if (typeof workspace !== 'string' || !node_path_1.default.isAbsolute(workspace))
        throw new Error('缺少主进程工作区绑定');
    const relative = node_path_1.default.relative(node_path_1.default.resolve(root), node_path_1.default.resolve(workspace));
    if (node_path_1.default.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${node_path_1.default.sep}`))
        throw new Error('工作区不在主进程授权目录内');
}
/** Only semantic metadata crosses this boundary. Roots and task identity are host-owned. */
function clientPromptMeta(meta, binding, sessionId) {
    const input = meta && typeof meta === 'object' && !Array.isArray(meta)
        ? meta
        : {};
    const result = {
        session_id: sessionId,
        task_id: binding.taskId || sessionId,
        taskId: binding.taskId || sessionId,
    };
    if (typeof input.turn_id === 'string' && input.turn_id.length <= 512)
        result.turn_id = input.turn_id;
    if (input.auto_recovery === true &&
        typeof result.turn_id === 'string' &&
        input.recovery_turn_id === result.turn_id) {
        result.auto_recovery = true;
        result.recovery_turn_id = result.turn_id;
        result.artifact_scope_new = true;
    }
    if (typeof input.title === 'string' && input.title.length <= 200)
        result.title = input.title;
    if (['zh', 'en', 'ja'].includes(String(input.ui_language)))
        result.ui_language = input.ui_language;
    Object.assign(result, (0, responseMeta_1.projectClientResponseMeta)(input, binding.taskId || sessionId));
    if (input.image_attachment_paths !== undefined) {
        if (!Array.isArray(input.image_attachment_paths) || input.image_attachment_paths.length > 20)
            throw new Error('图片附件参数无效');
        for (const candidate of input.image_attachment_paths)
            assertBoundWorkspace(binding.workspaceDir, candidate);
        result.image_attachment_paths = [...input.image_attachment_paths];
    }
    return result;
}
//# sourceMappingURL=agentBoundary.js.map