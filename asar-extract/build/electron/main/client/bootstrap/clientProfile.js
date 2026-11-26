"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.openDefaultClientProfile = openDefaultClientProfile;
exports.openClientProfileForLaunch = openClientProfileForLaunch;
exports.openEnterpriseClientProfile = openEnterpriseClientProfile;
exports.openClientProfile = openClientProfile;
exports.clientProfileEnvironment = clientProfileEnvironment;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const boxAgentProfilePath_1 = require("../../agent/boxAgentProfilePath");
const localAgentWorkspace_1 = require("../../workspace/localAgentWorkspace");
const PROFILE_MARKER = '.raccoon-lab-client.json';
const PROFILE_CONTENT = '{"application":"@raccoon/office-desktop","version":1}\n';
const PROFILE_DIRECTORY = 'office-raccoon';
const WINDOWS_PROFILE_DIRECTORY = '.office-raccoon';
function rebaseCopiedAgentConfig(staging, previousRoots, destination) {
    const config = node_path_1.default.join(staging, 'agent', 'config', 'config.yaml');
    if (!node_fs_1.default.existsSync(config))
        return;
    const original = node_fs_1.default.readFileSync(config, 'utf8');
    const replacements = previousRoots.flatMap(root => [
        [
            `memory_dir: ${JSON.stringify(node_path_1.default.join(root, 'agent', 'memory'))}`,
            `memory_dir: ${JSON.stringify(node_path_1.default.join(destination, 'agent', 'memory'))}`,
        ],
        [
            `    session_workspace_root: ${JSON.stringify(node_path_1.default.join(root, 'user-data'))}`,
            `    session_workspace_root: ${JSON.stringify(node_path_1.default.join(destination, 'user-data'))}`,
        ],
    ]);
    const updated = original
        .split('\n')
        .map(line => {
        const replacement = replacements.find(([before]) => line.trimEnd() === before);
        return replacement ? line.replace(replacement[0], replacement[1]) : line;
    })
        .join('\n');
    if (updated !== original)
        node_fs_1.default.writeFileSync(config, updated, 'utf8');
}
function isLegacyOfficeUserData(directory) {
    try {
        const stat = node_fs_1.default.lstatSync(directory);
        if (!stat.isDirectory() && !stat.isSymbolicLink())
            return false;
        const target = node_fs_1.default.realpathSync(directory);
        if (!node_fs_1.default.statSync(target).isDirectory() || (stat.isDirectory() && target !== directory))
            return false;
        const entries = node_fs_1.default.readdirSync(directory, { withFileTypes: true });
        // 标记存在时必须走新版严格校验，损坏标记或失效链接也不能降级为旧版目录。
        if (entries.some(entry => entry.name === PROFILE_MARKER))
            return false;
        // 仅用于默认 office-raccoon 目录：旧版未登录、清理数据或启动中断后可能只剩空目录。
        // 沿用旧版根目录布局，不补新版标记，避免把已有数据切换到 user-data 子目录。
        if (stat.isSymbolicLink())
            return true;
        if (entries.length === 0)
            return true;
        const files = [
            'Cookies',
            'local-chat.sqlite3',
            'data_sources.db',
            'schedule_tasks.db',
            'settings.json',
            'sessions.db',
            'messages.db',
            'local_profile.db',
            'files.db',
            'memories.db',
            'Preferences',
            'Local State',
        ];
        // 业务数据库不一定已创建；缓存和日志也可以是旧版留下的唯一内容。
        // 检查真实类型，不跟随符号链接；logs 同时保证空目录初始化后能再次打开。
        const directories = ['Cache', 'Code Cache', 'GPUCache', 'logs'];
        return entries.some(entry => (entry.isFile() && files.includes(entry.name)) ||
            (entry.isDirectory() && directories.includes(entry.name)));
    }
    catch {
        return false;
    }
}
/** Keep the installed office-raccoon path for callbacks while writing through its real directory. */
function openLegacyOfficeProfile(userData, root = userData) {
    const agentHome = ensureLegacyDirectory(node_fs_1.default.realpathSync(node_os_1.default.homedir()), '.box-agent');
    const logs = node_path_1.default.join(userData, 'logs');
    node_fs_1.default.mkdirSync(logs, { recursive: true, mode: 0o700 });
    const home = process.platform === 'win32' ? node_fs_1.default.realpathSync.native(node_os_1.default.homedir()) : node_os_1.default.homedir();
    const defaultWorkspace = (0, localAgentWorkspace_1.resolveDefaultLocalAgentWorkspaceDirectory)(node_fs_1.default.realpathSync(home));
    return {
        root,
        userData,
        agentHome,
        workspace: defaultWorkspace
            ? ensureLegacyDirectory(node_path_1.default.dirname(defaultWorkspace), node_path_1.default.basename(defaultWorkspace))
            : ensureLegacyDirectory(userData, 'workspace'),
        logs,
    };
}
function ensureLegacyDirectory(parent, name) {
    const candidate = node_path_1.default.join(parent, name);
    try {
        node_fs_1.default.mkdirSync(candidate, { mode: 0o700 });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
    }
    // client-v2 uses existing directories through their original paths, including
    // directory links. Validate the target without replacing the link or moving data.
    // statSync also preserves the failing path and OS error for inaccessible/broken links.
    const stat = node_fs_1.default.statSync(candidate);
    if (!stat.isDirectory())
        throw new Error(`客户端配置子目录无效 (ENOTDIR): ${candidate}`);
    return candidate;
}
/** 企业覆盖目录继续保留隔离检查，不套用默认产品对旧目录链接的兼容。 */
function ensurePrivateDirectory(parent, name) {
    const directory = ensureLegacyDirectory(parent, name);
    if (node_fs_1.default.lstatSync(directory).isSymbolicLink() || node_fs_1.default.realpathSync(directory) !== directory)
        throw new Error('客户端配置子目录无效');
    return directory;
}
/** Stable office-raccoon location. An unmarked foreign directory is left untouched. */
function openDefaultClientProfile(appData) {
    if (!node_path_1.default.isAbsolute(appData))
        throw new Error('客户端数据根目录必须是绝对路径');
    node_fs_1.default.mkdirSync(appData, { recursive: true, mode: 0o700 });
    const base = node_fs_1.default.realpathSync(appData);
    if (!node_fs_1.default.statSync(base).isDirectory())
        throw new Error('客户端数据根目录无效');
    if (process.platform === 'win32') {
        // AppData is a merged, per-package view when a Windows-packaged parent launches
        // this client. Keep SQLite, its WAL, and the frozen Agent in one unvirtualized tree.
        const home = node_fs_1.default.realpathSync.native(node_os_1.default.homedir());
        const root = node_path_1.default.join(home, WINDOWS_PROFILE_DIRECTORY);
        const previous = node_path_1.default.join(base, PROFILE_DIRECTORY);
        if (isLegacyOfficeUserData(previous))
            return openLegacyOfficeProfile(node_fs_1.default.realpathSync(previous), previous);
        if (node_fs_1.default.existsSync(root))
            return openClientProfile(root, home);
        if (node_fs_1.default.existsSync(previous)) {
            const source = openClientProfile(previous, home).root;
            const staging = node_path_1.default.join(home, `.office-raccoon-migrating-${(0, node_crypto_1.randomUUID)()}`);
            node_fs_1.default.cpSync(source, staging, { recursive: true, errorOnExist: true, force: false });
            rebaseCopiedAgentConfig(staging, [previous, source], root);
            openClientProfile(staging, home);
            node_fs_1.default.renameSync(staging, root);
            return openClientProfile(root, home);
        }
        node_fs_1.default.mkdirSync(root, { mode: 0o700 });
        node_fs_1.default.writeFileSync(node_path_1.default.join(root, PROFILE_MARKER), PROFILE_CONTENT, { flag: 'wx', mode: 0o600 });
        return openClientProfile(root, home);
    }
    const root = node_path_1.default.join(base, PROFILE_DIRECTORY);
    if (isLegacyOfficeUserData(root))
        return openLegacyOfficeProfile(node_fs_1.default.realpathSync(root), root);
    try {
        node_fs_1.default.mkdirSync(root, { mode: 0o700 });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
        return openClientProfile(root, node_os_1.default.homedir());
    }
    node_fs_1.default.writeFileSync(node_path_1.default.join(root, PROFILE_MARKER), PROFILE_CONTENT, { flag: 'wx', mode: 0o600 });
    return openClientProfile(root, node_os_1.default.homedir());
}
/** The login/connector callback relaunches the exact default profile by path. */
function openClientProfileForLaunch(existing, appData) {
    if (!node_path_1.default.isAbsolute(existing) || !node_path_1.default.isAbsolute(appData))
        throw new Error('客户端配置目录必须是绝对路径');
    const installed = node_path_1.default.join(node_fs_1.default.realpathSync(appData), PROFILE_DIRECTORY);
    const samePath = process.platform === 'win32'
        ? node_path_1.default.resolve(existing).toLowerCase() === installed.toLowerCase()
        : node_path_1.default.resolve(existing) === installed;
    if (samePath && isLegacyOfficeUserData(installed))
        return openLegacyOfficeProfile(node_fs_1.default.realpathSync(installed), installed);
    return openClientProfile(existing);
}
/** 默认按企业隔离；显式目录只选择已有位置，不迁移或复制旧数据。 */
function openEnterpriseClientProfile(appData, enterpriseId, storage = {}) {
    if (!node_path_1.default.isAbsolute(appData) ||
        !/^[a-z][a-z0-9-]{0,47}$/.test(enterpriseId) ||
        enterpriseId === 'raccoon')
        throw new Error('企业配置标识无效');
    for (const name of Object.values(storage)) {
        if (typeof name !== 'string' ||
            !name ||
            name.length > 80 ||
            name !== name.trim() ||
            name === '.' ||
            name === '..' ||
            name.endsWith('.') ||
            // eslint-disable-next-line no-control-regex
            /[<>:"/\\|?*\x00-\x1f\x7f]/.test(name) ||
            /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ||
            ['office-raccoon', '.office-raccoon', '.box-agent'].includes(name.toLowerCase()) ||
            name.toLowerCase().startsWith('raccoon-enterprise-'))
            throw new Error('企业数据目录必须使用独立目录名');
    }
    node_fs_1.default.mkdirSync(appData, { recursive: true, mode: 0o700 });
    const root = node_path_1.default.join(node_fs_1.default.realpathSync(appData), `raccoon-enterprise-${enterpriseId}`);
    try {
        node_fs_1.default.mkdirSync(root, { mode: 0o700 });
        node_fs_1.default.writeFileSync(node_path_1.default.join(root, PROFILE_MARKER), PROFILE_CONTENT, { flag: 'wx', mode: 0o600 });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
    }
    const profile = openClientProfile(root);
    return {
        ...profile,
        userData: storage.userDataDirName
            ? ensurePrivateDirectory(node_path_1.default.dirname(root), storage.userDataDirName)
            : profile.userData,
        agentHome: storage.agentHomeDirName
            ? ensurePrivateDirectory(node_fs_1.default.realpathSync(node_os_1.default.homedir()), storage.agentHomeDirName)
            : profile.agentHome,
    };
}
/** Temporary by default; explicit reuse accepts only a profile minted by this client. */
function openClientProfile(existing, workspaceHome) {
    let root;
    if (existing !== undefined) {
        if (!node_path_1.default.isAbsolute(existing))
            throw new Error('客户端配置目录必须是绝对路径');
        const stat = node_fs_1.default.lstatSync(existing);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            throw new Error('客户端配置目录无效');
        const marker = node_path_1.default.join(existing, PROFILE_MARKER);
        if (node_fs_1.default.lstatSync(marker).isSymbolicLink())
            throw new Error('该目录不是当前客户端的独立配置目录');
        // Packaged Windows parents can redirect files beneath AppData while leaving the
        // directory itself unredirected. Anchor every child to the marker's real parent.
        root = node_fs_1.default.realpathSync(existing);
        if (process.platform === 'win32') {
            const markerRoot = node_path_1.default.dirname(node_fs_1.default.realpathSync.native(marker));
            if (markerRoot.toLowerCase() !== node_fs_1.default.realpathSync.native(existing).toLowerCase())
                root = markerRoot;
        }
    }
    else {
        root = node_fs_1.default.realpathSync(node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'raccoon-lab-client-')));
        node_fs_1.default.writeFileSync(node_path_1.default.join(root, PROFILE_MARKER), PROFILE_CONTENT, { flag: 'wx', mode: 0o600 });
    }
    (0, boxAgentProfilePath_1.resolveBoxAgentHome)(node_os_1.default.homedir(), { BOX_AGENT_HOME: root });
    const marker = node_path_1.default.join(root, PROFILE_MARKER);
    const markerStat = node_fs_1.default.lstatSync(marker);
    const rootStat = node_fs_1.default.lstatSync(root);
    if (!markerStat.isFile() ||
        markerStat.isSymbolicLink() ||
        markerStat.nlink !== 1 ||
        (process.platform !== 'win32' &&
            ((rootStat.mode & 0o077) !== 0 || (markerStat.mode & 0o077) !== 0)) ||
        node_fs_1.default.readFileSync(marker, 'utf8') !== PROFILE_CONTENT)
        throw new Error('该目录不是当前客户端的独立配置目录');
    function directory(name, parent = root) {
        const candidate = node_path_1.default.join(parent, name);
        try {
            node_fs_1.default.mkdirSync(candidate, { mode: 0o700 });
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
        }
        const stat = node_fs_1.default.lstatSync(candidate);
        if (!stat.isDirectory() || stat.isSymbolicLink() || node_fs_1.default.realpathSync(candidate) !== candidate)
            throw new Error('客户端配置子目录无效');
        return candidate;
    }
    const defaultWorkspace = workspaceHome
        ? (0, localAgentWorkspace_1.resolveDefaultLocalAgentWorkspaceDirectory)(node_fs_1.default.realpathSync(workspaceHome))
        : undefined;
    return {
        root,
        userData: directory('user-data'),
        agentHome: directory('agent'),
        workspace: defaultWorkspace
            ? directory(node_path_1.default.basename(defaultWorkspace), node_path_1.default.dirname(defaultWorkspace))
            : directory('workspace'),
        logs: directory('logs'),
    };
}
function clientProfileEnvironment(profile) {
    return {
        BOX_AGENT_HOME: profile.agentHome,
        BOX_AGENT_CONFIG_DIR: node_path_1.default.join(profile.agentHome, 'config'),
        BOX_AGENT_LOG_FILE: node_path_1.default.join(profile.agentHome, 'logs', 'box-agent.log'),
        ELECTRON_USER_DATA_PATH: profile.userData,
    };
}
//# sourceMappingURL=clientProfile.js.map