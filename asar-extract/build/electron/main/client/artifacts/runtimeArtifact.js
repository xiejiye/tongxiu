"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runtimeArtifactStatus = runtimeArtifactStatus;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
/** Public runtime installation cannot supply the bundled private Agent executable. */
function runtimeArtifactStatus(root, platform = process.platform) {
    let ready = false;
    let incompatible = false;
    try {
        const manifest = JSON.parse(node_fs_1.default.readFileSync(node_path_1.default.join(root, 'manifest.json'), 'utf8'));
        // The dedicated profile contract was introduced in the 0.9.8 runtime line.
        const version = typeof manifest.version === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version) : null;
        incompatible =
            !version ||
                (Number(version[1]) === 0 &&
                    (Number(version[2]) < 9 || (Number(version[2]) === 9 && Number(version[3]) < 8)));
        const entry = platform === 'win32' ? 'bin/box-agent-acp.exe' : 'bin/box-agent-acp';
        ready =
            !incompatible && manifest.entry === entry && node_fs_1.default.statSync(node_path_1.default.join(root, entry)).isFile();
    }
    catch {
        // Report a separate component instead of offering an unrelated Python/Node download.
    }
    return {
        id: 'agent',
        ready,
        ...(!ready
            ? {
                detail: incompatible
                    ? '本地对话组件版本不兼容，请更新客户端运行时资源（需 0.9.8 或更新版本）。'
                    : '缺少随客户端提供的本地对话组件，请补全客户端运行时资源后重新检测。',
            }
            : {}),
    };
}
//# sourceMappingURL=runtimeArtifact.js.map