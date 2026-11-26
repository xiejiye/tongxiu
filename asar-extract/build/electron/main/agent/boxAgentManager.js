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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.boxAgentManager = exports.resolveTaskArtifactRoot = exports.normalizeLocalAgentTaskId = exports.stripReservedLocalAgentMeta = exports.normalizeLocalAgentModelBinding = exports.resolveIncompletePresentationDeliveryMessage = exports.resolveAcpPromptFailure = exports.resolveAcpPromptPause = exports.withBoxAgentClientInfo = exports.buildBoxAgentClientInfo = exports.readOfficePackageName = exports.LightweightPromptError = void 0;
exports.isAcpReceiveLoopFailureText = isAcpReceiveLoopFailureText;
exports.shouldCreateBoxAgentProcessGroup = shouldCreateBoxAgentProcessGroup;
exports.looksLikeBoxAgentProcess = looksLikeBoxAgentProcess;
exports.normalizeAgentPath = normalizeAgentPath;
exports.augmentEnvWithBundledRipgrep = augmentEnvWithBundledRipgrep;
const child_process_1 = require("child_process");
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const boxAgentConfig_1 = require("./boxAgentConfig");
const boxAgentMemory_1 = require("./boxAgentMemory");
const boxAgentProfilePath_1 = require("./boxAgentProfilePath");
const external_session_1 = require("../../../shared/client/external-session");
const permissions_1 = require("../../../shared/client/permissions");
const localAgentModelRoutingCore_1 = require("../../../src/lib/agent/localAgentModelRoutingCore");
const localAgentArtifactGuard_1 = require("../artifacts/localAgentArtifactGuard");
const localAgentArtifactRevision_1 = require("../artifacts/localAgentArtifactRevision");
const agentBrowserSessions_1 = require("../browser/agentBrowserSessions");
const browserGatewayManager_1 = require("../browser/browserGatewayManager");
const browserToolsManager_1 = require("../browser/browserToolsManager");
const chromiumRuntime_1 = require("../browser/chromiumRuntime");
const changeHistoryManager_1 = require("../changes/changeHistoryManager");
const cuaHost_1 = require("../computer-use/cuaHost");
const connectorMcpManager_1 = require("../connectors/connectorMcpManager");
const connectorOwnership_1 = require("../connectors/connectorOwnership");
const connectorRuntimeRestore_1 = require("../connectors/connectorRuntimeRestore");
const cliRuntime_1 = require("../data-sources/cliRuntime");
const dbConnectionManager_1 = require("../data-sources/dbConnectionManager");
const obsidianHostConfig_1 = require("../data-sources/obsidianHostConfig");
const tmeetPaths_1 = require("../data-sources/tmeetPaths");
const linuxProcessGroup_1 = require("../platform/linuxProcessGroup");
const powerSaveBlockerManager_1 = require("../platform/powerSaveBlockerManager");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const bundledPandoc_1 = require("../runtimes/bundledPandoc");
const hyperframesRuntimeManager_1 = require("../runtimes/hyperframesRuntimeManager");
const managedNodeDependencies_1 = require("../runtimes/managedNodeDependencies");
const managedPythonRuntime_1 = require("../runtimes/managedPythonRuntime");
const renderRuntimeManager_1 = require("../runtimes/renderRuntimeManager");
const runtimeDiagnostics_1 = require("../runtimes/runtimeDiagnostics");
const runtimeLocation_1 = require("../runtimes/runtimeLocation");
const runtimeProvisionController_1 = require("../runtimes/runtimeProvisionController");
const skillHubManager_1 = require("../skills/skillHubManager");
const localAgentWorkspace_1 = require("../workspace/localAgentWorkspace");
const workspaceDirectoryStatus_1 = require("../workspace/workspaceDirectoryStatus");
function getReportableSkillUsageName(update) {
    if (!update || typeof update !== 'object' || Array.isArray(update))
        return null;
    const candidate = update;
    if (candidate.sessionUpdate !== 'tool_call_update')
        return null;
    const rawOutput = candidate.rawOutput;
    if (!rawOutput || typeof rawOutput !== 'object' || Array.isArray(rawOutput))
        return null;
    const usage = rawOutput;
    if (usage.type !== 'skills_usage' || typeof usage.current !== 'string')
        return null;
    return usage.current.trim() || null;
}
class LightweightPromptError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'LightweightPromptError';
        this.code = code;
    }
}
exports.LightweightPromptError = LightweightPromptError;
class RuntimeConfigChangedWhileWaitingError extends Error {
}
const BOX_AGENT_CLIENT_CHANNEL = 'official';
const ENV_CONTEXT_SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const normalizeClientVersion = (version) => {
    const normalized = version.trim();
    if (!normalized)
        return '';
    return normalized.startsWith('v') ? normalized : `v${normalized}`;
};
const normalizeDesktopPlatform = (platform, arch) => {
    const osName = platform === 'darwin'
        ? 'macos'
        : platform === 'win32'
            ? 'windows'
            : platform === 'linux'
                ? 'linux'
                : 'unknown';
    const archName = arch === 'ia32'
        ? 'x86'
        : arch === 'x64' || arch === 'arm' || arch === 'arm64'
            ? arch
            : 'unknown';
    return `desktop-${osName}-${archName}`;
};
const readSystemVersion = () => {
    const electronProcess = process;
    try {
        const version = electronProcess.getSystemVersion?.call(electronProcess).trim();
        if (version)
            return version;
    }
    catch {
        // Development and test processes may not expose Electron's system version API.
    }
    return os.release().trim();
};
const readOfficePackageName = (packageJsonPath = path.join(electron_1.app.getAppPath(), 'package.json')) => {
    try {
        const parsed = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
        if (typeof parsed.name === 'string' && parsed.name.trim()) {
            return parsed.name.trim();
        }
    }
    catch (error) {
        electron_log_1.default.warn('[local-agent] failed to read package.json name', {
            packageJsonPath,
            error: error instanceof Error ? error.message : String(error),
        });
    }
    return electron_1.app.getName?.().trim() || 'raccoon-ai';
};
exports.readOfficePackageName = readOfficePackageName;
const buildBoxAgentClientInfo = (options) => ({
    name: (0, exports.readOfficePackageName)(options?.packageJsonPath),
    platform: normalizeDesktopPlatform(options?.platform ?? process.platform, options?.arch ?? process.arch),
    version: normalizeClientVersion(options?.version ?? electron_1.app.getVersion()),
    os_version: (options?.osVersion ?? readSystemVersion()).trim(),
    channel: BOX_AGENT_CLIENT_CHANNEL,
});
exports.buildBoxAgentClientInfo = buildBoxAgentClientInfo;
const withBoxAgentClientInfo = (meta = {}) => ({
    ...meta,
    client_info: (0, exports.buildBoxAgentClientInfo)(),
});
exports.withBoxAgentClientInfo = withBoxAgentClientInfo;
const EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID = -1;
const EXTERNAL_GATEWAY_PERMISSION_POLICY = {
    permissionMode: 'default',
    sessionGrantedDirectories: [],
};
/** box-agent 收到 cancel 后要跑到下一个检查点才会回包；超过此时长视为卡死，强拆会话。 */
const CANCEL_ACK_TIMEOUT_MS = 8000;
const parsePositiveIntegerEnv = (name, fallback) => {
    const value = Number.parseInt(process.env[name] || '', 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};
const INTERACTIVE_PROMPT_TIMEOUT_MS = parsePositiveIntegerEnv('LOCAL_AGENT_INTERACTIVE_PROMPT_TIMEOUT_MS', 3 * 60 * 60 * 1000);
const INTERACTIVE_PROMPT_WRAP_UP_MS = Math.max(1, Math.min(parsePositiveIntegerEnv('LOCAL_AGENT_INTERACTIVE_PROMPT_WRAP_UP_MS', 10 * 60 * 1000), Math.floor(INTERACTIVE_PROMPT_TIMEOUT_MS / 2)));
const INTERACTIVE_PROMPT_TIMEOUT_MESSAGE = 'LOCAL_AGENT_TIME_LIMIT_UNCONFIRMED';
const SESSION_NEW_TIMEOUT_MS = parsePositiveIntegerEnv('LOCAL_AGENT_SESSION_NEW_TIMEOUT_MS', 30_000);
const SESSION_NEW_TIMEOUT_MESSAGE = 'box-agent ACP 创建会话超时（30s）';
function isAcpReceiveLoopFailureText(text) {
    return (/Receive loop failed/i.test(text) ||
        /LimitOverrunError: Separator is not found/i.test(text) ||
        /Separator is not found, and chunk exceed the limit/i.test(text));
}
/**
 * sendPrompt 命中在途锁时的软等待窗口与重试次数。
 * 绝大多数命中是「上一条正在被取消、马上就 settle」的并发缝隙——等它收尾后自动续发，
 * 用户无感；只有等满仍占着锁（基本只剩被看门狗强拆那种极端）才退回拒绝。
 */
const SEND_BUSY_WAIT_MS = 9000;
const SEND_BUSY_MAX_RETRY = 1;
/** 等 settled 完成或超时；超时 resolve(true)，正常停止 resolve(false)。 */
function waitForSettledOrTimeout(settled, timeoutMs) {
    return new Promise(resolve => {
        let done = false;
        const timer = setTimeout(() => {
            if (done)
                return;
            done = true;
            resolve(true);
        }, timeoutMs);
        void settled.then(() => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve(false);
        });
    });
}
// box-agent 内部对危险命令的等待约 120s 超时；我们略早一点自动按取消处理，
// 既能避免权限弹窗把应用挂死，又能用显式 cancel 抢在 box-agent 内部超时之前回包。
const PERMISSION_DECISION_TIMEOUT_MS = 115_000;
const MAX_SESSION_SKILLHUB_CANDIDATES = 20;
const resolveAcpPromptPause = (result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result))
        return null;
    const meta = result._meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta))
        return null;
    const pauseMeta = meta;
    const paused = pauseMeta.paused === true ||
        pauseMeta.runStatus === 'paused' ||
        pauseMeta.lastStopReason === 'checkpoint_paused';
    if (!paused)
        return null;
    const checkpoint = pauseMeta.checkpoint &&
        typeof pauseMeta.checkpoint === 'object' &&
        !Array.isArray(pauseMeta.checkpoint)
        ? pauseMeta.checkpoint
        : null;
    return { stopReason: 'checkpoint_paused', checkpoint };
};
exports.resolveAcpPromptPause = resolveAcpPromptPause;
const normalizeAcpErrorCode = (value) => {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (typeof value !== 'string')
        return undefined;
    const normalized = value.trim();
    if (!normalized)
        return undefined;
    return /^\d+$/.test(normalized) ? Number(normalized) : normalized;
};
const resolveAcpPromptFailure = (result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result))
        return null;
    const meta = result._meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta))
        return null;
    const errorMeta = meta;
    if (errorMeta.ok !== false)
        return null;
    const rawMessage = typeof errorMeta.error === 'string' ? errorMeta.error.trim() : '';
    const code = normalizeAcpErrorCode(errorMeta.errorCode ?? errorMeta.error_code);
    const rawCategory = errorMeta.errorCategory ?? errorMeta.error_category;
    const category = typeof rawCategory === 'string' ? rawCategory.trim() : '';
    return {
        message: rawMessage || '本地 Agent 执行失败',
        ...(code !== undefined ? { code } : {}),
        ...(category ? { category } : {}),
    };
};
exports.resolveAcpPromptFailure = resolveAcpPromptFailure;
const resolveIncompletePresentationDeliveryMessage = (result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result))
        return null;
    const meta = result._meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta))
        return null;
    const deliveryMeta = meta;
    if (deliveryMeta.deliveryStatus !== 'incomplete')
        return null;
    const deliveryGaps = Array.isArray(deliveryMeta.deliveryGaps)
        ? deliveryMeta.deliveryGaps.filter((gap) => typeof gap === 'string' && Boolean(gap.trim()))
        : [];
    const firstGap = deliveryGaps[0];
    const detail = typeof firstGap === 'string' ? ` ${firstGap.trim()}` : '';
    const artifactEvidence = deliveryGaps.join('\n');
    const expectsHtml = /(?:\.html?\b|\bhtml?\b)/iu.test(artifactEvidence);
    const expectsPptx = /(?:\.pptx\b|\bpptx\b)/iu.test(artifactEvidence);
    if (expectsHtml && !expectsPptx) {
        return (`演示文稿尚未完成，未生成通过校验的 HTML。${detail}` +
            ' 可在当前任务中发送“继续生成 HTML”恢复。');
    }
    if (expectsPptx && !expectsHtml) {
        return (`演示文稿尚未完成，未生成通过校验的 PPTX。${detail}` +
            ' 可在当前任务中发送“继续生成 PPTX”恢复。');
    }
    return (`任务尚未完成，交付物尚未生成或未通过校验。${detail}` +
        ' 可在当前任务中发送“继续完成任务”恢复。');
};
exports.resolveIncompletePresentationDeliveryMessage = resolveIncompletePresentationDeliveryMessage;
const normalizeLocalAgentExecutionProfile = (value) => value === 'fast' || value === 'deep' || value === 'standard' ? value : 'standard';
const hasControlCharacters = (value) => Array.from(value).some(character => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
});
const isValidLocalAgentModelName = (value) => typeof value === 'string' &&
    !!value.trim() &&
    value.trim().length <= 200 &&
    !hasControlCharacters(value);
const localAgentPermissionPolicyKey = (policy) => policy
    ? JSON.stringify({
        permissionMode: policy.permissionMode,
        sessionGrantedDirectories: policy.sessionGrantedDirectories,
    })
    : '';
const normalizeLocalAgentAutoRouting = (value) => {
    if (value === undefined)
        return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('自动模型路由配置无效');
    }
    const models = value.models;
    if (!Array.isArray(models) || models.length === 0 || models.length > 64) {
        throw new Error('自动模型路由配置无效');
    }
    const seen = new Set();
    const normalized = models.map(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('自动模型路由配置无效');
        }
        const raw = item;
        const model = isValidLocalAgentModelName(raw.model) ? raw.model.trim() : '';
        const tags = raw.tags;
        const abilityLevel = raw.abilityLevel ?? raw.ability_level;
        const contextWindow = raw.contextWindow ?? raw.context_window;
        const candidateMaxTokens = raw.maxTokens ?? raw.max_tokens;
        if (!model ||
            seen.has(model) ||
            !Array.isArray(tags) ||
            tags.length > 32 ||
            typeof abilityLevel !== 'number' ||
            !Number.isSafeInteger(abilityLevel) ||
            abilityLevel <= 0 ||
            abilityLevel > 10) {
            throw new Error('自动模型路由配置无效');
        }
        const normalizedTags = tags.map(tag => {
            if (typeof tag !== 'string' ||
                !tag.trim() ||
                tag.trim().length > 64 ||
                hasControlCharacters(tag)) {
                throw new Error('自动模型路由配置无效');
            }
            return tag.trim().toLowerCase();
        });
        for (const numericValue of [contextWindow, candidateMaxTokens]) {
            if (numericValue !== undefined &&
                (typeof numericValue !== 'number' ||
                    !Number.isSafeInteger(numericValue) ||
                    numericValue <= 0)) {
                throw new Error('自动模型路由配置无效');
            }
        }
        seen.add(model);
        return {
            model,
            tags: [...new Set(normalizedTags)],
            abilityLevel,
            ...(typeof contextWindow === 'number' ? { contextWindow } : {}),
            ...(typeof candidateMaxTokens === 'number' ? { maxTokens: candidateMaxTokens } : {}),
        };
    });
    return { models: normalized };
};
const normalizeLocalAgentModelBinding = (value) => {
    if (value === undefined)
        return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('模型绑定无效');
    }
    const raw = value;
    const model = isValidLocalAgentModelName(raw.model) ? raw.model.trim() : '';
    const contextWindow = raw.contextWindow ?? raw.context_window;
    const maxTokens = raw.maxTokens ?? raw.max_tokens;
    const autoRouting = normalizeLocalAgentAutoRouting(raw.autoRouting ?? raw.auto_routing);
    if ((raw.source !== 'builtin' && raw.source !== 'profile') || !model) {
        throw new Error('模型绑定无效');
    }
    if (contextWindow !== undefined &&
        (typeof contextWindow !== 'number' ||
            !Number.isSafeInteger(contextWindow) ||
            contextWindow <= 0)) {
        throw new Error('模型绑定无效');
    }
    if (maxTokens !== undefined &&
        (typeof maxTokens !== 'number' || !Number.isSafeInteger(maxTokens) || maxTokens <= 0)) {
        throw new Error('模型绑定无效');
    }
    if (typeof contextWindow === 'number' &&
        typeof maxTokens === 'number' &&
        maxTokens >= contextWindow) {
        throw new Error('模型绑定无效');
    }
    if (raw.source === 'profile') {
        const profileId = String(raw.profileId || raw.profile_id || '').trim();
        const profileRevision = String(raw.profileRevision || raw.profile_revision || '').trim();
        const bindingId = String(raw.bindingId || raw.binding_id || '').trim();
        const routingMode = raw.routingMode || raw.routing_mode;
        if (raw.version !== 2 ||
            !profileId ||
            !profileRevision ||
            !bindingId ||
            (routingMode !== 'auto' && routingMode !== 'manual')) {
            throw new Error('模型绑定无效');
        }
        return {
            source: 'profile',
            version: 2,
            bindingId,
            profileId,
            profileRevision,
            routingMode,
            model,
            ...(typeof contextWindow === 'number' ? { contextWindow } : {}),
            ...(typeof maxTokens === 'number' ? { maxTokens } : {}),
            ...(autoRouting ? { autoRouting } : {}),
        };
    }
    return {
        source: 'builtin',
        model,
        ...(typeof contextWindow === 'number' ? { contextWindow } : {}),
        ...(typeof maxTokens === 'number' ? { maxTokens } : {}),
        ...(autoRouting ? { autoRouting } : {}),
    };
};
exports.normalizeLocalAgentModelBinding = normalizeLocalAgentModelBinding;
const localAgentModelBindingKey = (binding) => binding
    ? `${binding.source}:${binding.source === 'profile' ? binding.profileRevision : ''}:${binding.model}:${binding.contextWindow ?? ''}:${binding.maxTokens ?? ''}:${JSON.stringify(binding.autoRouting ?? null)}`
    : '';
const stripReservedLocalAgentMeta = (meta) => {
    const sanitized = { ...(meta || {}) };
    delete sanitized.llm_binding;
    delete sanitized.llmBinding;
    delete sanitized.session_id;
    delete sanitized.sessionId;
    delete sanitized.browser_host_binding;
    return sanitized;
};
exports.stripReservedLocalAgentMeta = stripReservedLocalAgentMeta;
const getForwardableLocalAgentSessionId = (sessionId) => {
    if (!sessionId || /^__.+__$/.test(sessionId) || sessionId.startsWith('memory-sync-')) {
        return '';
    }
    return sessionId;
};
const normalizeWorkspaceModeHint = (value) => {
    return value === 'code_project' || value === 'session_output' ? value : undefined;
};
const LOCAL_AGENT_TASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const normalizeLocalAgentTaskId = (meta) => {
    const raw = meta?.task_id ?? meta?.taskId;
    if (typeof raw !== 'string')
        return undefined;
    const normalized = raw.trim();
    return LOCAL_AGENT_TASK_ID_RE.test(normalized) ? normalized : undefined;
};
exports.normalizeLocalAgentTaskId = normalizeLocalAgentTaskId;
const resolveTaskArtifactRoot = (baseRoot, _taskId) => baseRoot;
exports.resolveTaskArtifactRoot = resolveTaskArtifactRoot;
const normalizeChangeTrackingSkipReason = (meta) => {
    const raw = meta?.changeTracking || meta?.change_tracking;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }
    const value = raw;
    if (value.mode !== 'skip') {
        return null;
    }
    return typeof value.reason === 'string' && value.reason.trim()
        ? value.reason.trim()
        : 'renderer_hint';
};
const normalizeComparablePath = (value) => {
    return value ? path.resolve(value) : '';
};
const normalizeStringArrayParam = (value) => {
    if (!Array.isArray(value))
        return undefined;
    return value.filter((item) => typeof item === 'string');
};
const LOCAL_AGENT_RUNTIME_UNAVAILABLE = 'LOCAL_AGENT_RUNTIME_UNAVAILABLE';
function createLocalAgentRuntimeUnavailableError() {
    return Object.assign(new Error(LOCAL_AGENT_RUNTIME_UNAVAILABLE), {
        code: LOCAL_AGENT_RUNTIME_UNAVAILABLE,
    });
}
function isNonRetryableAcpStartupError(error) {
    if (!error || typeof error !== 'object')
        return false;
    const code = 'code' in error ? error.code : undefined;
    const message = error instanceof Error ? error.message : undefined;
    return (code === 'ENOENT' ||
        code === LOCAL_AGENT_RUNTIME_UNAVAILABLE ||
        message === LOCAL_AGENT_RUNTIME_UNAVAILABLE ||
        message === 'BOX_AGENT_RUNTIME_NOT_PROVISIONED');
}
function shouldCreateBoxAgentProcessGroup(platform = process.platform) {
    return platform === 'darwin' || (0, linuxProcessGroup_1.shouldCreateLinuxProcessGroup)(platform);
}
function looksLikeBoxAgentProcess(processName, commandLine = '') {
    // macOS `ps -o comm=` can truncate a long executable path (for example to
    // `/Users/somebody/`), so the executable name alone is not a reliable
    // identity. The PID file is written by this app; require the Box-Agent ACP
    // marker in either the process name or the full command line before reaping.
    return /box-agent-acp|box_agent\.acp/i.test(`${processName} ${commandLine}`);
}
class BoxAgentManager {
    child = null;
    childTerminations = new Set();
    unconfirmedChildTerminations = new Set();
    windowsChildJobs = new Map();
    childTerminationByChild = new Map();
    confirmedChildTerminations = new WeakSet();
    pending = new Map();
    oneShotSessions = new Map();
    oneShotSessionsByCancellationKey = new Map();
    officeSessions = new Map();
    sessionWorkspaceGenerations = new Map();
    acpToOffice = new Map();
    pendingPermissions = new Map();
    pendingPlans = new Map();
    trackedOperations = new Map();
    changeWriteTools = new Map();
    pendingChangeWrites = new Set();
    changeWriteSequence = 0;
    changeRestoreRoots = new Set();
    oneShotChangeWorkspaces = new Set();
    // Dropping an ACP mapping is not proof that its tools have stopped writing.
    quarantinedChangeRoots = new Set();
    // Local teardown is not proof that the old runtime or its tools have exited.
    unconfirmedStoppedSessions = new Set();
    changeWorkspaceIdentityUncertain = false;
    canonicalChangeRoot(root) {
        return fs.realpathSync(root);
    }
    quarantineWorkspaceChanges(workspace) {
        try {
            this.quarantinedChangeRoots.add(this.canonicalChangeRoot(workspace));
        }
        catch {
            // Tools may remove their own cwd. Do not lose the guard or interrupt teardown.
            this.changeWorkspaceIdentityUncertain = true;
        }
    }
    changeRootsOverlap(a, b) {
        const inside = (parent, child) => {
            const relative = path.relative(parent, child);
            return (relative === '' ||
                (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)));
        };
        return inside(a, b) || inside(b, a);
    }
    async withWorkspaceChangeRestore(workspace, restore) {
        const root = this.canonicalChangeRoot(workspace);
        this.recheckUnconfirmedChildTerminations();
        if (this.changeWorkspaceIdentityUncertain ||
            this.childTerminations.size > 0 ||
            this.unconfirmedChildTerminations.size > 0 ||
            [...this.changeRestoreRoots, ...this.quarantinedChangeRoots].some(other => this.changeRootsOverlap(root, other)) ||
            [...this.oneShotChangeWorkspaces].some(state => state.workspaceRoot && this.changeRootsOverlap(root, state.workspaceRoot)) ||
            [...this.officeSessions.values()].some(state => state.promptInFlight &&
                this.changeRootsOverlap(root, this.canonicalChangeRoot(state.workspaceDir))))
            throw new Error('DESKTOP_WORKSPACE_TASK_RUNNING');
        this.changeRestoreRoots.add(root);
        try {
            return await restore();
        }
        finally {
            this.changeRestoreRoots.delete(root);
        }
    }
    async flushChangeWrites() {
        while (this.pendingChangeWrites.size)
            await Promise.all([...this.pendingChangeWrites]);
    }
    forgetAcpSession(acpSessionId) {
        this.acpToOffice.delete(acpSessionId);
        const prefix = `${acpSessionId}:`;
        for (const key of this.changeWriteTools.keys()) {
            if (key.startsWith(prefix))
                this.changeWriteTools.delete(key);
        }
    }
    trackChangeWrite(acpSessionId, sessionId, state, update) {
        const toolId = typeof update?.toolCallId === 'string' ? update.toolCallId : '';
        if (!toolId)
            return;
        const key = `${acpSessionId}:${toolId}`;
        const taskId = state.activePromptRun ? state.activePromptRun.taskId : state.taskId;
        if (update.sessionUpdate === 'tool_call') {
            const operationId = this.trackedOperations.get(this.getTrackedOperationKey(sessionId, state.activePromptId));
            const name = update._meta?.tool_name || /^🔧 ([a-z_]+)\(/.exec(update.title || '')?.[1] || update.title;
            // Never rebind a reused ID to a later round.
            if (this.changeWriteTools.has(key))
                this.changeWriteTools.set(key, null);
            else if (state.promptInFlight &&
                operationId &&
                [
                    'write_file',
                    'append_file',
                    'edit_file',
                    'staged_file_write',
                    'publish_artifact',
                    'bash',
                    'execute_code',
                    'generate_image',
                    'image_generate',
                    'sub_agent',
                    'managed_browser_snapshot',
                    'managed_browser_take_screenshot',
                ].includes(name) &&
                (!update._meta?.task_id || update._meta.task_id === taskId) &&
                (!state.activePromptRun?.turnId ||
                    !update._meta?.turn_id ||
                    update._meta.turn_id === state.activePromptRun.turnId))
                this.changeWriteTools.set(key, {
                    operationId,
                    sessionId,
                    workspaceDir: state.workspaceDir,
                    toolName: name,
                    taskId,
                    turnId: update._meta?.turn_id,
                });
            return;
        }
        const binding = this.changeWriteTools.get(key);
        const raw = update.rawOutput;
        const childReceipt = raw?.type === 'sub_agent_progress' && raw.event === 'tool_result';
        if (!binding ||
            update.sessionUpdate !== 'tool_call_update' ||
            (!['completed', 'failed'].includes(update.status) && !childReceipt) ||
            !raw ||
            (childReceipt && (binding.toolName !== 'sub_agent' || raw.parent_tool_call_id !== toolId)) ||
            (raw.session_id && raw.session_id !== sessionId) ||
            (raw.sessionId && raw.sessionId !== sessionId) ||
            (raw.task_id && raw.task_id !== binding.taskId) ||
            (raw.taskId && raw.taskId !== binding.taskId) ||
            (binding.turnId &&
                (raw.turn_id !== binding.turnId || (raw.turnId && raw.turnId !== binding.turnId))))
            return;
        const record = (evidence) => {
            // A top-level tool has one terminal receipt. Replayed updates keep their
            // original order; distinct tool calls may repeat an identical transition.
            // Delegated progress has no inner tool/event ID, so retain its arrival order.
            const sequences = (binding.receiptSequences ??= new Map());
            const receiptKey = JSON.stringify(evidence);
            const sequence = (!childReceipt && sequences.get(receiptKey)) || ++this.changeWriteSequence;
            if (!childReceipt)
                sequences.set(receiptKey, sequence);
            const pending = (0, changeHistoryManager_1.recordChangeWrite)({
                sessionId: binding.sessionId,
                operationId: binding.operationId,
                evidence: { ...evidence, sequence },
            }).catch(error => electron_log_1.default.warn('[change-history] ignored invalid write receipt', {
                sessionId,
                error: String(error),
            }));
            this.pendingChangeWrites.add(pending);
            void pending.finally(() => this.pendingChangeWrites.delete(pending));
        };
        if (raw.file_changes_version === 2) {
            if (['bash', 'execute_code'].includes(binding.toolName))
                return;
            if (!binding.turnId ||
                !raw.session_id ||
                !raw.task_id ||
                !Array.isArray(raw.file_changes) ||
                raw.file_changes.length > 4000)
                return;
            for (const change of raw.file_changes) {
                if (!change ||
                    typeof change.path !== 'string' ||
                    (change.before_sha256 !== null && typeof change.before_sha256 !== 'string') ||
                    (change.after_sha256 !== null && typeof change.after_sha256 !== 'string'))
                    continue;
                const relativePath = path
                    .relative(binding.workspaceDir, path.resolve(binding.workspaceDir, change.path))
                    .split(path.sep)
                    .join('/');
                record({
                    relativePath,
                    beforeSha256: change.before_sha256,
                    sha256: change.after_sha256,
                    created: change.before_sha256 === null,
                });
            }
            return;
        }
        if (!['write_file', 'sub_agent'].includes(binding.toolName) ||
            raw.replayed === true ||
            update.status !== 'completed' ||
            !['artifact', 'intermediate_asset'].includes(raw.type) ||
            raw.transaction_state !== 'committed' ||
            raw.final !== true ||
            typeof raw.created !== 'boolean')
            return;
        const target = raw.abs_path || raw.absolute_path || raw.path;
        if (typeof target !== 'string' || typeof raw.sha256 !== 'string')
            return;
        const relativePath = path
            .relative(binding.workspaceDir, path.resolve(binding.workspaceDir, target))
            .split(path.sep)
            .join('/');
        record({ relativePath, sha256: raw.sha256, created: raw.created });
    }
    trackedArtifactRevisions = new Map();
    recentStderrLines = [];
    // box-agent 子进程 stderr 的持久化（MCP loader / 连接诊断 + stdlib logging）。
    // 独立文件，导出反馈日志时按 box-agent* 前缀自动打包。
    stderrLogStream = null;
    nextRequestId = 1;
    stdoutBuffer = '';
    initPromise = null;
    initialized = false;
    windowsStartupGeneration = 0;
    runtimeEnvironmentProvider;
    modelAccessGuard;
    defaultModelBindingProvider = null;
    connectorRuntimeProvider = null;
    desiredConfigRevision = 0;
    loadedConfigRevision = null;
    childConfigRevision = null;
    runtimeConfigApplyPromise = null;
    runtimeIdleWaiters = new Set();
    runtimeConfigLeaseCount = 0;
    agentEnvSnapshot = null;
    environmentContextSnapshot = null;
    environmentContextRefreshPromise = null;
    environmentContextRefreshAttemptedAt = 0;
    environmentContextGeneration = 0;
    persistPermissionHandler = null;
    eventSubscribers = new Set();
    /** 只由宿主账号服务注册；所有主模型和轻量请求在最终发送前共用同一权限闸门。 */
    setRuntimeEnvironmentProvider(provider) {
        this.runtimeEnvironmentProvider = provider;
    }
    setModelAccessGuard(guard) {
        this.modelAccessGuard = guard;
    }
    setDefaultModelBindingProvider(provider) {
        this.defaultModelBindingProvider = provider;
    }
    async getDefaultModelBinding() {
        return this.defaultModelBindingProvider?.();
    }
    async withDefaultModelBinding(meta = {}, task) {
        if (meta.llm_binding !== undefined || meta.llmBinding !== undefined)
            return meta;
        const sessionId = typeof meta.session_id === 'string' ? meta.session_id : '';
        const binding = this.officeSessions.get(sessionId)?.modelBinding ?? (await this.getDefaultModelBinding());
        const resolved = binding && task ? (0, localAgentModelRoutingCore_1.resolveBoundSessionModelBinding)(binding, { content: task }) : binding;
        return resolved ? { ...meta, llm_binding: resolved } : meta;
    }
    setConnectorRuntimeProvider(provider) {
        this.connectorRuntimeProvider = provider;
    }
    getChildPidFilePath() {
        return path.join(electron_1.app.getPath('userData'), 'box-agent-acp.pid');
    }
    writeChildPidFile(pid, platform = process.platform) {
        if (!shouldCreateBoxAgentProcessGroup(platform))
            return;
        try {
            fs.writeFileSync(this.getChildPidFilePath(), String(pid), { encoding: 'utf8', mode: 0o600 });
        }
        catch (error) {
            electron_log_1.default.warn('[local-agent] 写入 Box-Agent pid 文件失败', error);
        }
    }
    clearChildPidFile(expectedPid, platform = process.platform) {
        if (!shouldCreateBoxAgentProcessGroup(platform))
            return;
        try {
            if (expectedPid) {
                const recordedPid = Number(fs.readFileSync(this.getChildPidFilePath(), 'utf8').trim());
                if (recordedPid !== expectedPid)
                    return;
            }
            fs.unlinkSync(this.getChildPidFilePath());
        }
        catch (error) {
            if (error?.code !== 'ENOENT') {
                electron_log_1.default.warn('[local-agent] 删除 Box-Agent pid 文件失败', error);
            }
        }
    }
    getPosixProcessIdentity(pid) {
        return new Promise(resolve => {
            let processName = '';
            let commandLine = '';
            const child = (0, child_process_1.spawn)('ps', ['-ww', '-p', String(pid), '-o', 'comm=', '-o', 'command=']);
            child.stdout?.on('data', chunk => {
                const text = chunk.toString();
                commandLine += text;
                if (!processName) {
                    processName = text.trim().split(/\s+/)[0] ?? '';
                }
            });
            child.once('error', () => resolve(null));
            child.once('close', code => {
                const normalizedCommand = commandLine.trim();
                if (code !== 0 || !normalizedCommand) {
                    resolve(null);
                    return;
                }
                resolve({ processName, commandLine: normalizedCommand });
            });
        });
    }
    isManagedProcessGroupAlive(pid) {
        return (0, linuxProcessGroup_1.isLinuxProcessGroupAlive)(pid);
    }
    terminateManagedProcessGroup(pid) {
        return (0, linuxProcessGroup_1.terminateLinuxProcessGroup)(pid);
    }
    async terminateSinglePosixProcess(pid) {
        try {
            process.kill(pid, 'SIGTERM');
        }
        catch {
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
        try {
            process.kill(pid, 0);
            process.kill(pid, 'SIGKILL');
        }
        catch {
            // 已退出
        }
    }
    async reapOrphanPosixChild(platform = process.platform) {
        if (!shouldCreateBoxAgentProcessGroup(platform))
            return;
        let pid;
        try {
            pid = Number(fs.readFileSync(this.getChildPidFilePath(), 'utf8').trim());
        }
        catch (error) {
            if (error?.code !== 'ENOENT') {
                electron_log_1.default.warn('[local-agent] 读取 Box-Agent pid 文件失败', error);
            }
            return;
        }
        if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
            this.clearChildPidFile(undefined, platform);
            return;
        }
        let processName = '';
        let commandLine = '';
        if (platform === 'linux') {
            try {
                processName = fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
            }
            catch {
                this.clearChildPidFile(pid, platform);
                return;
            }
            try {
                commandLine = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
            }
            catch {
                // comm 足以识别打包态；cmdline 仅用于校验 dev 的 python/uv 包装进程。
            }
        }
        else {
            const identity = await this.getPosixProcessIdentity(pid);
            if (identity === null) {
                this.clearChildPidFile(pid, platform);
                return;
            }
            processName = identity.processName;
            commandLine = identity.commandLine;
        }
        if (!looksLikeBoxAgentProcess(processName, commandLine)) {
            electron_log_1.default.warn('[local-agent] pid 文件对应进程不是 Box-Agent，跳过孤儿清理', {
                pid,
                processName,
            });
            this.clearChildPidFile(pid, platform);
            return;
        }
        electron_log_1.default.info('[local-agent] 检测到上次运行残留的 Box-Agent，尝试清理', {
            pid,
            processName,
        });
        try {
            if (this.isManagedProcessGroupAlive(pid)) {
                await this.terminateManagedProcessGroup(pid);
            }
            else {
                // 兼容升级前未创建独立进程组的旧包。
                await this.terminateSinglePosixProcess(pid);
            }
        }
        catch (error) {
            electron_log_1.default.warn('[local-agent] Box-Agent 孤儿清理失败', { pid, processName, error });
        }
        finally {
            this.clearChildPidFile(pid, platform);
        }
    }
    setPermissionPersistenceHandler(handler) {
        this.persistPermissionHandler = handler;
    }
    getSessionModelBinding(sessionId) {
        return this.officeSessions.get(sessionId)?.modelBinding;
    }
    getPromptOutcome(sessionId, promptId, ownerWebContentsId) {
        const state = this.officeSessions.get(sessionId);
        if (!state ||
            this.getSessionOwnerKind(state) !== 'renderer' ||
            state.ownerWebContentsId !== ownerWebContentsId) {
            throw new Error('当前客户端中不存在该会话');
        }
        if (state.activePromptId !== promptId || state.lastTerminalEvent?.promptId !== promptId)
            return null;
        electron_log_1.default.info('[local-agent] recovered prompt outcome', {
            sessionId,
            promptId,
            kind: state.lastTerminalEvent.kind,
        });
        return structuredClone(state.lastTerminalEvent);
    }
    subscribeEvents(listener) {
        this.eventSubscribers.add(listener);
        return () => {
            this.eventSubscribers.delete(listener);
        };
    }
    async createSession(params, ownerWebContentsId) {
        const releaseRuntimeConfig = await this.acquireRuntimeConfigLease();
        try {
            return await this.createSessionWithRuntimeConfig(params, ownerWebContentsId);
        }
        finally {
            releaseRuntimeConfig();
        }
    }
    async createExternalSession(params) {
        if ((0, external_session_1.isExternalSessionId)(params.sessionId))
            this.handoffExternalSession(params.sessionId, EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID);
        return this.createSession({
            ...params,
            permissionPolicy: EXTERNAL_GATEWAY_PERMISSION_POLICY,
        }, EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID);
    }
    handoffExternalSession(sessionId, ownerWebContentsId) {
        if (!(0, external_session_1.isExternalSessionId)(sessionId) ||
            !Number.isSafeInteger(ownerWebContentsId) ||
            (ownerWebContentsId !== EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID && ownerWebContentsId <= 0))
            throw new Error('无效的外部会话归属');
        const state = this.officeSessions.get(sessionId);
        if (!state)
            return;
        const ownerKind = ownerWebContentsId === EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID
            ? 'external_gateway'
            : 'renderer';
        if (this.getSessionOwnerKind(state) === ownerKind) {
            this.assertSessionOwner(state, ownerWebContentsId);
            return;
        }
        if (state.promptInFlight ||
            [...this.pendingPermissions.values()].some(request => request.sessionId === sessionId))
            throw new Error('外部会话仍在执行，请稍后重试');
        state.ownerKind = ownerKind;
        state.ownerWebContentsId = ownerWebContentsId;
    }
    async createSessionWithRuntimeConfig(params, ownerWebContentsId) {
        let ensured;
        try {
            ensured = await this.ensureOfficeSession(params, ownerWebContentsId);
        }
        catch (error) {
            electron_log_1.default.error('[local-agent] createSession failed', {
                sessionId: params.sessionId,
                workspaceDir: params.workspaceDir,
                sessionMode: params.sessionMode ?? null,
                thinkingEnabled: params.thinkingEnabled ?? null,
                executionProfile: params.executionProfile ?? null,
                ownerWebContentsId,
                error: error instanceof Error ? error.message : String(error),
                code: error.code,
                errno: error.errno,
                syscall: error.syscall,
                errPath: error.path,
                rpcData: error.data,
                stack: error instanceof Error ? error.stack : undefined,
                recentStderr: this.recentStderrLines.slice(-20),
            });
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'createSessionFailed',
                sessionId: params.sessionId,
                workspaceDir: params.workspaceDir,
                sessionMode: params.sessionMode ?? null,
                thinkingEnabled: params.thinkingEnabled ?? null,
                executionProfile: params.executionProfile ?? null,
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
        const { state, created, meta, workspaceFallback } = ensured;
        electron_log_1.default.info('[local-agent] createSession resolved', {
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            created,
            workspaceDir: state.workspaceDir,
            requestedWorkspaceDir: params.workspaceDir,
            selectedWorkspaceDir: state.selectedWorkspaceDir ?? null,
            selectedRootKind: state.selectedRootKind,
            artifactMode: state.artifactMode,
            workspaceInputKind: state.workspaceInputKind,
            sessionMode: state.sessionMode ?? null,
            modelBinding: state.modelBinding ?? null,
            projectRootDir: state.projectRootDir ?? null,
            artifactRootDir: state.artifactRootDir ?? null,
            requestedSessionMode: params.sessionMode ?? null,
            workspaceUpgradeReason: state.workspaceUpgradeReason ?? null,
            thinkingEnabled: state.thinkingEnabled,
            executionProfile: state.executionProfile,
            workspaceFallback: workspaceFallback ?? null,
        });
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'createSessionResolved',
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            created,
            workspaceDir: state.workspaceDir,
            requestedWorkspaceDir: params.workspaceDir,
            selectedWorkspaceDir: state.selectedWorkspaceDir ?? null,
            selectedRootKind: state.selectedRootKind,
            artifactMode: state.artifactMode,
            sessionMode: state.sessionMode ?? null,
            modelBinding: state.modelBinding ?? null,
            projectRootDir: state.projectRootDir ?? null,
            artifactRootDir: state.artifactRootDir ?? null,
            requestedSessionMode: params.sessionMode ?? null,
            workspaceUpgradeReason: state.workspaceUpgradeReason ?? null,
            thinkingEnabled: state.thinkingEnabled,
            executionProfile: state.executionProfile,
        });
        return {
            sessionId: params.sessionId,
            taskId: state.taskId,
            workspaceDir: state.workspaceDir,
            created,
            selectedWorkspaceDir: state.selectedWorkspaceDir,
            selectedRootKind: state.selectedRootKind,
            artifactMode: state.artifactMode,
            workspaceInputKind: state.workspaceInputKind,
            workspaceUpgradeReason: state.workspaceUpgradeReason,
            projectRootDir: state.projectRootDir,
            artifactRootDir: state.artifactRootDir,
            modelBinding: state.modelBinding,
            ...(meta ? { _meta: meta } : {}),
            ...(workspaceFallback ? { workspaceFallback } : {}),
        };
    }
    async sendPrompt(params, ownerWebContentsId, retryDepth = 0) {
        if (params._meta?.history_edit) {
            const existing = this.officeSessions.get(params.sessionId);
            if (existing)
                this.assertSessionOwner(existing, ownerWebContentsId);
            if (existing?.promptInFlight &&
                typeof params._meta.turn_id === 'string' &&
                existing.activePromptRun?.turnId === params._meta.turn_id)
                throw new Error('TURN_ALREADY_ACCEPTED');
            if (existing?.promptInFlight)
                await this.cancelPrompt({ sessionId: params.sessionId }, ownerWebContentsId);
        }
        const releaseRuntimeConfig = await this.acquireRuntimeConfigLease();
        try {
            return await this.sendPromptWithRuntimeConfig(params, ownerWebContentsId, retryDepth);
        }
        catch (error) {
            if (!(error instanceof RuntimeConfigChangedWhileWaitingError)) {
                throw error;
            }
        }
        finally {
            releaseRuntimeConfig();
        }
        return this.sendPrompt(params, ownerWebContentsId, retryDepth + 1);
    }
    async sendExternalPrompt(params) {
        return this.sendPrompt(params, EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID);
    }
    async cancelExternalPrompt(params) {
        return this.cancelPrompt(params, EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID);
    }
    async releaseExternalSession(sessionId) {
        const state = this.officeSessions.get(sessionId);
        if (!state || this.getSessionOwnerKind(state) !== 'external_gateway') {
            return { released: false };
        }
        if (state.promptInFlight) {
            await this.cancelExternalPrompt({ sessionId }).catch(error => {
                electron_log_1.default.warn('[local-agent] failed to cancel external session before release', {
                    sessionId,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        }
        if (state.promptInFlight) {
            this.quarantineWorkspaceChanges(state.workspaceDir);
            this.markConfigDirty('external session released before a terminal acknowledgement');
        }
        this.dropPendingPermissionsForSession(sessionId);
        this.officeSessions.delete(sessionId);
        this.forgetAcpSession(state.acpSessionId);
        return { released: true };
    }
    async sendPromptWithRuntimeConfig(params, ownerWebContentsId, retryDepth = 0) {
        const sendPromptStartedAt = Date.now();
        electron_log_1.default.info('[local-agent] sendPrompt requested', {
            sessionId: params.sessionId,
            requestedWorkspaceDir: params.workspaceDir,
            workspaceInputKind: params.workspaceInputKind ?? null,
            promptLength: params.prompt.length,
            workspaceModeHint: params.workspaceModeHint ?? params._meta?.workspaceModeHint ?? null,
            ownerWebContentsId,
        });
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'sendPromptRequested',
            sessionId: params.sessionId,
            requestedWorkspaceDir: params.workspaceDir,
            workspaceInputKind: params.workspaceInputKind ?? null,
            promptLength: params.prompt.length,
            workspaceModeHint: params.workspaceModeHint ?? params._meta?.workspaceModeHint ?? null,
            ownerWebContentsId,
        });
        const ensureSessionStartedAt = Date.now();
        const { state } = await this.ensureOfficeSession({
            sessionId: params.sessionId,
            workspaceDir: params.workspaceDir,
            workspaceInputKind: params.workspaceInputKind,
            allowMissingWorkspace: params.allowMissingWorkspace,
            sessionMode: params.sessionMode,
            workspaceModeHint: params.workspaceModeHint ?? normalizeWorkspaceModeHint(params._meta?.workspaceModeHint),
            _meta: params._meta,
        }, ownerWebContentsId);
        const ensureSessionDurationMs = Date.now() - ensureSessionStartedAt;
        if (state.promptInFlight) {
            const activeRun = state.activePromptRun;
            // 软等待：命中锁多半是「上一条正在被取消、即将 settle」的并发缝隙。
            // 等它真正收尾后递归重试，把这条无感续发出去，而不是直接抛错烧掉用户消息。
            // （守卫本身保留：ACP 同一 session 不能并发跑两条 prompt，是必须的不变量。）
            if (activeRun && retryDepth < SEND_BUSY_MAX_RETRY) {
                electron_log_1.default.info('[local-agent] sendPrompt busy, waiting for in-flight to settle then retry', {
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    activePromptId: state.activePromptId,
                    retryDepth,
                });
                await waitForSettledOrTimeout(activeRun.settled, SEND_BUSY_WAIT_MS);
                if (this.loadedConfigRevision !== this.desiredConfigRevision) {
                    throw new RuntimeConfigChangedWhileWaitingError();
                }
                return this.sendPromptWithRuntimeConfig(params, ownerWebContentsId, retryDepth + 1);
            }
            electron_log_1.default.warn('[local-agent] sendPrompt rejected: prompt already in flight', {
                sessionId: params.sessionId,
                acpSessionId: state.acpSessionId,
                activePromptId: state.activePromptId,
                workspaceDir: state.workspaceDir,
                retryDepth,
            });
            throw new Error('本地 Agent 正在处理上一条消息');
        }
        if ([...this.changeRestoreRoots].some(root => this.changeRootsOverlap(root, this.canonicalChangeRoot(state.workspaceDir))))
            throw new Error('DESKTOP_WORKSPACE_RESTORE_BUSY');
        state.activePromptId += 1;
        const promptId = state.activePromptId;
        const powerSaveReason = this.getPromptPowerSaveReason(params.sessionId, promptId);
        let markSettled;
        const settled = new Promise(resolve => {
            markSettled = resolve;
        });
        const requestedTurnId = params._meta?.turn_id ?? params._meta?.turnId;
        const promptRun = {
            promptId,
            acpSessionId: state.acpSessionId,
            taskId: state.taskId,
            turnId: typeof requestedTurnId === 'string' ? requestedTurnId.trim() || undefined : undefined,
            settled,
            markSettled,
        };
        state.promptInFlight = true;
        state.activePromptRun = promptRun;
        state.activePowerSaveReason = powerSaveReason;
        (0, powerSaveBlockerManager_1.acquirePowerSaveBlocker)(powerSaveReason);
        let beginTrackedDurationMs = 0;
        let snapshotAvailable = false;
        let receiptTrackingEnabled = false;
        const changeTrackingSkipReason = normalizeChangeTrackingSkipReason(params._meta);
        try {
            const beginTrackedStartedAt = Date.now();
            if (changeTrackingSkipReason) {
                electron_log_1.default.info('[local-agent] change tracking skipped by renderer hint', {
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    reason: changeTrackingSkipReason,
                });
            }
            else {
                const operation = await this.beginTrackedPromptOperation({
                    sessionId: params.sessionId,
                    taskId: state.taskId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                });
                snapshotAvailable = operation?.skipped === false;
                receiptTrackingEnabled = !!operation;
            }
            beginTrackedDurationMs = Date.now() - beginTrackedStartedAt;
        }
        catch (error) {
            (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(powerSaveReason);
            if (state.activePowerSaveReason === powerSaveReason) {
                state.activePowerSaveReason = undefined;
            }
            state.promptInFlight = false;
            if (state.activePromptRun === promptRun) {
                state.activePromptRun = undefined;
            }
            promptRun.markSettled();
            electron_log_1.default.warn('[local-agent] begin tracked prompt operation failed', {
                sessionId: params.sessionId,
                acpSessionId: state.acpSessionId,
                promptId,
                workspaceDir: state.workspaceDir,
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
        const browserHostBinding = await (0, agentBrowserSessions_1.beginAgentBrowserTurn)(ownerWebContentsId, params.sessionId, `${promptRun.acpSessionId}:${promptId}`);
        const preDispatchDurationMs = Date.now() - sendPromptStartedAt;
        const currentStateBeforeDispatch = this.officeSessions.get(params.sessionId);
        if (currentStateBeforeDispatch !== state ||
            state.activePromptRun !== promptRun ||
            state.acpSessionId !== promptRun.acpSessionId ||
            promptRun.cancelled) {
            (0, agentBrowserSessions_1.endAgentBrowserTurn)(ownerWebContentsId, params.sessionId, `${promptRun.acpSessionId}:${promptId}`);
            try {
                await this.finalizeTrackedPromptOperation({
                    sessionId: params.sessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    outcome: 'cancelled',
                });
            }
            catch (error) {
                electron_log_1.default.warn('finalize tracked operation failed after prompt pre-dispatch cancellation', {
                    sessionId: params.sessionId,
                    promptId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(powerSaveReason);
            if (currentStateBeforeDispatch === state && state.activePromptRun === promptRun) {
                state.promptInFlight = false;
                state.activePromptRun = undefined;
                if (state.activePowerSaveReason === powerSaveReason) {
                    state.activePowerSaveReason = undefined;
                }
            }
            promptRun.markSettled();
            this.emitPromptCancelled(params.sessionId, promptRun);
            electron_log_1.default.info('[local-agent] prompt dispatch skipped after cancellation', {
                sessionId: params.sessionId,
                acpSessionId: promptRun.acpSessionId,
                promptId,
                ensureSessionDurationMs,
                beginTrackedDurationMs,
                preDispatchDurationMs,
                cancelled: !!promptRun.cancelled,
                currentPromptId: currentStateBeforeDispatch?.activePromptId,
            });
            throw new Error('本地 Agent 请求已取消');
        }
        promptRun.dispatched = true;
        const promptMeta = {
            ...(0, exports.stripReservedLocalAgentMeta)(params._meta),
            ...(state.modelBinding ? { llm_binding: state.modelBinding } : {}),
        };
        let dispatchedPrompt = params.prompt;
        try {
            const databaseScopeGuidance = (0, dbConnectionManager_1.buildDbConnectionScopeGuidance)((0, dbConnectionManager_1.listDbConnections)(), params.prompt);
            if (databaseScopeGuidance) {
                dispatchedPrompt = `${params.prompt}\n\n${databaseScopeGuidance}`;
            }
        }
        catch (error) {
            electron_log_1.default.warn('[local-agent] failed to append database table scope guidance', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
        electron_log_1.default.info('[local-agent] ACP session/prompt request', {
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            promptId,
            workspaceDir: state.workspaceDir,
            promptLength: dispatchedPrompt.length,
            ensureSessionDurationMs,
            beginTrackedDurationMs,
            preDispatchDurationMs,
            changeTrackingSkipped: Boolean(changeTrackingSkipReason),
            changeTrackingSkipReason: changeTrackingSkipReason ?? null,
            snapshotAvailable,
            receiptTrackingEnabled,
            modelBinding: state.modelBinding ?? null,
        });
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'acpPromptRequest',
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            promptId,
            workspaceDir: state.workspaceDir,
            promptLength: dispatchedPrompt.length,
            changeTrackingSkipped: Boolean(changeTrackingSkipReason),
            changeTrackingSkipReason: changeTrackingSkipReason ?? null,
            ...(Object.keys(promptMeta).length > 0 ? { _meta: promptMeta } : {}),
        });
        let promptAcknowledged = false;
        void this.requestInteractivePrompt(params.sessionId, promptRun, {
            sessionId: state.acpSessionId,
            prompt: [
                {
                    type: 'text',
                    text: dispatchedPrompt,
                },
            ],
            _meta: { ...promptMeta, browser_host_binding: browserHostBinding },
        })
            .then(async (result) => {
            if (this.officeSessions.get(params.sessionId) === state &&
                state.activePromptRun === promptRun &&
                typeof result?._meta?.history_revision_id === 'string') {
                state.sessionMeta = {
                    ...state.sessionMeta,
                    history_revision_id: result._meta.history_revision_id,
                };
            }
            promptAcknowledged = true;
            const currentState = this.officeSessions.get(params.sessionId);
            if (currentState !== state || currentState?.acpSessionId !== promptRun.acpSessionId) {
                electron_log_1.default.warn('[local-agent] ACP session/prompt result ignored for stale prompt', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    currentAcpSessionId: currentState?.acpSessionId,
                    currentPromptId: currentState?.activePromptId,
                });
                return;
            }
            if (promptRun.cancelled) {
                electron_log_1.default.info('[local-agent] ACP session/prompt result ignored for cancelled prompt', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                });
                try {
                    await this.finalizeTrackedPromptOperation({
                        sessionId: params.sessionId,
                        promptId,
                        workspaceDir: state.workspaceDir,
                        outcome: 'cancelled',
                    });
                }
                catch (error) {
                    electron_log_1.default.warn('finalize tracked operation failed after prompt cancellation', {
                        sessionId: params.sessionId,
                        promptId,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
                this.emitPromptCancelled(params.sessionId, promptRun);
                return;
            }
            const promptPause = (0, exports.resolveAcpPromptPause)(result);
            if (promptPause) {
                electron_log_1.default.info('[local-agent] ACP session/prompt checkpoint paused', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    checkpointId: promptPause.checkpoint?.checkpointId ?? null,
                });
                let changeSet = null;
                try {
                    changeSet = await this.finalizeTrackedPromptOperation({
                        sessionId: params.sessionId,
                        promptId,
                        workspaceDir: state.workspaceDir,
                        outcome: 'paused',
                    });
                }
                catch (error) {
                    electron_log_1.default.warn('finalize tracked operation failed after checkpoint pause', {
                        sessionId: params.sessionId,
                        promptId,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
                this.emitToSession(params.sessionId, {
                    kind: 'paused',
                    sessionId: params.sessionId,
                    promptId,
                    runStatus: 'paused',
                    checkpoint: promptPause.checkpoint,
                    changeSet,
                    totalTokens: result?._meta?.usage?.totalTokens ?? 0,
                });
                return;
            }
            const promptFailure = (0, exports.resolveAcpPromptFailure)(result) ||
                (promptRun.timeoutRequested && result?.stopReason === 'cancelled'
                    ? { message: 'LOCAL_AGENT_TIME_LIMIT', category: 'time_limit' }
                    : result?._meta?.wrapUp?.goalIncomplete === true
                        ? { message: 'LOCAL_AGENT_TIME_LIMIT_PARTIAL', category: 'time_limit' }
                        : null);
            if (promptFailure) {
                electron_log_1.default.error('[local-agent] ACP session/prompt reported failure', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    error: promptFailure.message,
                    code: promptFailure.code,
                    category: promptFailure.category,
                });
                this.emitDebugToOwner(ownerWebContentsId, {
                    event: 'acpPromptReportedFailure',
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    error: promptFailure.message,
                    code: promptFailure.code,
                    category: promptFailure.category,
                });
                try {
                    await this.finalizeTrackedPromptOperation({
                        sessionId: params.sessionId,
                        promptId,
                        workspaceDir: state.workspaceDir,
                        outcome: 'error',
                        errorMessage: promptFailure.message,
                    });
                }
                catch (error) {
                    electron_log_1.default.warn('finalize tracked operation failed after reported prompt failure', {
                        sessionId: params.sessionId,
                        promptId,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
                this.emitToSession(params.sessionId, {
                    kind: 'error',
                    sessionId: params.sessionId,
                    promptId,
                    message: promptFailure.message,
                    ...(promptFailure.code !== undefined ? { code: promptFailure.code } : {}),
                    ...(promptFailure.category ? { category: promptFailure.category } : {}),
                });
                return;
            }
            const incompleteDeliveryMessage = (0, exports.resolveIncompletePresentationDeliveryMessage)(result);
            if (incompleteDeliveryMessage) {
                electron_log_1.default.warn('[local-agent] ACP presentation delivery incomplete', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    deliveryGaps: result?._meta?.deliveryGaps ?? [],
                });
                this.emitDebugToOwner(ownerWebContentsId, {
                    event: 'acpPromptDeliveryIncomplete',
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    deliveryGaps: result?._meta?.deliveryGaps ?? [],
                });
                try {
                    await this.finalizeTrackedPromptOperation({
                        sessionId: params.sessionId,
                        promptId,
                        workspaceDir: state.workspaceDir,
                        outcome: 'error',
                        errorMessage: incompleteDeliveryMessage,
                    });
                }
                catch (error) {
                    electron_log_1.default.warn('finalize tracked operation failed after incomplete presentation delivery', {
                        sessionId: params.sessionId,
                        promptId,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
                this.emitToSession(params.sessionId, {
                    kind: 'error',
                    sessionId: params.sessionId,
                    promptId,
                    message: incompleteDeliveryMessage,
                    category: 'delivery_incomplete',
                });
                return;
            }
            electron_log_1.default.info('[local-agent] ACP session/prompt resolved', {
                sessionId: params.sessionId,
                acpSessionId: promptRun.acpSessionId,
                promptId,
                workspaceDir: state.workspaceDir,
                stopReason: result?.stopReason,
            });
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'acpPromptResolved',
                sessionId: params.sessionId,
                acpSessionId: state.acpSessionId,
                promptId,
                workspaceDir: state.workspaceDir,
                stopReason: result?.stopReason,
            });
            let changeSet = null;
            try {
                changeSet = await this.finalizeTrackedPromptOperation({
                    sessionId: params.sessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    outcome: 'done',
                });
            }
            catch (error) {
                electron_log_1.default.warn('finalize tracked operation failed after prompt success', {
                    sessionId: params.sessionId,
                    promptId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            this.emitToSession(params.sessionId, {
                kind: 'done',
                sessionId: params.sessionId,
                promptId,
                stopReason: result?.stopReason,
                // 原样转发整轮回执；主进程不猜测正文归属，由消费端校验后更新展示快照。
                messageDisplay: result?._meta?.messageDisplay,
                changeSet,
                totalTokens: result?._meta?.usage?.totalTokens ?? 0,
            });
        })
            .catch(async (error) => {
            const revision = error?.data
                ?.history_revision_id;
            if (this.officeSessions.get(params.sessionId) === state &&
                state.activePromptRun === promptRun &&
                typeof revision === 'string')
                state.sessionMeta = { ...state.sessionMeta, history_revision_id: revision };
            if (!promptAcknowledged) {
                this.quarantineWorkspaceChanges(state.workspaceDir);
                this.markConfigDirty('interactive prompt failed before a terminal acknowledgement');
            }
            const currentState = this.officeSessions.get(params.sessionId);
            if (currentState !== state || currentState?.acpSessionId !== promptRun.acpSessionId) {
                electron_log_1.default.warn('[local-agent] ACP session/prompt error ignored for stale prompt', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    currentAcpSessionId: currentState?.acpSessionId,
                    currentPromptId: currentState?.activePromptId,
                    error: error instanceof Error ? error.message : String(error),
                });
                return;
            }
            if (promptRun.cancelled) {
                electron_log_1.default.info('[local-agent] ACP session/prompt error ignored for cancelled prompt', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    error: error instanceof Error ? error.message : String(error),
                });
                try {
                    await this.finalizeTrackedPromptOperation({
                        sessionId: params.sessionId,
                        promptId,
                        workspaceDir: state.workspaceDir,
                        outcome: 'cancelled',
                    });
                }
                catch (finalizeError) {
                    electron_log_1.default.warn('finalize tracked operation failed after prompt cancellation', {
                        sessionId: params.sessionId,
                        promptId,
                        error: finalizeError instanceof Error ? finalizeError.message : String(finalizeError),
                    });
                }
                this.emitPromptCancelled(params.sessionId, promptRun);
                return;
            }
            const errorMessage = error instanceof Error ? error.message : String(error);
            if (errorMessage === INTERACTIVE_PROMPT_TIMEOUT_MESSAGE) {
                electron_log_1.default.error('[local-agent] ACP session/prompt timed out', {
                    sessionId: params.sessionId,
                    acpSessionId: promptRun.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    timeoutMs: INTERACTIVE_PROMPT_TIMEOUT_MS,
                });
                this.emitDebugToOwner(ownerWebContentsId, {
                    event: 'acpPromptFailed',
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    error: errorMessage,
                });
                await this.forceTeardownStuckSession(params.sessionId, promptRun, {
                    reason: 'prompt timeout',
                    outcome: 'error',
                    errorMessage,
                });
                this.emitToSession(params.sessionId, {
                    kind: 'error',
                    sessionId: params.sessionId,
                    promptId,
                    message: errorMessage,
                    category: 'time_limit',
                });
                return;
            }
            electron_log_1.default.error('[local-agent] ACP session/prompt failed', {
                sessionId: params.sessionId,
                acpSessionId: promptRun.acpSessionId,
                promptId,
                workspaceDir: state.workspaceDir,
                error: errorMessage,
            });
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'acpPromptFailed',
                sessionId: params.sessionId,
                acpSessionId: state.acpSessionId,
                promptId,
                workspaceDir: state.workspaceDir,
                error: errorMessage,
            });
            try {
                await this.finalizeTrackedPromptOperation({
                    sessionId: params.sessionId,
                    promptId,
                    workspaceDir: state.workspaceDir,
                    outcome: 'error',
                    errorMessage: errorMessage || '本地 Agent 执行失败',
                });
            }
            catch (finalizeError) {
                electron_log_1.default.warn('finalize tracked operation failed after prompt error', {
                    sessionId: params.sessionId,
                    promptId,
                    error: finalizeError instanceof Error ? finalizeError.message : String(finalizeError),
                });
            }
            this.emitToSession(params.sessionId, {
                kind: 'error',
                sessionId: params.sessionId,
                promptId,
                message: errorMessage || '本地 Agent 执行失败',
            });
        })
            .finally(() => {
            (0, agentBrowserSessions_1.endAgentBrowserTurn)(ownerWebContentsId, params.sessionId, `${promptRun.acpSessionId}:${promptId}`);
            const currentState = this.officeSessions.get(params.sessionId);
            (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(powerSaveReason);
            if (currentState === state && currentState.activePromptRun === promptRun) {
                state.promptInFlight = false;
                state.activePromptRun = undefined;
                if (state.activePowerSaveReason === powerSaveReason) {
                    state.activePowerSaveReason = undefined;
                }
            }
            // 本轮真正结束 —— 唤醒可能正在等待「真的停了」的 cancelPrompt。
            promptRun.markSettled();
            this.notifyRuntimeIdleIfNeeded();
        });
        return {
            accepted: true,
            promptId,
            workspaceDir: state.workspaceDir,
        };
    }
    async requestInteractivePrompt(sessionId, run, params) {
        const isCurrent = () => this.officeSessions.get(sessionId)?.activePromptRun === run;
        const progress = (content) => this.emitToSession(sessionId, {
            kind: 'session/update',
            sessionId,
            promptId: run.promptId,
            update: {
                sessionUpdate: 'tool_call_update',
                toolCallId: `time-budget-${run.promptId}`,
                rawOutput: { type: 'agent_progress', content },
            },
        });
        const wrapUpTimer = setTimeout(() => {
            if (!isCurrent() || run.cancelled || run.timeoutRequested)
                return;
            void this.request('_request_wrap_up', {
                sessionId: run.acpSessionId,
                ...(run.turnId ? { turnId: run.turnId } : {}),
                remainingSeconds: Math.max(1, Math.ceil(INTERACTIVE_PROMPT_WRAP_UP_MS / 1000)),
            }, { timeoutMs: Math.min(5000, INTERACTIVE_PROMPT_WRAP_UP_MS) })
                .then(result => {
                if (result?.ok && isCurrent() && !run.cancelled && !run.timeoutRequested) {
                    progress('LOCAL_AGENT_WRAPPING_UP');
                }
            })
                .catch(error => {
                // Older runtimes can still cancel safely without the optional wrap-up extension.
                electron_log_1.default.warn('[local-agent] wrap-up notification failed', {
                    sessionId,
                    error: String(error),
                });
            });
        }, INTERACTIVE_PROMPT_TIMEOUT_MS - INTERACTIVE_PROMPT_WRAP_UP_MS);
        const deadlineTimer = setTimeout(() => {
            if (!isCurrent() || run.cancelled)
                return;
            run.timeoutRequested = true;
            // Keep the RPC pending during cancellation so a racing successful result
            // can still pass the usual delivery checks. Duplicate Stop clicks wait too.
            run.cancellationPromise = run.settled;
            progress('LOCAL_AGENT_TIME_LIMIT_STOPPING');
            this.dropPendingPermissionsForSession(sessionId);
            void this.notify('session/cancel', { sessionId: run.acpSessionId }).catch(error => {
                electron_log_1.default.warn('[local-agent] deadline cancellation failed', { sessionId, error: String(error) });
            });
        }, INTERACTIVE_PROMPT_TIMEOUT_MS);
        wrapUpTimer.unref?.();
        deadlineTimer.unref?.();
        try {
            return await this.request('session/prompt', params, {
                timeoutMs: INTERACTIVE_PROMPT_TIMEOUT_MS + CANCEL_ACK_TIMEOUT_MS,
                timeoutMessage: INTERACTIVE_PROMPT_TIMEOUT_MESSAGE,
            });
        }
        finally {
            clearTimeout(wrapUpTimer);
            clearTimeout(deadlineTimer);
        }
    }
    async injectPrompt(params, _ownerWebContentsId) {
        const state = this.officeSessions.get(params.sessionId);
        if (!state) {
            throw new Error(`session ${params.sessionId} not found`);
        }
        if (!state.promptInFlight) {
            throw new Error('当前没有正在执行的 Agent 任务，无法注入');
        }
        const result = await this.request('_inject', {
            sessionId: state.acpSessionId,
            text: params.text,
            injectionId: params.injectionId,
        });
        return { ok: !!result?.ok, injectionId: result?.injectionId };
    }
    async cancelInjectPrompt(params, _ownerWebContentsId) {
        const state = this.officeSessions.get(params.sessionId);
        if (!state) {
            throw new Error(`session ${params.sessionId} not found`);
        }
        const result = await this.request('_cancel_inject', {
            sessionId: state.acpSessionId,
            injectionId: params.injectionId,
        });
        return { ok: !!result?.ok };
    }
    async goal(params, ownerWebContentsId) {
        const action = params.action || 'get';
        const { state } = await this.ensureOfficeSession({
            sessionId: params.sessionId,
            workspaceDir: params.workspaceDir,
            _meta: params._meta,
        }, ownerWebContentsId);
        const progress = normalizeStringArrayParam(params.progress);
        const evidence = normalizeStringArrayParam(params.evidence);
        const payload = {
            sessionId: state.acpSessionId,
            action,
            ...(typeof params.objective === 'string' ? { objective: params.objective } : {}),
            ...(progress ? { progress } : {}),
            ...(typeof params.blockedReason === 'string' ? { blockedReason: params.blockedReason } : {}),
            ...(evidence ? { evidence } : {}),
            ...(typeof params.completedBy === 'string' ? { completedBy: params.completedBy } : {}),
        };
        electron_log_1.default.info('[local-agent] ACP goal request', {
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            action,
            hasObjective: typeof params.objective === 'string' && params.objective.trim().length > 0,
            hasProgress: !!progress?.length,
            hasBlockedReason: typeof params.blockedReason === 'string' && params.blockedReason.trim().length > 0,
            hasEvidence: !!evidence?.length,
            hasCompletedBy: typeof params.completedBy === 'string' && params.completedBy.trim().length > 0,
        });
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'acpGoalRequest',
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            action,
        });
        const result = await this.request('_goal', payload);
        electron_log_1.default.info('[local-agent] ACP goal resolved', {
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            action,
            ok: !!result?.ok,
            status: result?.goal && typeof result.goal === 'object' && !Array.isArray(result.goal)
                ? result.goal.status
                : null,
            error: result?.error,
        });
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'acpGoalResolved',
            sessionId: params.sessionId,
            acpSessionId: state.acpSessionId,
            action,
            ok: !!result?.ok,
            error: result?.error,
        });
        return result;
    }
    async cancelPrompt(params, ownerWebContentsId) {
        electron_log_1.default.warn('[cancel-trace] boxAgentManager.cancelPrompt', {
            sessionId: params.sessionId,
            ownerWebContentsId,
            stack: new Error().stack,
        });
        const state = this.officeSessions.get(params.sessionId);
        if (!state) {
            return { cancelled: false };
        }
        this.assertSessionOwner(state, ownerWebContentsId);
        const promptRun = state.activePromptRun;
        if (promptRun?.cancellationPromise) {
            await promptRun.cancellationPromise;
            return { cancelled: true };
        }
        this.dropPendingPermissionsForSession(params.sessionId);
        if (promptRun) {
            promptRun.cancelled = true;
        }
        const cancellationPromise = (async () => {
            if (!promptRun || promptRun.dispatched) {
                await this.notify('session/cancel', {
                    sessionId: state.acpSessionId,
                });
            }
            else {
                electron_log_1.default.info('[local-agent] cancel skipped ACP session/cancel before prompt dispatch', {
                    sessionId: params.sessionId,
                    acpSessionId: state.acpSessionId,
                    promptId: promptRun.promptId,
                });
            }
            if (state.activePowerSaveReason) {
                (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(state.activePowerSaveReason);
                state.activePowerSaveReason = undefined;
            }
            if (promptRun && !promptRun.dispatched) {
                // prompt 还没派发到 box-agent，本地直接收尾即可。
                if (state.activePromptRun === promptRun) {
                    state.activePromptRun = undefined;
                }
                state.promptInFlight = false;
                promptRun.markSettled();
                this.emitPromptCancelled(params.sessionId, promptRun);
                return;
            }
            if (promptRun && promptRun.dispatched) {
                // 已派发：box-agent 要跑到下一个 cancel 检查点才会把 session/prompt 的
                // response 回过来 → .finally 解锁 → settled resolve。等到「真的停了」再返回。
                const timedOut = await waitForSettledOrTimeout(promptRun.settled, CANCEL_ACK_TIMEOUT_MS);
                if (timedOut) {
                    // 当前 Box-Agent 会拒绝在旧 Turn 仍 active 时用相同产品 Session ID
                    // 重新绑定 ACP handle。必须重启 runtime，让 JSONL repair 先闭合中断 Turn，
                    // 下一次 send 才能在同一逻辑 Session 上创建新 handle 并恢复上下文。
                    await this.forceTeardownStuckSession(params.sessionId, promptRun);
                }
                return;
            }
            // 没有在途 run，兜底清掉锁。
            state.promptInFlight = false;
        })();
        if (promptRun) {
            promptRun.cancellationPromise = cancellationPromise;
        }
        await cancellationPromise;
        return { cancelled: true };
    }
    /**
     * cancel 后 box-agent 迟迟不回包（卡死工具）时的强制收尾：先丢弃旧 ACP
     * 映射并释放锁，再重启整个 runtime。重启后，下一次 session/new 会用同一个
     * 产品 Session ID 从 Box-Agent JSONL 恢复；旧请求即便迟到也会被 stale 守卫忽略。
     */
    async forceTeardownStuckSession(sessionId, promptRun, options = {}) {
        const state = this.officeSessions.get(sessionId);
        if (!state || state.activePromptRun !== promptRun) {
            // 期间已正常收尾，无需强拆。
            return;
        }
        const outcome = options.outcome ?? 'cancelled';
        electron_log_1.default.warn('[local-agent] 强制丢弃卡死的 ACP session', {
            sessionId,
            acpSessionId: state.acpSessionId,
            promptId: promptRun.promptId,
            reason: options.reason ?? 'cancel ack timeout',
            outcome,
        });
        if (outcome === 'cancelled') {
            this.emitPromptCancelled(sessionId, promptRun);
        }
        void this.finalizeTrackedPromptOperation({
            sessionId,
            promptId: promptRun.promptId,
            workspaceDir: state.workspaceDir,
            outcome,
            errorMessage: options.errorMessage,
        }).catch(error => {
            electron_log_1.default.warn('[local-agent] 强拆后 finalize tracked operation 失败', {
                sessionId,
                promptId: promptRun.promptId,
                error: error instanceof Error ? error.message : String(error),
            });
        });
        if (state.activePowerSaveReason) {
            (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(state.activePowerSaveReason);
            state.activePowerSaveReason = undefined;
        }
        this.dropPendingPermissionsForSession(sessionId);
        this.quarantineWorkspaceChanges(state.workspaceDir);
        this.unconfirmedStoppedSessions.add(sessionId);
        this.officeSessions.delete(sessionId);
        this.forgetAcpSession(state.acpSessionId);
        state.promptInFlight = false;
        state.activePromptRun = undefined;
        promptRun.markSettled();
        const rejectedPendingRequests = this.rejectPendingRequestsForAcpSession(state.acpSessionId, new Error('卡死的 ACP session 已丢弃，等待 runtime 恢复'));
        // Reuse the config-revision gate to serialize the process restart. It blocks
        // new work, lets unrelated active Sessions finish, and only then disposes the
        // shared runtime. The next request recreates this product Session from JSONL.
        this.markConfigDirty(`stuck-session:${options.reason ?? 'cancel-ack-timeout'}`);
        electron_log_1.default.info('[local-agent] 已安排在其他任务结束后重启 Box-Agent runtime', {
            sessionId,
            previousAcpSessionId: state.acpSessionId,
            rejectedPendingRequests,
        });
    }
    /**
     * ACP 的取消回包可能发生在迟到的工具事件之后；必须显式广播终态，
     * 让各渲染层停止本轮而不是仅依赖本地 optimistic 状态。
     */
    emitPromptCancelled(sessionId, promptRun) {
        if (promptRun.cancellationEventEmitted)
            return;
        promptRun.cancellationEventEmitted = true;
        this.emitToSession(sessionId, {
            kind: 'cancelled',
            sessionId,
            promptId: promptRun.promptId,
        });
    }
    resolvePermission(requestId, decision, ownerWebContentsId) {
        if (decision !== 'temporary' && decision !== 'persistent' && decision !== 'cancel') {
            throw new Error('无效的权限决策');
        }
        const pending = this.pendingPermissions.get(requestId);
        if (!pending) {
            return;
        }
        if (pending.ownerWebContentsId !== ownerWebContentsId) {
            throw new Error('无权响应当前权限请求');
        }
        this.finalizePermission(requestId, decision, { reason: 'renderer' });
    }
    handleRendererDestroyed(ownerWebContentsId) {
        const sessionsToRelease = [];
        for (const [sessionId, state] of this.officeSessions.entries()) {
            if (this.getSessionOwnerKind(state) !== 'renderer' ||
                state.ownerWebContentsId !== ownerWebContentsId) {
                continue;
            }
            sessionsToRelease.push({
                sessionId,
                acpSessionId: state.acpSessionId,
                promptInFlight: state.promptInFlight,
                activePromptId: state.activePromptId,
                workspaceDir: state.workspaceDir,
                activePowerSaveReason: state.activePowerSaveReason,
            });
            if (state.promptInFlight) {
                this.quarantineWorkspaceChanges(state.workspaceDir);
                this.markConfigDirty('renderer destroyed before a terminal acknowledgement');
            }
            this.dropPendingPermissionsForSession(sessionId);
            this.officeSessions.delete(sessionId);
            this.forgetAcpSession(state.acpSessionId);
        }
        for (const session of sessionsToRelease) {
            if (!session.promptInFlight) {
                continue;
            }
            void this.finalizeTrackedPromptOperation({
                sessionId: session.sessionId,
                promptId: session.activePromptId,
                workspaceDir: session.workspaceDir,
                outcome: 'cancelled',
            }).catch(error => {
                electron_log_1.default.warn('renderer 销毁后整理 tracked operation 失败', {
                    sessionId: session.sessionId,
                    promptId: session.activePromptId,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
            if (session.activePowerSaveReason) {
                (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(session.activePowerSaveReason);
            }
            void this.notify('session/cancel', {
                sessionId: session.acpSessionId,
            }).catch(error => {
                electron_log_1.default.warn('renderer 销毁后取消本地 Agent prompt 失败', {
                    sessionId: session.sessionId,
                    acpSessionId: session.acpSessionId,
                    error,
                });
            });
        }
    }
    getStatus() {
        const launch = this.resolveLaunchConfig();
        return {
            available: true,
            initialized: this.initialized,
            childRunning: !!this.child && !this.child.killed,
            desiredConfigRevision: this.desiredConfigRevision,
            loadedConfigRevision: this.loadedConfigRevision,
            agentDir: launch.agentDir || '',
            runtimeDir: launch.runtimeDir || '',
            runtimeVersion: launch.runtimeVersion || '',
            launchMode: launch.launchMode,
            command: launch.command,
            cwd: launch.cwd,
        };
    }
    getActiveSessionIds() {
        return Array.from(this.officeSessions.keys());
    }
    relinkSessionWorkspace(sessionId, workspaceDir, ownerWebContentsId, workspaceInputKind = 'session_workspace') {
        const normalizedSessionId = String(sessionId || '').trim();
        const normalizedWorkspaceDir = String(workspaceDir || '').trim();
        if (!normalizedSessionId) {
            throw new Error('会话 ID 不能为空');
        }
        if (!normalizedWorkspaceDir || !path.isAbsolute(normalizedWorkspaceDir)) {
            throw new Error('请选择有效的会话工作区目录');
        }
        if (workspaceInputKind !== 'session_workspace' && workspaceInputKind !== 'project_workspace') {
            throw new Error('会话工作区类型无效');
        }
        const existing = this.officeSessions.get(normalizedSessionId);
        if (existing) {
            this.assertSessionOwner(existing, ownerWebContentsId);
            if (existing.promptInFlight) {
                throw new Error('当前任务执行中，暂不可更换会话工作区');
            }
        }
        const { workspaceDir: resolvedWorkspaceDir } = this.ensureWorkspaceDir(normalizedSessionId, normalizedWorkspaceDir, { createIfMissing: false });
        this.sessionWorkspaceGenerations.set(normalizedSessionId, (this.sessionWorkspaceGenerations.get(normalizedSessionId) ?? 0) + 1);
        if (existing) {
            this.dropPendingPermissionsForSession(normalizedSessionId);
            this.officeSessions.delete(normalizedSessionId);
            this.forgetAcpSession(existing.acpSessionId);
        }
        return workspaceInputKind === 'project_workspace'
            ? {
                workspaceDir: resolvedWorkspaceDir,
                workspaceInputKind,
                artifactMode: 'project',
                projectRootDir: resolvedWorkspaceDir,
            }
            : {
                workspaceDir: resolvedWorkspaceDir,
                workspaceInputKind,
                artifactMode: 'output',
                artifactRootDir: resolvedWorkspaceDir,
            };
    }
    getConversationState(sessionId) {
        this.recheckUnconfirmedChildTerminations();
        const state = this.officeSessions.get(sessionId);
        return {
            ...(this.unconfirmedStoppedSessions.has(sessionId) ? { stopUnconfirmed: true } : {}),
            exists: Boolean(state),
            busy: Boolean(state?.promptInFlight),
            ...(state
                ? {
                    activePromptId: state.activePromptId,
                    workspaceDir: state.workspaceDir,
                    selectedWorkspaceDir: state.selectedWorkspaceDir,
                    artifactMode: state.artifactMode,
                    sessionMode: state.sessionMode,
                }
                : {}),
        };
    }
    resolveSessionPath(sessionId, filePath) {
        if (!filePath || typeof filePath !== 'string') {
            return filePath;
        }
        if (!sessionId) {
            return filePath;
        }
        const state = this.officeSessions.get(sessionId);
        if (!state) {
            return filePath;
        }
        const requested = state.requestedWorkspaceDir;
        const resolved = state.workspaceDir;
        if (!requested || !resolved || requested === resolved) {
            return filePath;
        }
        if (!path.isAbsolute(filePath)) {
            return filePath;
        }
        const normalized = path.resolve(filePath);
        const requestedNorm = path.resolve(requested);
        const rel = path.relative(requestedNorm, normalized);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
            return filePath;
        }
        const rewritten = path.join(resolved, rel);
        if (rewritten === normalized) {
            return filePath;
        }
        electron_log_1.default.info('[local-agent] resolveSessionPath rewrote stale workspace path', {
            sessionId,
            original: filePath,
            rewritten,
            requested: requestedNorm,
            resolved,
        });
        return rewritten;
    }
    async healthcheck() {
        try {
            await this.ensureInitialized();
            return {
                ok: true,
                ...this.getStatus(),
            };
        }
        catch (error) {
            return {
                ok: false,
                ...this.getStatus(),
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    async runOneShotPrompt(params) {
        const releaseRuntimeConfig = await this.acquireRuntimeConfigLease();
        const cancellationKey = params.cancellationKey?.trim();
        if (params.signal?.aborted) {
            releaseRuntimeConfig();
            throw new Error('box-agent one-shot prompt cancelled');
        }
        if (cancellationKey && this.oneShotSessionsByCancellationKey.has(cancellationKey)) {
            releaseRuntimeConfig();
            throw new Error(`box-agent one-shot cancellation key already active: ${cancellationKey}`);
        }
        let markSettled;
        const settled = new Promise(resolve => {
            markSettled = resolve;
        });
        const oneShotState = {
            onUpdate: params.onUpdate,
            contentChunks: [],
            releasePowerSaveBlocker: () => undefined,
            cancelRequested: false,
            settled,
            markSettled,
        };
        if (cancellationKey) {
            this.oneShotSessionsByCancellationKey.set(cancellationKey, oneShotState);
        }
        const abort = () => {
            oneShotState.cancelRequested = true;
            if (cancellationKey) {
                void this.cancelOneShotPrompt(cancellationKey).catch(error => {
                    electron_log_1.default.warn('[local-agent] failed to cancel aborted one-shot prompt', error);
                });
            }
        };
        params.signal?.addEventListener('abort', abort, { once: true });
        try {
            return await this.runOneShotPromptWithRuntimeConfig(params, oneShotState);
        }
        finally {
            params.signal?.removeEventListener('abort', abort);
            this.oneShotChangeWorkspaces.delete(oneShotState);
            releaseRuntimeConfig();
            if (cancellationKey &&
                this.oneShotSessionsByCancellationKey.get(cancellationKey) === oneShotState) {
                this.oneShotSessionsByCancellationKey.delete(cancellationKey);
            }
            oneShotState.markSettled();
        }
    }
    async runOneShotPromptWithRuntimeConfig(params, oneShotState) {
        electron_log_1.default.info('box-agent one-shot prompt start', {
            workspaceLabel: params.workspaceLabel || '',
            timeoutMs: params.timeoutMs ?? 45000,
            promptLength: params.prompt.length,
        });
        const workspaceDir = params.workspaceDir
            ? this.ensureWorkspaceDir(`memory-sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, params.workspaceDir).workspaceDir
            : this.ensureWorkspaceDir(`memory-sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, path.join(electron_1.app.getPath('userData'), 'memory-sync')).workspaceDir;
        const workspaceRoot = this.canonicalChangeRoot(workspaceDir);
        if ([...this.changeRestoreRoots].some(root => this.changeRootsOverlap(root, workspaceRoot))) {
            throw new Error('DESKTOP_WORKSPACE_RESTORE_BUSY');
        }
        oneShotState.workspaceRoot = workspaceRoot;
        this.oneShotChangeWorkspaces.add(oneShotState);
        const newSession = await this.request('session/new', {
            cwd: workspaceDir,
            mcpServers: [],
            _meta: {
                session_mode: 'general',
                ...(await this.withDefaultModelBinding(params._meta, params.prompt)),
                client_info: (0, exports.buildBoxAgentClientInfo)(),
            },
        }, {
            timeoutMs: SESSION_NEW_TIMEOUT_MS,
            timeoutMessage: SESSION_NEW_TIMEOUT_MESSAGE,
            resetConnectionOnTimeout: true,
        });
        const acpSessionId = newSession?.sessionId;
        if (!acpSessionId) {
            throw new Error('box-agent 没有返回有效的 sessionId');
        }
        oneShotState.acpSessionId = acpSessionId;
        oneShotState.releasePowerSaveBlocker = (0, powerSaveBlockerManager_1.acquirePowerSaveBlocker)(`box-agent:one-shot:${params.workspaceLabel || acpSessionId}`);
        this.oneShotSessions.set(acpSessionId, oneShotState);
        try {
            if (oneShotState.cancelRequested) {
                throw new Error('box-agent one-shot prompt cancelled');
            }
            let promptResult;
            try {
                const promptTimeoutMs = params.timeoutMs ?? 45000;
                const promptTimeoutMessage = `box-agent 模型响应超时${params.workspaceLabel ? `（${params.workspaceLabel}）` : ''}`;
                promptResult = await this.request('session/prompt', {
                    sessionId: acpSessionId,
                    prompt: [
                        {
                            type: 'text',
                            text: params.prompt,
                        },
                    ],
                }, {
                    timeoutMs: promptTimeoutMs,
                    timeoutMessage: promptTimeoutMessage,
                    resetConnectionOnTimeout: true,
                });
            }
            catch (err) {
                this.quarantinedChangeRoots.add(workspaceRoot);
                this.markConfigDirty('one-shot prompt failed before a terminal acknowledgement');
                const errorMessage = err instanceof Error ? err.message : String(err);
                const promptTimeoutMessage = `box-agent 模型响应超时${params.workspaceLabel ? `（${params.workspaceLabel}）` : ''}`;
                if (errorMessage === promptTimeoutMessage) {
                    electron_log_1.default.error('box-agent one-shot prompt timed out; ACP connection reset', {
                        workspaceLabel: params.workspaceLabel || '',
                        acpSessionId,
                        timeoutMs: params.timeoutMs ?? 45000,
                    });
                }
                else if (!oneShotState.cancelRequested) {
                    void this.notify('session/cancel', {
                        sessionId: acpSessionId,
                    }).catch(cancelErr => {
                        electron_log_1.default.warn('box-agent oneshot 超时/失败后 cancel 通知失败', {
                            workspaceLabel: params.workspaceLabel || '',
                            acpSessionId,
                            error: cancelErr instanceof Error ? cancelErr.message : String(cancelErr),
                        });
                    });
                }
                throw err;
            }
            const promptFailure = (0, exports.resolveAcpPromptFailure)(promptResult);
            if (promptFailure) {
                electron_log_1.default.error('box-agent one-shot prompt reported failure', {
                    workspaceLabel: params.workspaceLabel || '',
                    acpSessionId,
                    error: promptFailure.message,
                    code: promptFailure.code,
                    category: promptFailure.category,
                });
                throw Object.assign(new Error(promptFailure.message), promptFailure);
            }
            const text = oneShotState.contentChunks.join('').trim();
            if (!text && !params.allowEmpty) {
                throw new Error('box-agent 模型没有返回可用内容');
            }
            // Detect model-level errors that box-agent emits as text rather than exceptions.
            // e.g. "Error: LLM call failed: {'error': {'code': '1305', 'message': '...'}}"
            if (text.includes('LLM call failed') || /^Error:\s+\S+ call failed/i.test(text)) {
                throw new Error(`模型调用失败：${text}`);
            }
            electron_log_1.default.info('box-agent one-shot prompt success', {
                workspaceLabel: params.workspaceLabel || '',
                outputLength: text.length,
            });
            return {
                text,
            };
        }
        finally {
            oneShotState.releasePowerSaveBlocker();
            this.oneShotSessions.delete(acpSessionId);
            this.notifyRuntimeIdleIfNeeded();
        }
    }
    async cancelOneShotPrompt(cancellationKey) {
        const normalizedKey = cancellationKey.trim();
        const state = this.oneShotSessionsByCancellationKey.get(normalizedKey);
        if (!state) {
            return { cancelled: false };
        }
        state.cancelRequested = true;
        if (state.acpSessionId) {
            await this.notify('session/cancel', { sessionId: state.acpSessionId });
        }
        const timedOut = await waitForSettledOrTimeout(state.settled, CANCEL_ACK_TIMEOUT_MS);
        if (timedOut) {
            throw new Error('停止运行中的定时任务超时，请稍后重试');
        }
        return { cancelled: true };
    }
    async runLightweightPrompt(params) {
        const releaseRuntimeConfig = await this.acquireRuntimeConfigLease();
        try {
            return await this.runLightweightPromptWithRuntimeConfig(params);
        }
        finally {
            releaseRuntimeConfig();
        }
    }
    async runLightweightPromptWithRuntimeConfig(params) {
        const timeoutMs = params.timeoutMs ?? 300_000;
        electron_log_1.default.info('box-agent lightweight prompt start', {
            workspaceLabel: params.workspaceLabel || '',
            timeoutMs,
            promptLength: params.prompt.length,
            purpose: params._meta?.purpose,
        });
        const resp = await this.request('_llm/prompt', {
            prompt: params.prompt,
            ...(params.systemPrompt ? { systemPrompt: params.systemPrompt } : {}),
            timeoutMs,
            ...(params.workspaceLabel ? { workspaceLabel: params.workspaceLabel } : {}),
            _meta: (0, exports.withBoxAgentClientInfo)(await this.withDefaultModelBinding(params._meta)),
        });
        if (resp?.error) {
            throw new LightweightPromptError(String(resp.error.code || 'lightweight_failed'), String(resp.error.message || '轻量 LLM 调用失败'));
        }
        const text = typeof resp?.text === 'string' ? resp.text : '';
        if (!text.trim()) {
            throw new LightweightPromptError('lightweight_failed', '轻量 LLM 没有返回可用内容');
        }
        electron_log_1.default.info('box-agent lightweight prompt success', {
            workspaceLabel: params.workspaceLabel || '',
            outputLength: text.length,
            finishReason: resp.finishReason,
            durationMs: resp.durationMs,
            usage: resp.usage,
        });
        return {
            text,
            finishReason: resp.finishReason,
            usage: resp.usage,
            durationMs: resp.durationMs,
        };
    }
    async preparePresentation(params) {
        const releaseRuntimeConfig = await this.acquireRuntimeConfigLease();
        try {
            return await this.preparePresentationWithRuntimeConfig(params);
        }
        finally {
            releaseRuntimeConfig();
        }
    }
    async preparePresentationWithRuntimeConfig(params) {
        const timeoutMs = params.timeoutMs ?? 8000;
        const response = await this.request('_presentation/preflight', {
            prompt: params.prompt,
            ...(params.referenceContext ? { referenceContext: params.referenceContext } : {}),
            hasExistingPresentation: params.hasExistingPresentation === true,
            timeoutMs,
            _meta: (0, exports.withBoxAgentClientInfo)(params._meta),
        }, {
            timeoutMs: timeoutMs + 4000,
            timeoutMessage: 'PPT 启动配置推荐超时',
        });
        if (response?.error) {
            const message = typeof response.error === 'object' && response.error
                ? String(response.error.message || response.error.code || 'PPT 启动配置推荐失败')
                : String(response.error);
            throw new Error(message);
        }
        return response;
    }
    dispose() {
        if (process.platform === 'win32')
            this.windowsStartupGeneration++;
        this.initialized = false;
        this.initPromise = null;
        this.loadedConfigRevision = null;
        this.childConfigRevision = null;
        this.agentEnvSnapshot = null;
        for (const [id, pending] of this.pending.entries()) {
            pending.reject(new Error('ACP 连接已关闭'));
            this.pending.delete(id);
        }
        this.officeSessions.clear();
        this.sessionWorkspaceGenerations.clear();
        this.acpToOffice.clear();
        this.oneShotSessions.clear();
        this.oneShotSessionsByCancellationKey.clear();
        this.pendingPermissions.clear();
        this.trackedOperations.clear();
        this.changeWriteTools.clear();
        this.trackedArtifactRevisions.clear();
        (0, powerSaveBlockerManager_1.releasePowerSaveBlockersByPrefix)('local-agent:');
        (0, powerSaveBlockerManager_1.releasePowerSaveBlockersByPrefix)('box-agent:one-shot:');
        this.stdoutBuffer = '';
        if (this.child)
            this.killChildTree(this.child);
        this.child = null;
        this.notifyRuntimeIdleIfNeeded();
    }
    async disposeAndWait(options = {}) {
        // POSIX retains only a numeric process-group ID, which may have been reused.
        if (process.platform === 'win32') {
            for (const child of this.unconfirmedChildTerminations)
                this.killChildTree(child);
        }
        this.dispose();
        while (this.childTerminations.size > 0) {
            await Promise.allSettled([...this.childTerminations]);
        }
        this.recheckUnconfirmedChildTerminations();
        if (options.requireConfirmedExit && this.unconfirmedChildTerminations.size > 0) {
            throw Object.assign(new Error('Box-Agent process-tree exit is not confirmed'), {
                code: 'BOX_AGENT_EXIT_UNCONFIRMED',
            });
        }
        if (this.unconfirmedChildTerminations.size === 0) {
            this.quarantinedChangeRoots.clear();
            this.unconfirmedStoppedSessions.clear();
            this.changeWorkspaceIdentityUncertain = false;
        }
    }
    recheckUnconfirmedChildTerminations() {
        if (process.platform !== 'win32' && !shouldCreateBoxAgentProcessGroup())
            return;
        let confirmedExit = false;
        for (const child of this.unconfirmedChildTerminations) {
            try {
                const job = this.windowsChildJobs.get(child);
                const stopped = process.platform === 'win32'
                    ? job?.isEmpty() === true
                    : child.pid && !this.isManagedProcessGroupAlive(child.pid);
                if (stopped) {
                    job?.close();
                    this.windowsChildJobs.delete(child);
                    this.confirmedChildTerminations.add(child);
                    this.unconfirmedChildTerminations.delete(child);
                    confirmedExit = true;
                }
            }
            catch {
                // A failed probe or the parent exiting does not prove its tools have stopped.
            }
        }
        if (confirmedExit &&
            !this.child &&
            this.childTerminations.size === 0 &&
            this.unconfirmedChildTerminations.size === 0) {
            this.quarantinedChangeRoots.clear();
            this.unconfirmedStoppedSessions.clear();
            this.changeWorkspaceIdentityUncertain = false;
        }
    }
    /**
     * 杀掉 box-agent 子进程及其整棵进程树。
     * Windows 终止专属 Job 并确认所有成员退出，覆盖父进程退出后仍存活的工具。
     * 仅启动时未能加入 Job 的进程使用 taskkill 尽力清理，不将它视为退出证明。
     * macOS/Linux 通过独立进程组先 SIGTERM、超时后 SIGKILL。
     */
    killChildTree(child) {
        if (this.confirmedChildTerminations.has(child) || this.childTerminationByChild.has(child))
            return;
        const termination = this.terminateChildTree(child).then(stopped => {
            if (stopped) {
                this.confirmedChildTerminations.add(child);
                this.unconfirmedChildTerminations.delete(child);
            }
            else
                this.unconfirmedChildTerminations.add(child);
        }, error => {
            this.unconfirmedChildTerminations.add(child);
            electron_log_1.default.warn('[local-agent] Box-Agent process-tree termination unconfirmed', error);
        });
        this.childTerminationByChild.set(child, termination);
        this.childTerminations.add(termination);
        void termination.finally(() => {
            this.childTerminations.delete(termination);
            this.childTerminationByChild.delete(child);
        });
    }
    async terminateChildTree(child, platform = process.platform) {
        const job = this.windowsChildJobs.get(child);
        if (platform === 'win32' && job) {
            try {
                if (await job.terminateAndWait()) {
                    this.windowsChildJobs.delete(child);
                    return true;
                }
            }
            catch (error) {
                electron_log_1.default.warn('[local-agent] Windows Job cleanup failed; falling back to taskkill', error);
            }
            // Keep the Job armed, but also attempt the existing process-tree cleanup.
        }
        const pid = child.pid;
        if (!pid)
            return true;
        if (platform === 'win32' && pid) {
            // Job setup/cleanup may be unavailable. Never tree-kill a PID after its
            // child handle reports exit: that PID may have been reused.
            if (child.exitCode != null || child.signalCode != null)
                return false;
            return await new Promise(resolve => {
                try {
                    const killer = (0, child_process_1.spawn)('taskkill', ['/pid', String(pid), '/f', '/t'], {
                        windowsHide: true,
                        stdio: 'ignore',
                    });
                    const timeout = setTimeout(() => resolve(false), 2_000);
                    const done = (stopped) => {
                        clearTimeout(timeout);
                        resolve(stopped);
                    };
                    killer.once('exit', () => done(false));
                    killer.once('error', error => {
                        electron_log_1.default.warn('[local-agent] taskkill 树杀失败，回退 kill()', error);
                        try {
                            child.kill('SIGKILL');
                        }
                        catch {
                            // 已退出
                        }
                        done(false);
                    });
                }
                catch (error) {
                    electron_log_1.default.warn('[local-agent] taskkill 树杀失败，回退 kill()', error);
                    try {
                        child.kill('SIGKILL');
                    }
                    catch {
                        // 已退出
                    }
                    resolve(false);
                }
            });
        }
        if (shouldCreateBoxAgentProcessGroup(platform) && pid) {
            try {
                const stopped = await this.terminateManagedProcessGroup(pid);
                if (!stopped) {
                    electron_log_1.default.warn('[local-agent] Box-Agent 进程组未在期限内退出', { pid, platform });
                }
                return stopped;
            }
            catch (error) {
                electron_log_1.default.warn('[local-agent] Box-Agent 进程组清理失败，回退父进程 SIGKILL', {
                    pid,
                    platform,
                    error,
                });
                try {
                    child.kill('SIGKILL');
                }
                catch {
                    // 已退出
                }
            }
            return false;
        }
        try {
            child.kill('SIGTERM');
        }
        catch {
            // 已退出
        }
        return false;
    }
    /** 标记会影响 Box-Agent 进程的配置已变更，并确保运行中的进程加载最新版本。 */
    markConfigDirty(reason = 'settings-sync') {
        this.desiredConfigRevision += 1;
        electron_log_1.default.info('[local-agent] runtime config revision changed', {
            reason,
            desiredConfigRevision: this.desiredConfigRevision,
            loadedConfigRevision: this.loadedConfigRevision,
            initialized: this.initialized,
            childPid: this.child?.pid ?? null,
        });
        // 没有进程时不为配置保存额外拉起 Box-Agent；首次真实请求会加载最新版本。
        // 正在启动或已经运行时立即安排一致性检查，避免旧进程继续接收新请求。
        if (this.initialized || this.initPromise || this.child) {
            void this.ensureRuntimeConfigApplied().catch(error => {
                electron_log_1.default.error('[local-agent] failed to apply runtime config revision', {
                    reason,
                    desiredConfigRevision: this.desiredConfigRevision,
                    loadedConfigRevision: this.loadedConfigRevision,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        }
    }
    refreshRuntimeEnvironment(reason, options = {}) {
        this.agentEnvSnapshot = null;
        void this.refreshEnvironmentContext(`runtime-env:${reason}`);
        if (options.restartAgent === false) {
            return;
        }
        if (!this.initialized && !this.initPromise && !this.child) {
            return;
        }
        this.markConfigDirty(`runtime-env:${reason}`);
    }
    /**
     * Apply an environment-backed capability change before its IPC mutation reports success.
     * A running agent is restarted after active work settles; an idle, unstarted runtime only
     * refreshes the snapshots used by its first launch.
     */
    async applyRuntimeEnvironment(reason) {
        this.agentEnvSnapshot = null;
        await this.refreshEnvironmentContext(`runtime-env:${reason}`);
        if (!this.initialized && !this.initPromise && !this.child)
            return;
        this.markConfigDirty(`runtime-env:${reason}`);
        await this.ensureRuntimeConfigApplied();
    }
    prewarmEnvironmentContext(reason = 'prewarm') {
        return this.refreshEnvironmentContextSnapshot(reason);
    }
    refreshEnvironmentContext(reason) {
        this.invalidateEnvironmentContextSnapshot(reason);
        return this.prewarmEnvironmentContext(reason);
    }
    invalidateEnvironmentContextSnapshot(reason) {
        this.environmentContextGeneration += 1;
        this.environmentContextSnapshot = null;
        this.environmentContextRefreshAttemptedAt = 0;
        this.environmentContextRefreshPromise = null;
        electron_log_1.default.info('[local-agent] environment context snapshot invalidated', { reason });
    }
    getEnvironmentContextSnapshot() {
        const stale = this.environmentContextRefreshAttemptedAt === 0 ||
            Date.now() - this.environmentContextRefreshAttemptedAt >= ENV_CONTEXT_SNAPSHOT_TTL_MS;
        if (stale && !this.environmentContextRefreshPromise) {
            void this.refreshEnvironmentContextSnapshot('stale');
        }
        return (this.environmentContextSnapshot ??
            buildEnvironmentContextBaseline(this.agentEnvSnapshot ?? process.env));
    }
    refreshEnvironmentContextSnapshot(reason) {
        if (this.environmentContextRefreshPromise) {
            return this.environmentContextRefreshPromise;
        }
        const generation = this.environmentContextGeneration;
        const startedAt = Date.now();
        this.environmentContextRefreshAttemptedAt = startedAt;
        const refreshPromise = this.buildEnvironmentContext().then(snapshot => {
            if (generation !== this.environmentContextGeneration) {
                electron_log_1.default.info('[local-agent] ignored stale environment context snapshot', { reason });
                return this.environmentContextSnapshot;
            }
            if (snapshot) {
                this.environmentContextSnapshot = snapshot;
            }
            electron_log_1.default.info('[local-agent] environment context snapshot refreshed', {
                reason,
                durationMs: Date.now() - startedAt,
                available: !!snapshot,
            });
            return snapshot;
        });
        this.environmentContextRefreshPromise = refreshPromise;
        const clearRefreshPromise = () => {
            if (this.environmentContextRefreshPromise === refreshPromise) {
                this.environmentContextRefreshPromise = null;
            }
        };
        void refreshPromise.then(clearRefreshPromise, clearRefreshPromise);
        return refreshPromise;
    }
    buildEnvironmentContext() {
        return buildEnvContext(this.agentEnvSnapshot ?? process.env);
    }
    rejectPendingRequestsForAcpSession(acpSessionId, error) {
        let rejected = 0;
        for (const [id, pending] of this.pending.entries()) {
            if (pending.sessionId !== acpSessionId) {
                continue;
            }
            this.pending.delete(id);
            pending.reject(error);
            rejected += 1;
        }
        if (rejected > 0) {
            this.notifyRuntimeIdleIfNeeded();
        }
        return rejected;
    }
    hasActiveWork() {
        if (this.runtimeConfigLeaseCount > 0) {
            return true;
        }
        if ([...this.pending.values()].some(request => !request.method.startsWith('_mcp/'))) {
            // 对话 RPC 完成后才能重启；MCP 管理请求可随旧进程取消，由新进程恢复，不能阻塞换模型。
            return true;
        }
        if (this.pendingPermissions.size > 0) {
            return true;
        }
        if (this.oneShotSessions.size > 0) {
            return true;
        }
        if (this.oneShotSessionsByCancellationKey.size > 0) {
            return true;
        }
        for (const session of this.officeSessions.values()) {
            if (session.promptInFlight) {
                return true;
            }
        }
        return false;
    }
    notifyRuntimeIdleIfNeeded() {
        if (this.hasActiveWork()) {
            return;
        }
        const waiters = [...this.runtimeIdleWaiters];
        this.runtimeIdleWaiters.clear();
        waiters.forEach(resolve => resolve());
    }
    waitForRuntimeIdle() {
        if (!this.hasActiveWork()) {
            return Promise.resolve();
        }
        return new Promise(resolve => {
            this.runtimeIdleWaiters.add(resolve);
        });
    }
    async acquireRuntimeConfigLease() {
        await this.ensureRuntimeConfigApplied();
        this.runtimeConfigLeaseCount += 1;
        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            this.runtimeConfigLeaseCount = Math.max(0, this.runtimeConfigLeaseCount - 1);
            this.notifyRuntimeIdleIfNeeded();
        };
    }
    ensureRuntimeConfigApplied() {
        if (this.runtimeConfigApplyPromise) {
            return this.runtimeConfigApplyPromise;
        }
        const applyPromise = this.applyRuntimeConfigRevision();
        this.runtimeConfigApplyPromise = applyPromise;
        const clearApplyPromise = () => {
            if (this.runtimeConfigApplyPromise === applyPromise) {
                this.runtimeConfigApplyPromise = null;
            }
        };
        void applyPromise.then(clearApplyPromise, clearApplyPromise);
        return applyPromise;
    }
    async applyRuntimeConfigRevision() {
        for (;;) {
            await this.ensureInitialized();
            if (this.loadedConfigRevision === this.desiredConfigRevision) {
                return;
            }
            electron_log_1.default.info('[local-agent] runtime config revision mismatch', {
                desiredConfigRevision: this.desiredConfigRevision,
                loadedConfigRevision: this.loadedConfigRevision,
                childPid: this.child?.pid ?? null,
                activeWork: this.hasActiveWork(),
            });
            if (this.hasActiveWork()) {
                await this.waitForRuntimeIdle();
                continue;
            }
            const previousPid = this.child?.pid ?? null;
            await this.disposeAndWait();
            electron_log_1.default.info('[local-agent] box-agent stopped to apply runtime config revision', {
                previousPid,
                desiredConfigRevision: this.desiredConfigRevision,
            });
        }
    }
    async ensureOfficeSession(params, ownerWebContentsId) {
        if (params.expert && params.expertTeam) {
            throw new Error('不能同时选择专家和专家团');
        }
        if (params.expert || params.expertTeam) {
            const { prepareExpertPackage } = await Promise.resolve().then(() => __importStar(require('../experts/packages/prepare')));
            if (params.expert) {
                const expert = (await prepareExpertPackage('expert', params.expert.id));
                params = { ...params, expert };
            }
            else if (params.expertTeam) {
                const expertTeam = (await prepareExpertPackage('team', params.expertTeam.id));
                params = { ...params, expertTeam };
            }
        }
        const workspaceGeneration = this.sessionWorkspaceGenerations.get(params.sessionId) ?? 0;
        // Apply permission/config changes before an existing ACP session can be reused.
        // Restarting also clears prompt- and session-scoped filesystem grants.
        if (this.runtimeConfigLeaseCount === 0) {
            await this.ensureRuntimeConfigApplied();
        }
        const existing = this.officeSessions.get(params.sessionId);
        if (existing) {
            this.assertSessionOwner(existing, ownerWebContentsId);
        }
        // sendPrompt only carries the workspace path. If it must recreate an ACP
        // session, retain the mode that originally resolved that path.
        const requestedSessionMode = params.sessionMode ?? existing?.sessionMode;
        const workspaceInputKind = params.workspaceInputKind ??
            (existing &&
                normalizeComparablePath(params.workspaceDir) ===
                    normalizeComparablePath(existing.workspaceDir)
                ? existing.workspaceInputKind
                : undefined);
        const workspaceResolution = (0, localAgentWorkspace_1.resolveLocalAgentWorkspace)({
            sessionId: params.sessionId,
            selectedWorkspaceDir: params.workspaceDir,
            appUserDataDir: electron_1.app.getPath('userData'),
            defaultWorkspaceRootDir: params.defaultWorkspaceRootDir,
            workspaceModeHint: params.workspaceModeHint,
            sessionMode: requestedSessionMode,
            workspaceInputKind,
        });
        const requestedTaskId = (0, exports.normalizeLocalAgentTaskId)(params._meta) ?? existing?.taskId;
        const requestedArtifactRootDir = (0, exports.resolveTaskArtifactRoot)(workspaceResolution.artifactMode === 'project'
            ? workspaceResolution.projectRootDir || workspaceResolution.sessionWorkspaceDir
            : workspaceResolution.sessionWorkspaceDir, requestedTaskId);
        const artifactTaskChanged = Boolean(existing &&
            requestedArtifactRootDir &&
            requestedTaskId &&
            existing.taskId !== requestedTaskId);
        const thinkingEnabled = params.thinkingEnabled ?? existing?.thinkingEnabled ?? false;
        const executionProfile = normalizeLocalAgentExecutionProfile(params.executionProfile ?? existing?.executionProfile);
        const modelBindingProvided = params.modelBinding !== undefined;
        const requestedModelBinding = (0, exports.normalizeLocalAgentModelBinding)(params.modelBinding);
        const effectiveModelBinding = modelBindingProvided
            ? requestedModelBinding
            : (existing?.modelBinding ?? (await this.getDefaultModelBinding()));
        const modelBindingChanged = !!existing &&
            modelBindingProvided &&
            localAgentModelBindingKey(existing.modelBinding) !==
                localAgentModelBindingKey(requestedModelBinding);
        const permissionPolicyProvided = params.permissionPolicy !== undefined;
        const permissionPolicyChanged = !!existing &&
            permissionPolicyProvided &&
            localAgentPermissionPolicyKey(existing.permissionPolicy) !==
                localAgentPermissionPolicyKey(params.permissionPolicy);
        if (modelBindingChanged && existing?.promptInFlight) {
            const activeRun = existing.activePromptRun;
            if (activeRun?.cancelled) {
                electron_log_1.default.info('[local-agent] model switch waiting for cancelled prompt to settle', {
                    sessionId: params.sessionId,
                    acpSessionId: existing.acpSessionId,
                    promptId: activeRun.promptId,
                });
                const timedOut = await waitForSettledOrTimeout(activeRun.settled, SEND_BUSY_WAIT_MS);
                if (!timedOut) {
                    return this.ensureOfficeSession(params, ownerWebContentsId);
                }
                electron_log_1.default.warn('[local-agent] model switch wait timed out while prompt is still active', {
                    sessionId: params.sessionId,
                    acpSessionId: existing.acpSessionId,
                    promptId: activeRun.promptId,
                });
            }
            throw new Error('当前任务执行中，暂不可切换模型');
        }
        if (permissionPolicyChanged && existing?.promptInFlight) {
            throw new Error('当前任务执行中，暂不可切换权限');
        }
        // box-agent-acp 在 session/new 时绑定 thinking 与 execution profile，
        // 所以任一控制项切换都必须重建 ACP session；否则新策略不会生效。
        // 只有调用方显式给了对应控制字段时才比较——sendPrompt 内部的
        // ensureOfficeSession 不会带这些字段，不能因为 undefined 就吹掉活跃 session。
        const thinkingChanged = !!existing &&
            params.thinkingEnabled !== undefined &&
            existing.thinkingEnabled !== thinkingEnabled;
        const executionProfileChanged = !!existing &&
            params.executionProfile !== undefined &&
            existing.executionProfile !== executionProfile;
        const requestedExpertId = params.expert?.id || undefined;
        const requestedExpertTeamId = params.expertTeam?.id || undefined;
        const requestedExpertRevision = params.expert?.revision || undefined;
        const requestedExpertTeamRevision = params.expertTeam?.revision || undefined;
        const expertContextProvided = params.expert !== undefined || params.expertTeam !== undefined;
        const expertChanged = !!existing &&
            expertContextProvided &&
            ((existing.expertId || undefined) !== requestedExpertId ||
                (existing.expertTeamId || undefined) !== requestedExpertTeamId ||
                (existing.expertRevision || undefined) !== requestedExpertRevision ||
                (existing.expertTeamRevision || undefined) !== requestedExpertTeamRevision);
        const workspaceUpgradeNeeded = !!existing &&
            params.workspaceModeHint === 'code_project' &&
            existing.artifactMode !== 'project' &&
            workspaceResolution.artifactMode === 'project';
        const workspaceSessionOutputLayoutChanged = !!existing &&
            params.workspaceModeHint === 'session_output' &&
            workspaceResolution.artifactMode === 'output' &&
            (normalizeComparablePath(existing.workspaceDir) !==
                normalizeComparablePath(workspaceResolution.sessionWorkspaceDir) ||
                normalizeComparablePath(existing.artifactRootDir) !==
                    normalizeComparablePath(requestedArtifactRootDir));
        const workspaceSessionOutputNeeded = !!existing &&
            params.workspaceModeHint === 'session_output' &&
            workspaceResolution.artifactMode === 'output' &&
            (existing.artifactMode !== 'output' || workspaceSessionOutputLayoutChanged);
        const workspaceChanged = !!existing &&
            typeof params.workspaceDir === 'string' &&
            !!params.workspaceDir.trim() &&
            normalizeComparablePath(existing.workspaceDir) !==
                normalizeComparablePath(workspaceResolution.sessionWorkspaceDir);
        const envContext = this.getEnvironmentContextSnapshot();
        const refreshedHyperFramesEnvContext = existing && existing.hyperFramesRuntimeAvailable !== true
            ? hyperFramesEnvContextFromEnvContext(envContext)
            : undefined;
        const refreshedHyperFramesEnvSignature = hyperFramesEnvSignature(refreshedHyperFramesEnvContext);
        const hyperFramesCapabilityBecameAvailable = !!existing &&
            refreshedHyperFramesEnvContext?.available === true &&
            refreshedHyperFramesEnvSignature !== existing.hyperFramesEnvSignature;
        const needNewSession = params.forceNewSession ||
            thinkingChanged ||
            executionProfileChanged ||
            permissionPolicyChanged ||
            expertChanged ||
            workspaceChanged ||
            workspaceUpgradeNeeded ||
            workspaceSessionOutputNeeded ||
            hyperFramesCapabilityBecameAvailable;
        const ensureSessionPayload = {
            sessionId: params.sessionId,
            ownerWebContentsId,
            hasExistingSession: !!existing,
            existingAcpSessionId: existing?.acpSessionId,
            existingThinkingEnabled: existing?.thinkingEnabled,
            requestedThinkingEnabled: params.thinkingEnabled,
            normalizedThinkingEnabled: thinkingEnabled,
            existingExecutionProfile: existing?.executionProfile,
            requestedExecutionProfile: params.executionProfile,
            normalizedExecutionProfile: executionProfile,
            requestedModelBinding: requestedModelBinding ?? null,
            existingModelBinding: existing?.modelBinding ?? null,
            modelBindingChanged,
            permissionPolicyChanged,
            thinkingChanged,
            executionProfileChanged,
            expertChanged,
            requestedTaskId: requestedTaskId ?? null,
            existingTaskId: existing?.taskId ?? null,
            existingArtifactTaskId: existing?.artifactTaskId ?? null,
            artifactTaskChanged,
            requestedExpertId: requestedExpertId || null,
            requestedExpertTeamId: requestedExpertTeamId || null,
            requestedExpertRevision: requestedExpertRevision || null,
            requestedExpertTeamRevision: requestedExpertTeamRevision || null,
            existingExpertId: existing?.expertId || null,
            existingExpertTeamId: existing?.expertTeamId || null,
            existingExpertRevision: existing?.expertRevision || null,
            existingExpertTeamRevision: existing?.expertTeamRevision || null,
            forceNewSession: !!params.forceNewSession,
            workspaceModeHint: params.workspaceModeHint ?? null,
            workspaceUpgradeNeeded,
            workspaceSessionOutputNeeded,
            workspaceSessionOutputLayoutChanged,
            workspaceChanged,
            hyperFramesCapabilityBecameAvailable,
            existingHyperFramesRuntimeAvailable: existing?.hyperFramesRuntimeAvailable ?? null,
            refreshedHyperFramesRuntimeAvailable: refreshedHyperFramesEnvContext?.available ?? null,
            workspaceUpgradeReason: workspaceResolution.workspaceUpgradeReason ?? null,
            needNewSession,
            sessionMode: params.sessionMode || null,
        };
        console.info('[local-agent] ensureOfficeSession', ensureSessionPayload);
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'ensureOfficeSession',
            ...ensureSessionPayload,
        });
        if (existing && !needNewSession) {
            if (workspaceResolution.workspaceInputKind !== 'selected_root') {
                this.ensureWorkspaceDir(params.sessionId, workspaceResolution.sessionWorkspaceDir, {
                    createIfMissing: false,
                    ...(params.allowMissingWorkspace ? { allowMissing: true } : {}),
                });
            }
            if (modelBindingProvided) {
                existing.modelBinding = requestedModelBinding;
            }
            existing.taskId = requestedTaskId;
            existing.artifactTaskId = requestedTaskId;
            existing.artifactRootDir = requestedArtifactRootDir;
            return {
                state: existing,
                created: false,
                ...(existing.sessionMeta ? { meta: existing.sessionMeta } : {}),
            };
        }
        if (existing && needNewSession) {
            this.dropPendingPermissionsForSession(params.sessionId);
            this.officeSessions.delete(params.sessionId);
            this.forgetAcpSession(existing.acpSessionId);
        }
        await this.ensureInitialized();
        const { workspaceDir, fallback: workspaceFallback } = this.ensureWorkspaceDir(params.sessionId, workspaceResolution.sessionWorkspaceDir, {
            createIfMissing: workspaceResolution.workspaceInputKind === 'selected_root',
            ...(params.allowMissingWorkspace ? { allowMissing: true } : {}),
        });
        const artifactMode = workspaceFallback
            ? 'output'
            : workspaceResolution.artifactMode;
        const artifactRootDir = artifactMode === 'output'
            ? workspaceFallback
                ? (0, exports.resolveTaskArtifactRoot)(workspaceDir, requestedTaskId)
                : requestedArtifactRootDir || workspaceDir
            : requestedArtifactRootDir || workspaceDir;
        const projectRootDir = artifactMode === 'project' ? workspaceResolution.projectRootDir || workspaceDir : undefined;
        const effectiveSessionMode = (0, localAgentWorkspace_1.resolveLocalAgentSessionModeForWorkspace)({
            explicitSessionMode: requestedSessionMode,
            artifactMode,
            selectedRootKind: workspaceResolution.selectedRootKind,
            workspaceModeHint: params.workspaceModeHint,
        });
        if (workspaceFallback) {
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'workspaceDirFallback',
                sessionId: params.sessionId,
                requested: workspaceFallback.requested,
                fallback: workspaceFallback.resolved,
                code: workspaceFallback.code,
                message: workspaceFallback.message,
            });
        }
        const metaEntries = {};
        const upstreamSessionId = getForwardableLocalAgentSessionId(params.sessionId);
        if (upstreamSessionId) {
            metaEntries.session_id = upstreamSessionId;
        }
        if (requestedTaskId) {
            metaEntries.task_id = requestedTaskId;
            metaEntries.taskId = requestedTaskId;
        }
        if (effectiveSessionMode) {
            metaEntries.session_mode = effectiveSessionMode;
        }
        if (params.thinkingEnabled !== undefined) {
            metaEntries.deep_think = thinkingEnabled;
        }
        if (params.expert) {
            metaEntries.expert = params.expert;
        }
        if (params.expertTeam) {
            metaEntries.expert_team = params.expertTeam;
        }
        if (params._meta && typeof params._meta === 'object' && !Array.isArray(params._meta)) {
            Object.entries((0, exports.stripReservedLocalAgentMeta)(params._meta)).forEach(([key, value]) => {
                if (value !== undefined) {
                    metaEntries[key] = value;
                }
            });
        }
        const existingHostCapabilities = metaEntries.host_capabilities &&
            typeof metaEntries.host_capabilities === 'object' &&
            !Array.isArray(metaEntries.host_capabilities)
            ? metaEntries.host_capabilities
            : {};
        metaEntries.host_capabilities = {
            ...existingHostCapabilities,
            skillhub_search: 1,
            skillhub_install: 1,
            runtime_environment: 1,
        };
        if (params.executionProfile !== undefined) {
            metaEntries.execution_profile = executionProfile;
        }
        if (effectiveModelBinding) {
            metaEntries.llm_binding = effectiveModelBinding;
        }
        if (params.permissionPolicy) {
            metaEntries.permission_mode = params.permissionPolicy.permissionMode;
            metaEntries.filesystem_policy = {
                filesystem_scope: 'session_workspace',
                session_workspace_root: workspaceDir,
                allowed_directories: params.permissionPolicy.sessionGrantedDirectories,
            };
        }
        metaEntries.artifact_mode = artifactMode;
        metaEntries.workspace_layout = {
            selected_root_dir: workspaceResolution.selectedRootDir ?? null,
            selected_root_kind: workspaceResolution.selectedRootKind,
            project_root_dir: projectRootDir ?? null,
            session_workspace_dir: workspaceDir,
            artifact_root_dir: artifactRootDir ?? null,
            artifact_mode: artifactMode,
            upgrade_reason: workspaceResolution.workspaceUpgradeReason ?? null,
            fallback_applied: !!workspaceFallback,
        };
        if (envContext && Object.keys(envContext).length > 0) {
            metaEntries.env_context = envContext;
        }
        metaEntries.client_info = (0, exports.buildBoxAgentClientInfo)();
        const envContextRuntimeSummary = summarizeEnvContextRuntimes(envContext);
        if (envContextRuntimeSummary) {
            electron_log_1.default.info('[local-agent] ACP env_context runtimes', envContextRuntimeSummary);
            console.info('[local-agent] ACP env_context runtimes', envContextRuntimeSummary);
        }
        const sessionNewPayload = {
            sessionId: params.sessionId,
            taskId: requestedTaskId ?? null,
            requestedThinkingEnabled: params.thinkingEnabled,
            normalizedThinkingEnabled: thinkingEnabled,
            requestedExecutionProfile: params.executionProfile,
            normalizedExecutionProfile: executionProfile,
            modelBinding: effectiveModelBinding ?? null,
            metaEntries,
            workspaceDir,
            selectedWorkspaceDir: workspaceResolution.selectedRootDir ?? null,
            selectedRootKind: workspaceResolution.selectedRootKind,
            artifactMode,
            workspaceInputKind: workspaceResolution.workspaceInputKind,
            effectiveSessionMode: effectiveSessionMode ?? null,
            workspaceModeHint: params.workspaceModeHint ?? null,
            workspaceUpgradeReason: workspaceResolution.workspaceUpgradeReason ?? null,
            hyperFramesCapabilityBecameAvailable,
            hyperFramesRuntimeAvailable: hyperFramesEnvContextFromEnvContext(envContext)?.available ?? null,
            projectRootDir: projectRootDir ?? null,
            artifactRootDir: artifactRootDir ?? null,
            recreatedFromExisting: !!existing,
            expertId: requestedExpertId || null,
            expertTeamId: requestedExpertTeamId || null,
            expertRevision: requestedExpertRevision || null,
            expertTeamRevision: requestedExpertTeamRevision || null,
        };
        console.info('[local-agent] ACP session/new payload', sessionNewPayload);
        this.emitDebugToOwner(ownerWebContentsId, {
            event: 'acpSessionNewPayload',
            ...sessionNewPayload,
        });
        // buildEnvContext 等异步准备期间配置仍可能发生变化。真正发送 session/new 前
        // 再过一次版本栅栏，确保 builtin 模型绑定不会进入持有旧外部端点的进程。
        if (this.runtimeConfigLeaseCount === 0) {
            await this.ensureRuntimeConfigApplied();
        }
        let result;
        try {
            result = await this.request('session/new', {
                cwd: workspaceDir,
                mcpServers: [],
                ...(Object.keys(metaEntries).length > 0 ? { _meta: metaEntries } : {}),
            }, {
                timeoutMs: SESSION_NEW_TIMEOUT_MS,
                timeoutMessage: SESSION_NEW_TIMEOUT_MESSAGE,
                resetConnectionOnTimeout: true,
            });
            electron_log_1.default.info('[local-agent] ACP session/new resolved', {
                sessionId: params.sessionId,
                acpSessionId: result?.sessionId,
                workspaceDir,
                artifactMode,
                resultKeys: result && typeof result === 'object' ? Object.keys(result) : [],
            });
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'acpSessionNewResolved',
                sessionId: params.sessionId,
                acpSessionId: result?.sessionId,
                workspaceDir,
                artifactMode,
            });
        }
        catch (error) {
            const e = error;
            electron_log_1.default.error('[local-agent] ACP session/new failed', {
                sessionId: params.sessionId,
                workspaceDir,
                sessionMode: params.sessionMode ?? null,
                thinkingEnabled,
                executionProfile,
                error: error instanceof Error ? error.message : String(error),
                code: e.code,
                errno: e.errno,
                syscall: e.syscall,
                errPath: e.path,
                rpcData: e.data,
                stack: error instanceof Error ? error.stack : undefined,
                recentStderr: this.recentStderrLines.slice(-20),
            });
            this.emitDebugToOwner(ownerWebContentsId, {
                event: 'acpSessionNewFailed',
                sessionId: params.sessionId,
                workspaceDir,
                sessionMode: params.sessionMode ?? null,
                thinkingEnabled,
                executionProfile,
                error: error instanceof Error ? error.message : String(error),
                code: typeof e.code === 'string' || typeof e.code === 'number' ? e.code : undefined,
            });
            throw error;
        }
        const acpSessionId = result?.sessionId;
        if (!acpSessionId) {
            throw new Error('box-agent 没有返回有效的 sessionId');
        }
        const sessionHyperFramesEnvContext = hyperFramesEnvContextFromEnvContext(envContext);
        const sessionHyperFramesEnvSignature = hyperFramesEnvSignature(sessionHyperFramesEnvContext);
        const meta = this.extractSessionNewMeta(result);
        const state = {
            acpSessionId,
            taskId: requestedTaskId,
            artifactTaskId: artifactRootDir ? requestedTaskId : undefined,
            workspaceDir,
            requestedWorkspaceDir: workspaceFallback?.requested ?? workspaceDir,
            selectedWorkspaceDir: workspaceResolution.selectedRootDir,
            selectedRootKind: workspaceResolution.selectedRootKind,
            artifactMode,
            workspaceInputKind: workspaceResolution.workspaceInputKind,
            sessionMode: effectiveSessionMode,
            modelBinding: effectiveModelBinding,
            permissionPolicy: params.permissionPolicy,
            projectRootDir,
            artifactRootDir,
            workspaceUpgradeReason: workspaceResolution.workspaceUpgradeReason,
            promptInFlight: false,
            activePromptId: 0,
            ownerKind: ownerWebContentsId === EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID
                ? 'external_gateway'
                : 'renderer',
            ownerWebContentsId,
            thinkingEnabled,
            executionProfile,
            expertId: requestedExpertId,
            expertTeamId: requestedExpertTeamId,
            expertRevision: requestedExpertRevision,
            expertTeamRevision: requestedExpertTeamRevision,
            hyperFramesEnvSignature: sessionHyperFramesEnvSignature,
            hyperFramesRuntimeAvailable: sessionHyperFramesEnvContext?.available,
            sessionMeta: meta,
        };
        if ((this.sessionWorkspaceGenerations.get(params.sessionId) ?? 0) !== workspaceGeneration) {
            throw Object.assign(new Error('会话工作区已重新定位，请使用新目录重试'), {
                code: 'SESSION_WORKSPACE_RELINKED',
            });
        }
        this.officeSessions.set(params.sessionId, state);
        this.acpToOffice.set(acpSessionId, params.sessionId);
        return {
            state,
            created: true,
            ...(meta ? { meta } : {}),
            ...(workspaceFallback ? { workspaceFallback } : {}),
        };
    }
    extractSessionNewMeta(result) {
        if (!result || typeof result !== 'object' || Array.isArray(result)) {
            return undefined;
        }
        const meta = result._meta;
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
            return undefined;
        }
        return meta;
    }
    ensureWorkspaceDir(sessionId, workspaceDir, options = {}) {
        const requestedWorkspaceDir = typeof workspaceDir === 'string' ? workspaceDir.trim() : '';
        const defaultDir = path.join(electron_1.app.getPath('userData'), 'mnt');
        const resolvedWorkspaceDir = requestedWorkspaceDir && path.isAbsolute(requestedWorkspaceDir)
            ? path.resolve(requestedWorkspaceDir)
            : defaultDir;
        if (options.createIfMissing === false &&
            options.allowMissing === true &&
            (0, workspaceDirectoryStatus_1.checkWorkspaceDirectoryStatus)(resolvedWorkspaceDir) === 'missing') {
            // Keep the durable session cwd. Box-Agent owns recreation on newSession/prompt.
            return { workspaceDir: resolvedWorkspaceDir };
        }
        electron_log_1.default.info('[local-agent][diag] ensureWorkspaceDir attempt', {
            sessionId,
            requestedWorkspaceDir,
            resolvedWorkspaceDir,
            requestedIsAbsolute: requestedWorkspaceDir ? path.isAbsolute(requestedWorkspaceDir) : false,
            userDataDir: electron_1.app.getPath('userData'),
        });
        const tryMakeDir = (dir) => {
            if (options.createIfMissing === false) {
                const status = (0, workspaceDirectoryStatus_1.checkWorkspaceDirectoryStatus)(dir);
                if (status !== 'available') {
                    throw Object.assign(new Error(`会话工作区不存在或不可访问：${dir}`), {
                        code: 'SESSION_WORKSPACE_MISSING',
                        path: dir,
                    });
                }
            }
            else {
                fs.mkdirSync(dir, { recursive: true });
            }
            // accessSync(W_OK) 在 Windows Admin 账号下会忽略 Unix mode bits（如 40444），
            // 导致只读目录被误判为可写。改用实际写入测试确保跨平台准确性。
            const testFile = path.join(dir, `.write-test-${Date.now()}`);
            try {
                fs.writeFileSync(testFile, '');
                fs.unlinkSync(testFile);
            }
            catch (writeError) {
                const e = writeError;
                const wrapped = Object.assign(new Error(`${e.code || 'EACCES'}: not writable, ${dir}`), { code: e.code || 'EACCES', errno: e.errno, syscall: 'write', path: dir });
                throw wrapped;
            }
        };
        const logStat = (dir) => {
            try {
                const stat = fs.statSync(dir);
                electron_log_1.default.info('[local-agent][diag] ensureWorkspaceDir ok', {
                    sessionId,
                    resolvedWorkspaceDir: dir,
                    isDirectory: stat.isDirectory(),
                    mode: stat.mode.toString(8),
                    uid: stat.uid,
                    gid: stat.gid,
                });
            }
            catch (statError) {
                electron_log_1.default.warn('[local-agent][diag] ensureWorkspaceDir stat failed', {
                    sessionId,
                    resolvedWorkspaceDir: dir,
                    message: statError instanceof Error ? statError.message : String(statError),
                });
            }
        };
        try {
            tryMakeDir(resolvedWorkspaceDir);
            logStat(resolvedWorkspaceDir);
            return { workspaceDir: resolvedWorkspaceDir };
        }
        catch (mkdirError) {
            const e = mkdirError;
            const recoverable = e.code === 'EACCES' ||
                e.code === 'EPERM' ||
                e.code === 'EROFS' ||
                e.code === 'ENOENT' ||
                e.code === 'ENOTDIR';
            electron_log_1.default.error('[local-agent][diag] ensureWorkspaceDir mkdir failed', {
                sessionId,
                resolvedWorkspaceDir,
                code: e.code,
                errno: e.errno,
                syscall: e.syscall,
                path: e.path,
                message: e.message,
                recoverable,
            });
            if (options.createIfMissing === false) {
                throw Object.assign(new Error(`会话工作区不存在或不可访问：${resolvedWorkspaceDir}`), {
                    code: 'SESSION_WORKSPACE_MISSING',
                    path: resolvedWorkspaceDir,
                    cause: mkdirError,
                });
            }
            if (!recoverable || resolvedWorkspaceDir === defaultDir) {
                throw mkdirError;
            }
            try {
                tryMakeDir(defaultDir);
            }
            catch (fallbackError) {
                const fe = fallbackError;
                electron_log_1.default.error('[local-agent][diag] ensureWorkspaceDir fallback failed', {
                    sessionId,
                    fallbackDir: defaultDir,
                    code: fe.code,
                    errno: fe.errno,
                    message: fe.message,
                });
                throw fallbackError;
            }
            electron_log_1.default.warn('[local-agent] workspaceDir fallback applied', {
                sessionId,
                requested: resolvedWorkspaceDir,
                fallback: defaultDir,
                code: e.code,
            });
            logStat(defaultDir);
            return {
                workspaceDir: defaultDir,
                fallback: {
                    requested: resolvedWorkspaceDir,
                    resolved: defaultDir,
                    code: e.code || 'EACCES',
                    message: e.message,
                },
            };
        }
    }
    async ensureInitialized() {
        if (this.initialized) {
            return;
        }
        if (!this.initPromise) {
            const generation = this.windowsStartupGeneration;
            const assertCurrent = () => this.assertWindowsStartupCurrent(generation);
            this.initPromise = (async () => {
                const maxAttempts = 3;
                const retryDelayMs = 3000;
                for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                    try {
                        assertCurrent();
                        await this.spawnServer();
                        assertCurrent();
                        const modelBinding = await this.withDefaultModelBinding();
                        assertCurrent();
                        const result = await this.request('initialize', {
                            protocolVersion: 1,
                            clientCapabilities: {
                                fs: {
                                    readTextFile: false,
                                    writeTextFile: false,
                                },
                                terminal: false,
                            },
                            clientInfo: {
                                name: (0, exports.readOfficePackageName)(),
                                version: electron_1.app.getVersion(),
                            },
                            _meta: {
                                ...modelBinding,
                                client_info: (0, exports.buildBoxAgentClientInfo)(),
                            },
                        }, {
                            timeoutMs: 15_000,
                            timeoutMessage: 'box-agent ACP 初始化超时（15s）',
                        });
                        assertCurrent();
                        if (!result?.protocolVersion) {
                            throw new Error('box-agent ACP initialize 失败');
                        }
                        this.initialized = true;
                        this.loadedConfigRevision = this.childConfigRevision;
                        electron_log_1.default.info('[local-agent] box-agent initialized with runtime config revision', {
                            childPid: this.child?.pid ?? null,
                            loadedConfigRevision: this.loadedConfigRevision,
                            desiredConfigRevision: this.desiredConfigRevision,
                        });
                        if (this.connectorRuntimeProvider) {
                            const child = this.child;
                            const isCurrent = () => this.initialized && this.child === child;
                            // ACP 已就绪；连接器按凭据、配置的顺序后台恢复，不阻塞会话。
                            void Promise.resolve()
                                .then(() => {
                                if (!isCurrent())
                                    return;
                                return (0, connectorRuntimeRestore_1.restoreConnectorRuntime)(this.connectorRuntimeProvider(), (method, params) => {
                                    if (!isCurrent())
                                        return Promise.reject(new Error('ACP 连接已替换'));
                                    return this.request(method, params, { timeoutMs: 120_000 });
                                }, () => (isCurrent() ? this.connectorRuntimeProvider?.().config : undefined));
                            })
                                .catch(error => {
                                if (isCurrent())
                                    electron_log_1.default.warn('[connectors] background runtime restore failed', error);
                            });
                        }
                        return;
                    }
                    catch (err) {
                        // An old attempt must neither retry after disposal nor kill a replacement.
                        assertCurrent();
                        console.warn(`[local-agent] 初始化尝试 ${attempt}/${maxAttempts} 失败:`, err instanceof Error ? err.message : err);
                        // 清理失败的进程：必须连孙子进程一起树杀（见 killChildTree 注释），
                        // 否则每次超时只杀本体、留下 MCP node/chromium/jupyter/soffice 孤儿，
                        // 这些孤儿锁住 runtime 文件后会让后续每次重启都卡死 → 自我强化的超时循环。
                        if (this.child) {
                            this.killChildTree(this.child);
                        }
                        this.child = null;
                        this.childConfigRevision = null;
                        this.loadedConfigRevision = null;
                        this.agentEnvSnapshot = null;
                        if (isNonRetryableAcpStartupError(err)) {
                            throw err;
                        }
                        if (attempt < maxAttempts) {
                            await new Promise(r => setTimeout(r, retryDelayMs));
                        }
                        else {
                            throw err;
                        }
                    }
                }
            })().catch(error => {
                if (generation === this.windowsStartupGeneration) {
                    this.initPromise = null;
                    this.initialized = false;
                }
                throw error;
            });
        }
        await this.initPromise;
    }
    assertWindowsStartupCurrent(generation) {
        if (generation !== this.windowsStartupGeneration) {
            throw Object.assign(new Error('Box-Agent startup cancelled during Windows teardown'), {
                code: 'BOX_AGENT_STARTUP_CANCELLED',
            });
        }
    }
    async spawnServer() {
        const generation = this.windowsStartupGeneration;
        if (this.child && !this.child.killed) {
            return;
        }
        // 外置 Python/Node/Git 只影响对应工具能力，不作为普通对话的启动条件。
        // Agent 本体仍由下面的启动配置解析和可执行文件检查负责。
        // Electron 被 SIGKILL/系统强退时退出钩子不会执行；macOS/Linux 用上次写入的
        // pid 文件清理经过进程身份校验的 Box-Agent 孤儿，再启动新实例。
        await this.reapOrphanPosixChild();
        // Optional browser discovery must not delay ACP or ordinary conversations.
        // Use the cached PATH if ready; browser tools may be unavailable until prepared.
        void (0, browserToolsManager_1.ensureNpxCached)().catch(error => {
            electron_log_1.default.warn('[local-agent] background npx detection failed', error);
        });
        const launch = this.resolveLaunchConfig();
        this.assertLaunchConfigAvailable(launch);
        console.info('[local-agent] launching box-agent ACP', {
            launchMode: launch.launchMode,
            command: launch.command,
            args: launch.args,
            cwd: launch.cwd,
        });
        const agentEnv = await this.createAgentEnv(launch.agentVenvDir, launch.hasVenvPython);
        this.assertWindowsStartupCurrent(generation);
        const runtimeEnvSummary = summarizeAgentRuntimeEnv(agentEnv);
        electron_log_1.default.info('[local-agent] ACP runtime env', runtimeEnvSummary);
        console.info('[local-agent] ACP runtime env', runtimeEnvSummary);
        // Best-effort ownership before launch; assign before ACP initialization.
        // The updater and independently launched applications are not in this Job.
        let job;
        if (process.platform === 'win32') {
            try {
                job = (0, windowsProcessJob_1.createWindowsProcessJob)();
            }
            catch (error) {
                electron_log_1.default.warn('[local-agent] Windows Job unavailable; using taskkill cleanup', error);
            }
        }
        const closeUnusedJob = () => {
            try {
                job?.close();
            }
            catch (error) {
                electron_log_1.default.warn('[local-agent] Failed to release unused Windows Job', error);
            }
        };
        let child;
        try {
            child = (0, child_process_1.spawn)(launch.command, launch.args, {
                cwd: launch.cwd,
                stdio: ['pipe', 'pipe', 'pipe'],
                env: agentEnv,
                // macOS/Linux 独立进程组用于退出时一次清理 ACP、MCP、Chromium/Jupyter 等后代。
                detached: shouldCreateBoxAgentProcessGroup(),
            });
        }
        catch (error) {
            closeUnusedJob();
            throw error;
        }
        this.agentEnvSnapshot = agentEnv;
        this.child = child;
        if (job) {
            if (child.pid) {
                try {
                    job.assign(child.pid);
                    this.windowsChildJobs.set(child, job);
                }
                catch (error) {
                    electron_log_1.default.warn('[local-agent] Windows Job assignment failed; using taskkill cleanup', error);
                    closeUnusedJob();
                }
                // The root can exit before its tools. Keep the Job until all members stop.
                child.once('exit', () => {
                    if (this.windowsChildJobs.has(child))
                        this.killChildTree(child);
                });
            }
            else
                closeUnusedJob();
        }
        this.childConfigRevision = this.desiredConfigRevision;
        if (child.pid)
            this.writeChildPidFile(child.pid);
        this.appendStderrLog(`\n===== box-agent spawn ${new Date().toISOString()} pid=${child.pid ?? '?'} mode=${launch.launchMode} =====\n`);
        child.stdout.on('data', chunk => {
            // 旧进程在 dispose 之后还可能 flush 出 buffered stdout，
            // 这时已经 spawn 了新 child，老回包不能再喂给当前的 stdoutBuffer / pending。
            if (this.child !== child) {
                return;
            }
            this.handleStdoutChunk(chunk.toString());
        });
        child.stderr.on('data', chunk => {
            const text = chunk.toString();
            const receiveLoopFailed = isAcpReceiveLoopFailureText(text);
            const lines = text
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean);
            if (lines.length > 0) {
                this.recentStderrLines.push(...lines);
                if (this.recentStderrLines.length > 100) {
                    this.recentStderrLines.splice(0, this.recentStderrLines.length - 100);
                }
                // box-agent 的 MCP loader / 连接诊断（Loading MCP tools… / Deferred lazy MCP
                // server… / ✗ MCP server '…' raised during connect / No command specified…）
                // 以及 stdlib logging 全部只走 stderr。officev3 之前仅 console.warn + 留 100 行
                // 内存，console.warn 不会被 electron-log 落盘，导出的反馈日志里完全看不到，
                // 无法区分「连上没注册」「没连上」「懒加载未触发」。这里把 stderr 持久化到
                // 独立文件 box-agent-stderr.log（与 box-agent.log 同目录，导出时按 box-agent*
                // 前缀自动打包），不污染 raccoon.log，也不和 box-agent 自身结构化日志混写。
                this.appendStderrLog(text);
            }
            console.warn('[box-agent-acp]', text.trim());
            if (receiveLoopFailed) {
                this.handleAcpConnectionLost(new Error('box-agent ACP 接收循环已断开，正在重启本地 Agent'), child);
            }
        });
        child.on('error', error => {
            // 只有当 error 属于当前 active child 时才把整体管理器置为失败，
            // 否则只是被替换的旧进程在收尾，不应该影响新连接。
            if (this.child !== child) {
                return;
            }
            this.handleProcessFailure(error);
        });
        child.on('close', code => {
            if (child.pid)
                this.clearChildPidFile(child.pid);
            // dispose() 后旧 child 退出时，this.child 可能已经是新 child（或 null）。
            // 这种情况下不能把新 child 的引用置空，也不能 reject 新 child 的 pending 请求。
            if (this.child !== child) {
                return;
            }
            // 注意：这里不做 taskkill /t。本体已自行退出，按 pid 树杀一来捞不到
            // 已脱离的孙子（/t 在 root pid 不存在时不会遍历子树），二来 spawn(taskkill)
            // 是异步的——真正执行时 Node 可能已释放进程句柄、pid 被 OS 回收，存在
            // 误杀复用该 pid 的无关进程的窗口。树杀只在进程仍存活时做（dispose / 重试路径）。
            this.child = null;
            this.childConfigRevision = null;
            this.loadedConfigRevision = null;
            this.agentEnvSnapshot = null;
            this.notifyRuntimeIdleIfNeeded();
            if (!this.initialized && code === 0) {
                return;
            }
            this.handleProcessFailure(new Error(`box-agent ACP 已退出 (code=${code ?? 'unknown'})`));
        });
    }
    getStderrLogStream() {
        if (this.stderrLogStream) {
            return this.stderrLogStream;
        }
        try {
            const logsDir = electron_1.app.getPath('logs');
            fs.mkdirSync(logsDir, { recursive: true });
            const filePath = path.join(logsDir, 'box-agent-stderr.log');
            // 体积封顶：超过 8MB 从头开始，避免长期运行写满磁盘 / 导出包过大。
            try {
                if (fs.statSync(filePath).size > 8 * 1024 * 1024) {
                    fs.truncateSync(filePath, 0);
                }
            }
            catch {
                // 文件不存在等，忽略
            }
            const stream = fs.createWriteStream(filePath, { flags: 'a' });
            stream.on('error', err => {
                console.warn('[box-agent-stderr] 写入失败', err);
                if (this.stderrLogStream === stream) {
                    this.stderrLogStream = null;
                }
            });
            this.stderrLogStream = stream;
        }
        catch (err) {
            console.warn('[box-agent-stderr] 初始化失败', err);
            return null;
        }
        return this.stderrLogStream;
    }
    // 原样写入 box-agent stderr（保留原始换行与多行内容），不做逐行加工。
    appendStderrLog(text) {
        const stream = this.getStderrLogStream();
        if (!stream) {
            return;
        }
        try {
            stream.write(text);
        }
        catch (err) {
            console.warn('[box-agent-stderr] 写入异常', err);
        }
    }
    async createAgentEnv(agentVenvDir, hasVenvPython) {
        const env = normalizeAgentPath({
            ...process.env,
            ...(0, cuaHost_1.getCuaHostEnv)(),
            ...(0, tmeetPaths_1.getTmeetCliEnv)(),
            ...(0, boxAgentConfig_1.getBoxAgentMcpHostOverrides)(),
            BOX_AGENT_MCP_CONFIG_PATH: (0, connectorMcpManager_1.getConnectorMcpPaths)().userConfigPath,
            BOX_AGENT_USER_MCP_CONFIG_PATH: (0, connectorMcpManager_1.getConnectorMcpPaths)().userConfigPath,
            BOX_AGENT_SYSTEM_MCP_CONFIG_PATH: (0, connectorMcpManager_1.getConnectorMcpPaths)().systemConfigPath,
            BOX_AGENT_RESERVED_MCP_SERVER_NAMES: JSON.stringify((0, connectorOwnership_1.getReservedMcpServerNames)()),
            PYTHONUNBUFFERED: '1',
        });
        // officev3 会为了内置 Jupyter/embedded python 注入一组 Python 变量。
        // box-agent 使用自己独立的 venv，不能继承这些值，否则会出现
        // "No module named 'encodings'" 这类前缀/stdlib 错位问题。
        delete env.PYTHONHOME;
        delete env.PYTHONPATH;
        delete env.PYTHONEXECUTABLE;
        delete env.__PYVENV_LAUNCHER__;
        delete env.VIRTUAL_ENV;
        delete env.ZHIHU_ACCESS_SECRET;
        delete env.ZHIHU_CLI_HOME;
        delete env.MIDU_APP_SECRET;
        delete env.MIDU_USER_ID;
        if (hasVenvPython && agentVenvDir) {
            const venvBinDir = process.platform === 'win32'
                ? path.join(agentVenvDir, 'Scripts')
                : path.join(agentVenvDir, 'bin');
            env.VIRTUAL_ENV = agentVenvDir;
            env.PATH = env.PATH ? `${venvBinDir}${path.delimiter}${env.PATH}` : venvBinDir;
        }
        // Windows-only: inject bundled bash so frozen and dev share the same shell
        // execution path. Python is handled cross-platform by
        // augmentEnvWithManagedPythonRuntime below; it also keeps the legacy
        // BOX_AGENT_BUNDLED_PYTHON alias for older ACP builds.
        if (process.platform === 'win32') {
            // git 属于"三件套"，瘦身后落 ~/.box-agent（provision），过渡期回退包内。
            const bundledRuntimeDir = (0, runtimeLocation_1.getActiveStableRuntimeDir)();
            if (!env.BOX_AGENT_BUNDLED_BASH) {
                const bundledBash = path.join(bundledRuntimeDir, 'runtime', 'PortableGit', 'usr', 'bin', 'bash.exe');
                if (fs.existsSync(bundledBash)) {
                    env.BOX_AGENT_BUNDLED_BASH = bundledBash;
                }
            }
        }
        if (!env.BOX_AGENT_LOG_LEVEL) {
            env.BOX_AGENT_LOG_LEVEL = electron_1.app.isPackaged ? 'info' : 'warn';
        }
        if (!env.BOX_AGENT_LOG_FILE) {
            env.BOX_AGENT_LOG_FILE = path.join(electron_1.app.getPath('logs'), 'box-agent.log');
        }
        try {
            fs.mkdirSync(path.dirname(env.BOX_AGENT_LOG_FILE), { recursive: true });
        }
        catch {
            // best-effort: if mkdir fails the child will surface the open error
        }
        const renderRuntime = await (0, renderRuntimeManager_1.resolveRenderRuntimeEnv)();
        if (renderRuntime.runtimeRoot) {
            env.BOX_AGENT_RENDER_RUNTIME = renderRuntime.runtimeRoot;
        }
        if (renderRuntime.soffice) {
            env.BOX_AGENT_SOFFICE = renderRuntime.soffice;
        }
        else {
            delete env.BOX_AGENT_SOFFICE;
        }
        if (renderRuntime.pdftoppm) {
            env.BOX_AGENT_PDFTOPPM = renderRuntime.pdftoppm;
        }
        else {
            delete env.BOX_AGENT_PDFTOPPM;
        }
        if (renderRuntime.pathDirs.length > 0) {
            const existingPath = env.PATH || '';
            const mergedPath = [
                ...renderRuntime.pathDirs,
                ...existingPath.split(path.delimiter).filter(Boolean),
            ];
            env.PATH = Array.from(new Set(mergedPath)).join(path.delimiter);
            electron_log_1.default.info('已注入 box-agent 渲染运行时', {
                runtimeRoot: renderRuntime.runtimeRoot,
                hasSoffice: Boolean(renderRuntime.soffice),
                hasPdftoppm: Boolean(renderRuntime.pdftoppm),
            });
        }
        const envWithManagedPythonRuntime = (0, managedPythonRuntime_1.augmentEnvWithManagedPythonRuntime)((0, bundledPandoc_1.augmentEnvWithBundledPandoc)(env));
        const envWithPythonRuntime = this.augmentEnvWithFallbackPythonRuntime(envWithManagedPythonRuntime, agentVenvDir, hasVenvPython);
        const envWithManagedNodeDeps = (0, managedNodeDependencies_1.augmentEnvWithManagedNodeDependencies)(envWithPythonRuntime);
        const envWithBrowserTools = {
            ...envWithManagedNodeDeps,
            ...(0, browserToolsManager_1.getBrowserToolsEnvOverrides)(),
            ...(0, hyperframesRuntimeManager_1.buildHyperFramesRuntimeEnvOverrides)(),
        };
        // Finder 启动的 Electron process.env.PATH 极简，不含 ~/.nvm/.../bin 等用户级 Node 目录。
        // box-agent 里 Playwright MCP 会 spawn `npx -y @playwright/mcp`，不补 PATH 就 ENOENT。
        // browserToolsManager.prewarmNpxPath 已在 app ready 时缓存了用户 npx 所在目录。
        const envWithNpxPath = (0, browserToolsManager_1.augmentEnvWithNpxPath)(envWithBrowserTools);
        const envWithRipgrep = augmentEnvWithBundledRipgrep(envWithNpxPath);
        return {
            ...(0, obsidianHostConfig_1.augmentEnvWithObsidianCli)(augmentEnvWithBundledCliShims(envWithRipgrep)),
            // 最后才注入当前账号拥有的企业凭据，禁止继承其他客户端的同名变量。
            ...this.runtimeEnvironmentProvider?.(),
        };
    }
    augmentEnvWithFallbackPythonRuntime(env, agentVenvDir, hasVenvPython) {
        if (env.BOX_AGENT_PYTHON) {
            return env;
        }
        const pythonRuntime = this.resolvePythonRuntimeEnv(agentVenvDir, hasVenvPython, env.PATH);
        if (!pythonRuntime.python) {
            return env;
        }
        const nextEnv = {
            ...env,
            BOX_AGENT_PYTHON: pythonRuntime.python,
        };
        if (pythonRuntime.pathDir) {
            const existingPath = env.PATH || '';
            const mergedPath = [
                pythonRuntime.pathDir,
                ...existingPath.split(path.delimiter).filter(Boolean),
            ];
            nextEnv.PATH = Array.from(new Set(mergedPath)).join(path.delimiter);
        }
        return nextEnv;
    }
    resolvePythonRuntimeEnv(agentVenvDir, hasVenvPython, pathValue) {
        const candidates = [];
        if (hasVenvPython && agentVenvDir) {
            candidates.push(process.platform === 'win32'
                ? path.join(agentVenvDir, 'Scripts', 'python.exe')
                : path.join(agentVenvDir, 'bin', 'python'));
        }
        candidates.push(...this.getPythonPathCandidates(pathValue));
        const python = Array.from(new Set(candidates)).find(candidate => this.isExecutableFile(candidate));
        if (!python) {
            return {};
        }
        return {
            python,
            pathDir: path.dirname(python),
        };
    }
    getPythonPathCandidates(pathValue) {
        const binaryNames = process.platform === 'win32' ? ['python.exe', 'python3.exe'] : ['python3', 'python'];
        const pathDirs = (pathValue || '').split(path.delimiter).filter(Boolean);
        const candidates = pathDirs.flatMap(dir => binaryNames.map(binary => path.join(dir, binary)));
        if (process.platform === 'darwin') {
            candidates.push('/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3');
        }
        else if (process.platform !== 'win32') {
            candidates.push('/usr/local/bin/python3', '/usr/bin/python3', '/bin/python3');
        }
        return candidates;
    }
    isExecutableFile(candidate) {
        if (!fs.existsSync(candidate)) {
            return false;
        }
        if (process.platform === 'win32') {
            return true;
        }
        try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return true;
        }
        catch (_error) {
            return false;
        }
    }
    resolveLaunchConfig() {
        const configuredCommand = process.env.BOX_AGENT_ACP_CMD?.trim();
        if (configuredCommand) {
            return {
                command: configuredCommand,
                args: [],
                cwd: electron_1.app.getPath('userData'),
                launchMode: 'configured-command',
                hasVenvPython: false,
            };
        }
        const configuredDir = process.env.BOX_AGENT_DIR?.trim();
        if (configuredDir) {
            return this.resolveLaunchConfigFromDir(configuredDir, 'configured-dir');
        }
        const bundledLaunch = this.resolveLaunchConfigFromBundled();
        if (bundledLaunch) {
            return bundledLaunch;
        }
        if (this.isBoxAgentCommandAvailable()) {
            const winPath = process.platform === 'win32' ? this.resolveBoxAgentCommandFromPath() : null;
            return {
                command: winPath || 'box-agent-acp',
                args: [],
                cwd: electron_1.app.getPath('userData'),
                launchMode: 'path-command',
                hasVenvPython: false,
            };
        }
        if (!electron_1.app.isPackaged) {
            const devAgentDir = path.join(os.homedir(), 'Dev', 'lab', 'mini-agent_claude');
            if (fs.existsSync(devAgentDir)) {
                return this.resolveLaunchConfigFromDir(devAgentDir, 'dev-dir');
            }
        }
        return {
            command: 'box-agent-acp',
            args: [],
            cwd: electron_1.app.getPath('userData'),
            launchMode: 'path-command',
            hasVenvPython: false,
        };
    }
    resolveLaunchConfigFromBundled() {
        // acp 本体（manifest + 启动命令）随包，始终走 resources / build-resources。
        const runtimeDir = (0, runtimeLocation_1.getAcpRuntimeDir)();
        const manifestPath = path.join(runtimeDir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            return null;
        }
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            return this.resolveManifestLaunchConfig({
                manifest,
                runtimeDir,
                sourceLabel: 'bundled runtime',
                launchMode: 'bundled-resource',
            });
        }
        catch (error) {
            console.warn('[local-agent] failed to parse bundled runtime manifest', error);
            return null;
        }
    }
    isBoxAgentCommandAvailable() {
        const pathEnv = process.env.PATH || '';
        const pathEntries = pathEnv.split(path.delimiter).filter(Boolean);
        const candidateNames = process.platform === 'win32'
            ? ['box-agent-acp.exe', 'box-agent-acp.cmd', 'box-agent-acp.bat']
            : ['box-agent-acp'];
        return pathEntries.some(entry => candidateNames.some(candidate => this.isExecutableFile(path.join(entry, candidate))));
    }
    assertLaunchConfigAvailable(launch) {
        // The default PATH fallback is only valid when the command is actually present. A missing
        // bundled manifest must not turn into three delayed `spawn box-agent-acp ENOENT` attempts: it
        // is a deterministic host setup error and remote session_start needs a stable failure code.
        if (launch.launchMode === 'path-command' && !this.isBoxAgentCommandAvailable()) {
            throw createLocalAgentRuntimeUnavailableError();
        }
    }
    resolveBoxAgentCommandFromPath() {
        if (process.platform !== 'win32') {
            return null;
        }
        const pathEnv = process.env.PATH || '';
        const pathEntries = pathEnv.split(path.delimiter).filter(Boolean);
        const candidateNames = ['box-agent-acp.exe', 'box-agent-acp.cmd', 'box-agent-acp.bat'];
        for (const entry of pathEntries) {
            for (const candidate of candidateNames) {
                const command = path.join(entry, candidate);
                if (fs.existsSync(command)) {
                    return command;
                }
            }
        }
        return null;
    }
    resolveLaunchConfigFromDir(agentDir, source) {
        const bundledManifestPath = path.join(agentDir, 'manifest.json');
        if (fs.existsSync(bundledManifestPath)) {
            try {
                const manifest = JSON.parse(fs.readFileSync(bundledManifestPath, 'utf8'));
                const manifestLaunch = this.resolveManifestLaunchConfig({
                    manifest,
                    runtimeDir: agentDir,
                    sourceLabel: `${source} runtime`,
                    launchMode: `${source}:manifest`,
                });
                if (manifestLaunch) {
                    return manifestLaunch;
                }
            }
            catch (error) {
                console.warn('[local-agent] failed to parse configured runtime manifest', error);
            }
        }
        const agentVenvDir = path.join(agentDir, '.venv');
        const venvPython = process.platform === 'win32'
            ? path.join(agentVenvDir, 'Scripts', 'python.exe')
            : path.join(agentVenvDir, 'bin', 'python');
        if (fs.existsSync(venvPython)) {
            return {
                command: venvPython,
                args: ['-m', 'box_agent.acp.server'],
                cwd: agentDir,
                launchMode: `${source}:venv-python`,
                agentDir,
                agentVenvDir,
                hasVenvPython: true,
            };
        }
        return {
            command: 'uv',
            args: ['run', 'box-agent-acp'],
            cwd: agentDir,
            launchMode: `${source}:uv`,
            agentDir,
            agentVenvDir,
            hasVenvPython: false,
        };
    }
    resolveManifestLaunchConfig({ manifest, runtimeDir, sourceLabel, launchMode, }) {
        const entry = manifest.entry?.trim();
        if (!entry) {
            console.warn(`[local-agent] ${sourceLabel} manifest missing entry`, runtimeDir);
            return null;
        }
        if (manifest.platform && manifest.platform !== process.platform) {
            console.warn(`[local-agent] ${sourceLabel} platform mismatch`, JSON.stringify({ expected: process.platform, actual: manifest.platform, runtimeDir }));
            return null;
        }
        if (manifest.arch && manifest.arch !== process.arch) {
            console.warn(`[local-agent] ${sourceLabel} arch mismatch`, JSON.stringify({ expected: process.arch, actual: manifest.arch, runtimeDir }));
            return null;
        }
        const resolvedRuntimeDir = path.resolve(runtimeDir);
        const command = path.resolve(runtimeDir, entry);
        const relativeEntryPath = path.relative(resolvedRuntimeDir, command);
        if (relativeEntryPath.startsWith('..') ||
            path.isAbsolute(relativeEntryPath) ||
            relativeEntryPath === '') {
            console.warn(`[local-agent] ${sourceLabel} entry escapes runtime dir`, {
                runtimeDir,
                entry,
            });
            return null;
        }
        if (!fs.existsSync(command)) {
            console.warn(`[local-agent] ${sourceLabel} entry not found`, command);
            return null;
        }
        if (process.platform !== 'win32') {
            try {
                fs.accessSync(command, fs.constants.X_OK);
            }
            catch (_error) {
                console.warn(`[local-agent] ${sourceLabel} entry is not executable`, command);
                return null;
            }
        }
        return {
            command,
            args: [],
            cwd: runtimeDir,
            launchMode,
            runtimeDir,
            runtimeVersion: manifest.version || '',
            agentDir: runtimeDir,
            hasVenvPython: false,
        };
    }
    handleStdoutChunk(chunk) {
        this.stdoutBuffer += chunk;
        const lines = this.stdoutBuffer.split('\n');
        this.stdoutBuffer = lines.pop() || '';
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) {
                continue;
            }
            try {
                const message = JSON.parse(trimmed);
                this.handleRpcMessage(message);
            }
            catch (error) {
                console.error('解析 box-agent ACP 消息失败:', error, trimmed);
            }
        }
    }
    handleRpcMessage(message) {
        if (typeof message.id === 'number' && typeof message.method === 'string') {
            this.handleReverseRequest(message);
            return;
        }
        if (message.method === 'session/update' && message.params?.sessionId) {
            const acpSessionId = message.params.sessionId;
            const oneShotSession = this.oneShotSessions.get(acpSessionId);
            if (oneShotSession) {
                this.handleOneShotSessionUpdate(oneShotSession, message.params.update);
                return;
            }
            const officeSessionId = this.acpToOffice.get(acpSessionId);
            if (!officeSessionId) {
                return;
            }
            const state = this.officeSessions.get(officeSessionId);
            if (!state) {
                return;
            }
            message.params.update = (0, agentBrowserSessions_1.publishAgentBrowserResult)(state.promptInFlight ? state.ownerWebContentsId : undefined, officeSessionId, message.params.update, state.activePromptRun
                ? `${state.activePromptRun.acpSessionId}:${state.activePromptRun.promptId}`
                : undefined);
            this.trackChangeWrite(acpSessionId, officeSessionId, state, message.params.update);
            const artifactGuard = (0, localAgentArtifactGuard_1.shouldForwardLocalAgentArtifactUpdate)(message.params.update, {
                sessionId: officeSessionId,
                taskId: state.activePromptRun ? state.activePromptRun.taskId : state.taskId,
                turnId: state.activePromptRun?.turnId,
                workspaceDir: state.workspaceDir,
                artifactMode: state.artifactMode,
                artifactRootDir: state.artifactRootDir,
                projectRootDir: state.projectRootDir,
            });
            if (!artifactGuard.allowed) {
                electron_log_1.default.warn('[local-agent] dropped artifact update outside current session', {
                    sessionId: officeSessionId,
                    acpSessionId,
                    reason: artifactGuard.reason,
                    artifactSessionId: artifactGuard.artifactSessionId ?? null,
                    artifactPath: artifactGuard.artifactPath ?? null,
                    allowedRoots: artifactGuard.allowedRoots ?? [],
                });
                this.emitDebugToOwner(state.ownerWebContentsId, {
                    event: 'artifactUpdateDropped',
                    sessionId: officeSessionId,
                    acpSessionId,
                    reason: artifactGuard.reason,
                    artifactSessionId: artifactGuard.artifactSessionId ?? null,
                    artifactPath: artifactGuard.artifactPath ?? null,
                    allowedRoots: artifactGuard.allowedRoots ?? [],
                });
                return;
            }
            const artifact = (0, localAgentArtifactGuard_1.getLocalAgentArtifactRecordFromUpdate)(message.params.update);
            const promptId = state.activePromptRun?.promptId ?? state.activePromptId;
            if (artifact && promptId !== undefined) {
                const artifactId = String(artifact.artifact_id || artifact.artifactId || '').trim();
                const artifactRevisionId = String(artifact.artifact_revision_id || artifact.artifactRevisionId || '').trim();
                if (artifactId && artifactRevisionId) {
                    const trackedKey = this.getTrackedOperationKey(officeSessionId, promptId);
                    const existing = this.trackedArtifactRevisions.get(trackedKey) || [];
                    if (!existing.some(item => item.artifactRevisionId === artifactRevisionId)) {
                        existing.push({
                            artifactId,
                            artifactRevisionId,
                            taskId: String(artifact.task_id || artifact.taskId || state.taskId || '').trim() ||
                                undefined,
                            relativePath: String(artifact.rel_path || artifact.relPath || '').trim() || undefined,
                            absolutePath: artifactGuard.artifactPath,
                            sha256: String(artifact.sha256 || '').trim() || undefined,
                            editMode: artifact.edit_mode === 'editable' || artifact.edit_mode === 'read_only'
                                ? artifact.edit_mode
                                : undefined,
                        });
                        this.trackedArtifactRevisions.set(trackedKey, existing);
                    }
                }
            }
            const skillUsageName = getReportableSkillUsageName(message.params.update);
            if (skillUsageName) {
                void (0, skillHubManager_1.reportSkillHubSkillUsage)(skillUsageName).catch(error => {
                    electron_log_1.default.warn('[skillhub] skill usage report failed', {
                        sessionId: officeSessionId,
                        skillName: skillUsageName,
                        error: error instanceof Error ? error.message : String(error),
                    });
                });
            }
            this.emitToSession(officeSessionId, {
                kind: 'session/update',
                sessionId: officeSessionId,
                promptId: state.activePromptRun?.promptId ?? state.activePromptId,
                update: message.params.update,
            });
            return;
        }
        if (typeof message.id === 'number') {
            const pending = this.pending.get(message.id);
            if (!pending) {
                return;
            }
            this.pending.delete(message.id);
            this.notifyRuntimeIdleIfNeeded();
            if (message.error) {
                const durationMs = Date.now() - pending.startedAt;
                electron_log_1.default.error('[local-agent] ACP RPC failed', {
                    id: message.id,
                    method: pending.method,
                    durationMs,
                    params: pending.paramsSummary,
                    error: {
                        code: message.error?.code,
                        message: message.error?.message,
                        data: message.error?.data,
                    },
                    recentStderr: this.recentStderrLines.slice(-20),
                });
                const errorMessage = message.error?.message || 'box-agent ACP 请求失败';
                const details = typeof message.error?.data?.details === 'string' ? message.error.data.details.trim() : '';
                // Electron IPC forwards only Error.message.
                const error = new Error(details && details !== errorMessage ? `${errorMessage}: ${details}` : errorMessage);
                error.code = message.error?.code;
                error.data = message.error?.data;
                pending.reject(error);
                return;
            }
            electron_log_1.default.info('[local-agent] ACP RPC resolved', {
                id: message.id,
                method: pending.method,
                durationMs: Date.now() - pending.startedAt,
                result: this.summarizeRpcResult(pending.method, message.result),
            });
            pending.resolve(message.result);
        }
    }
    handleReverseRequest(message) {
        if (message.method === '_session/runtime_environment' ||
            message.method === 'session/runtime_environment') {
            void this.dispatchRuntimeEnvironment(message);
            return;
        }
        if (message.method === '_session/memory_proposal' ||
            message.method === 'session/memory_proposal') {
            // dispatchMemoryProposal 内部已经 ack（含 plan→skip / 无 plan→{}），
            // 若有 plan 还会缓存到 pendingPlans 等待用户在记忆中心决策。
            this.dispatchMemoryProposal(message);
            return;
        }
        if (message.method === '_session/skillhub_search' ||
            message.method === 'session/skillhub_search') {
            void this.dispatchSkillHubSearch(message);
            return;
        }
        if (message.method === '_session/skillhub_install' ||
            message.method === 'session/skillhub_install') {
            void this.dispatchSkillHubInstall(message);
            return;
        }
        if (message.method !== 'permission/request' &&
            message.method !== 'session/request_permission') {
            this.respondToAgent(message.id, null, {
                code: -32601,
                message: 'Method not found',
            });
            return;
        }
        const permissionParams = this.extractPermissionRequestParams(message.method, message.params);
        const officeSessionId = this.resolveOfficeSessionId(message.params, permissionParams);
        if (!officeSessionId) {
            this.respondToAgent(message.id, null, {
                code: -32600,
                message: 'Unknown session',
            });
            return;
        }
        const state = this.officeSessions.get(officeSessionId);
        if (!state) {
            this.respondToAgent(message.id, null, {
                code: -32600,
                message: 'Unknown session',
            });
            return;
        }
        if (this.getSessionOwnerKind(state) === 'external_gateway') {
            electron_log_1.default.warn('[local-agent] denied interactive permission request from external gateway', {
                sessionId: officeSessionId,
                method: message.method,
                scope: permissionParams.scope,
            });
            this.respondToAgent(message.id, this.buildPermissionResponse(message.method, 'cancel'));
            return;
        }
        const requestId = `perm-${officeSessionId}-${message.id}`;
        const pending = {
            rpcId: message.id,
            rpcMethod: message.method,
            params: permissionParams,
            sessionId: officeSessionId,
            ownerWebContentsId: state.ownerWebContentsId,
        };
        this.pendingPermissions.set(requestId, pending);
        // 到点自动按取消处理，避免权限弹窗长时间挂死应用（用户感知为「死机」）
        pending.timer = setTimeout(() => {
            this.finalizePermission(requestId, 'cancel', {
                reason: 'timeout',
                dismissRenderer: true,
            });
        }, PERMISSION_DECISION_TIMEOUT_MS);
        pending.timer.unref?.();
        // 优先在发起会话的渲染窗口内弹非阻塞确认框，窗口不可用时回退原生对话框
        this.dispatchPermissionRequest(requestId);
    }
    async dispatchRuntimeEnvironment(message) {
        const params = (message.params ?? {});
        const sessionId = this.resolveOfficeSessionId(message.params);
        const state = sessionId ? this.officeSessions.get(sessionId) : undefined;
        if (!state || this.getSessionOwnerKind(state) === 'external_gateway') {
            this.respondToAgent(message.id, null, {
                code: -32600,
                message: 'Unknown or unsupported session',
            });
            return;
        }
        const { capability, action } = params;
        if ((capability !== 'python' &&
            capability !== 'node' &&
            capability !== 'git' &&
            capability !== 'browser' &&
            capability !== 'chromium') ||
            (action !== 'status' && action !== 'ensure')) {
            this.respondToAgent(message.id, null, { code: -32602, message: 'Invalid runtime request' });
            return;
        }
        const child = this.child;
        try {
            const result = capability === 'browser'
                ? await (0, browserToolsManager_1.requestBrowserRuntimeCapability)(action)
                : capability === 'chromium'
                    ? await (0, chromiumRuntime_1.requestChromiumRuntimeCapability)(action)
                    : await (0, runtimeProvisionController_1.requestRuntimeCapability)(capability, action);
            if (this.child !== child || this.officeSessions.get(sessionId) !== state)
                return;
            let mcp;
            if (capability === 'browser') {
                try {
                    const current = await this.getMcpStatus();
                    const server = current.servers.find(server => server.owner === 'system' && server.name === 'playwright');
                    mcp = server
                        ? {
                            state: server.state,
                            toolCount: server.toolCount,
                            error: server.error ? (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(server.error) : null,
                        }
                        : { state: current.loading ? 'connecting' : 'unknown' };
                }
                catch (error) {
                    mcp = { state: 'unknown', error: (0, runtimeDiagnostics_1.redactRuntimeDiagnostic)(String(error)) };
                }
            }
            // A wait may outlive its ACP connection or session. Never answer on a new child.
            if (this.child !== child || this.officeSessions.get(sessionId) !== state)
                return;
            const env = {};
            if (result.status === 'ready') {
                const current = {
                    ...(capability === 'chromium'
                        ? (0, chromiumRuntime_1.getPythonChromiumEnv)()
                        : await this.createAgentEnv(undefined, false)),
                    ...(capability === 'browser' ? (0, browserToolsManager_1.getBrowserToolsEnvOverrides)() : {}),
                };
                for (const key of [
                    'PATH',
                    'NODE_PATH',
                    'BOX_AGENT_PYTHON',
                    'BOX_AGENT_PYTHON3',
                    'BOX_AGENT_SANDBOX_PYTHON',
                    'BOX_AGENT_BUNDLED_PYTHON',
                    'BOX_AGENT_BUNDLED_BASH',
                    'BOX_AGENT_NODE',
                    'BOX_AGENT_NPM',
                    'BOX_AGENT_NPX',
                    'BOX_AGENT_PLAYWRIGHT_MODULE_PATH',
                    'RACCOON_ELECTRON_EXECUTABLE',
                    'RACCOON_ELECTRON_APP',
                    'PLAYWRIGHT_BROWSERS_PATH',
                    'BOX_AGENT_BROWSER_EXECUTABLE_PATH',
                    'PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH',
                    'BOX_AGENT_PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH',
                ]) {
                    if (typeof current[key] === 'string')
                        env[key] = current[key];
                }
                if (process.platform === 'win32' && env.BOX_AGENT_BUNDLED_BASH) {
                    const gitRoot = path.dirname(path.dirname(path.dirname(env.BOX_AGENT_BUNDLED_BASH)));
                    env.PATH = [path.join(gitRoot, 'cmd'), path.join(gitRoot, 'usr', 'bin'), env.PATH]
                        .filter(Boolean)
                        .join(path.delimiter);
                }
            }
            // 原生渲染探测会异步启动子进程，等待期间仍需守住原 ACP 会话归属。
            if (this.child !== child || this.officeSessions.get(sessionId) !== state)
                return;
            this.respondToAgent(message.id, { ...result, ...(mcp ? { mcp } : {}), env });
        }
        catch {
            if (this.child === child && this.officeSessions.get(sessionId) === state)
                this.respondToAgent(message.id, {
                    status: 'failed',
                    capability,
                    error: 'Runtime preparation failed; inspect Local environment detection.',
                });
        }
    }
    async dispatchSkillHubSearch(message) {
        const params = message.params && typeof message.params === 'object'
            ? message.params
            : {};
        const officeSessionId = this.resolveOfficeSessionId(message.params);
        const state = officeSessionId ? this.officeSessions.get(officeSessionId) : undefined;
        if (!officeSessionId || !state) {
            this.respondToAgent(message.id, null, {
                code: -32600,
                message: 'Unknown session',
            });
            return;
        }
        const query = typeof params.query === 'string' ? params.query.trim() : '';
        const gapType = typeof params.gapType === 'string' ? params.gapType.trim() : '';
        const allowedGapTypes = new Set([
            'missing_connector',
            'missing_tool_or_runtime',
            'missing_artifact_format',
            'missing_specialized_workflow',
            'missing_domain_knowledge',
        ]);
        const unsafeQuery = query.length < 2 ||
            query.length > 100 ||
            /[\r\n]/.test(query) ||
            /https?:\/\/|file:\/\//i.test(query) ||
            /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(query) ||
            /(?:^|\s)(?:\/[^\s]+|[A-Za-z]:[\\/][^\s]+|~[/\\][^\s]+)/.test(query);
        if (unsafeQuery || !allowedGapTypes.has(gapType)) {
            this.respondToAgent(message.id, null, {
                code: -32602,
                message: 'Invalid SkillHub search request',
            });
            return;
        }
        const requestedLimit = Number(params.limit);
        const limit = Number.isSafeInteger(requestedLimit)
            ? Math.min(3, Math.max(1, requestedLimit))
            : 3;
        const startedAt = Date.now();
        try {
            const page = await (0, skillHubManager_1.listSkillHubSkills)({ search: query, page: 1, pageSize: limit });
            const items = page.items.slice(0, limit);
            const candidates = state.skillHubCandidates ?? new Map();
            for (const item of items) {
                candidates.delete(item.id);
                candidates.set(item.id, item);
            }
            while (candidates.size > MAX_SESSION_SKILLHUB_CANDIDATES) {
                const oldestId = candidates.keys().next().value;
                if (typeof oldestId !== 'string')
                    break;
                candidates.delete(oldestId);
            }
            state.skillHubCandidates = candidates;
            electron_log_1.default.info('[local-agent] SkillHub capability search completed', {
                sessionId: officeSessionId,
                gapType,
                resultCount: items.length,
                durationMs: Date.now() - startedAt,
            });
            this.respondToAgent(message.id, { status: items.length > 0 ? 'found' : 'empty', items });
        }
        catch (error) {
            electron_log_1.default.warn('[local-agent] SkillHub capability search unavailable', {
                sessionId: officeSessionId,
                gapType,
                durationMs: Date.now() - startedAt,
                error: error instanceof Error ? error.message : String(error),
            });
            this.respondToAgent(message.id, { status: 'unavailable', items: [] });
        }
    }
    async dispatchSkillHubInstall(message) {
        const params = message.params && typeof message.params === 'object'
            ? message.params
            : {};
        const officeSessionId = this.resolveOfficeSessionId(message.params);
        const state = officeSessionId ? this.officeSessions.get(officeSessionId) : undefined;
        if (!officeSessionId || !state) {
            this.respondToAgent(message.id, null, {
                code: -32600,
                message: 'Unknown session',
            });
            return;
        }
        const skillId = typeof params.skillId === 'string' ? params.skillId.trim() : '';
        const candidate = state.skillHubCandidates?.get(skillId);
        if (!candidate) {
            this.respondToAgent(message.id, null, {
                code: -32602,
                message: 'SkillHub candidate was not returned for this session',
            });
            return;
        }
        if (!state.approvedSkillHubInstalls?.has(skillId)) {
            this.respondToAgent(message.id, {
                status: 'failed',
                error: 'SkillHub installation was not approved',
            });
            return;
        }
        state.approvedSkillHubInstalls.delete(skillId);
        const startedAt = Date.now();
        try {
            const result = await (0, skillHubManager_1.ensureSkillHubSkillInstalled)({
                skillId: candidate.id,
                slug: candidate.slug,
                displayName: candidate.name,
                publisherDisplayName: candidate.publisherDisplayName,
            });
            electron_log_1.default.info('[local-agent] SkillHub conversational installation completed', {
                sessionId: officeSessionId,
                skillId: candidate.id,
                slug: candidate.slug,
                status: result.status,
                durationMs: Date.now() - startedAt,
            });
            this.respondToAgent(message.id, result);
        }
        catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            electron_log_1.default.warn('[local-agent] SkillHub conversational installation failed', {
                sessionId: officeSessionId,
                skillId: candidate.id,
                slug: candidate.slug,
                durationMs: Date.now() - startedAt,
                error: detail,
            });
            this.respondToAgent(message.id, {
                status: 'failed',
                error: detail.slice(0, 500),
            });
        }
    }
    dispatchPermissionRequest(requestId) {
        const pending = this.pendingPermissions.get(requestId);
        if (!pending) {
            return;
        }
        const params = pending.params;
        const payload = {
            requestId,
            sessionId: pending.sessionId,
            acpSessionId: params.acpSessionId,
            scope: params.scope,
            requested_scope: params.requested_scope,
            path: params.path,
            reason: params.reason,
            command: params.command,
            risk: params.risk,
            temporary_supported: params.temporary_supported,
            persistent_supported: params.persistent_supported,
            persistent_label: params.persistent_label,
        };
        const delivered = this.emitToOwner(pending.ownerWebContentsId, 'local-agent:permission-request', payload);
        if (delivered) {
            pending.deliveredToRenderer = true;
            this.nudgeOwnerWindow(pending.ownerWebContentsId);
            return;
        }
        // B：发起窗口不可用时，回退到加固后的原生对话框
        void this.showPermissionDialog(requestId);
    }
    // 把发起会话的窗口带到前台并轻提醒，避免用户错过权限弹窗（不强抢焦点）
    nudgeOwnerWindow(webContentsId) {
        const win = electron_1.BrowserWindow.getAllWindows().find(window => !window.isDestroyed() && window.webContents.id === webContentsId);
        if (!win) {
            return;
        }
        try {
            if (win.isMinimized())
                win.restore();
            if (!win.isVisible())
                win.show();
            win.flashFrame(true);
        }
        catch {
            // 提醒失败不影响主流程
        }
    }
    // 权限请求的唯一解析出口：清理计时器、回包给 box-agent、按需持久化、关闭渲染层弹窗。
    // 多路径（渲染层响应 / 原生对话框 / 超时 / 会话取消）都经此处，靠 pending 是否存在做幂等。
    finalizePermission(requestId, decision, opts = {}) {
        const pending = this.pendingPermissions.get(requestId);
        if (!pending) {
            return;
        }
        const resolvedDecision = (0, permissions_1.canApproveLocalAgentPermission)(pending.params) ? decision : 'cancel';
        this.pendingPermissions.delete(requestId);
        this.notifyRuntimeIdleIfNeeded();
        if (pending.timer) {
            clearTimeout(pending.timer);
            pending.timer = undefined;
        }
        electron_log_1.default.info('[BoxAgentManager] permission resolved', {
            requestId,
            decision: resolvedDecision,
            reason: opts.reason,
            via: pending.deliveredToRenderer ? 'renderer' : 'native',
        });
        if (resolvedDecision !== 'cancel' &&
            pending.params.scope === 'skillhub' &&
            pending.params.requested_scope?.startsWith('install:')) {
            const skillId = pending.params.requested_scope.slice('install:'.length).trim();
            const state = this.officeSessions.get(pending.sessionId);
            if (skillId && state?.skillHubCandidates?.has(skillId)) {
                const approved = state.approvedSkillHubInstalls ?? new Set();
                approved.add(skillId);
                state.approvedSkillHubInstalls = approved;
            }
        }
        this.respondToAgent(pending.rpcId, this.buildPermissionResponse(pending.rpcMethod, resolvedDecision));
        if (resolvedDecision === 'persistent') {
            void this.persistPermissionAsync(pending.sessionId, pending.params);
        }
        if (opts.dismissRenderer && pending.deliveredToRenderer) {
            this.emitToOwner(pending.ownerWebContentsId, 'local-agent:permission-dismiss', { requestId });
        }
    }
    async showPermissionDialog(requestId) {
        const pending = this.pendingPermissions.get(requestId);
        if (!pending)
            return;
        const params = pending.params;
        const canApprove = (0, permissions_1.canApproveLocalAgentPermission)(params);
        let permissionLanguage = 'zh';
        if (params.scope === 'safety') {
            try {
                permissionLanguage = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language || 'zh';
            }
            catch {
                // Unreadable language metadata must not bypass or prevent a safety decision.
            }
        }
        const safetyCopy = params.scope === 'safety' ? permissions_1.safetyPermissionResources[permissionLanguage] : undefined;
        // 构建对话框文本
        const title = params.scope === 'filesystem'
            ? '需要额外文件权限'
            : params.scope === 'memory'
                ? '需要额外记忆权限'
                : params.scope === 'skillhub' && params.requested_scope?.startsWith('install:')
                    ? '需要安装 Skill'
                    : params.scope === 'external_app' && params.requested_scope === 'obsidian_launch'
                        ? '需要启动 Obsidian'
                        : params.scope === 'safety'
                            ? safetyCopy?.title || permissions_1.safetyPermissionResources.zh.title
                            : '需要额外权限';
        const pathDisplay = params.path ? params.path.replace(/^\/Users\/[^/]+/, '~') : '';
        let detail;
        if (safetyCopy) {
            const reason = (typeof params.risk === 'string' && params.risk.trim()) ||
                (typeof params.reason === 'string' && params.reason.trim()) ||
                safetyCopy.fallbackReason;
            detail = canApprove
                ? `${safetyCopy.command}：${params.command}\n${safetyCopy.reason}：${reason}`
                : `${safetyCopy.missingCommand}\n${safetyCopy.reason}：${reason}`;
        }
        else {
            detail = params.reason || '当前缺少继续执行所需的权限。';
            if (pathDisplay)
                detail = `路径：${pathDisplay}\n${detail}`;
            if (params.command)
                detail = `命令：${params.command}\n${detail}`;
        }
        // 根据支持的选项构建按钮
        const buttons = [];
        const decisions = [];
        if (canApprove && params.temporary_supported !== false) {
            buttons.push(safetyCopy?.allowOnce || '仅本次允许');
            decisions.push('temporary');
        }
        if (canApprove && params.persistent_supported !== false) {
            buttons.push(safetyCopy
                ? (typeof params.persistent_label === 'string' && params.persistent_label.trim()) ||
                    safetyCopy.allowAlways
                : this.getPersistentPermissionButtonLabel(params));
            decisions.push('persistent');
        }
        buttons.push(safetyCopy?.cancel || '取消');
        decisions.push('cancel');
        // 解析父窗口：优先发起会话的窗口，回退任一存活窗口；确保对话框可见、不丢到窗口背后
        const parentWindow = electron_1.BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.webContents.id === pending.ownerWebContentsId) || electron_1.BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
        if (parentWindow) {
            try {
                if (parentWindow.isMinimized())
                    parentWindow.restore();
                if (!parentWindow.isVisible())
                    parentWindow.show();
            }
            catch {
                // 置前失败不影响弹窗
            }
        }
        // 临时降下所有 alwaysOnTop 窗口，确保原生对话框可见
        const topWindows = electron_1.BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.isAlwaysOnTop());
        for (const w of topWindows)
            w.setAlwaysOnTop(false);
        const restoreTopWindows = () => {
            for (const w of topWindows) {
                if (!w.isDestroyed())
                    w.setAlwaysOnTop(true);
            }
        };
        const dialogOptions = {
            type: 'question',
            title,
            message: title,
            detail,
            buttons,
            defaultId: params.scope === 'safety' ? buttons.length - 1 : 0,
            cancelId: buttons.length - 1,
        };
        try {
            const { response } = parentWindow
                ? await electron_1.dialog.showMessageBox(parentWindow, dialogOptions)
                : await electron_1.dialog.showMessageBox(dialogOptions);
            restoreTopWindows();
            const decision = decisions[response] || 'cancel';
            this.finalizePermission(requestId, decision, { reason: 'native-dialog' });
        }
        catch (error) {
            restoreTopWindows();
            electron_log_1.default.warn('[BoxAgentManager] permission dialog error:', error);
            this.finalizePermission(requestId, 'cancel', { reason: 'native-dialog-error' });
        }
    }
    handleOneShotSessionUpdate(state, update) {
        if (state.cancelRequested || !update)
            return;
        if (!['agent_message_chunk', 'agent_thought_chunk'].includes(update.sessionUpdate))
            return;
        const text = this.getTextContent(update);
        if (!text || text.startsWith('[Injected'))
            return;
        const kind = update.sessionUpdate === 'agent_thought_chunk' ? 'thought' : 'content';
        // 思考事件独立透传，不能混入最终文档；沿用一次性会话的取消和生命周期。
        if (kind === 'content')
            state.contentChunks.push(text);
        state.onUpdate?.({ kind, text });
    }
    getTextContent(update) {
        const rawContent = update?.content ?? update?.message?.content;
        const blocks = Array.isArray(rawContent)
            ? rawContent
            : rawContent && typeof rawContent === 'object'
                ? [rawContent]
                : [];
        return blocks
            .map((block) => {
            if (!block || typeof block !== 'object') {
                return '';
            }
            if (typeof block.text === 'string') {
                return block.text;
            }
            if (block.type === 'text' && typeof block.content === 'string') {
                return block.content;
            }
            return '';
        })
            .filter(Boolean)
            .join('');
    }
    withTimeout(promise, timeoutMs, message) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error(message));
            }, timeoutMs);
            promise
                .then(result => {
                clearTimeout(timer);
                resolve(result);
            })
                .catch(error => {
                clearTimeout(timer);
                reject(error);
            });
        });
    }
    handleAcpConnectionLost(error, child) {
        if (child && this.child !== child) {
            return;
        }
        electron_log_1.default.error('[local-agent] ACP connection lost', {
            error: error.message,
            pendingCount: this.pending.size,
            officeSessionCount: this.officeSessions.size,
        });
        const activeChild = this.child;
        this.child = null;
        this.childConfigRevision = null;
        this.loadedConfigRevision = null;
        this.stdoutBuffer = '';
        if (activeChild && !activeChild.killed) {
            this.killChildTree(activeChild);
        }
        this.handleProcessFailure(error);
    }
    handleProcessFailure(error) {
        for (const [id, pending] of this.pending.entries()) {
            pending.reject(error);
            this.pending.delete(id);
        }
        this.initPromise = null;
        this.initialized = false;
        this.loadedConfigRevision = null;
        this.agentEnvSnapshot = null;
        for (const [sessionId, state] of this.officeSessions.entries()) {
            if (state.promptInFlight) {
                if (state.activePowerSaveReason) {
                    (0, powerSaveBlockerManager_1.releasePowerSaveBlocker)(state.activePowerSaveReason);
                    state.activePowerSaveReason = undefined;
                }
                void this.finalizeTrackedPromptOperation({
                    sessionId,
                    promptId: state.activePromptId,
                    workspaceDir: state.workspaceDir,
                    outcome: 'error',
                    errorMessage: error.message || 'box-agent ACP 已断开',
                }).catch(finalizeError => {
                    electron_log_1.default.warn('finalize tracked operation failed after process failure', {
                        sessionId,
                        promptId: state.activePromptId,
                        error: finalizeError instanceof Error ? finalizeError.message : String(finalizeError),
                    });
                });
            }
            this.emitToSession(sessionId, {
                kind: 'error',
                sessionId,
                promptId: state.activePromptId,
                message: error.message || 'box-agent ACP 已断开',
            });
        }
        this.pendingPermissions.clear();
        this.officeSessions.clear();
        this.sessionWorkspaceGenerations.clear();
        this.acpToOffice.clear();
        this.oneShotSessions.clear();
        this.oneShotSessionsByCancellationKey.clear();
        this.trackedOperations.clear();
        this.changeWriteTools.clear();
        this.trackedArtifactRevisions.clear();
        (0, powerSaveBlockerManager_1.releasePowerSaveBlockersByPrefix)('local-agent:');
        (0, powerSaveBlockerManager_1.releasePowerSaveBlockersByPrefix)('box-agent:one-shot:');
        this.notifyRuntimeIdleIfNeeded();
    }
    getPromptPowerSaveReason(sessionId, promptId) {
        return `local-agent:${sessionId}:${promptId}`;
    }
    /**
     * 收到 session/memory_proposal 后：
     *  - 立刻 ack（plan → {decision:'skip'}；老协议 → {decisions:{}}），不阻塞 agent turn
     *  - 若含 plan，缓存到 pendingPlans，广播 changed 让侧栏 + 记忆中心更新
     *  - 用户在记忆中心通过 memory:pending-plan-decide 真正决策（apply/reject/skip）
     */
    dispatchMemoryProposal(message) {
        const params = (message.params || {});
        const proposals = Array.isArray(params.proposals)
            ? params.proposals
            : [];
        const plan = params.plan && typeof params.plan === 'object' ? params.plan : undefined;
        electron_log_1.default.info('[BoxAgentManager] dispatchMemoryProposal received method=', message.method, 'paramsKeys=', params && typeof params === 'object' ? Object.keys(params) : typeof params, 'hasPlan=', Boolean(plan), 'proposalsLen=', proposals.length);
        // 立刻 ack —— agent 不被阻塞，14 天冷却期内不会重推同一候选
        if (plan) {
            this.respondToAgent(message.id, { decision: 'skip' });
        }
        else {
            this.respondToAgent(message.id, { decisions: {} });
        }
        if (!plan) {
            // 老协议候选已由记忆中心 Pull/Apply 流处理，无需缓存
            return true;
        }
        const requestId = (0, crypto_1.randomUUID)();
        const sessionId = typeof params.sessionId === 'string' && params.sessionId.trim() ? params.sessionId : '';
        const cached = {
            requestId,
            sessionId,
            proposals,
            plan,
            receivedAt: Date.now(),
        };
        this.pendingPlans.set(requestId, cached);
        this.broadcastPendingPlansChanged();
        return true;
    }
    listPendingPlans() {
        return Array.from(this.pendingPlans.values()).sort((a, b) => a.receivedAt - b.receivedAt);
    }
    /**
     * 接收记忆中心页面的最终决策，转写到 agent。
     * - apply / reject 调 _memory_proposal_apply（plan schema）
     * - skip 仅从本地缓存移除（agent 端 14 天冷却期已生效，等下次再推）
     */
    async decidePendingPlan(requestId, decision) {
        const cached = this.pendingPlans.get(requestId);
        if (!cached) {
            return { ok: false, error: 'pending plan not found' };
        }
        if (decision === 'skip') {
            this.pendingPlans.delete(requestId);
            this.broadcastPendingPlansChanged();
            return { ok: true };
        }
        try {
            const result = await this.request('_memory_proposal_apply', {
                sessionId: cached.sessionId,
                plan: cached.plan,
                decision,
            });
            if (decision === 'apply') {
                const core = typeof result?.core === 'string' ? result.core : '';
                electron_log_1.default.info('[BoxAgentManager] _memory_proposal_apply result keys:', result && typeof result === 'object' ? Object.keys(result) : typeof result, 'core.length=', core.length);
                if (core) {
                    try {
                        await (0, boxAgentMemory_1.syncMemoryEntriesFromCore)(core);
                    }
                    catch (syncError) {
                        electron_log_1.default.warn('[BoxAgentManager] syncMemoryEntriesFromCore failed:', syncError);
                    }
                }
                else {
                    electron_log_1.default.warn('[BoxAgentManager] apply returned no core, store not synced. raw result:', result);
                }
            }
            this.pendingPlans.delete(requestId);
            this.broadcastPendingPlansChanged();
            return { ok: true, result };
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            electron_log_1.default.warn('[BoxAgentManager] decidePendingPlan failed:', message);
            return { ok: false, error: message };
        }
    }
    broadcastPendingPlansChanged() {
        const count = this.pendingPlans.size;
        for (const window of electron_1.BrowserWindow.getAllWindows()) {
            if (window.isDestroyed())
                continue;
            const url = window.webContents.getURL() || '';
            if (url.includes('/electron/quick-bar'))
                continue;
            try {
                window.webContents.send('memory:pending-plans-changed', { count });
            }
            catch (error) {
                electron_log_1.default.warn('[BoxAgentManager] broadcastPendingPlansChanged failed:', error);
            }
        }
    }
    emitToSession(sessionId, event) {
        const state = this.officeSessions.get(sessionId);
        if (state &&
            event.promptId === state.activePromptId &&
            state.lastTerminalEvent?.promptId !== event.promptId &&
            ['done', 'error', 'paused', 'cancelled'].includes(event.kind)) {
            state.lastTerminalEvent = structuredClone(event);
            (0, agentBrowserSessions_1.endAgentBrowserTurn)(state.ownerWebContentsId, sessionId, `${state.acpSessionId}:${event.promptId}`);
        }
        for (const listener of this.eventSubscribers) {
            try {
                listener(event);
            }
            catch (error) {
                electron_log_1.default.warn('[BoxAgentManager] local-agent event subscriber failed:', error);
            }
        }
        if (!state) {
            return;
        }
        this.emitToOwner(state.ownerWebContentsId, 'local-agent:event', event);
    }
    getTrackedOperationKey(sessionId, promptId) {
        return `${sessionId}:${promptId}`;
    }
    findTrackedArtifactRevision(params) {
        const prefix = `${params.sessionId}:`;
        for (const [key, revisions] of this.trackedArtifactRevisions) {
            if (!key.startsWith(prefix))
                continue;
            const revision = revisions.find(item => item.taskId === params.taskId &&
                item.artifactId === params.artifactId &&
                item.artifactRevisionId === params.artifactRevisionId);
            if (!revision)
                continue;
            const state = this.officeSessions.get(params.sessionId);
            return state
                ? { ...revision, sessionId: params.sessionId, workspaceDir: state.workspaceDir }
                : null;
        }
        return null;
    }
    listTrackedArtifactRevisions(sessionId) {
        const prefix = `${sessionId}:`;
        const state = this.officeSessions.get(sessionId);
        if (!state)
            return [];
        return Array.from(this.trackedArtifactRevisions.entries()).flatMap(([key, revisions]) => key.startsWith(prefix)
            ? revisions.map(revision => ({
                ...revision,
                sessionId,
                workspaceDir: state.workspaceDir,
            }))
            : []);
    }
    updateTrackedArtifactHostEditRevision(params) {
        const prefix = `${params.sessionId}:`;
        for (const [key, revisions] of this.trackedArtifactRevisions) {
            if (!key.startsWith(prefix))
                continue;
            const revision = revisions.find(item => item.taskId === params.taskId &&
                item.artifactId === params.artifactId &&
                item.artifactRevisionId === params.artifactRevisionId);
            if (revision) {
                revision.hostEditRevision = (0, localAgentArtifactRevision_1.createNextHostEditRevision)(revision.hostEditRevision, params.sha256);
            }
        }
    }
    async beginTrackedPromptOperation(params) {
        try {
            const operation = await (0, changeHistoryManager_1.beginTrackedOperation)({
                sessionId: params.sessionId,
                taskId: params.taskId,
                promptId: params.promptId,
                workspaceDir: params.workspaceDir,
                trackingRootDir: params.trackingRootDir,
            });
            this.trackedOperations.set(this.getTrackedOperationKey(params.sessionId, params.promptId), operation.operationId);
            if (operation.skipped) {
                electron_log_1.default.warn('[local-agent] checkpoint snapshot unavailable before prompt dispatch', {
                    sessionId: params.sessionId,
                    promptId: params.promptId,
                    workspaceDir: params.workspaceDir,
                    trackingRootDir: params.trackingRootDir,
                    reason: operation.reason,
                    limitReason: operation.limitReason,
                    totalFiles: operation.totalFiles,
                    totalBytes: operation.totalBytes,
                    maxFiles: operation.maxFiles,
                    maxBytes: operation.maxBytes,
                    relativePath: operation.relativePath,
                    snapshotAvailable: false,
                    receiptTrackingEnabled: true,
                });
            }
            return operation;
        }
        catch (error) {
            electron_log_1.default.warn('begin tracked operation failed', {
                sessionId: params.sessionId,
                promptId: params.promptId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    async finalizeTrackedPromptOperation(params) {
        const trackedKey = this.getTrackedOperationKey(params.sessionId, params.promptId);
        const operationId = this.trackedOperations.get(trackedKey);
        if (!operationId) {
            return null;
        }
        this.trackedOperations.delete(trackedKey);
        const artifactRevisions = this.trackedArtifactRevisions.get(trackedKey);
        this.trackedArtifactRevisions.delete(trackedKey);
        await this.flushChangeWrites();
        const result = await (0, changeHistoryManager_1.finalizeTrackedOperation)({
            operationId,
            workspaceDir: params.workspaceDir,
            outcome: params.outcome,
            errorMessage: params.errorMessage,
            artifactRevisions,
        });
        return result.changeSet;
    }
    emitToOwner(webContentsId, channel, payload) {
        const ownerWindow = electron_1.BrowserWindow.getAllWindows().find(window => !window.isDestroyed() && window.webContents.id === webContentsId);
        if (!ownerWindow) {
            return false;
        }
        ownerWindow.webContents.send(channel, payload);
        return true;
    }
    emitDebugToOwner(webContentsId, payload) {
        return this.emitToOwner(webContentsId, 'local-agent:debug', {
            source: 'boxAgentManager',
            ...payload,
        });
    }
    assertSessionOwner(state, ownerWebContentsId) {
        const expectedOwnerKind = ownerWebContentsId === EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID
            ? 'external_gateway'
            : 'renderer';
        if (this.getSessionOwnerKind(state) !== expectedOwnerKind ||
            state.ownerWebContentsId !== ownerWebContentsId) {
            throw new Error('当前窗口无权访问该本地 Agent 会话');
        }
    }
    getSessionOwnerKind(state) {
        // ownerKind was added after local sessions already existed in development builds.
        // Derive it from the reserved main-process owner only for those in-memory legacy states.
        return (state.ownerKind ||
            (state.ownerWebContentsId === EXTERNAL_GATEWAY_OWNER_WEBCONTENTS_ID
                ? 'external_gateway'
                : 'renderer'));
    }
    extractPermissionRequestParams(method, params) {
        if (!params || typeof params !== 'object') {
            return {};
        }
        if (method === 'session/request_permission') {
            const rawInput = params.toolCall?.rawInput && typeof params.toolCall.rawInput === 'object'
                ? params.toolCall.rawInput
                : {};
            const options = Array.isArray(params.options) ? params.options : [];
            return {
                acpSessionId: typeof params.sessionId === 'string' ? params.sessionId : rawInput.acpSessionId,
                sessionId: typeof rawInput.sessionId === 'string' ? rawInput.sessionId : undefined,
                scope: rawInput.scope,
                requested_scope: rawInput.requested_scope,
                path: rawInput.path,
                reason: rawInput.reason,
                command: rawInput.command,
                risk: rawInput.risk,
                persistent_label: rawInput.persistent_label,
                temporary_supported: options.length > 0
                    ? options.some(option => option?.optionId === 'approve' || option?.kind === 'allow_once')
                    : undefined,
                persistent_supported: options.length > 0
                    ? options.some(option => option?.optionId === 'approve_session' || option?.kind === 'allow_always')
                    : undefined,
            };
        }
        return {
            ...params,
        };
    }
    getPersistentPermissionButtonLabel(params) {
        if (typeof params.persistent_label === 'string' && params.persistent_label.trim()) {
            return params.persistent_label.trim();
        }
        if (params.scope === 'filesystem' && params.requested_scope === 'user_home' && params.path) {
            return '始终允许此目录';
        }
        return '始终允许';
    }
    resolveOfficeSessionId(params, normalizedParams) {
        if ((normalizedParams?.acpSessionId || '').trim()) {
            return this.acpToOffice.get(normalizedParams.acpSessionId.trim()) || null;
        }
        if (!params || typeof params !== 'object') {
            return null;
        }
        if (typeof params.sessionId === 'string') {
            const acpSessionId = params.sessionId.trim();
            if (acpSessionId) {
                const officeSessionId = this.acpToOffice.get(acpSessionId);
                if (officeSessionId) {
                    return officeSessionId;
                }
            }
        }
        if (typeof normalizedParams?.sessionId === 'string' &&
            this.officeSessions.has(normalizedParams.sessionId)) {
            return normalizedParams.sessionId;
        }
        return null;
    }
    dropPendingPermissionsForSession(sessionId) {
        for (const [requestId, pending] of this.pendingPermissions.entries()) {
            if (pending.sessionId === sessionId) {
                this.finalizePermission(requestId, 'cancel', {
                    reason: 'session-drop',
                    dismissRenderer: true,
                });
            }
        }
    }
    buildPermissionResponse(method, decision) {
        if (method === 'session/request_permission') {
            if (decision === 'cancel') {
                return {
                    outcome: {
                        outcome: 'cancelled',
                    },
                };
            }
            return {
                outcome: {
                    outcome: 'selected',
                    optionId: decision === 'persistent' ? 'approve_session' : 'approve',
                },
            };
        }
        if (decision === 'cancel') {
            return {
                granted: false,
            };
        }
        return {
            granted: true,
            grant_scope: decision === 'persistent' ? 'session' : 'prompt',
        };
    }
    respondToAgent(id, result, error) {
        const child = this.child;
        if (!child?.stdin.writable) {
            return;
        }
        const payload = JSON.stringify({
            jsonrpc: '2.0',
            id,
            ...(error ? { error } : { result }),
        });
        child.stdin.write(`${payload}\n`);
    }
    async persistPermissionAsync(sessionId, params) {
        if (!this.persistPermissionHandler) {
            return;
        }
        try {
            await this.persistPermissionHandler(sessionId, params);
        }
        catch (error) {
            electron_log_1.default.error('persistPermissionAsync failed', error);
        }
    }
    isRunning() {
        return !!this.child?.stdin.writable;
    }
    /** 删除用户专家配置前释放它的空闲会话；正在执行的会话必须保留。 */
    releaseExpertSessions(expertId) {
        const sessions = Array.from(this.officeSessions.entries()).filter(([, session]) => session.expertId === expertId);
        if (sessions.some(([, session]) => session.promptInFlight)) {
            throw new Error('该专家仍有正在运行的任务，请结束任务后再删除');
        }
        for (const [sessionId, session] of sessions) {
            this.dropPendingPermissionsForSession(sessionId);
            this.officeSessions.delete(sessionId);
            this.forgetAcpSession(session.acpSessionId);
        }
        return sessions.length;
    }
    /** 调用 ACP 扩展方法 _list_skills 拉取 box-agent 感知到的 skills 列表 */
    async listSkills() {
        const result = await this.request('_list_skills', {});
        if (Array.isArray(result)) {
            return result;
        }
        if (result && Array.isArray(result.skills)) {
            return result.skills;
        }
        return [];
    }
    async getWorkspaceConfig(path) {
        await this.ensureInitialized();
        const result = await this.request('_workspace/get', { path });
        if (result?.error) {
            throw new Error(String(result.error));
        }
        const workspace = result?.workspace;
        return {
            workspace: workspace && (workspace.task_type === 'general' || workspace.task_type === 'code')
                ? {
                    path: String(workspace.path || path),
                    taskType: workspace.task_type,
                    updatedAt: String(workspace.updated_at || ''),
                }
                : null,
            configPath: typeof result?.configPath === 'string' ? result.configPath : undefined,
        };
    }
    async setWorkspaceConfig(params) {
        await this.ensureInitialized();
        const result = await this.request('_workspace/set', params);
        if (result?.error) {
            throw new Error(String(result.error));
        }
        const workspace = result?.workspace;
        if (!workspace || (workspace.task_type !== 'general' && workspace.task_type !== 'code')) {
            throw new Error('Box-Agent 返回了无效的工作区配置');
        }
        return {
            workspace: {
                path: String(workspace.path || params.path),
                taskType: workspace.task_type,
                updatedAt: String(workspace.updated_at || ''),
            },
            configPath: typeof result?.configPath === 'string' ? result.configPath : undefined,
        };
    }
    /**
     * 调用 ACP 扩展方法 _mcp/status 拉取每台 MCP server 的连接状态。
     * 非 session 作用域，读的是 box-agent loader 的全局状态登记表。
     */
    async getMcpStatus() {
        await this.ensureInitialized();
        const result = await this.request('_mcp/status', {});
        const servers = result && Array.isArray(result.servers) ? result.servers : [];
        const loading = Boolean(result && result.loading);
        const configPath = result && typeof result.configPath === 'string'
            ? result.configPath
            : undefined;
        const configPaths = result && result.configPaths && typeof result.configPaths === 'object'
            ? result.configPaths
            : undefined;
        return { loading, servers, configPath, configPaths };
    }
    async reconcileMcpSource(source) {
        await this.ensureInitialized();
        try {
            const result = await this.request('_mcp/reconcile', { source }, {
                timeoutMs: 120_000,
                timeoutMessage: `box-agent 刷新 ${source} MCP 来源超时（120s）`,
            });
            return {
                success: Boolean(result && result.success),
                error: result?.error,
                results: result?.results,
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }
    async replaceConnectorMcpSource(config, connectorIds) {
        await this.ensureInitialized();
        try {
            const result = await this.request('_mcp/source/replace', { source: 'connector', config, ...(connectorIds ? { connectorIds } : {}) }, {
                timeoutMs: 120_000,
                timeoutMessage: 'box-agent 更新 Connector MCP 来源超时（120s）',
            });
            return {
                success: Boolean(result && result.success),
                error: result?.error,
                results: result?.results,
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }
    async setMcpRuntimeCredential(credentialRef, headers) {
        await this.ensureInitialized();
        try {
            const result = await this.request('_mcp/credential/set', { credentialRef, headers });
            return {
                success: Boolean(result && result.success),
                error: result?.error,
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }
    async clearMcpRuntimeCredential(credentialRef) {
        await this.ensureInitialized();
        try {
            const result = await this.request('_mcp/credential/clear', { credentialRef });
            return {
                success: Boolean(result && result.success),
                error: result?.error,
            };
        }
        catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }
    /** 断开一台 MCP server 并从所有 session 工具池移除其工具。 */
    async disconnectMcpServer(name) {
        await this.ensureInitialized();
        // disconnect 走纯 Python 协议层，理论上瞬时；15s 兜底，挂死的 transport 不再卡前端。
        try {
            const result = await this.request('_mcp/disconnect', { name }, {
                timeoutMs: 15_000,
                timeoutMessage: `box-agent 断开 MCP server 超时（${name}, 15s）`,
            });
            return {
                success: Boolean(result && result.success),
                removedTools: result?.removedTools,
                error: result?.error,
            };
        }
        catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    /** 单独重连一台 MCP server，不重启整个进程。 */
    async reconnectMcpServer(name) {
        await this.ensureInitialized();
        // reconnect 在 stdio 启动 npx 拉包 / streamable_http 慢握手时可能耗时；
        // 首次执行 `npx -y @xxx/mcp-server` 在国内网络下常常超过 60s，把兜底延到
        // 120s。仍然超时的话前端 toast 会明确告知，让用户判断"点重连再试"还是
        // 配置本身有问题，不再一直 spinner。
        try {
            const result = await this.request('_mcp/reconnect', { name }, {
                timeoutMs: 120_000,
                timeoutMessage: `box-agent 连接 MCP server 超时（${name}, 120s；首次拉包可能较慢，可稍后点击重连再试）`,
            });
            return {
                success: Boolean(result && result.success),
                toolCount: result?.toolCount,
                tools: result?.tools,
                error: result?.error,
                configPath: result?.configPath,
            };
        }
        catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    /**
     * 为「记忆中心」页面 ensure 一个长驻 office session，复用同一 acpSessionId 多次调用 memory_proposal_* 扩展方法。
     */
    async ensureMemoryCenterSession(ownerWebContentsId) {
        const { state } = await this.ensureOfficeSession({ sessionId: '__memory_center__', modelBinding: await this.getDefaultModelBinding() }, ownerWebContentsId);
        return { acpSessionId: state.acpSessionId };
    }
    /** Pull：拉取可升级到核心记忆的候选条目（不会修改 last_proposed） */
    async listMemoryProposals(acpSessionId, includeCooldown = false) {
        const result = await this.request('_memory_proposal_list', {
            sessionId: acpSessionId,
            includeCooldown,
            includePlan: true,
        });
        const rawPlan = result && typeof result === 'object' ? result.plan : null;
        if (rawPlan && typeof rawPlan === 'object') {
            this.cachePulledPlan(acpSessionId, rawPlan);
        }
        else {
            this.dropPlansForSession(acpSessionId);
        }
        if (result && Array.isArray(result.candidates)) {
            return result.candidates;
        }
        return [];
    }
    /**
     * 把 _memory_proposal_list 拉回来的 plan 缓存为 PendingMemoryPlan，
     * 让 PendingPlanCard 能直接复用现有的 decidePendingPlan 路径。
     * 同一个 session 只保留最新一次拉到的 plan，避免重复卡片。
     */
    cachePulledPlan(sessionId, rawPlan) {
        if (!rawPlan || typeof rawPlan !== 'object')
            return;
        const plan = rawPlan;
        if (typeof plan.newCore !== 'string')
            return;
        this.dropPlansForSession(sessionId);
        const requestId = (0, crypto_1.randomUUID)();
        const cached = {
            requestId,
            sessionId,
            proposals: [],
            plan,
            receivedAt: Date.now(),
        };
        this.pendingPlans.set(requestId, cached);
        electron_log_1.default.info('[BoxAgentManager] cached pulled plan', 'sessionId=', sessionId, 'consumed=', Array.isArray(plan.consumedEntryIds) ? plan.consumedEntryIds.length : 0, 'newCoreLen=', plan.newCore.length);
        this.broadcastPendingPlansChanged();
    }
    dropPlansForSession(sessionId) {
        let removed = 0;
        for (const [key, value] of this.pendingPlans) {
            if (value.sessionId === sessionId) {
                this.pendingPlans.delete(key);
                removed += 1;
            }
        }
        if (removed > 0) {
            this.broadcastPendingPlansChanged();
        }
    }
    /** Apply：把用户决策批量回写到 box-agent */
    async applyMemoryProposals(acpSessionId, decisions) {
        const result = await this.request('_memory_proposal_apply', {
            sessionId: acpSessionId,
            decisions,
        });
        const core = typeof result?.core === 'string' ? result.core : '';
        if (core) {
            try {
                await (0, boxAgentMemory_1.syncMemoryEntriesFromCore)(core);
            }
            catch (syncError) {
                electron_log_1.default.warn('[BoxAgentManager] syncMemoryEntriesFromCore (proposal apply) failed:', syncError);
            }
        }
        return {
            pinned: Number(result?.pinned ?? 0),
            rejected: Number(result?.rejected ?? 0),
            skipped: Number(result?.skipped ?? 0),
            core,
        };
    }
    async request(method, params, options = {}) {
        if (method === 'session/prompt' || method === '_llm/prompt')
            this.modelAccessGuard?.();
        const id = this.nextRequestId++;
        const paramsSummary = this.summarizeRpcParams(method, params);
        const rawSessionId = params && typeof params === 'object' && !Array.isArray(params)
            ? params.sessionId
            : undefined;
        const sessionId = typeof rawSessionId === 'string' && rawSessionId.trim() ? rawSessionId.trim() : undefined;
        const payload = JSON.stringify({
            jsonrpc: '2.0',
            id,
            method,
            params,
        });
        electron_log_1.default.info('[local-agent] ACP RPC request', {
            id,
            method,
            params: paramsSummary,
        });
        return new Promise((resolve, reject) => {
            const child = this.child;
            if (!child?.stdin.writable) {
                reject(new Error('box-agent ACP 未启动'));
                return;
            }
            let timer;
            const clearTimer = () => {
                if (timer) {
                    clearTimeout(timer);
                    timer = undefined;
                }
            };
            this.pending.set(id, {
                resolve: value => {
                    clearTimer();
                    resolve(value);
                },
                reject: error => {
                    clearTimer();
                    reject(error);
                },
                method,
                sessionId,
                paramsSummary,
                startedAt: Date.now(),
            });
            if (options.timeoutMs && options.timeoutMs > 0) {
                timer = setTimeout(() => {
                    if (!this.pending.delete(id)) {
                        return;
                    }
                    this.notifyRuntimeIdleIfNeeded();
                    const message = options.timeoutMessage || `box-agent ACP 请求超时（${method}, ${options.timeoutMs}ms）`;
                    electron_log_1.default.error('[local-agent] ACP RPC timed out', {
                        id,
                        method,
                        timeoutMs: options.timeoutMs,
                        params: paramsSummary,
                    });
                    if (options.resetConnectionOnTimeout) {
                        this.handleAcpConnectionLost(new Error(message), child);
                    }
                    reject(new Error(message));
                }, options.timeoutMs);
            }
            child.stdin.write(`${payload}\n`, error => {
                if (error) {
                    if (!this.pending.delete(id)) {
                        return;
                    }
                    this.notifyRuntimeIdleIfNeeded();
                    clearTimer();
                    electron_log_1.default.error('[local-agent] ACP RPC write failed', {
                        id,
                        method,
                        params: paramsSummary,
                        error: error instanceof Error ? error.message : String(error),
                    });
                    reject(error);
                }
            });
        });
    }
    summarizeRpcParams(method, params) {
        if (!params || typeof params !== 'object') {
            return params ?? null;
        }
        const value = params;
        if (method === 'session/prompt') {
            const prompt = Array.isArray(value.prompt) ? value.prompt : [];
            return {
                sessionId: value.sessionId,
                promptItems: prompt.length,
                promptChars: JSON.stringify(prompt).length,
            };
        }
        if (method === 'session/new') {
            return {
                cwd: value.cwd,
                mcpServerCount: Array.isArray(value.mcpServers) ? value.mcpServers.length : undefined,
                meta: value._meta,
            };
        }
        if (method === '_llm/prompt') {
            return {
                promptChars: typeof value.prompt === 'string' ? value.prompt.length : undefined,
                hasSystemPrompt: typeof value.systemPrompt === 'string' && value.systemPrompt.length > 0,
                timeoutMs: value.timeoutMs,
                workspaceLabel: value.workspaceLabel,
                meta: value._meta,
            };
        }
        if (method === '_presentation/preflight') {
            return {
                promptChars: typeof value.prompt === 'string' ? value.prompt.length : undefined,
                hasExistingPresentation: value.hasExistingPresentation,
                timeoutMs: value.timeoutMs,
                meta: value._meta,
            };
        }
        if (method === '_mcp/credential/set') {
            return {
                credentialRef: value.credentialRef,
                headerNames: value.headers && typeof value.headers === 'object'
                    ? Object.keys(value.headers)
                    : [],
            };
        }
        if (method === '_mcp/source/replace') {
            const config = value.config;
            const servers = config?.mcpServers;
            return {
                source: value.source,
                serverNames: servers ? Object.keys(servers) : [],
            };
        }
        return value;
    }
    summarizeRpcResult(method, result) {
        if (!result || typeof result !== 'object') {
            return result ?? null;
        }
        const value = result;
        if (method === 'session/new') {
            return {
                sessionId: value.sessionId,
                keys: Object.keys(value),
            };
        }
        if (method === 'session/prompt') {
            return {
                stopReason: value.stopReason,
                keys: Object.keys(value),
            };
        }
        if (method === '_llm/prompt') {
            return {
                keys: Object.keys(value),
                textLength: typeof value.text === 'string' ? value.text.length : undefined,
                finishReason: value.finishReason,
                durationMs: value.durationMs,
                errorCode: value.error && typeof value.error === 'object'
                    ? value.error.code
                    : undefined,
            };
        }
        if (method === '_presentation/preflight') {
            return {
                keys: Object.keys(value),
                matched: value.matched,
                shouldShow: value.shouldShow,
                missingFields: value.missingFields,
                schemaVersion: value.schemaVersion,
                error: value.error,
            };
        }
        return { keys: Object.keys(value) };
    }
    async notify(method, params) {
        const child = this.child;
        if (!child?.stdin.writable) {
            throw new Error('box-agent ACP 未启动');
        }
        const payload = JSON.stringify({
            jsonrpc: '2.0',
            method,
            params,
        });
        await new Promise((resolve, reject) => {
            child.stdin.write(`${payload}\n`, error => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve();
            });
        });
    }
}
exports.boxAgentManager = new BoxAgentManager();
const CLI_ENTRIES = [
    { binaryName: 'lark-cli', npmPackage: '@larksuite/cli', envVar: 'BOX_AGENT_LARK_CLI' },
    { binaryName: 'wecom-cli', npmPackage: '@wecom/cli', envVar: 'BOX_AGENT_WECOM_CLI' },
    { binaryName: 'dws', npmPackage: 'dingtalk-workspace-cli', envVar: 'BOX_AGENT_DINGTALK_CLI' },
    { binaryName: 'tmeet', npmPackage: '@tencentcloud/tmeet', envVar: 'BOX_AGENT_TMEET_CLI' },
    { binaryName: 'kdocs-cli', npmPackage: 'kdocs-cli', envVar: 'BOX_AGENT_KDOCS_CLI' },
];
function normalizeAgentPath(env, platform = process.platform) {
    if (platform !== 'win32')
        return env;
    const normalized = { ...env };
    const directories = [];
    // Plain JS objects distinguish Path/PATH; Windows child environments do not.
    // Consolidate before any runtime prepends paths, preserving the system entries.
    for (const key of Object.keys(env)) {
        if (key.toLowerCase() !== 'path')
            continue;
        directories.push(...(env[key] || '').split(';').filter(Boolean));
        delete normalized[key];
    }
    normalized.PATH = [...new Set(directories)].join(';');
    return normalized;
}
/**
 * 每次 ACP 启动都把随包 ripgrep 的目录注入 PATH；Unix 另传绝对 BOX_AGENT_RG。
 *
 * 这条路径不依赖 runtime provision，因此老用户即使三件套已经 ready、不会再次进入
 * provision，也能在下一次 ACP 启动时直接使用 rg。复制到 PortableGit/usr/bin 的逻辑
 * 继续作为兼容兜底，但不再是 rg 可发现性的必要条件。
 */
function augmentEnvWithBundledRipgrep(env) {
    if (!['win32', 'darwin', 'linux'].includes(process.platform))
        return env;
    const ripgrepPath = (0, runtimeLocation_1.getRipgrepPath)();
    if (!fs.existsSync(ripgrepPath))
        return env;
    const next = { ...env };
    if (process.platform !== 'win32' && !next.BOX_AGENT_RG)
        next.BOX_AGENT_RG = ripgrepPath;
    const ripgrepDir = path.dirname(ripgrepPath);
    const existingPath = next.PATH || '';
    next.PATH = Array.from(new Set([ripgrepDir, ...existingPath.split(path.delimiter).filter(Boolean)])).join(path.delimiter);
    return next;
}
function augmentEnvWithBundledCliShims(env) {
    const next = { ...env };
    const shimDirs = [];
    for (const entry of CLI_ENTRIES) {
        const shimPath = (0, cliRuntime_1.resolveBundledCliShim)(entry.binaryName);
        if (!shimPath)
            continue;
        if (!next[entry.envVar])
            next[entry.envVar] = shimPath;
        shimDirs.push(path.dirname(shimPath));
    }
    if (shimDirs.length > 0) {
        const existingPath = next.PATH || '';
        next.PATH = Array.from(new Set([...shimDirs, ...existingPath.split(path.delimiter).filter(Boolean)])).join(path.delimiter);
    }
    return next;
}
function sanitizeCliPath(p) {
    if (!p || typeof p !== 'string')
        return null;
    if (!path.isAbsolute(p))
        return null;
    if (/[\n\r\t`]/.test(p))
        return null;
    return p;
}
function summarizeAgentRuntimeEnv(env) {
    return {
        activeStableRuntimeDir: summarizeRuntimePath((0, runtimeLocation_1.getActiveStableRuntimeDir)(), false),
        python: {
            BOX_AGENT_PYTHON: summarizeRuntimePath(env.BOX_AGENT_PYTHON, true),
            BOX_AGENT_PYTHON3: summarizeRuntimePath(env.BOX_AGENT_PYTHON3, true),
            BOX_AGENT_SANDBOX_PYTHON: summarizeRuntimePath(env.BOX_AGENT_SANDBOX_PYTHON, true),
            BOX_AGENT_BUNDLED_PYTHON: summarizeRuntimePath(env.BOX_AGENT_BUNDLED_PYTHON, true),
        },
        node: {
            BOX_AGENT_NODE: summarizeRuntimePath(env.BOX_AGENT_NODE, true),
            BOX_AGENT_NPM: summarizeRuntimePath(env.BOX_AGENT_NPM, true),
            BOX_AGENT_NPX: summarizeRuntimePath(env.BOX_AGENT_NPX, true),
            NODE_PATH: summarizeRuntimePath(env.NODE_PATH, false),
        },
        browser: {
            BOX_AGENT_PLAYWRIGHT_MODULE_PATH: summarizeRuntimePath(env.BOX_AGENT_PLAYWRIGHT_MODULE_PATH, false),
            PLAYWRIGHT_BROWSERS_PATH: summarizeRuntimePath(env.PLAYWRIGHT_BROWSERS_PATH, false),
            BOX_AGENT_BROWSER_EXECUTABLE_PATH: summarizeRuntimePath(env.BOX_AGENT_BROWSER_EXECUTABLE_PATH, true),
            PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: summarizeRuntimePath(env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, true),
            BOX_AGENT_PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: summarizeRuntimePath(env.BOX_AGENT_PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, true),
        },
        hyperframes: {
            HYPERFRAMES_RUNTIME_DIR: summarizeRuntimePath(env.HYPERFRAMES_RUNTIME_DIR, false),
            HYPERFRAMES_CLI_PATH: summarizeRuntimePath(env.HYPERFRAMES_CLI_PATH, true),
            HYPERFRAMES_BOOTSTRAP_PATH: summarizeRuntimePath(env.HYPERFRAMES_BOOTSTRAP_PATH, false),
            HYPERFRAMES_RUNNER_PATH: summarizeRuntimePath(env.HYPERFRAMES_RUNNER_PATH, false),
            HYPERFRAMES_TEMPLATE_DIR: summarizeRuntimePath(env.HYPERFRAMES_TEMPLATE_DIR, false),
            HYPERFRAMES_BROWSER_PATH: summarizeRuntimePath(env.HYPERFRAMES_BROWSER_PATH, true),
            HYPERFRAMES_FFMPEG_PATH: summarizeRuntimePath(env.HYPERFRAMES_FFMPEG_PATH, true),
            HYPERFRAMES_FFPROBE_PATH: summarizeRuntimePath(env.HYPERFRAMES_FFPROBE_PATH, true),
        },
        logFile: env.BOX_AGENT_LOG_FILE || null,
    };
}
function summarizeEnvContextRuntimes(envContext) {
    const runtimes = envContext?.runtimes;
    if (!runtimes || typeof runtimes !== 'object' || Array.isArray(runtimes)) {
        return null;
    }
    const runtimeMap = runtimes;
    return {
        python: summarizeRuntimeInfo(runtimeMap.python, ['path', 'shell_path', 'sandbox_path']),
        node: summarizeRuntimeInfo(runtimeMap.node, ['path', 'npm', 'npx', 'node_modules']),
    };
}
function summarizeRuntimeInfo(raw, pathFields) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }
    const runtime = raw;
    const summary = {
        ready: runtime.ready === true,
        provider: typeof runtime.provider === 'string' ? runtime.provider : null,
    };
    for (const field of pathFields) {
        summary[field] = summarizeRuntimePath(runtime[field], field !== 'node_modules');
    }
    return summary;
}
function summarizeRuntimePath(raw, executable) {
    if (typeof raw !== 'string' || raw.length === 0) {
        return null;
    }
    const exists = fs.existsSync(raw);
    return {
        path: raw,
        exists,
        ...(executable ? { executable: exists && isRuntimePathExecutable(raw) } : {}),
    };
}
function isRuntimePathExecutable(candidate) {
    if (process.platform === 'win32') {
        return fs.existsSync(candidate);
    }
    try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
async function buildHyperFramesEnvContext() {
    try {
        const status = await (0, hyperframesRuntimeManager_1.getHyperFramesRuntimeStatus)();
        return {
            installed: status.cli.available && status.template.available,
            available: status.ready,
            version: status.cli.version,
            browser: status.browser.source,
            template: status.template.available,
            ffmpeg: status.ffmpeg.available,
            ffprobe: status.ffprobe.available,
        };
    }
    catch {
        return undefined;
    }
}
function hyperFramesEnvSignature(hyperframes) {
    if (!hyperframes)
        return undefined;
    return JSON.stringify([
        hyperframes.installed,
        hyperframes.available,
        hyperframes.version,
        hyperframes.browser,
        hyperframes.template,
        hyperframes.ffmpeg,
        hyperframes.ffprobe,
    ]);
}
function hyperFramesEnvContextFromEnvContext(envContext) {
    const raw = envContext?.hyperframes;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return undefined;
    }
    const hyperframes = raw;
    return {
        installed: hyperframes.installed === true,
        available: hyperframes.available === true,
        version: typeof hyperframes.version === 'string' ? hyperframes.version : null,
        browser: typeof hyperframes.browser === 'string' ? hyperframes.browser : null,
        template: hyperframes.template === true,
        ffmpeg: hyperframes.ffmpeg === true,
        ffprobe: hyperframes.ffprobe === true,
    };
}
async function buildEnvContext(env = process.env, precomputed) {
    try {
        const baseline = buildEnvironmentContextBaseline(env);
        const cli = baseline.cli;
        await Promise.all(CLI_ENTRIES.map(async ({ binaryName, npmPackage }) => {
            try {
                const runtime = await (0, cliRuntime_1.resolveCliRuntime)(binaryName, npmPackage);
                cli[binaryName] = sanitizeCliPath((0, cliRuntime_1.resolveBundledCliShim)(binaryName) ?? runtime?.binPath ?? null);
            }
            catch {
                cli[binaryName] = null;
            }
        }));
        let browserTools;
        try {
            const status = await (0, browserToolsManager_1.getBrowserToolsStatus)();
            const installed = status.browser.available && status.htmlExportHost.installed;
            browserTools = {
                installed,
                enabled: status.mcpEnabled,
                available: status.playwrightMcp.available && installed && status.mcpEnabled,
            };
        }
        catch { }
        const hyperframes = precomputed?.hyperframes ?? (await buildHyperFramesEnvContext());
        return {
            ...baseline,
            ...(browserTools ? { browser_tools: browserTools } : {}),
            ...(hyperframes ? { hyperframes } : {}),
        };
    }
    catch {
        return null;
    }
}
function buildEnvironmentContextBaseline(env = process.env) {
    const cli = {};
    for (const { binaryName } of CLI_ENTRIES) {
        cli[binaryName] = sanitizeCliPath((0, cliRuntime_1.resolveBundledCliShim)(binaryName) ?? null);
    }
    const obsidianHostConfig = (0, obsidianHostConfig_1.readObsidianHostConfigSync)();
    const obsidianContext = (0, obsidianHostConfig_1.buildObsidianEnvContextFromConfig)(obsidianHostConfig);
    if (obsidianHostConfig?.enabled) {
        cli.obsidian = sanitizeCliPath(obsidianHostConfig.cli_path || null);
    }
    let browserConnector;
    try {
        const status = (0, browserGatewayManager_1.getBrowserGatewayStatus)();
        const paused = status.diagnostics.paused;
        browserConnector = {
            enabled: status.mcpEnabled,
            connected: status.extensionConnected,
            paused,
            available: status.runtimeAvailable && status.mcpEnabled && status.extensionConnected && !paused,
        };
    }
    catch { }
    let memoryConfigured;
    try {
        const mem = (0, boxAgentMemory_1.readBoxAgentManualMemory)();
        memoryConfigured = mem.trim().length >= 30;
    }
    catch { }
    // 上报宿主 node/python 运行时：box-agent 据此放行 $BOX_AGENT_NODE/NPM/NPX
    // 和 $BOX_AGENT_PYTHON，并让 execute_code 走 officev3 管理的 sandbox Python。
    let runtimes;
    try {
        const node = (0, managedNodeDependencies_1.getBundledNodeRuntimeInfo)(env);
        const python = (0, managedPythonRuntime_1.getBundledPythonRuntimeInfo)(env);
        const resolvedRuntimes = {};
        if (node) {
            resolvedRuntimes.node = node;
        }
        if (python) {
            resolvedRuntimes.python = python;
        }
        if (Object.keys(resolvedRuntimes).length > 0) {
            runtimes = resolvedRuntimes;
        }
    }
    catch { }
    return {
        cli,
        platform: process.platform,
        skills_dir: path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'skills'),
        ...(browserConnector ? { browser_connector: browserConnector } : {}),
        ...(obsidianContext ? { obsidian: obsidianContext } : {}),
        ...(memoryConfigured !== undefined ? { memory_configured: memoryConfigured } : {}),
        ...(runtimes ? { runtimes } : {}),
    };
}
//# sourceMappingURL=boxAgentManager.js.map