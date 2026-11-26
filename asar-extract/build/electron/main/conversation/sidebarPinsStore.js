"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sidebarPinsStore = exports.SidebarPinsStore = exports.SIDEBAR_PINS_FILE_NAME = void 0;
exports.getDefaultSidebarPinsPath = getDefaultSidebarPinsPath;
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const sidebarPins_1 = require("../../../src/lib/sidebarPins");
exports.SIDEBAR_PINS_FILE_NAME = 'sidebar-pins.json';
function getDefaultSidebarPinsPath() {
    const configDir = process.env.BOX_AGENT_CONFIG_DIR || node_path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(node_os_1.default.homedir()), 'config');
    return node_path_1.default.join(configDir, exports.SIDEBAR_PINS_FILE_NAME);
}
function serializeSidebarPins(items) {
    const file = {
        schema_version: sidebarPins_1.SIDEBAR_PINS_SCHEMA_VERSION,
        items,
    };
    return `${JSON.stringify(file, null, 2)}\n`;
}
class SidebarPinsStore {
    filePath;
    constructor(options = {}) {
        this.filePath = options.filePath ?? getDefaultSidebarPinsPath();
    }
    read() {
        try {
            const parsed = JSON.parse(node_fs_1.default.readFileSync(this.filePath, 'utf8'));
            if (parsed.schema_version !== sidebarPins_1.SIDEBAR_PINS_SCHEMA_VERSION) {
                throw new Error(`unsupported sidebar pins schema version: ${parsed.schema_version}`);
            }
            return {
                exists: true,
                items: (0, sidebarPins_1.normalizeSidebarPinItems)(parsed.items),
                configPath: this.filePath,
            };
        }
        catch (error) {
            if (error?.code === 'ENOENT') {
                return { exists: false, items: [], configPath: this.filePath };
            }
            throw error;
        }
    }
    write(value) {
        const items = (0, sidebarPins_1.normalizeSidebarPinItems)(value);
        const snapshot = serializeSidebarPins(items);
        try {
            if (node_fs_1.default.readFileSync(this.filePath, 'utf8') === snapshot) {
                return { exists: true, items, configPath: this.filePath };
            }
        }
        catch (error) {
            if (error?.code !== 'ENOENT')
                throw error;
        }
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.${process.pid}.tmp`;
        try {
            node_fs_1.default.writeFileSync(tempPath, snapshot, { encoding: 'utf8', mode: 0o600 });
            node_fs_1.default.renameSync(tempPath, this.filePath);
        }
        finally {
            node_fs_1.default.rmSync(tempPath, { force: true });
        }
        return { exists: true, items, configPath: this.filePath };
    }
}
exports.SidebarPinsStore = SidebarPinsStore;
exports.sidebarPinsStore = new SidebarPinsStore();
//# sourceMappingURL=sidebarPinsStore.js.map