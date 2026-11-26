"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBoxAgentAuthPath = getBoxAgentAuthPath;
exports.readBoxAgentDesktopAuthState = readBoxAgentDesktopAuthState;
exports.writeBoxAgentDesktopAuthState = writeBoxAgentDesktopAuthState;
exports.clearBoxAgentDesktopAuthState = clearBoxAgentDesktopAuthState;
exports.clearBoxAgentAccessToken = clearBoxAgentAccessToken;
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const boxAgentProfilePath_1 = require("./boxAgentProfilePath");
const iamToken_1 = require("../../../shared/client/iamToken");
const AUTH_FILE_KEYS = {
    accessToken: 'access_token',
    refreshToken: 'refresh_token',
    officeIdentity: 'office_identity',
    officeOrgName: 'office_org_name',
    officeOrgRole: 'office_org_role',
};
function isCurrentAuthFile(authPath, serializedPayload) {
    if (fs_1.default.readFileSync(authPath, 'utf8') !== serializedPayload) {
        return false;
    }
    return process.platform === 'win32' || (fs_1.default.statSync(authPath).mode & 0o777) === 0o600;
}
function getBoxAgentAuthPath() {
    const configDir = process.env.BOX_AGENT_CONFIG_DIR || path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os_1.default.homedir()), 'config');
    return path_1.default.join(configDir, 'auth.json');
}
function normalizeString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function readBoxAgentDesktopAuthState(authPath = getBoxAgentAuthPath()) {
    try {
        const raw = JSON.parse(fs_1.default.readFileSync(authPath, 'utf8'));
        return {
            accessToken: normalizeString(raw.access_token || raw.token || raw.auth_token),
            refreshToken: (0, iamToken_1.isIamToken)(String(raw.access_token || raw.token || raw.auth_token || ''))
                ? undefined
                : normalizeString(raw.refresh_token),
            officeIdentity: normalizeString(raw.office_identity),
            officeOrgName: normalizeString(raw.office_org_name),
            officeOrgRole: normalizeString(raw.office_org_role),
        };
    }
    catch {
        return {};
    }
}
function writeBoxAgentDesktopAuthState(state, authPath = getBoxAgentAuthPath()) {
    const payload = Object.fromEntries(Object.entries(AUTH_FILE_KEYS).flatMap(([field, fileKey]) => {
        if (field === 'refreshToken' && (0, iamToken_1.isIamToken)(state.accessToken || ''))
            return [];
        const value = normalizeString(state[field]);
        return value ? [[fileKey, value]] : [];
    }));
    if (Object.keys(payload).length === 0) {
        return clearBoxAgentDesktopAuthState(authPath);
    }
    const serializedPayload = `${JSON.stringify(payload, null, 2)}\n`;
    try {
        if (isCurrentAuthFile(authPath, serializedPayload)) {
            return { persisted: true, authPath };
        }
    }
    catch {
        // Missing or temporarily unreadable files still go through the normal write path.
    }
    fs_1.default.mkdirSync(path_1.default.dirname(authPath), { recursive: true });
    const tempPath = `${authPath}.${process.pid}.tmp`;
    fs_1.default.writeFileSync(tempPath, serializedPayload, {
        encoding: 'utf8',
        mode: 0o600,
    });
    try {
        fs_1.default.renameSync(tempPath, authPath);
    }
    catch (error) {
        try {
            fs_1.default.rmSync(tempPath, { force: true });
        }
        catch {
            // Preserve the original rename error; cleanup is best effort.
        }
        throw error;
    }
    return { persisted: true, authPath };
}
function clearBoxAgentDesktopAuthState(authPath = getBoxAgentAuthPath()) {
    try {
        fs_1.default.unlinkSync(authPath);
        return { cleared: true, persisted: true, authPath };
    }
    catch (error) {
        if (error?.code !== 'ENOENT') {
            throw error;
        }
        return { cleared: false, persisted: true, authPath };
    }
}
function clearBoxAgentAccessToken(authPath = getBoxAgentAuthPath()) {
    const currentState = readBoxAgentDesktopAuthState(authPath);
    const cleared = Boolean(currentState.accessToken);
    delete currentState.accessToken;
    writeBoxAgentDesktopAuthState(currentState, authPath);
    return { cleared, persisted: true, authPath };
}
//# sourceMappingURL=boxAgentAuthFile.js.map