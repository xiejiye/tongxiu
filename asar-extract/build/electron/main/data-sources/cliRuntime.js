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
exports.isMissingNodeInterpreterOutput = exports.isCliSpawnNotFoundError = void 0;
exports.execViaShell = execViaShell;
exports.getCliBundleDir = getCliBundleDir;
exports.resolveBundledCliShim = resolveBundledCliShim;
exports.resolveBundledCli = resolveBundledCli;
exports.resolveCliRuntime = resolveCliRuntime;
exports.resolveCliRuntimeForUse = resolveCliRuntimeForUse;
exports.spawnCli = spawnCli;
exports.spawnViaLoginShell = spawnViaLoginShell;
exports.terminateCliProcess = terminateCliProcess;
exports.runCli = runCli;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const util_1 = require("util");
const electron_1 = require("electron");
const cliBundleInstaller_1 = require("./cliBundleInstaller");
const whichOutput_1 = require("../platform/whichOutput");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const execAsync = (0, util_1.promisify)(child_process_1.exec);
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
/**
 * 将简单命令字符串拆分为 [binary, ...args]。
 * 如果包含 shell 元字符则返回 null（这类命令必须走 execViaShell）。
 */
function parseShellCommand(cmd) {
    if (/[|&;<>$`\\'"(){}[\]*?!]/.test(cmd))
        return null;
    const parts = cmd.trim().split(/\s+/).filter(Boolean);
    return parts.length > 0 ? parts : null;
}
/** 直接 execFile，继承当前进程的完整环境变量（快速路径） */
function execDirect(binary, args) {
    return execFileAsync(binary, args, {
        timeout: 8000,
        env: process.env,
        maxBuffer: 1024 * 1024,
    });
}
/**
 * 通过用户的 login shell 执行命令。
 * 当 Electron 从 Finder 启动时 process.env.PATH 可能很短，
 * 此时需要 login shell 加载用户的 ~/.zshrc / ~/.bash_profile 等。
 */
function execViaShell(cmd, timeoutMs = 8000) {
    if (process.platform === 'win32') {
        return execAsync(cmd, { timeout: timeoutMs });
    }
    const userShell = process.env.SHELL || os.userInfo().shell || '/bin/zsh';
    return execAsync(`${userShell} -lc ${JSON.stringify(cmd)}`, { timeout: timeoutMs });
}
/**
 * 执行 CLI 命令：先尝试 process.env PATH（快），失败则回退到
 * 用户的 login shell（慢但能加载 NVM/volta/fnm 等路径）。
 */
async function shellExec(cmd) {
    const parts = parseShellCommand(cmd);
    if (!parts || process.platform === 'win32') {
        return execViaShell(cmd);
    }
    const [binary, ...args] = parts;
    return execDirect(binary, args).catch(() => execViaShell(cmd));
}
function getCliBundleDir(cli) {
    const id = cli && (0, cliBundleInstaller_1.cliBundleId)(cli);
    const installed = id && (0, cliBundleInstaller_1.getInstalledCliBundleDir)(id);
    if (installed)
        return installed;
    // 兼容开发目录和旧版安装包；新安装包不再携带这些资源。
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'cli-bundle')
        : path.join(electron_1.app.getAppPath(), 'build-resources', 'cli-bundle');
}
function bundledCliShimNames(binaryName) {
    if (process.platform !== 'win32')
        return [binaryName];
    return [`${binaryName}.cmd`, `${binaryName}.ps1`, binaryName];
}
function resolveBundledCliShim(binaryName) {
    const id = (0, cliBundleInstaller_1.cliBundleId)(binaryName);
    const installed = id && (0, cliBundleInstaller_1.getInstalledCliBundleDir)(id);
    if (installed && id) {
        const resource = (0, cliBundleInstaller_1.getCliBundleInstaller)().resource(id);
        // Agent 直接使用已验证的原生入口，不依赖用户系统的 Node 或跨平台 npm shim。
        if (resource)
            return path.join(installed, resource.nativePath);
    }
    const binDir = path.join(getCliBundleDir(binaryName), 'node_modules', '.bin');
    for (const name of bundledCliShimNames(binaryName)) {
        const candidate = path.join(binDir, name);
        if (!fs.existsSync(candidate))
            continue;
        if (process.platform === 'win32')
            return candidate;
        try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return candidate;
        }
        catch {
            // Keep looking; a broken shim should not poison the whole lookup.
        }
    }
    return null;
}
/**
 * 探测 cli-bundle 里是否预装了指定 npm 包；不存在返回 null。
 * 不走 `node_modules/.bin/<name>`——跨平台打包时那层 shim 不可靠。
 */
function resolveBundledCli(binaryName, npmPackage) {
    const bundleDir = getCliBundleDir(npmPackage);
    const pkgJsonPath = path.join(bundleDir, 'node_modules', npmPackage, 'package.json');
    const bootstrapPath = path.join(bundleDir, 'bootstrap.js');
    if (!fs.existsSync(pkgJsonPath) || !fs.existsSync(bootstrapPath))
        return null;
    let entry;
    try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        if (typeof pkg.bin === 'string')
            entry = pkg.bin;
        else if (pkg.bin && typeof pkg.bin === 'object') {
            entry = pkg.bin[binaryName] ?? Object.values(pkg.bin)[0];
        }
    }
    catch {
        return null;
    }
    if (!entry)
        return null;
    const binPath = path.join(bundleDir, 'node_modules', npmPackage, entry);
    if (!fs.existsSync(binPath))
        return null;
    return { binPath, bootstrapPath };
}
/**
 * Win 端原生 .exe 在 cli-bundle 里的相对路径表。
 * 用于绕过 `scripts/run.js` / `bin/wecom.js` / `bin/dws.js` 这类 NPM wrapper —
 * 这些 wrapper 内部用 `execFileSync(stdio:inherit)` 调原生 exe，
 * 不带 `windowsHide`，每次调用都会让 Windows Terminal 弹窗一闪。
 * Win 下直接 spawn 原生 .exe + windowsHide:true，问题消失。
 */
const BUNDLED_NATIVE_WIN_EXE = {
    '@larksuite/cli': 'node_modules/@larksuite/cli/bin/lark-cli.exe',
    '@wecom/cli': 'node_modules/@wecom/cli-win32-x64/bin/wecom-cli.exe',
    'dingtalk-workspace-cli': 'node_modules/dingtalk-workspace-cli/vendor/dws.exe',
    '@tencentcloud/tmeet': 'node_modules/@tencentcloud/tmeet/dist/tmeet-Windows-x86_64.exe',
};
function resolveBundledNativeWinExe(npmPackage) {
    if (process.platform !== 'win32')
        return null;
    const rel = BUNDLED_NATIVE_WIN_EXE[npmPackage];
    if (!rel)
        return null;
    const exePath = path.join(getCliBundleDir(npmPackage), rel);
    return fs.existsSync(exePath) ? exePath : null;
}
/** 解析某个 CLI 的运行时：优先使用随包 CLI；没有随包版本时再回退到系统安装 */
async function resolveCliRuntime(binaryName, npmPackage) {
    // KDocs publishes a native binary rather than an npm/Node entrypoint.
    if (binaryName === 'kdocs-cli' && npmPackage === 'kdocs-cli') {
        const directory = (0, cliBundleInstaller_1.getInstalledCliBundleDir)('kdocs');
        const resource = (0, cliBundleInstaller_1.getCliBundleInstaller)().resource('kdocs');
        if (directory && resource)
            return { kind: 'system', binPath: path.join(directory, resource.nativePath) };
    }
    // Win：先看有没有原生 .exe，命中则按 system kind 直接 spawn（带 windowsHide）。
    // 这一步必须放在 bundled wrapper 之前，否则会绕回 run.js → execFileSync 闪窗。
    if (npmPackage) {
        const nativeWinExe = resolveBundledNativeWinExe(npmPackage);
        if (nativeWinExe)
            return { kind: 'system', binPath: nativeWinExe };
    }
    const bundled = npmPackage ? resolveBundledCli(binaryName, npmPackage) : null;
    // App 已经随包内置的 CLI 是当前产品的受控版本；优先使用它，避免命中用户
    // 系统里版本/权限/Node 解释器不一致的全局安装。
    if (bundled) {
        return { kind: 'bundled', binPath: bundled.binPath, bootstrapPath: bundled.bootstrapPath };
    }
    const whichCmd = process.platform === 'win32' ? `where ${binaryName}` : `which ${binaryName}`;
    try {
        const { stdout } = await shellExec(whichCmd);
        const systemPath = (0, whichOutput_1.pickExecutableFromWhichOutput)(stdout);
        if (systemPath)
            return { kind: 'system', binPath: systemPath };
    }
    catch {
        /* which 失败 → 回落到 bundled */
    }
    return null;
}
/** 实际使用入口允许补装；启动、状态探测和 Agent 环境枚举继续使用只读 resolveCliRuntime。 */
async function resolveCliRuntimeForUse(binaryName, npmPackage, signal) {
    if (signal?.aborted)
        throw new Error('CLI_RESOURCE_CANCELLED');
    const id = npmPackage ? (0, cliBundleInstaller_1.cliBundleId)(npmPackage) : null;
    // 先按随包清单复用并校验已安装资源，只有缺失/损坏才下载；不需要获取远端 manifest。
    if (id)
        await (0, cliBundleInstaller_1.ensureCliBundle)(id, signal);
    const runtime = await resolveCliRuntime(binaryName, npmPackage);
    if (signal?.aborted)
        throw new Error('CLI_RESOURCE_CANCELLED');
    return runtime;
}
/**
 * 以 runtime 方式启动一个 CLI 子进程。
 * - bundled：`process.execPath + ELECTRON_RUN_AS_NODE=1 + bootstrap.js + 真实 entry + args`
 * - system：直接 spawn 绝对路径
 */
/**
 * 外部 AI Agent 产品（如独立安装的 Hermes / OpenClaw）会在用户机器上设置
 * HERMES_HOME / OPENCLAW_HOME 这类环境变量。我们随包的 lark-cli 会据此「自动检测
 * Agent 环境」，从而拒绝我们显式传入的 `--source lark-channel`（报
 * `--source ... does not match detected Agent environment (hermes)` / 退出码 2）。
 * 本应用的 CLI 集成从不依赖这些外部 Agent home，spawn 子进程前一律剔除，避免外部
 * 产品的环境污染我们自己的 lark-channel 绑定。
 */
function scrubForeignAgentEnv(env) {
    const cleaned = { ...env };
    delete cleaned.HERMES_HOME;
    delete cleaned.OPENCLAW_HOME;
    return cleaned;
}
function spawnCli(runtime, args, opts = {}) {
    const baseEnv = scrubForeignAgentEnv({ ...process.env, ...(opts.env ?? {}) });
    if (runtime.kind === 'bundled') {
        return (0, windowsProcessJob_1.spawnAppProcess)(process.execPath, [runtime.bootstrapPath, runtime.binPath, ...args], {
            env: { ...baseEnv, ELECTRON_RUN_AS_NODE: '1' },
            stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'],
            cwd: opts.cwd,
            detached: opts.detached,
        });
    }
    // Windows 下 .cmd/.bat/.ps1 必须经 shell 才能 spawn（Node 16+ 安全策略）；
    // binPath 用双引号包裹以兼容 "C:\Program Files\..." 之类带空格的路径
    const isWinShim = process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(runtime.binPath);
    if (isWinShim) {
        return (0, windowsProcessJob_1.spawnAppProcess)(`"${runtime.binPath}"`, args, {
            env: baseEnv,
            stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'],
            cwd: opts.cwd,
            shell: true,
            detached: opts.detached,
        });
    }
    return (0, windowsProcessJob_1.spawnAppProcess)(runtime.binPath, args, {
        env: baseEnv,
        stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'],
        cwd: opts.cwd,
        windowsHide: process.platform === 'win32',
        detached: opts.detached,
    });
}
/**
 * 通过用户的 login shell 执行一个已知绝对路径的二进制。
 * binary 和 args 通过位置参数传给 shell，避免用户可控参数触发 shell 展开。
 */
function spawnViaLoginShell(binary, args, opts = {}) {
    const userShell = process.env.SHELL || os.userInfo().shell || '/bin/zsh';
    return (0, child_process_1.spawn)(userShell, ['-lc', 'exec "$0" "$@"', binary, ...args], {
        env: opts.env ?? process.env,
        stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'],
        cwd: opts.cwd,
        detached: opts.detached,
    });
}
function terminateCliProcess(child, signal) {
    const pid = child.pid;
    if (!pid)
        return;
    if (process.platform === 'win32') {
        const killer = (0, child_process_1.spawn)('taskkill', ['/pid', String(pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
        });
        // A missing/broken taskkill must not become an unhandled EventEmitter error.
        killer.once('error', () => { });
        killer.unref();
        return;
    }
    try {
        process.kill(-pid, signal);
    }
    catch {
        try {
            child.kill(signal);
        }
        catch {
            // The process may have exited between the group and direct termination attempts.
        }
    }
}
const isCliSpawnNotFoundError = (err) => err?.code === 'ENOENT' || /ENOENT|not found/i.test(err?.message ?? '');
exports.isCliSpawnNotFoundError = isCliSpawnNotFoundError;
const isMissingNodeInterpreterOutput = (output) => /(?:env:\s+node:\s+No such file or directory|\/usr\/bin\/env:\s+['"]?node['"]?:\s+No such file|node:\s+command not found)/i.test(output);
exports.isMissingNodeInterpreterOutput = isMissingNodeInterpreterOutput;
/**
 * 一次性调用一个 CLI，收集完整 stdout/stderr。支持可选 stdin。
 * system 路径下若直接 spawn 报 ENOENT（shebang 里 node 不在 PATH），自动 fallback 到 login shell。
 */
function runCli(runtime, args, opts = {}) {
    const timeoutMs = opts.timeoutMs ?? 8000;
    const exec = (viaLoginShell) => new Promise((resolve, reject) => {
        if (opts.signal?.aborted) {
            reject(new Error('CLI 操作已取消'));
            return;
        }
        const stdio = opts.input != null ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'];
        let child;
        // Give every POSIX CLI invocation its own process group so both explicit
        // cancellation and timeouts can reliably terminate spawned descendants.
        const detached = process.platform !== 'win32';
        if (viaLoginShell && runtime.kind === 'system' && process.platform !== 'win32') {
            child = spawnViaLoginShell(runtime.binPath, args, {
                stdio,
                cwd: opts.cwd,
                env: opts.env,
                detached,
            });
        }
        else {
            child = spawnCli(runtime, args, { stdio, cwd: opts.cwd, env: opts.env, detached });
        }
        let stdout = '';
        let stderr = '';
        let cancellation;
        let forceTimer;
        let settlementTimer;
        let settled = false;
        const cleanup = () => {
            clearTimeout(to);
            if (forceTimer)
                clearTimeout(forceTimer);
            if (settlementTimer)
                clearTimeout(settlementTimer);
            opts.signal?.removeEventListener('abort', abort);
        };
        const rejectOnce = (error) => {
            if (settled)
                return;
            // A closed parent does not imply its process group has exited: descendants
            // can ignore SIGTERM and close their inherited pipes. Escalate before
            // cleanup removes the timer and releases the provider mutation queue.
            if (cancellation)
                terminateCliProcess(child, 'SIGKILL');
            settled = true;
            cleanup();
            reject(error);
        };
        const resolveOnce = (result) => {
            if (settled)
                return;
            settled = true;
            cleanup();
            resolve(result);
        };
        const cancel = (error) => {
            if (cancellation || settled)
                return;
            cancellation = error;
            terminateCliProcess(child, 'SIGTERM');
            forceTimer = setTimeout(() => {
                terminateCliProcess(child, 'SIGKILL');
                // Never leave the provider mutation queue blocked on a missing close event.
                settlementTimer = setTimeout(() => rejectOnce(error), 1500);
            }, 1500);
        };
        const abort = () => cancel(new Error('CLI 操作已取消'));
        opts.signal?.addEventListener('abort', abort, { once: true });
        const to = setTimeout(() => cancel(new Error(`CLI 执行超时（${timeoutMs / 1000}s）`)), timeoutMs);
        child.stdout?.on('data', c => {
            stdout += c.toString();
        });
        child.stderr?.on('data', c => {
            stderr += c.toString();
        });
        child.on('error', err => {
            rejectOnce(cancellation ?? err);
        });
        child.on('close', code => {
            if (cancellation) {
                rejectOnce(cancellation);
                return;
            }
            const combinedOutput = `${stderr}\n${stdout}`;
            if (!viaLoginShell &&
                runtime.kind === 'system' &&
                process.platform !== 'win32' &&
                code !== 0 &&
                (0, exports.isMissingNodeInterpreterOutput)(combinedOutput)) {
                rejectOnce(new Error(combinedOutput.trim() || 'node interpreter not found'));
                return;
            }
            resolveOnce({ stdout, stderr, code });
        });
        if (opts.signal?.aborted)
            abort();
        if (opts.input != null && !cancellation) {
            child.stdin?.write(opts.input);
            child.stdin?.end();
        }
    });
    return exec(false).catch(err => {
        if (runtime.kind === 'system' &&
            ((0, exports.isCliSpawnNotFoundError)(err) || (0, exports.isMissingNodeInterpreterOutput)(err?.message ?? ''))) {
            return exec(true);
        }
        throw err;
    });
}
//# sourceMappingURL=cliRuntime.js.map