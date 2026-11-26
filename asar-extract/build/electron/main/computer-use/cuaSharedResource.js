"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cuaSharedRoot = cuaSharedRoot;
exports.sharedCuaDriver = sharedCuaDriver;
exports.publishSharedCua = publishSharedCua;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const cuaInstaller_1 = require("./cuaInstaller");
const cuaRelease_1 = require("./cuaRelease");
// Shared with box_agent.tools.cua_install; independent of host profiles.
function cuaSharedRoot() {
    const override = process.env.RACCOON_CUA_RESOURCE_DIR;
    if (override && !node_path_1.default.isAbsolute(override))
        throw new Error('RACCOON_CUA_RESOURCE_DIR must be absolute');
    return override || node_path_1.default.join(node_os_1.default.homedir(), '.box-agent', 'resources', 'cua-driver');
}
function sharedCuaDriver() {
    try {
        const { directory } = JSON.parse((0, node_fs_1.readFileSync)(node_path_1.default.join(cuaSharedRoot(), 'current.json'), 'utf8'));
        if (!(0, cuaRelease_1.isCuaDirectory)(directory))
            return '';
        if (!directory.startsWith(`${cuaRelease_1.CUA_VERSION}-${process.platform}-${process.arch}-`))
            return '';
        return (0, cuaInstaller_1.cuaExecutable)(node_path_1.default.join(cuaSharedRoot(), directory));
    }
    catch {
        return '';
    }
}
async function publishSharedCua(directory) {
    const root = cuaSharedRoot();
    const name = node_path_1.default.basename(directory);
    if (node_path_1.default.dirname(directory) !== root || !(0, cuaRelease_1.isCuaDirectory)(name))
        throw new Error('Invalid shared CUA installation');
    await (0, promises_1.mkdir)(root, { recursive: true, mode: 0o700 });
    const temporary = node_path_1.default.join(root, `.current-${(0, node_crypto_1.randomUUID)()}.json`);
    try {
        await (0, promises_1.writeFile)(temporary, JSON.stringify({ directory: name }), { flag: 'wx', mode: 0o600 });
        await (0, promises_1.rename)(temporary, node_path_1.default.join(root, 'current.json'));
    }
    finally {
        await (0, promises_1.rm)(temporary, { force: true });
    }
}
//# sourceMappingURL=cuaSharedResource.js.map