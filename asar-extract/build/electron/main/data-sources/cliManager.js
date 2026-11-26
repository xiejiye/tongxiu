"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.CLI_IDS = void 0;
exports.reopenCliAuthorization = reopenCliAuthorization;
exports.cliAuthErrorCode = cliAuthErrorCode;
exports.checkCli = checkCli;
exports.checkAllClis = checkAllClis;
exports.installCli = installCli;
exports.authCli = authCli;
exports.createLarkChannelApp = createLarkChannelApp;
exports.cancelLarkChannelAppCreation = cancelLarkChannelAppCreation;
exports.generateWecomQr = generateWecomQr;
exports.disconnectCli = disconnectCli;
exports.exportLarkDoc = exportLarkDoc;
exports.writebackLarkDoc = writebackLarkDoc;
exports.listLarkFolders = listLarkFolders;
exports.searchLarkDocs = searchLarkDocs;
exports.listLarkWikiSpaces = listLarkWikiSpaces;
exports.listLarkWikiNodes = listLarkWikiNodes;
exports.getLarkWikiNodeInfo = getLarkWikiNodeInfo;
exports.extendLarkAuth = extendLarkAuth;
exports.pollWecomQr = pollWecomQr;
exports.pollWecomQrCredentials = pollWecomQrCredentials;
exports.createWecomDoc = createWecomDoc;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const lark = __importStar(require("@larksuiteoapi/node-sdk"));
const electron_1 = require("electron");
const cliBundleInstaller_1 = require("./cliBundleInstaller");
const cliRuntime_1 = require("./cliRuntime");
const tmeetPaths_1 = require("./tmeetPaths");
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
const larkChannelProvisioning_1 = require("../connectors/larkChannelProvisioning");
const kdocsAuthUrl_1 = require("../connectors/oauth/kdocsAuthUrl");
const larkAuthUrl_1 = require("../connectors/oauth/larkAuthUrl");
const tmeetAuthUrl_1 = require("../connectors/oauth/tmeetAuthUrl");
const LARK_CONFIG_DIR = path.join(os.homedir(), '.lark-cli');
const LARK_PENDING_APPROVAL_FILE = path.join(LARK_CONFIG_DIR, 'raccoon-pending-approval.json');
const WECOM_CONFIG_DIR = path.join(os.homedir(), '.config', 'wecom');
const WECOM_CREDENTIALS_FILE = path.join(WECOM_CONFIG_DIR, 'credentials.enc');
const WECOM_LEGACY_BOT_FILE = path.join(WECOM_CONFIG_DIR, 'bot.enc');
const WECOM_LEGACY_TOKEN_FILE = path.join(WECOM_CONFIG_DIR, 'token.enc');
const WECOM_LEGACY_MCP_CONFIG_FILE = path.join(WECOM_CONFIG_DIR, 'mcp_config.enc');
const LARK_PENDING_APPROVAL_MESSAGE = '飞书应用已创建，正在等待管理员审批。审批通过后点击“继续授权”完成连接。';
const LARK_SCOPE_PENDING_APPROVAL_MESSAGE = '飞书新增权限正在等待管理员审批。已有授权仍可继续使用，审批通过后再继续授权即可。';
const LARK_BIND_SOURCE = 'lark-channel';
const LARK_INITIAL_AUTH_SCOPE = 'space:document:retrieve wiki:space:retrieve wiki:node:retrieve wiki:node:read wiki:node:create docx:document:create docx:document:write_only docx:document:readonly docs:document.content:read docs:document:export docs:document.media:upload sheets:spreadsheet:read drive:drive.metadata:readonly search:docs:read task:tasklist:write task:task:write mail:user_mailbox.message:send mail:user_mailbox.message:modify mail:user_mailbox:readonly slides:presentation:create slides:presentation:write_only';
const LARK_USER_IDENTITY_ARGS = ['--as', 'user'];
const authorizationUrls = new WeakMap();
async function reopenCliAuthorization(signal) {
    const url = authorizationUrls.get(signal);
    if (url && !signal.aborted)
        await electron_1.shell.openExternal(url);
}
let activeLarkChannelRegistration = null;
class CliProcessError extends Error {
    code;
    stdout;
    stderr;
    constructor(label, code, stdout, stderr) {
        const output = compactCliOutput(stderr || stdout);
        super(output ? `${label}退出码 ${code}: ${output}` : `${label}退出码 ${code}`);
        this.name = 'CliProcessError';
        this.code = code;
        this.stdout = stdout;
        this.stderr = stderr;
    }
}
function cliAuthErrorCode(error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    if (message === 'THIRD_PARTY_AUTH_TIMEOUT' || message === 'THIRD_PARTY_AUTH_OPEN_FAILED')
        return message;
    return /^(?:认证超时|CLI 执行超时)[（(]/.test(message) ? 'THIRD_PARTY_AUTH_TIMEOUT' : null;
}
function isLarkPartialAuth(error) {
    return (error instanceof CliProcessError &&
        /以下请求 scopes 未被授予\s*[:：]/i.test(`${error.stdout}\n${error.stderr}`));
}
function compactCliOutput(output, maxLength = 1200) {
    const parsed = parseCliErrorOutput(output);
    if (parsed)
        return parsed;
    const clean = output.trim();
    const sanitized = clean
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && !/^https?:\/\/\S+/.test(line))
        .filter(line => !/在浏览器中打开以下链接进行认证|等待用户授权/i.test(line))
        .join('\n');
    if (sanitized && sanitized.length <= maxLength)
        return sanitized;
    if (sanitized)
        return `${sanitized.slice(0, maxLength)}...`;
    if (clean.length <= maxLength)
        return clean;
    return `${clean.slice(0, maxLength)}...`;
}
function parseCliErrorOutput(output) {
    const clean = output.trim();
    const starts = [];
    for (let i = clean.indexOf('{'); i >= 0; i = clean.indexOf('{', i + 1))
        starts.push(i);
    for (let i = starts.length - 1; i >= 0; i -= 1) {
        try {
            const json = JSON.parse(clean.slice(starts[i]));
            const message = typeof json?.error?.message === 'string'
                ? json.error.message
                : typeof json?.message === 'string'
                    ? json.message
                    : null;
            if (!message)
                continue;
            if (isLarkPendingApprovalOutput(message)) {
                return LARK_PENDING_APPROVAL_MESSAGE;
            }
            if (isLarkChannelConfigMissingOutput(message)) {
                return getLarkChannelConfigRecoveryMessage();
            }
            if (json?.error?.type === 'auth')
                return `飞书授权失败：${message}`;
            if (json?.error?.type === 'config') {
                if (isLarkKeychainNotInitializedOutput(message))
                    return getLarkKeychainRecoveryMessage();
                if (isLarkHermesBindingOutput(message))
                    return getLarkHermesBindingRecoveryMessage();
                return `飞书配置未完成：${message}`;
            }
            return message;
        }
        catch {
            // Try the previous "{" candidate.
        }
    }
    return null;
}
function isLarkKeychainNotInitializedOutput(output) {
    return /keychain\s+Get\s+failed:\s*keychain\s+not\s+initialized/i.test(output);
}
function getLarkKeychainRecoveryMessage() {
    return '飞书 CLI 本地凭证读取失败，可能是 CLI 升级后旧配置未完成迁移或本机 Keychain 凭证缺失。请点击“一键授权”，系统会重新打开飞书配置和授权页面完成修复。';
}
function isLarkHermesBindingOutput(output) {
    return /hermes context detected but lark-cli is not bound to it/i.test(output);
}
function getLarkHermesBindingRecoveryMessage() {
    return '检测到飞书 CLI 当前绑定状态异常，系统会重新打开飞书配置和授权页面尝试修复。若仍失败，请先点击“重置本地配置”再重新授权。';
}
function isLarkChannelConfigMissingOutput(output) {
    const normalized = output.replace(/\\/g, '/');
    return (/\.lark-channel\/+config\.json/i.test(normalized) &&
        /no such file or directory|cannot find the (?:file|path)|system cannot find|does not exist/i.test(normalized));
}
function getLarkChannelConfigRecoveryMessage() {
    return '未检测到飞书 Agent 通道配置，系统会继续使用普通飞书应用配置和授权流程。若仍失败，请先点击“重置本地配置”再重新授权。';
}
function isLarkBindSourceUnsupportedOutput(output) {
    return /unknown flag[:\s-]+--source|unknown source|invalid value .*source|invalid argument .*source/i.test(output);
}
function isLarkNotConfiguredOutput(output) {
    return (/not configured|lark-cli config init --new|config init --new/i.test(output) ||
        isLarkKeychainNotInitializedOutput(output) ||
        isLarkHermesBindingOutput(output) ||
        isLarkChannelConfigMissingOutput(output));
}
function isLarkNotConfiguredError(err) {
    return isLarkNotConfiguredOutput(`${err?.message ?? ''}\n${err?.stdout ?? ''}\n${err?.stderr ?? ''}`);
}
function isLarkPendingApprovalOutput(output) {
    return /app is pending approval|pending[ _-]approval|under[ _-]review|already under review|应用正在审批|审批中|待审批|审核中/i.test(output);
}
function isLarkPendingApprovalError(err) {
    return isLarkPendingApprovalOutput(`${err?.message ?? ''}\n${err?.stdout ?? ''}\n${err?.stderr ?? ''}`);
}
function readLarkPendingApprovalMarker() {
    try {
        if (!fs.existsSync(LARK_PENDING_APPROVAL_FILE))
            return null;
        const marker = JSON.parse(fs.readFileSync(LARK_PENDING_APPROVAL_FILE, 'utf8'));
        return marker && typeof marker === 'object' ? marker : {};
    }
    catch {
        return {};
    }
}
function markLarkPendingApproval(kind = 'initial_auth', scope) {
    fs.mkdirSync(LARK_CONFIG_DIR, { recursive: true });
    let createdAt = new Date().toISOString();
    try {
        const existing = JSON.parse(fs.readFileSync(LARK_PENDING_APPROVAL_FILE, 'utf8'));
        if (typeof existing?.createdAt === 'string')
            createdAt = existing.createdAt;
    }
    catch { }
    const marker = {
        createdAt,
        updatedAt: new Date().toISOString(),
        kind,
    };
    if (scope?.trim())
        marker.scope = scope.trim();
    fs.writeFileSync(LARK_PENDING_APPROVAL_FILE, JSON.stringify(marker, null, 2));
}
function clearLarkPendingApproval() {
    fs.rmSync(LARK_PENDING_APPROVAL_FILE, { force: true });
}
function resetLarkLocalConfigForDisconnect(configDir = LARK_CONFIG_DIR) {
    fs.rmSync(configDir, { recursive: true, force: true });
}
function withLarkUserIdentity(args) {
    if (args.includes('--as'))
        return args;
    return [...args, ...LARK_USER_IDENTITY_ARGS];
}
async function ensureLarkUserDefaultIdentity(runtime) {
    let stdout = '';
    let stderr = '';
    let code = 0;
    ({ stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, ['config', 'bind', '--source', LARK_BIND_SOURCE, '--identity', 'user-default'], { timeoutMs: 10_000 }));
    if (code !== 0) {
        const sourcedOutput = `${stderr}\n${stdout}`.trim();
        if (isLarkBindSourceUnsupportedOutput(sourcedOutput)) {
            ({ stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, ['config', 'bind', '--identity', 'user-default'], { timeoutMs: 10_000 }));
        }
    }
    if (code === 0)
        return;
    const output = `${stderr}\n${stdout}`.trim();
    if (isLarkNotConfiguredOutput(output))
        return;
    throw new Error(`飞书用户身份恢复失败（退出码 ${code}）: ${compactCliOutput(output)}`);
}
function isLikelyLarkAppId(appId) {
    return typeof appId === 'string' && /^cli_[A-Za-z0-9]+$/.test(appId.trim());
}
function isLarkAppNotExistOutput(output) {
    return /specified app does not exist|app does not exist|应用不存在/i.test(output);
}
function isLarkAppNotExistError(err) {
    return isLarkAppNotExistOutput(`${err?.message ?? ''}\n${err?.stdout ?? ''}\n${err?.stderr ?? ''}`);
}
function createCliExec(runtime, timeoutMs = 10_000, env) {
    return async (args) => {
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, args, { timeoutMs, env });
        if (code !== 0 && !stdout && !stderr) {
            throw new Error(`CLI exited with code ${code}`);
        }
        return { stdout, stderr };
    };
}
// ── 飞书 / Lark CLI ──────────────────────────────────────────────────────
const larkIntegration = {
    id: 'lark',
    binaryName: 'lark-cli',
    npmPackage: '@larksuite/cli',
    authMode: 'browser',
    authArgs: ['auth', 'login', '--scope', LARK_INITIAL_AUTH_SCOPE],
    versionClean: raw => raw.replace(/^lark-cli\s+version\s+/i, '').trim(),
    checkAuth: async (exec) => {
        const { stdout, stderr } = await exec(['auth', 'status']);
        const output = (stdout + stderr).trim();
        if (!output)
            return { authenticated: false, authInfo: null };
        if (isLarkPendingApprovalOutput(output)) {
            return { authenticated: false, authInfo: null, pendingApproval: true };
        }
        try {
            const json = JSON.parse(output);
            // identity === 'user' 表示真正的用户登录；'bot' 仅有应用凭证
            if (json?.identity !== 'user') {
                return { authenticated: false, authInfo: null };
            }
            const authInfo = (typeof json?.name === 'string' ? json.name : null) ??
                (typeof json?.user_name === 'string' ? json.user_name : null) ??
                (typeof json?.username === 'string' ? json.username : null) ??
                (typeof json?.email === 'string' ? json.email : null) ??
                (typeof json?.user?.name === 'string' ? json.user.name : null) ??
                (typeof json?.user?.email === 'string' ? json.user.email : null) ??
                null;
            return { authenticated: true, authInfo };
        }
        catch {
            // 非 JSON 输出的兜底处理
            const notLoggedIn = /not.?logged.?in|not configured|no\s+user\s+logged|no.?creden|未登录|login required/i.test(output);
            if (notLoggedIn)
                return { authenticated: false, authInfo: null };
            const m = output.match(/logged in as[:\s]+(.+)/i) ?? output.match(/^([^\n{[]+)/);
            return { authenticated: true, authInfo: m?.[1]?.trim() ?? null };
        }
    },
};
// ── 企业微信 / WeCom CLI ──────────────────────────────────────────────────
function parseWecomAuthStatusOutput(output) {
    const normalized = output.trim();
    if (!normalized)
        return { authenticated: false, authInfo: null };
    if (/^(?:status:\s*)?unauthorized\s*$/im.test(normalized)) {
        return { authenticated: false, authInfo: null };
    }
    if (!/^(?:status:\s*)?authorized\s*$/im.test(normalized)) {
        return { authenticated: false, authInfo: null };
    }
    const botId = normalized.match(/^\s*Bot ID:\s*(.+?)\s*$/im)?.[1]?.trim() || null;
    return { authenticated: true, authInfo: botId };
}
function buildWecomCredentialAuthArgs(botId, secret) {
    return ['auth', 'init', '--bot-id', botId.trim(), '--secret', secret.trim()];
}
function buildWecomCreateDocArgs(title, contentPath) {
    return [
        'doc',
        'create',
        '--doc-name',
        title.trim(),
        '--doc-type',
        'doc',
        '--content-type',
        'markdown',
        '--file-path',
        contentPath,
    ];
}
function parseWecomCreateDocOutput(output) {
    const clean = output.trim();
    const objectStarts = [];
    for (let i = clean.indexOf('{'); i >= 0; i = clean.indexOf('{', i + 1))
        objectStarts.push(i);
    for (let i = objectStarts.length - 1; i >= 0; i -= 1) {
        try {
            const json = JSON.parse(clean.slice(objectStarts[i]));
            const data = json?.data ?? json?.result ?? json;
            const docId = String(data?.docid ?? data?.doc_id ?? data?.id ?? '').trim();
            if (!docId)
                continue;
            return {
                docId,
                url: String(data?.url ?? '').trim(),
                title: String(data?.doc_name ?? data?.title ?? '').trim() || undefined,
            };
        }
        catch {
            // CLI may print diagnostics before the final JSON object; keep looking.
        }
    }
    throw new Error('企业微信 CLI 创建文档返回缺少 docid');
}
const wecomIntegration = {
    id: 'wecom',
    binaryName: 'wecom-cli',
    npmPackage: '@wecom/cli',
    authMode: 'qrcode',
    authArgs: ['auth', 'init'],
    autoOpenUrl: false,
    versionClean: raw => raw.replace(/^wecom-cli[/\s]+v?/i, '').trim(),
    checkAuth: async (exec) => {
        const { stdout, stderr } = await exec(['auth', 'show']);
        return parseWecomAuthStatusOutput(stdout + stderr);
    },
};
// ── 钉钉 / DingTalk Workspace CLI ─────────────────────────────────────────
const dingtalkIntegration = {
    id: 'dingtalk',
    binaryName: 'dws',
    npmPackage: 'dingtalk-workspace-cli',
    authMode: 'browser',
    authArgs: ['auth', 'login'],
    // dws 自己会打开浏览器，不要再开一次
    autoOpenUrl: false,
    versionClean: raw => raw
        .replace(/^dws\s+version\s+v?/i, '')
        .replace(/\s*\(.*$/, '')
        .trim(),
    checkAuth: async (exec) => {
        // dws auth status 输出 JSON：{ success, authenticated, message, user? }
        const { stdout, stderr } = await exec(['auth', 'status']);
        const output = (stdout + stderr).trim();
        if (!output)
            return { authenticated: false, authInfo: null };
        try {
            const json = JSON.parse(output);
            const authenticated = json?.authenticated === true || json?.authenticated === 'true';
            if (!authenticated)
                return { authenticated: false, authInfo: null };
            const authInfo = (typeof json?.user?.name === 'string' ? json.user.name : null) ??
                (typeof json?.user?.nick === 'string' ? json.user.nick : null) ??
                (typeof json?.user?.email === 'string' ? json.user.email : null) ??
                (typeof json?.name === 'string' ? json.name : null) ??
                (typeof json?.nick === 'string' ? json.nick : null) ??
                (typeof json?.email === 'string' ? json.email : null) ??
                null;
            return { authenticated: true, authInfo };
        }
        catch {
            // 非 JSON 输出（老版本），按关键字判断
            const notLoggedIn = /not.?logged|not\s+authenticated|unauthenticated|login required|unauthorized|no token|未登录|未认证|未授权|please login/i.test(output);
            if (notLoggedIn)
                return { authenticated: false, authInfo: null };
            const loggedIn = /logged\s+in|authenticated\s*[:=]\s*true|authorized\s*[:=]\s*true|已登录|登录成功|认证成功/i.test(output);
            return { authenticated: loggedIn, authInfo: loggedIn ? output : null };
        }
    },
};
const tmeetIntegration = {
    id: 'tmeet',
    binaryName: 'tmeet',
    npmPackage: '@tencentcloud/tmeet',
    authMode: 'browser',
    authArgs: ['auth', 'login', '--no-browser'],
    authTimeoutMs: 310_000,
    findAuthUrl: tmeetAuthUrl_1.findTrustedTmeetAuthUrl,
    runtimeEnv: tmeetPaths_1.getTmeetCliEnv,
    minimumVersion: '1.0.18',
    versionClean: raw => raw.replace(/^tmeet\s+version\s+v?/i, '').trim(),
    checkAuth: async (exec) => {
        const { stdout, stderr } = await exec(['auth', 'status']);
        const output = `${stdout}\n${stderr}`;
        const authenticated = /\bLogged in\b/i.test(output) && !/\bNot logged in\b/i.test(output);
        if (!authenticated && !/\bNot logged in\b/i.test(output)) {
            throw new Error('腾讯会议登录状态暂时无法确认，请稍后重试');
        }
        return { authenticated, authInfo: null };
    },
};
const kdocsIntegration = {
    id: 'kdocs',
    binaryName: 'kdocs-cli',
    npmPackage: 'kdocs-cli',
    authMode: 'browser',
    authArgs: ['auth', 'login'],
    authTimeoutMs: 310_000,
    findAuthUrl: kdocsAuthUrl_1.findTrustedKdocsAuthUrl,
    minimumVersion: '2.7.1',
    checkAuth: async (exec) => {
        const { stdout } = await exec(['auth', 'status']);
        // The vendor JSON can contain a live token: inspect only the Boolean and never surface it.
        let status;
        try {
            status = JSON.parse(stdout);
        }
        catch {
            throw new Error('金山文档登录状态暂时无法确认');
        }
        if (typeof status?.authenticated !== 'boolean')
            throw new Error('金山文档登录状态暂时无法确认');
        return { authenticated: status.authenticated, authInfo: null };
    },
};
// ── 集成注册表 ────────────────────────────────────────────────────────────
const CLI_REGISTRY = [
    larkIntegration,
    wecomIntegration,
    dingtalkIntegration,
    tmeetIntegration,
    kdocsIntegration,
];
function getLarkPendingApprovalStatus(base, version, binPath, marker, pendingFromAuth) {
    if (!marker || !pendingFromAuth)
        return null;
    const kind = marker.kind ?? 'initial_auth';
    if (kind === 'scope_extension') {
        return {
            ...base,
            state: 'ready',
            version,
            path: binPath,
            authInfo: null,
            error: LARK_SCOPE_PENDING_APPROVAL_MESSAGE,
            pendingKind: 'scope_extension',
            pendingScope: marker.scope ?? null,
        };
    }
    return {
        ...base,
        state: 'pending_approval',
        version,
        path: binPath,
        authInfo: null,
        error: LARK_PENDING_APPROVAL_MESSAGE,
        pendingKind: 'initial_auth',
        pendingScope: marker.scope ?? null,
    };
}
async function checkOne(def) {
    const base = { id: def.id };
    // Step 1: 解析运行时（system-first，bundle-fallback）
    const runtime = await (0, cliRuntime_1.resolveCliRuntime)(def.binaryName, def.npmPackage);
    if (!runtime) {
        return {
            ...base,
            state: 'not_installed',
            version: null,
            path: null,
            authInfo: null,
            error: null,
        };
    }
    // Step 2: 取版本号
    let version = null;
    try {
        const versionArgs = def.versionArgs ?? ['--version'];
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, versionArgs, { timeoutMs: 8000 });
        if ((def.id === 'tmeet' || def.id === 'kdocs') && code !== 0)
            throw new Error(`${def.binaryName} 版本检查失败`);
        // 部分 CLI 将版本信息输出到 stderr（如 Go 编译的工具），合并后取
        const raw = (stdout + stderr).trim();
        version = def.versionClean ? def.versionClean(raw) : raw;
        if (def.minimumVersion) {
            const actual = version
                .match(/^(\d+)\.(\d+)\.(\d+)$/)
                ?.slice(1)
                .map(Number);
            const minimum = def.minimumVersion.split('.').map(Number);
            if (!actual ||
                actual.some((part, index) => part < minimum[index] &&
                    actual.slice(0, index).every((prior, i) => prior === minimum[i]))) {
                throw new Error(`${def.binaryName} 版本过低`);
            }
        }
    }
    catch {
        // 装了但 --version 失败 —— 视为未安装（二进制坏了）
        return {
            ...base,
            state: 'not_installed',
            version: null,
            path: runtime.binPath,
            authInfo: null,
            error: null,
        };
    }
    // Step 3: 检测登录/配置状态
    const exec = createCliExec(runtime, 10_000, def.runtimeEnv?.());
    try {
        const { authenticated, authInfo, pendingApproval } = await def.checkAuth(exec);
        if (!authenticated) {
            if (def.id === 'lark') {
                const pendingStatus = getLarkPendingApprovalStatus(base, version, runtime.binPath, readLarkPendingApprovalMarker(), pendingApproval === true);
                if (pendingStatus)
                    return pendingStatus;
            }
            return {
                ...base,
                state: 'not_authenticated',
                version,
                path: runtime.binPath,
                authInfo: null,
                error: null,
            };
        }
        if (def.id === 'lark')
            clearLarkPendingApproval();
        return { ...base, state: 'ready', version, path: runtime.binPath, authInfo, error: null };
    }
    catch (err) {
        if (def.id === 'lark') {
            const pendingStatus = getLarkPendingApprovalStatus(base, version, runtime.binPath, readLarkPendingApprovalMarker(), isLarkPendingApprovalError(err));
            if (pendingStatus)
                return pendingStatus;
        }
        return {
            ...base,
            state: 'not_authenticated',
            version,
            path: runtime.binPath,
            authInfo: null,
            error: err?.message ?? null,
        };
    }
}
/** 检测单个集成 */
async function checkCli(id) {
    const def = CLI_REGISTRY.find(d => d.id === id);
    if (!def)
        throw new Error(`Unknown CLI integration: ${id}`);
    return checkOne(def);
}
/** 检测指定集成，默认全部（并行，任一失败不影响其他） */
async function checkAllClis(ids) {
    const definitions = ids ? CLI_REGISTRY.filter(def => ids.includes(def.id)) : CLI_REGISTRY;
    const settled = await Promise.allSettled(definitions.map(checkOne));
    return settled.map((result, i) => {
        if (result.status === 'fulfilled')
            return result.value;
        // checkOne 内部已有完整 try-catch，理论上不会 reject；保底处理
        return {
            id: definitions[i].id,
            state: 'not_installed',
            version: null,
            path: null,
            authInfo: null,
            error: result.reason?.message ?? 'unknown error',
        };
    });
}
/** 注册的集成 ID 列表，供前端静态配置使用 */
exports.CLI_IDS = CLI_REGISTRY.map(d => d.id);
// ── 安装与认证 ────────────────────────────────────────────────────────────
/**
 * 一键安装指定 CLI。
 * - CLI 未就绪时只安装当前集成的固定版本资源，检测状态不会隐式触发下载。
 * - 已下载组件及旧版内置组件继续复用。
 * - 否则走旧的 `npm install -g ...` 命令，依赖用户自备 Node。
 */
async function installCli(id) {
    const def = CLI_REGISTRY.find(d => d.id === id);
    if (!def)
        throw new Error(`Unknown CLI integration: ${id}`);
    try {
        if (def.npmPackage) {
            await (0, cliBundleInstaller_1.ensureCliBundle)(def.id);
            const status = await checkOne(def);
            return { success: status.state !== 'not_installed', status };
        }
        if (!def.installCmd) {
            throw new Error(`${def.id} 未配置安装方式`);
        }
        // 安装命令可能耗时较长（npm install -g / go install），给 120s 超时
        await (0, cliRuntime_1.execViaShell)(def.installCmd, 120_000);
        const status = await checkOne(def);
        return { success: true, status };
    }
    catch (err) {
        // 安装失败也返回当前状态，方便 UI 展示
        const status = await checkOne(def).catch(() => ({
            id: def.id,
            state: 'not_installed',
            version: null,
            path: null,
            authInfo: null,
            error: null,
        }));
        return {
            success: false,
            status,
            error: err?.message ?? '安装失败',
        };
    }
}
/**
 * 一键认证指定 CLI。
 *
 * browser 模式（lark）：
 *   spawn 认证进程 → 捕获 stdout/stderr 中的 URL → shell.openExternal 打开浏览器
 *   → 等待进程退出 → checkOne 返回最新状态。首次使用 lark-cli 时若尚未初始化
 *   app config，则先跑 config init --new，再继续登录。
 *
 * qrcode 模式（wecom）：
 *   由前端调 generateWecomQr → 渲染二维码 → 轮询 pollWecomQr
 *   → 主进程直接把扫码凭证写入 CLI 配置，渲染进程不会接触 secret
 */
async function authCli(id, credentials, telemetry, options) {
    const def = CLI_REGISTRY.find(d => d.id === id);
    if (!def)
        throw new Error(`Unknown CLI integration: ${id}`);
    const emitTelemetry = (event) => {
        try {
            telemetry?.onEvent(event);
        }
        catch {
            // Diagnostics must never change the authentication result.
        }
    };
    let larkWasReadyBeforeAuth = false;
    try {
        // 企微扫码等入口可直接进入授权；下载结束后再次检查取消状态，不能替已关闭窗口继续授权。
        if (options?.signal?.aborted)
            throw new Error('CLI_RESOURCE_CANCELLED');
        emitTelemetry({ phase: 'precheck', state: 'start' });
        larkWasReadyBeforeAuth =
            def.id === 'lark'
                ? await checkOne(def)
                    .then(status => status.state === 'ready')
                    .catch(() => false)
                : false;
        emitTelemetry({
            phase: 'precheck',
            state: 'complete',
            readyBeforeAuth: larkWasReadyBeforeAuth,
        });
        if (def.id === 'lark' && credentials?.appId) {
            clearLarkPendingApproval();
            if (!credentials.appSecret) {
                throw new Error('飞书手动配置需要 App ID 和 App Secret');
            }
            emitTelemetry({ phase: 'runtime_resolution', state: 'start' });
            const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)(def.binaryName, def.npmPackage, options?.signal);
            if (!runtime)
                throw new Error(`${def.binaryName} 未安装`);
            emitTelemetry({
                phase: 'runtime_resolution',
                state: 'complete',
                runtimeKind: runtime.kind,
            });
            emitTelemetry({ phase: 'manual_configuration', state: 'start' });
            await configureLarkAppCredentials(runtime, credentials.appId.trim(), credentials.appSecret.trim(), credentials.brand || 'feishu');
            await ensureLarkUserDefaultIdentity(runtime);
            emitTelemetry({ phase: 'manual_configuration', state: 'complete' });
        }
        else if (def.authMode === 'credentials' ||
            (def.authMode === 'qrcode' && credentials?.botId)) {
            if (!credentials?.botId || !credentials?.secret) {
                throw new Error('企业微信配置需要 botId 和 secret');
            }
            const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)(def.binaryName, def.npmPackage, options?.signal);
            if (!runtime)
                throw new Error(`${def.binaryName} 未安装`);
            const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, buildWecomCredentialAuthArgs(credentials.botId, credentials.secret), { timeoutMs: 30_000, signal: options?.signal });
            if (code !== 0) {
                throw new Error(compactCliOutput(stderr || stdout) || `企业微信配置失败（退出码 ${code}）`);
            }
        }
        else {
            // browser 模式：spawn 后捕获 URL 并打开浏览器
            emitTelemetry({ phase: 'runtime_resolution', state: 'start' });
            const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)(def.binaryName, def.npmPackage, options?.signal);
            if (!runtime)
                throw new Error(`${def.binaryName} 未安装`);
            emitTelemetry({
                phase: 'runtime_resolution',
                state: 'complete',
                runtimeKind: runtime.kind,
            });
            if (def.id === 'lark') {
                await ensureLarkUserDefaultIdentity(runtime);
            }
            emitTelemetry({ phase: 'configuration_probe', state: 'start' });
            const requiresConfigInit = def.id === 'lark' && (await shouldInitLarkConfig(runtime));
            emitTelemetry({
                phase: 'configuration_probe',
                state: 'complete',
                requiresConfigInit,
            });
            if (requiresConfigInit) {
                await initLarkConfigThenLoginIfNeeded(def, runtime, emitTelemetry, options?.signal);
            }
            else {
                try {
                    emitTelemetry({ phase: 'oauth_login', state: 'start' });
                    await spawnAuthWithBrowser(runtime, def.authArgs, {
                        autoOpenUrl: def.autoOpenUrl !== false,
                        timeoutMs: def.authTimeoutMs,
                        findAuthUrl: def.findAuthUrl,
                        requireAuthUrl: def.id === 'kdocs',
                        env: def.runtimeEnv?.(),
                        signal: options?.signal,
                    });
                    emitTelemetry({ phase: 'oauth_login', state: 'complete' });
                }
                catch (err) {
                    if (def.id !== 'lark' ||
                        (!isLarkNotConfiguredError(err) && !isLarkAppNotExistError(err))) {
                        throw err;
                    }
                    await initLarkConfigThenLoginIfNeeded(def, runtime, emitTelemetry, options?.signal);
                }
            }
        }
        if (def.id === 'lark')
            options?.signal?.throwIfAborted();
        if (def.id === 'lark')
            clearLarkPendingApproval();
        emitTelemetry({ phase: 'final_status_check', state: 'start' });
        const status = await checkOne(def);
        emitTelemetry({
            phase: 'final_status_check',
            state: 'complete',
            authState: status.state,
        });
        return { success: status.state === 'ready', status };
    }
    catch (err) {
        if (def.id === 'lark')
            options?.signal?.throwIfAborted();
        if (def.id === 'lark' && isLarkPendingApprovalError(err)) {
            markLarkPendingApproval(larkWasReadyBeforeAuth ? 'scope_extension' : 'initial_auth');
            emitTelemetry({ phase: 'final_status_check', state: 'start' });
            const checked = await checkOne(def);
            const status = {
                ...checked,
                state: larkWasReadyBeforeAuth ? 'ready' : 'pending_approval',
                pendingKind: larkWasReadyBeforeAuth ? 'scope_extension' : 'initial_auth',
            };
            emitTelemetry({ phase: 'final_status_check', state: 'complete', authState: status.state });
            return {
                success: false,
                status,
                error: larkWasReadyBeforeAuth ? LARK_SCOPE_PENDING_APPROVAL_MESSAGE : undefined,
            };
        }
        const fallbackStatus = {
            id: def.id,
            state: 'not_authenticated',
            version: null,
            path: null,
            authInfo: null,
            error: null,
        };
        const status = await checkOne(def).catch(() => fallbackStatus);
        // 仅开通免审权限时 CLI 会以非零退出，但用户登录可能已经完成。
        // 从原始输出识别，避免开头的 CLI 使用说明截断真正的权限错误。
        if (def.id === 'lark' && status.state === 'ready' && isLarkPartialAuth(err)) {
            // ready 仅代表账号已连接；目录权限由调用方的实际目录请求继续验证。
            return { success: true, status };
        }
        return {
            success: false,
            // 手动企微认证失败时，不信任本地残留配置推导出的 ready 状态。
            status: def.id === 'wecom' && credentials?.botId
                ? { ...status, state: 'not_authenticated', authInfo: null }
                : status,
            error: def.id === 'lark'
                ? cliAuthErrorCode(err) || err?.message || '认证失败'
                : def.id === 'tmeet'
                    ? err?.message === '认证已取消' || /^认证超时/.test(err?.message ?? '')
                        ? err.message
                        : '腾讯会议授权失败，请在连接器页面重试'
                    : (err?.message ?? '认证失败'),
        };
    }
}
/**
 * spawn 认证进程，从 stdout/stderr 捕获 OAuth URL 并自动打开浏览器，
 * 等待进程退出（用户在浏览器中完成授权后进程会自行退出）。
 *
 * system 路径下若直接 spawn 报 ENOENT（CLI 是 node 脚本，shebang 里 node 不在 Finder
 * 启动的 Electron PATH 中），回退到 login shell —— 用位置参数传递，即便 args 含
 * `$()` / 反引号也不会被 shell 展开。
 * bundled 路径跑自己的 Electron，不存在 ENOENT，无需回退。
 */
function spawnAuthWithBrowser(runtime, args, options = {}) {
    return new Promise((resolve, reject) => {
        const { autoOpenUrl = true, timeoutMs = 120_000, findAuthUrl = larkAuthUrl_1.findTrustedLarkAuthUrl, requireAuthUrl = false, env, signal, } = options;
        let opened = false;
        let browserOpen = null;
        let active = null;
        let stdout = '';
        let stderr = '';
        let settled = false;
        let cancellation;
        let forceTimer;
        let settlementTimer;
        const finish = (fn) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timeout);
            if (forceTimer)
                clearTimeout(forceTimer);
            if (settlementTimer)
                clearTimeout(settlementTimer);
            if (signal)
                authorizationUrls.delete(signal);
            signal?.removeEventListener('abort', onAbort);
            fn();
        };
        const cancel = (error) => {
            if (settled || cancellation)
                return;
            cancellation = error;
            if (!active) {
                finish(() => reject(error));
                return;
            }
            (0, cliRuntime_1.terminateCliProcess)(active, 'SIGTERM');
            forceTimer = setTimeout(() => {
                if (active)
                    (0, cliRuntime_1.terminateCliProcess)(active, 'SIGKILL');
                settlementTimer = setTimeout(() => finish(() => reject(error)), 1500);
            }, 1500);
        };
        const timeout = setTimeout(() => cancel(new Error(`认证超时（${Math.ceil(timeoutMs / 1000)}s）`)), timeoutMs);
        const onAbort = () => cancel(new Error('认证已取消'));
        if (signal?.aborted) {
            onAbort();
            return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        const tryOpenUrl = (text) => {
            if (settled || cancellation || !autoOpenUrl || opened)
                return;
            const authUrl = findAuthUrl(text);
            if (authUrl) {
                opened = true;
                if (signal)
                    authorizationUrls.set(signal, authUrl);
                browserOpen = electron_1.shell.openExternal(authUrl);
                void browserOpen.catch(() => cancel(new Error('THIRD_PARTY_AUTH_OPEN_FAILED')));
            }
        };
        const attach = (child, isFallback) => {
            active = child;
            child.stdout?.on('data', chunk => {
                const text = chunk.toString();
                stdout += text;
                tryOpenUrl(stdout);
            });
            child.stderr?.on('data', chunk => {
                const text = chunk.toString();
                stderr += text;
                tryOpenUrl(stderr);
            });
            child.on('error', err => {
                if (settled)
                    return;
                if (cancellation) {
                    if (active)
                        (0, cliRuntime_1.terminateCliProcess)(active, 'SIGKILL');
                    finish(() => reject(cancellation));
                    return;
                }
                if (!isFallback &&
                    runtime.kind === 'system' &&
                    process.platform !== 'win32' &&
                    (0, cliRuntime_1.isCliSpawnNotFoundError)(err)) {
                    const fallback = (0, cliRuntime_1.spawnViaLoginShell)(runtime.binPath, args, {
                        env: { ...process.env, ...env },
                        stdio: ['ignore', 'pipe', 'pipe'],
                        detached: true,
                    });
                    attach(fallback, true);
                    return;
                }
                finish(() => reject(err));
            });
            child.on('close', code => {
                if (cancellation) {
                    if (active)
                        (0, cliRuntime_1.terminateCliProcess)(active, 'SIGKILL');
                    finish(() => reject(cancellation));
                    return;
                }
                if (code === 0 && requireAuthUrl) {
                    if (!browserOpen)
                        finish(() => reject(new Error('金山文档 CLI 未提供授权链接，请重试')));
                    else
                        void browserOpen.then(() => finish(resolve), () => finish(() => reject(new Error('THIRD_PARTY_AUTH_OPEN_FAILED'))));
                }
                else if (code === 0)
                    finish(resolve);
                else if (requireAuthUrl)
                    finish(() => reject(new Error('金山文档授权未完成，请重试')));
                else
                    finish(() => reject(new CliProcessError('认证进程', code, stdout, stderr)));
            });
        };
        attach((0, cliRuntime_1.spawnCli)(runtime, args, {
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: process.platform !== 'win32',
        }), false);
    });
}
async function createLarkChannelApp() {
    if (activeLarkChannelRegistration) {
        throw new Error('飞书智能体应用正在创建中，请先完成或取消当前操作');
    }
    const controller = new AbortController();
    activeLarkChannelRegistration = controller;
    try {
        return await (0, larkChannelProvisioning_1.registerLarkChannelApp)({
            registerApp: lark.registerApp,
            openExternal: url => electron_1.shell.openExternal(url),
            signal: controller.signal,
            language: (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language,
        });
    }
    finally {
        if (activeLarkChannelRegistration === controller) {
            activeLarkChannelRegistration = null;
        }
    }
}
function cancelLarkChannelAppCreation() {
    const registration = activeLarkChannelRegistration;
    if (!registration)
        return { cancelled: false };
    registration.abort();
    return { cancelled: true };
}
async function shouldInitLarkConfig(runtime) {
    try {
        const { stdout, stderr } = await (0, cliRuntime_1.runCli)(runtime, ['auth', 'status'], { timeoutMs: 10_000 });
        if (isLarkNotConfiguredOutput(stdout + stderr))
            return true;
    }
    catch (err) {
        if (isLarkNotConfiguredError(err))
            return true;
        return false;
    }
    try {
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, ['config', 'show'], {
            timeoutMs: 10_000,
        });
        if (code !== 0)
            return isLarkNotConfiguredOutput(stdout + stderr);
        const clean = stdout.trim();
        const jsonStart = clean.indexOf('{');
        if (jsonStart < 0)
            return false;
        const parsed = JSON.parse(clean.slice(jsonStart));
        // A stale/partial profile such as appId "1" makes `auth login --recommend` fail with
        // "The specified app does not exist". Treat it as needing the normal web config flow.
        return !isLikelyLarkAppId(parsed?.appId);
    }
    catch {
        return false;
    }
}
async function initLarkConfigThenLoginIfNeeded(def, runtime, emitTelemetry, signal) {
    emitTelemetry({ phase: 'configuration_init', state: 'start' });
    await spawnAuthWithBrowser(runtime, ['config', 'init', '--new'], { signal });
    emitTelemetry({ phase: 'configuration_init', state: 'complete' });
    await ensureLarkUserDefaultIdentity(runtime);
    const statusAfterConfig = await checkOne(def);
    if (statusAfterConfig.state !== 'ready') {
        await spawnLarkLoginAfterConfig(runtime, def, emitTelemetry, signal);
    }
}
async function spawnLarkLoginAfterConfig(runtime, def, emitTelemetry, signal) {
    const deadline = Date.now() + 20_000;
    let lastPendingApprovalError = null;
    emitTelemetry({ phase: 'oauth_login', state: 'start' });
    while (Date.now() < deadline) {
        try {
            await spawnAuthWithBrowser(runtime, def.authArgs, {
                autoOpenUrl: def.autoOpenUrl !== false,
                signal,
            });
            emitTelemetry({ phase: 'oauth_login', state: 'complete' });
            return;
        }
        catch (err) {
            if (!isLarkPendingApprovalError(err))
                throw err;
            markLarkPendingApproval('initial_auth');
            lastPendingApprovalError = err;
            await new Promise(resolve => setTimeout(resolve, 3000));
        }
    }
    throw lastPendingApprovalError ?? new Error('飞书应用审批仍在处理中，请稍后重试');
}
// ── 企业微信扫码 API ─────────────────────────────────────────────────────
const WECOM_QR_GENERATE_URL = 'https://work.weixin.qq.com/ai/qc/generate?scene=wecom_cli_external';
const WECOM_QR_POLL_URL = 'https://work.weixin.qq.com/ai/qc/query_result';
const WECOM_QR_REQUEST_TIMEOUT_MS = 15_000;
const WECOM_QR_RESPONSE_LIMIT_BYTES = 64 * 1024;
async function readBoundedJson(response) {
    if (!response.body)
        throw new Error('企微接口返回空响应');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    let chunk = await reader.read();
    while (!chunk.done) {
        const { value } = chunk;
        bytes += value.byteLength;
        if (bytes > WECOM_QR_RESPONSE_LIMIT_BYTES) {
            await reader.cancel().catch(() => { });
            throw new Error('企微接口响应过大');
        }
        text += decoder.decode(value, { stream: true });
        chunk = await reader.read();
    }
    text += decoder.decode();
    return JSON.parse(text);
}
async function fetchWecomQrJson(url, operation, signal) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted)
        controller.abort();
    else
        signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), WECOM_QR_REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': 'wecom-cli' },
            signal: controller.signal,
        });
        if (!response.ok)
            throw new Error(`${operation}: HTTP ${response.status}`);
        // Keep the timeout and caller cancellation attached through body consumption.
        return await readBoundedJson(response);
    }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}
/**
 * 调用企微 API 生成扫码认证二维码。
 * 返回 scode（用于轮询）和 authUrl（二维码内容）。
 */
async function generateWecomQr(signal) {
    const json = await fetchWecomQrJson(WECOM_QR_GENERATE_URL, '企微二维码生成失败', signal);
    const data = json?.data;
    if (!data?.scode || !data?.auth_url) {
        throw new Error('企微二维码生成返回数据异常');
    }
    return { scode: data.scode, authUrl: data.auth_url };
}
/**
 * 轮询企微扫码结果。
 * 状态流：init（等待扫码）→ pending（已扫码待确认）→ 返回 bot_info（认证完成）
 */
/**
 * 解绑 CLI 集成：删除本地凭证/配置文件，使其回到 not_authenticated 状态。
 */
async function disconnectCli(id) {
    const def = CLI_REGISTRY.find(d => d.id === id);
    if (!def)
        throw new Error(`未知集成 ID: ${id}`);
    if (id === 'wecom') {
        // 新版 CLI 使用 credentials.enc；同时清理旧版本残留，避免下次启动自动迁移回来。
        for (const f of [
            WECOM_CREDENTIALS_FILE,
            WECOM_LEGACY_BOT_FILE,
            WECOM_LEGACY_TOKEN_FILE,
            WECOM_LEGACY_MCP_CONFIG_FILE,
        ]) {
            if (fs.existsSync(f))
                fs.unlinkSync(f);
        }
    }
    else if (id === 'lark' || id === 'dingtalk' || id === 'tmeet' || id === 'kdocs') {
        // 飞书/钉钉：执行对应 CLI 的 auth logout。飞书审批中可能尚未登录成功，
        // logout 失败也要允许用户清掉 pending 状态并重新连接别的应用。
        const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)(def.binaryName, def.npmPackage);
        if ((id === 'tmeet' || id === 'kdocs') && !runtime)
            throw new Error(`${def.binaryName} 不可用，无法清除授权；请修复客户端后重试`);
        if (runtime) {
            const args = id === 'dingtalk' ? ['auth', 'reset'] : ['auth', 'logout'];
            const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, args, {
                timeoutMs: 10_000,
                env: def.runtimeEnv?.(),
            });
            if (code !== 0) {
                if (id === 'tmeet' || id === 'kdocs') {
                    const afterLogout = await checkCli(id);
                    if (afterLogout.state === 'not_authenticated' && !afterLogout.error)
                        return afterLogout;
                    throw new Error(`${def.binaryName} 解绑失败（退出码 ${code}），请重试`);
                }
                if (id === 'lark') {
                    resetLarkLocalConfigForDisconnect();
                    return checkCli(id);
                }
                throw new Error(`${def.binaryName} 解绑失败（退出码 ${code}）: ${(stderr || stdout).trim() || '无输出'}`);
            }
        }
        if (id === 'lark')
            resetLarkLocalConfigForDisconnect();
    }
    return checkCli(id);
}
const LARK_MD_IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const LARK_HTML_IMG_RE = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
function decodeLocalFileUrl(rawUrl) {
    let value = rawUrl.replace(/^local-file:\/+/i, '');
    try {
        value = decodeURIComponent(value);
    }
    catch {
        // Keep malformed percent encoding untouched.
    }
    if (/^Users\/[^/]+\/.+/.test(value))
        return `/${value}`;
    return value;
}
function decodeFileUrl(rawUrl) {
    try {
        return decodeURIComponent(new URL(rawUrl).pathname);
    }
    catch {
        return null;
    }
}
function extensionFromDataImage(mime) {
    const normalized = mime.toLowerCase();
    if (normalized.includes('jpeg') || normalized.includes('jpg'))
        return '.jpg';
    if (normalized.includes('png'))
        return '.png';
    if (normalized.includes('gif'))
        return '.gif';
    if (normalized.includes('webp'))
        return '.webp';
    if (normalized.includes('bmp'))
        return '.bmp';
    return '.png';
}
function materializeLarkImageSource(src) {
    if (/^local-file:/i.test(src))
        return decodeLocalFileUrl(src);
    if (/^file:/i.test(src))
        return decodeFileUrl(src);
    if (/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(src))
        return src;
    return null;
}
function materializeDataImage(src) {
    const match = src.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (!match)
        return null;
    const ext = extensionFromDataImage(match[1]);
    const hash = crypto.createHash('sha1').update(match[2]).digest('hex').slice(0, 16);
    const dir = path.join(os.tmpdir(), 'office-raccoon-lark-export-images');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${hash}${ext}`);
    fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
    return { alt: '图片', filePath, cleanup: true };
}
function prepareLarkMarkdownMedia(markdown) {
    const images = [];
    const replacementFor = (src, alt = '') => {
        const trimmedSrc = src.trim();
        let image = null;
        const dataImage = materializeDataImage(trimmedSrc);
        if (dataImage) {
            image = { ...dataImage, alt: alt.trim() || dataImage.alt };
        }
        else {
            const filePath = materializeLarkImageSource(trimmedSrc);
            if (filePath)
                image = { alt: alt.trim() || path.basename(filePath) || '图片', filePath };
        }
        if (!image)
            return null;
        images.push(image);
        return image.alt ? `\n\n[图片已附在文末：${image.alt}]\n\n` : '\n\n';
    };
    let nextMarkdown = markdown.replace(LARK_MD_IMAGE_RE, (full, alt, src) => {
        return replacementFor(src, alt) ?? full;
    });
    nextMarkdown = nextMarkdown.replace(LARK_HTML_IMG_RE, (full, src) => {
        return replacementFor(src) ?? full;
    });
    return { markdown: nextMarkdown, images };
}
async function insertLocalImagesIntoLarkDoc(runtime, docId, images, docUrl, doneMessage = '飞书文档已写入') {
    if (images.length === 0)
        return;
    for (const image of images) {
        if (!fs.existsSync(image.filePath)) {
            throw new Error(`${doneMessage}${docUrl ? `（${docUrl}）` : ''}，但本地图片不存在：${image.filePath}`);
        }
        const { cwd, fileArg } = getLarkMediaInsertFileArg(image.filePath);
        const args = withLarkUserIdentity([
            'docs',
            '+media-insert',
            '--doc',
            docId,
            '--file',
            fileArg,
            '--align',
            'center',
        ]);
        if (image.alt)
            args.push('--caption', image.alt);
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, args, { cwd, timeoutMs: 60_000 });
        if (code !== 0) {
            throw new Error(`${doneMessage}${docUrl ? `（${docUrl}）` : ''}，但图片插入失败：${stderr.trim() || stdout.trim()}`);
        }
    }
}
function getLarkMediaInsertFileArg(filePath) {
    return {
        cwd: path.dirname(filePath),
        fileArg: `.${path.sep}${path.basename(filePath)}`,
    };
}
function cleanupPreparedImages(images) {
    for (const image of images) {
        if (!image.cleanup)
            continue;
        fs.promises.unlink(image.filePath).catch(() => { });
    }
}
function escapeLarkMarkdownTitle(title) {
    return title
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/([\\`*_[$\]~<])/g, '\\$1');
}
function buildLarkMarkdownCreateContent(markdown, title) {
    const body = markdown
        .trim()
        .split(/\r?\n/)
        .map(line => (line.match(/^#(?!#)\s+/) ? `#${line}` : line))
        .join('\n')
        .trim();
    return `# ${escapeLarkMarkdownTitle(title)}${body ? `\n\n${body}` : ''}`;
}
function getLarkCreateDocResult(json) {
    const data = json?.data ?? json;
    const document = data?.document ?? data;
    return {
        url: document?.url ?? document?.doc_url ?? data?.url ?? data?.doc_url,
        docId: document?.document_id ??
            document?.doc_id ??
            document?.token ??
            data?.document_id ??
            data?.doc_id ??
            data?.token,
    };
}
/** 统一的飞书 CLI 运行时获取 —— 后续所有 lark-cli 调用都走这里 */
async function resolveLarkRuntime() {
    const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)('lark-cli', '@larksuite/cli');
    if (!runtime)
        throw new Error('lark-cli 未安装');
    return runtime;
}
/**
 * 调用 lark-cli docs +create 创建飞书文档。markdown 通过 stdin 传入，避免命令行长度限制。
 */
async function exportLarkDoc(params) {
    const { markdown, title, folderToken, wikiSpace, wikiNode } = params;
    if (!markdown?.trim())
        throw new Error('导出内容为空');
    if (!title?.trim())
        throw new Error('标题为空');
    const prepared = prepareLarkMarkdownMedia(markdown);
    const content = buildLarkMarkdownCreateContent(prepared.markdown, title);
    const args = withLarkUserIdentity([
        'docs',
        '+create',
        '--api-version',
        'v2',
        '--doc-format',
        'markdown',
        '--content',
        '-',
    ]);
    if (folderToken)
        args.push('--parent-token', folderToken);
    if (wikiNode)
        args.push('--parent-token', wikiNode);
    if (wikiSpace)
        args.push('--parent-position', wikiSpace);
    const runtime = await resolveLarkRuntime();
    try {
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, args, {
            input: content,
            timeoutMs: 60_000,
        });
        if (code !== 0) {
            throw new Error(`lark-cli 退出码 ${code}: ${stderr.trim() || stdout.trim()}`);
        }
        const json = JSON.parse(stdout);
        if (json?.ok === false) {
            throw new Error(json?.error?.message || json?.message || '飞书文档创建失败');
        }
        const { url, docId } = getLarkCreateDocResult(json);
        if (!url || !docId)
            throw new Error('飞书返回缺少 doc_url / doc_id');
        await insertLocalImagesIntoLarkDoc(runtime, docId, prepared.images, url, '飞书文档已创建');
        return { url, docId };
    }
    catch (e) {
        if (e?.message?.startsWith('飞书'))
            throw e;
        if (e?.message?.startsWith('lark-cli'))
            throw e;
        throw new Error(`解析 lark-cli 输出失败: ${e?.message}`);
    }
    finally {
        cleanupPreparedImages(prepared.images);
    }
}
/**
 * 调用 lark-cli docs +update 对已有 Lark 文档做 in-place 更新。
 * overwrite = 全量替换正文；append = 末尾追加；replace_range = 需配 selection-* 参数。
 */
async function writebackLarkDoc(params) {
    const { docToken, markdown, mode, newTitle } = params;
    if (!docToken?.trim())
        throw new Error('缺少飞书文档 token');
    if (!markdown?.trim())
        throw new Error('写回内容为空');
    const prepared = mode === 'append' || mode === 'overwrite'
        ? prepareLarkMarkdownMedia(markdown)
        : { markdown, images: [] };
    if (mode === 'replace_range') {
        throw new Error('飞书文档局部替换暂不支持当前 lark-cli v2 接口');
    }
    const content = mode === 'overwrite' && newTitle?.trim()
        ? buildLarkMarkdownCreateContent(prepared.markdown, newTitle)
        : prepared.markdown;
    const args = withLarkUserIdentity([
        'docs',
        '+update',
        '--api-version',
        'v2',
        '--doc',
        docToken,
        '--command',
        mode,
        '--doc-format',
        'markdown',
        '--content',
        '-',
    ]);
    const runtime = await resolveLarkRuntime();
    try {
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, args, {
            input: content,
            timeoutMs: 60_000,
        });
        if (code !== 0) {
            throw new Error(`lark-cli 退出码 ${code}: ${stderr.trim() || stdout.trim()}`);
        }
        const json = JSON.parse(stdout);
        if (json?.ok === false) {
            throw new Error(json?.error?.message || json?.message || '飞书文档写回失败');
        }
        const { url = '', docId = docToken } = getLarkCreateDocResult(json);
        await insertLocalImagesIntoLarkDoc(runtime, docId, prepared.images, url);
        return { url, docId };
    }
    catch (e) {
        if (e?.message?.startsWith('飞书文档已写入') || e?.message?.startsWith('lark-cli'))
            throw e;
        if (e?.message?.startsWith('飞书'))
            throw e;
        // +update 可能输出非 JSON 的成功消息——退而求其次，只要 exit=0 就认为成功
        await insertLocalImagesIntoLarkDoc(runtime, docToken, prepared.images);
        return { url: '', docId: docToken };
    }
    finally {
        cleanupPreparedImages(prepared.images);
    }
}
function getLarkMissingScope(error, fallback, allowedScopes) {
    if (error?.type !== 'permission' &&
        !(error?.type === 'authorization' && error?.subtype === 'missing_scope'))
        return undefined;
    // CLI missing_scopes lists alternatives; one scope is sufficient for this request.
    const scopes = Array.isArray(error.missing_scopes)
        ? error.missing_scopes
            .filter((value) => typeof value === 'string' && !!value.trim())
            .map((value) => value.trim())
        : [];
    if (scopes.length)
        return scopes.find(scope => !allowedScopes || allowedScopes.has(scope));
    const scopeMatch = /required scope:\s*([^)]+)/i.exec(error.message || '');
    const scope = scopeMatch ? scopeMatch[1].trim() : fallback;
    return !allowedScopes || allowedScopes.has(scope) ? scope : undefined;
}
/**
 * 调用 lark-cli drive files list 列文件夹内容。folderToken 省略 = 用户根目录。
 * 权限不足时返回 needsAuth=true，前端引导用户扩展 scope。
 */
async function listLarkFolders(params = {}) {
    const payload = {
        page_size: params.pageSize ?? 50,
    };
    if (params.folderToken)
        payload.folder_token = params.folderToken;
    if (params.pageToken)
        payload.page_token = params.pageToken;
    const args = withLarkUserIdentity([
        'drive',
        'files',
        'list',
        '--params',
        JSON.stringify(payload),
    ]);
    let runtime;
    try {
        runtime = await resolveLarkRuntime();
    }
    catch (e) {
        return { ok: false, needsAuth: false, message: e?.message ?? 'lark-cli 未安装' };
    }
    let stdout = '';
    let stderr = '';
    let code = null;
    try {
        const r = await (0, cliRuntime_1.runCli)(runtime, args, { timeoutMs: 30_000 });
        stdout = r.stdout;
        stderr = r.stderr;
        code = r.code;
    }
    catch (e) {
        return { ok: false, needsAuth: false, message: e?.message ?? '列目录失败' };
    }
    const tryParse = (s) => {
        try {
            return JSON.parse(s);
        }
        catch {
            return null;
        }
    };
    const json = tryParse(stdout) ?? tryParse(stderr);
    if (!json) {
        return {
            ok: false,
            needsAuth: false,
            message: (stderr || stdout).trim() || `lark-cli 退出码 ${code}`,
        };
    }
    if (json?.ok === false) {
        const err = json?.error ?? {};
        const requiredScope = getLarkMissingScope(err, 'space:document:retrieve', params.allowedScopes);
        if (requiredScope !== undefined) {
            return { ok: false, needsAuth: true, requiredScope, message: err?.message || '需要扩展授权' };
        }
        return { ok: false, needsAuth: false, message: err?.message || '列目录失败' };
    }
    const data = json?.data ?? json;
    const rawFiles = data?.files ?? data?.items ?? [];
    const items = rawFiles.map(f => ({
        token: f.token,
        name: f.name,
        type: f.type,
        url: f.url,
        parentToken: f.parent_token,
    }));
    return {
        ok: true,
        items,
        hasMore: data?.has_more === true,
        nextPageToken: data?.next_page_token,
    };
}
async function runLarkJson(args, timeoutMs = 30_000, allowedScopes) {
    let runtime;
    try {
        runtime = await resolveLarkRuntime();
    }
    catch (e) {
        return { ok: false, needsAuth: false, message: e?.message ?? 'lark-cli 未安装' };
    }
    let stdout = '';
    let stderr = '';
    let code = null;
    try {
        const r = await (0, cliRuntime_1.runCli)(runtime, withLarkUserIdentity(args), { timeoutMs });
        stdout = r.stdout;
        stderr = r.stderr;
        code = r.code;
    }
    catch (e) {
        return { ok: false, needsAuth: false, message: e?.message ?? 'lark-cli 调用失败' };
    }
    const tryParse = (s) => {
        try {
            return JSON.parse(s);
        }
        catch {
            return null;
        }
    };
    const json = tryParse(stdout) ?? tryParse(stderr);
    if (!json) {
        return {
            ok: false,
            needsAuth: false,
            message: (stderr || stdout).trim() || `lark-cli 退出码 ${code}`,
        };
    }
    if (json?.ok === false || (json?.code && json.code !== 0)) {
        const err = json?.error ?? {};
        const msg = err?.message || json?.msg || '调用失败';
        const requiredScope = getLarkMissingScope({ ...err, message: msg }, 'wiki:node:retrieve', allowedScopes);
        if (requiredScope !== undefined) {
            return {
                ok: false,
                needsAuth: true,
                requiredScope,
                message: msg,
            };
        }
        return { ok: false, needsAuth: false, message: msg };
    }
    return { ok: true, json };
}
function stripLarkHighlightedText(value) {
    if (typeof value !== 'string')
        return '';
    return value
        .replace(/<\/?h[b]?>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .trim();
}
async function searchLarkDocs(params) {
    const query = params.query.trim();
    if (!query) {
        return { ok: true, items: [], hasMore: false, total: 0 };
    }
    const args = [
        'docs',
        '+search',
        '--as',
        'user',
        '--query',
        query,
        '--page-size',
        String(Math.min(Math.max(params.pageSize ?? 20, 1), 20)),
    ];
    if (params.pageToken)
        args.push('--page-token', params.pageToken);
    const r = await runLarkJson(args, 30_000);
    if (!r.ok)
        return r;
    const data = r.json?.data ?? r.json;
    const raw = data?.results ?? data?.items ?? [];
    return {
        ok: true,
        items: raw.map(item => {
            const meta = item?.result_meta ?? {};
            return {
                entityType: item?.entity_type,
                title: stripLarkHighlightedText(item?.title_highlighted) ||
                    stripLarkHighlightedText(meta?.title) ||
                    '未命名',
                token: meta?.token,
                url: meta?.url,
                docType: meta?.doc_types || meta?.doc_type || meta?.type,
                summary: stripLarkHighlightedText(item?.summary_highlighted),
                updatedAt: meta?.update_time_iso || meta?.edit_time_iso,
                spaceId: meta?.space_id || meta?.wiki_space_id || meta?.origin_space_id,
            };
        }),
        hasMore: data?.has_more === true,
        nextPageToken: data?.page_token,
        total: typeof data?.total === 'number' ? data.total : undefined,
    };
}
async function listLarkWikiSpaces(params = {}) {
    const payload = { page_size: params.pageSize ?? 50 };
    if (params.pageToken)
        payload.page_token = params.pageToken;
    const r = await runLarkJson(['wiki', 'spaces', 'list', '--params', JSON.stringify(payload)], 30_000, params.allowedScopes);
    if (!r.ok)
        return r;
    const data = r.json?.data ?? r.json;
    const raw = data?.items ?? [];
    return {
        ok: true,
        items: raw.map(x => ({
            spaceId: x.space_id,
            name: x.name,
            description: x.description,
            spaceType: x.space_type,
            visibility: x.visibility,
        })),
        hasMore: data?.has_more === true,
        nextPageToken: data?.page_token,
    };
}
async function listLarkWikiNodes(params) {
    if (!params.spaceId)
        return { ok: false, needsAuth: false, message: 'spaceId 不能为空' };
    const payload = {
        space_id: params.spaceId,
        page_size: params.pageSize ?? 50,
    };
    if (params.parentNodeToken)
        payload.parent_node_token = params.parentNodeToken;
    if (params.pageToken)
        payload.page_token = params.pageToken;
    const r = await runLarkJson(['wiki', 'nodes', 'list', '--params', JSON.stringify(payload)], 30_000, params.allowedScopes);
    if (!r.ok)
        return r;
    const data = r.json?.data ?? r.json;
    const raw = data?.items ?? [];
    return {
        ok: true,
        items: raw.map(x => ({
            nodeToken: x.node_token,
            spaceId: x.space_id,
            parentNodeToken: x.parent_node_token || undefined,
            title: x.title,
            objType: x.obj_type,
            hasChild: x.has_child === true,
            nodeType: x.node_type,
        })),
        hasMore: data?.has_more === true,
        nextPageToken: data?.page_token,
    };
}
/**
 * 根据节点 token 反查所属 space_id —— 用于采集"我的文档库"等无法通过 list 列出的个人空间。
 */
async function getLarkWikiNodeInfo(params) {
    if (!params.token?.trim())
        return { ok: false, needsAuth: false, message: 'token 不能为空' };
    const payload = { token: params.token, obj_type: params.objType || 'wiki' };
    const r = await runLarkJson(['wiki', 'spaces', 'get_node', '--params', JSON.stringify(payload)], 30_000, params.allowedScopes);
    if (!r.ok)
        return r;
    const node = r.json?.data?.node ?? r.json?.node;
    if (!node?.space_id || !node?.node_token) {
        return { ok: false, needsAuth: false, message: '返回数据缺少 space_id/node_token' };
    }
    return {
        ok: true,
        spaceId: node.space_id,
        nodeToken: node.node_token,
        title: node.title || '',
        hasChild: node.has_child === true,
        parentNodeToken: node.parent_node_token || undefined,
        objType: node.obj_type,
    };
}
/**
 * 扩展 lark-cli 的 OAuth scope（例如 space:document:retrieve）。
 * 复用 spawnAuthWithBrowser：弹浏览器让用户授权新 scope。
 */
async function extendLarkAuth(scope, signal) {
    if (!scope?.trim())
        throw new Error('scope 不能为空');
    const runtime = await resolveLarkRuntime();
    await ensureLarkUserDefaultIdentity(runtime);
    try {
        await spawnAuthWithBrowser(runtime, ['auth', 'login', '--scope', scope], {
            timeoutMs: 300_000,
            signal,
        });
        clearLarkPendingApproval();
    }
    catch (error) {
        signal?.throwIfAborted();
        const code = cliAuthErrorCode(error);
        if (code)
            throw new Error(code);
        if (isLarkPendingApprovalError(error)) {
            markLarkPendingApproval('scope_extension', scope);
            return { ...(await checkCli('lark')), pendingKind: 'scope_extension' };
        }
        if (!isLarkPartialAuth(error))
            throw error;
        const status = await checkCli('lark');
        if (status.state !== 'ready')
            throw error;
        return status;
    }
    return checkCli('lark');
}
async function pollWecomQr(scode, authorize = credentials => authCli('wecom', credentials)) {
    const result = await pollWecomQrCredentials(scode);
    if (result.status !== 'authed')
        return result;
    return { status: 'authed', authResult: await authorize(result.credentials) };
}
/**
 * 只解析企业微信扫码凭据，不写入任何具体消费者。
 * CLI 和消息渠道分别决定自己的存储与生命周期，secret 不得返回渲染进程。
 */
async function pollWecomQrCredentials(scode, signal) {
    const json = await fetchWecomQrJson(`${WECOM_QR_POLL_URL}?scode=${encodeURIComponent(scode)}`, '企微扫码轮询失败', signal);
    const data = json?.data;
    // 等待扫码 或 已扫码待确认 → 继续轮询
    if (!data || data.status === 'init' || data.status === 'pending') {
        return { status: 'init' };
    }
    // 扫码完成：bot_info 里字段是 botid（小写 i）和 secret
    const botInfo = data.bot_info;
    const botId = botInfo?.botid ?? botInfo?.id ?? botInfo?.bot_id;
    const secret = botInfo?.secret;
    if (botId && secret) {
        return { status: 'authed', credentials: { botId, secret } };
    }
    // 也可能在 data 顶层
    if (data.botid && data.secret) {
        return {
            status: 'authed',
            credentials: { botId: data.botid, secret: data.secret },
        };
    }
    console.log('[wecom-qr-poll] unhandled state, data.status:', data?.status);
    return { status: 'expired' };
}
async function createWecomDoc(params) {
    const title = String(params?.title ?? '').trim();
    const markdown = String(params?.markdown ?? '');
    if (!title)
        throw new Error('企业微信文档标题不能为空');
    if (!markdown.trim())
        throw new Error('企业微信文档内容不能为空');
    if (Buffer.byteLength(markdown, 'utf8') > 10 * 1024 * 1024) {
        throw new Error('企业微信文档内容超过 10 MB 限制');
    }
    const runtime = await (0, cliRuntime_1.resolveCliRuntimeForUse)(wecomIntegration.binaryName, wecomIntegration.npmPackage);
    if (!runtime)
        throw new Error('wecom-cli 未安装');
    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'office-raccoon-wecom-doc-'));
    const contentPath = path.join(tempDir, 'content.md');
    try {
        await fs.promises.writeFile(contentPath, markdown, 'utf8');
        const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, buildWecomCreateDocArgs(title, contentPath), { timeoutMs: 60_000 });
        if (code !== 0) {
            throw new Error(compactCliOutput(stderr || stdout) || `企业微信文档创建失败（退出码 ${code}）`);
        }
        return parseWecomCreateDocOutput(stdout || stderr);
    }
    finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}
// ── 飞书凭证手动写入 ─────────────────────────────────────────────────
async function configureLarkAppCredentials(runtime, appId, appSecret, brand = 'feishu') {
    if (!appId || !appSecret) {
        throw new Error('飞书手动配置需要 App ID 和 App Secret');
    }
    if (!isLikelyLarkAppId(appId)) {
        throw new Error('飞书 App ID 格式不正确，应类似 cli_xxxxxxxxxxxxxxxx');
    }
    const { stdout, stderr, code } = await (0, cliRuntime_1.runCli)(runtime, ['config', 'init', '--app-id', appId, '--brand', brand, '--app-secret-stdin'], { input: appSecret, timeoutMs: 30_000 });
    if (code !== 0) {
        throw new Error(compactCliOutput(stderr || stdout) || `飞书配置初始化失败（退出码 ${code}）`);
    }
}
exports.__test__ = {
    parseWecomAuthStatusOutputForTest: parseWecomAuthStatusOutput,
    buildWecomCredentialAuthArgsForTest: buildWecomCredentialAuthArgs,
    buildWecomCreateDocArgsForTest: buildWecomCreateDocArgs,
    parseWecomCreateDocOutputForTest: parseWecomCreateDocOutput,
    compactCliOutputForTest: compactCliOutput,
    isLarkBindSourceUnsupportedOutputForTest: isLarkBindSourceUnsupportedOutput,
    isLarkChannelConfigMissingOutputForTest: isLarkChannelConfigMissingOutput,
    isLarkAppNotExistErrorForTest: isLarkAppNotExistError,
    isLarkNotConfiguredErrorForTest: isLarkNotConfiguredError,
    isLarkNotConfiguredOutputForTest: isLarkNotConfiguredOutput,
    configureLarkAppCredentialsForTest: configureLarkAppCredentials,
    resetLarkLocalConfigForDisconnectForTest: resetLarkLocalConfigForDisconnect,
    withLarkUserIdentityForTest: withLarkUserIdentity,
    ensureLarkUserDefaultIdentityForTest: ensureLarkUserDefaultIdentity,
    shouldInitLarkConfigForTest: shouldInitLarkConfig,
    isLarkPendingApprovalErrorForTest: isLarkPendingApprovalError,
    getLarkPendingApprovalStatusForTest: getLarkPendingApprovalStatus,
    getLarkMediaInsertFileArgForTest: getLarkMediaInsertFileArg,
    buildLarkMarkdownCreateContentForTest: buildLarkMarkdownCreateContent,
    getLarkCreateDocResultForTest: getLarkCreateDocResult,
    larkInitialAuthArgsForTest: larkIntegration.authArgs,
    larkInitialAuthScopeForTest: LARK_INITIAL_AUTH_SCOPE,
};
//# sourceMappingURL=cliManager.js.map