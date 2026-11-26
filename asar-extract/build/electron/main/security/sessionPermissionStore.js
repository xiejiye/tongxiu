"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalAgentSessionPermissionStore = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const permissionPersistence_1 = require("./permissionPersistence");
const DEFAULT_POLICY = {
    permissionMode: 'unrestricted_filesystem',
    sessionGrantedDirectories: [],
};
function normalizeSessionId(sessionId) {
    if (typeof sessionId !== 'string' ||
        sessionId.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(sessionId)) {
        throw new Error('无效的本地 Agent 会话 ID');
    }
    return sessionId.trim();
}
function normalizePermissionMode(value) {
    return value === 'default' || value === 'unrestricted_filesystem' || value === 'full_access'
        ? value
        : DEFAULT_POLICY.permissionMode;
}
class LocalAgentSessionPermissionStore {
    filePath;
    data = null;
    sessionGrantedDirectories = new Map();
    constructor(filePath) {
        this.filePath = filePath;
    }
    get(sessionId) {
        const normalizedSessionId = normalizeSessionId(sessionId);
        return {
            permissionMode: this.load().permissionMode,
            sessionGrantedDirectories: normalizedSessionId
                ? [...(this.sessionGrantedDirectories.get(normalizedSessionId) ?? [])]
                : [],
        };
    }
    setPermissionMode(sessionId, permissionMode) {
        const normalizedSessionId = normalizeSessionId(sessionId);
        if (permissionMode !== 'default' &&
            permissionMode !== 'unrestricted_filesystem' &&
            permissionMode !== 'full_access') {
            throw new Error('无效的本地 Agent 权限模式');
        }
        const nextData = { permissionMode };
        this.data = nextData;
        try {
            this.write(nextData);
        }
        catch {
            // Persistence is best-effort; the in-memory mode remains effective for this app run.
        }
        return this.get(normalizedSessionId);
    }
    addGrantedDirectory(sessionId, directory) {
        const normalizedSessionId = normalizeSessionId(sessionId);
        if (!normalizedSessionId) {
            throw new Error('无效的本地 Agent 会话 ID');
        }
        const normalizedDirectory = (0, permissionPersistence_1.normalizeAllowedDirectories)([directory])[0];
        if (!normalizedDirectory) {
            throw new Error('无效的会话授权目录');
        }
        this.sessionGrantedDirectories.set(normalizedSessionId, (0, permissionPersistence_1.normalizeAllowedDirectories)([
            ...(this.sessionGrantedDirectories.get(normalizedSessionId) ?? []),
            normalizedDirectory,
        ]));
        return this.get(normalizedSessionId);
    }
    load() {
        if (this.data)
            return this.data;
        try {
            const parsed = JSON.parse(fs_1.default.readFileSync(this.filePath, 'utf8'));
            this.data = {
                permissionMode: normalizePermissionMode(parsed?.permissionMode),
            };
        }
        catch (error) {
            if (error?.code !== 'ENOENT') {
                console.warn('[local-agent] 读取权限配置失败，将使用文件完全访问', error);
            }
            this.data = { permissionMode: DEFAULT_POLICY.permissionMode };
        }
        return this.data;
    }
    write(data) {
        fs_1.default.mkdirSync(path_1.default.dirname(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
        fs_1.default.writeFileSync(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, {
            encoding: 'utf8',
            mode: 0o600,
        });
        try {
            fs_1.default.renameSync(temporaryPath, this.filePath);
        }
        finally {
            if (fs_1.default.existsSync(temporaryPath)) {
                fs_1.default.rmSync(temporaryPath, { force: true });
            }
        }
    }
}
exports.LocalAgentSessionPermissionStore = LocalAgentSessionPermissionStore;
//# sourceMappingURL=sessionPermissionStore.js.map