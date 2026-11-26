"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAccountCredentials = createAccountCredentials;
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const enterprise_1 = require("../../../../shared/client/enterprise");
const iamToken_1 = require("../../../../shared/client/iamToken");
const boxAgentAuthFile_1 = require("../../agent/boxAgentAuthFile");
const clientProfile_1 = require("../bootstrap/clientProfile");
// Credentials must reject C0 controls and DEL, including embedded NUL bytes.
// eslint-disable-next-line no-control-regex
const ACCOUNT_CONTROL_CHARACTERS = /[\x00-\x1f\x7f]/;
function resolveCredentialAgentHome(profile) {
    const marker = node_path_1.default.join(profile.root, '.raccoon-lab-client.json');
    if (node_fs_1.default.existsSync(marker)) {
        const customer = enterprise_1.enterprise.enterpriseId !== 'raccoon';
        if (customer && node_path_1.default.basename(profile.root) !== `raccoon-enterprise-${enterprise_1.enterprise.enterpriseId}`)
            throw new Error('账户配置目录无效');
        const verified = customer
            ? (0, clientProfile_1.openEnterpriseClientProfile)(node_path_1.default.dirname(profile.root), enterprise_1.enterprise.enterpriseId, enterprise_1.enterprise.desktop?.storage)
            : (0, clientProfile_1.openClientProfile)(profile.root);
        if (verified.agentHome !== profile.agentHome)
            throw new Error('账户配置目录无效');
        return verified.agentHome;
    }
    if (node_path_1.default.basename(profile.root) !== 'office-raccoon' ||
        node_fs_1.default.realpathSync(profile.root) !== profile.userData)
        throw new Error('账户配置目录无效');
    // A legacy .box-agent may be a directory link. Anchor credential checks to its
    // real directory so config/auth.json retain their existing file protections.
    const installedAgentHome = node_fs_1.default.realpathSync(node_path_1.default.join(node_os_1.default.homedir(), '.box-agent'));
    if (node_fs_1.default.realpathSync(profile.agentHome) !== installedAgentHome)
        throw new Error('账户配置目录无效');
    return installedAgentHome;
}
/** Existing Office auth wire format, scoped only to a verified new-client profile. */
function createAccountCredentials(profile) {
    const agentHome = resolveCredentialAgentHome(profile);
    const directory = node_path_1.default.join(agentHome, 'config');
    const file = node_path_1.default.join(directory, 'auth.json');
    function directoryExists() {
        if (node_fs_1.default.realpathSync(agentHome) !== agentHome)
            throw new Error('账户配置目录无效');
        try {
            const stat = node_fs_1.default.lstatSync(directory);
            if (!stat.isDirectory() || stat.isSymbolicLink() || node_fs_1.default.realpathSync(directory) !== directory)
                throw new Error('账户配置目录无效');
            return true;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return false;
            throw error;
        }
    }
    function value(input, limit) {
        if (input === undefined || input === '')
            return undefined;
        if (typeof input !== 'string' || input.length > limit || ACCOUNT_CONTROL_CHARACTERS.test(input))
            throw new Error('账户凭据文件无效');
        return input.trim() || undefined;
    }
    function readDocument() {
        if (!directoryExists())
            return {};
        let fd;
        try {
            fd = node_fs_1.default.openSync(file, node_fs_1.default.constants.O_RDONLY | (node_fs_1.default.constants.O_NOFOLLOW ?? 0));
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return {};
            throw new Error('账户凭据无法读取');
        }
        try {
            const stat = node_fs_1.default.fstatSync(fd);
            if (!stat.isFile() ||
                stat.nlink !== 1 ||
                stat.size > 262144 ||
                node_fs_1.default.realpathSync(file) !== file)
                throw new Error('账户凭据文件无效');
            const buffer = Buffer.alloc(262145);
            const length = node_fs_1.default.readSync(fd, buffer, 0, buffer.length, 0);
            if (length > 262144)
                throw new Error('账户凭据文件无效');
            const raw = JSON.parse(buffer.subarray(0, length).toString('utf8'));
            if (!raw || typeof raw !== 'object' || Array.isArray(raw))
                throw new Error('账户凭据文件无效');
            const data = raw;
            return {
                accessToken: value(data.access_token || data.token || data.auth_token, 65536),
                refreshToken: value(data.refresh_token, 65536),
                officeIdentity: value(data.office_identity, 1024),
                officeOrgName: value(data.office_org_name, 1024),
                officeOrgRole: value(data.office_org_role, 1024),
            };
        }
        catch {
            throw new Error('账户凭据文件无法读取或格式无效');
        }
        finally {
            node_fs_1.default.closeSync(fd);
        }
    }
    return {
        readForWeb: () => {
            const current = readDocument();
            return {
                ...current,
                refreshToken: (0, iamToken_1.isIamToken)(current.accessToken || '') ? undefined : current.refreshToken,
            };
        },
        read() {
            const current = readDocument();
            if (!current.accessToken) {
                if (current.refreshToken)
                    throw new Error('账户凭据文件无效');
                return undefined;
            }
            return {
                accessToken: current.accessToken,
                ...(current.refreshToken ? { refreshToken: current.refreshToken } : {}),
                ...(current.officeIdentity ? { officeIdentity: current.officeIdentity } : {}),
            };
        },
        write(tokens, reason) {
            const current = readDocument();
            const accessToken = value(tokens.accessToken, 65536), refreshToken = value(tokens.refreshToken, 65536);
            if (!accessToken ||
                /\s/.test(accessToken) ||
                (refreshToken && /\s/.test(refreshToken)) ||
                !['login', 'refresh'].includes(reason))
                throw new Error('账户凭据无效');
            if (!directoryExists())
                node_fs_1.default.mkdirSync(directory, { mode: 0o700 });
            directoryExists();
            // The legacy writer owns a PID-specific temp path. Never overwrite an orphan.
            try {
                node_fs_1.default.lstatSync(`${file}.${process.pid}.tmp`);
                throw new Error('账户保存临时文件已存在');
            }
            catch (error) {
                if (error.code !== 'ENOENT')
                    throw error;
            }
            (0, boxAgentAuthFile_1.writeBoxAgentDesktopAuthState)({
                ...(reason === 'refresh' ? current : {}),
                accessToken,
                refreshToken,
                ...(reason === 'login' || tokens.officeIdentity !== undefined
                    ? { officeIdentity: value(tokens.officeIdentity, 1024) }
                    : {}),
                ...(reason === 'login'
                    ? {
                        officeOrgName: value(tokens.officeOrgName, 1024),
                        officeOrgRole: value(tokens.officeOrgRole, 1024),
                    }
                    : {}),
            }, file);
        },
        clear() {
            readDocument();
            (0, boxAgentAuthFile_1.clearBoxAgentDesktopAuthState)(file);
        },
    };
}
//# sourceMappingURL=accountCredentials.js.map