"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveBoxAgentHome = resolveBoxAgentHome;
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
/** Match Box-Agent's explicit profile contract without changing the OS user's HOME.
 * The bootstrap creates and verifies the private directory before importing native services.
 * This pure resolver neither grants file access nor creates/migrates user data.
 */
function resolveBoxAgentHome(userHome = node_os_1.default.homedir(), environment = process.env, paths = node_path_1.default) {
    if (environment.BOX_AGENT_HOME === undefined)
        return paths.join(userHome, '.box-agent');
    const value = environment.BOX_AGENT_HOME.trim();
    if (!value || value.includes('\0') || !paths.isAbsolute(value))
        throw new Error('BOX_AGENT_HOME must be an absolute dedicated directory');
    const root = paths.resolve(value);
    const relativeHome = paths.relative(root, paths.resolve(userHome));
    const containsHome = !paths.isAbsolute(relativeHome) &&
        relativeHome !== '..' &&
        !relativeHome.startsWith(`..${paths.sep}`);
    if (root === paths.dirname(root) || containsHome)
        throw new Error('BOX_AGENT_HOME must not be the system root or a user-home ancestor');
    return root;
}
//# sourceMappingURL=boxAgentProfilePath.js.map