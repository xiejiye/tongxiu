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
exports.getBundledHyperFramesRuntimeDir = getBundledHyperFramesRuntimeDir;
exports.getProvisionedHyperFramesRuntimeDir = getProvisionedHyperFramesRuntimeDir;
exports.getHyperFramesRuntimeDir = getHyperFramesRuntimeDir;
exports.buildHyperFramesRuntimeEnvOverrides = buildHyperFramesRuntimeEnvOverrides;
exports.getHyperFramesRuntimeStatus = getHyperFramesRuntimeStatus;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const util_1 = require("util");
const electron_1 = require("electron");
const runtimeResourceIndex_1 = require("./runtimeResourceIndex");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const electronBrowserRuntime_1 = require("../browser/electronBrowserRuntime");
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
const HYPERFRAMES_RUNTIME_DIR = 'hyperframes-runtime';
const HYPERFRAMES_ASSETS_DIR = 'hyperframes-assets';
const HYPERFRAMES_PROVISION_MARKER = '.provision-complete';
function getBundledHyperFramesRuntimeDir() {
    return electron_1.app.isPackaged
        ? path.join(process.resourcesPath, HYPERFRAMES_RUNTIME_DIR)
        : path.join(electron_1.app.getAppPath(), 'build-resources', HYPERFRAMES_RUNTIME_DIR);
}
function getProvisionedHyperFramesRuntimeDir() {
    const root = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), HYPERFRAMES_RUNTIME_DIR);
    const client = (0, runtimeResourceIndex_1.getRuntimeResourceClient)();
    const resource = client
        ?.cached()
        ?.artifacts.find(item => item.kind === 'hyperframes-runtime' &&
        item.platforms.includes(`${process.platform}-${process.arch}`));
    return resource
        ? path.join(root, `${resource.version}-${resource.sha256.slice(0, 16)}`)
        : client
            ? path.join(root, '.index-pending')
            : root;
}
function hasProvisionedHyperFramesRuntimeSignal(runtimeDir) {
    return fs.existsSync(path.join(runtimeDir, HYPERFRAMES_PROVISION_MARKER));
}
function getHyperFramesRuntimeDir() {
    const provisioned = getProvisionedHyperFramesRuntimeDir();
    // 配置索引后不能用旧的全局目录满足新资源组合；缺少索引时由既有安装入口补齐。
    if ((0, runtimeResourceIndex_1.getRuntimeResourceClient)())
        return provisioned;
    if (hasProvisionedHyperFramesRuntimeSignal(provisioned)) {
        return provisioned;
    }
    return getBundledHyperFramesRuntimeDir();
}
function executableExists(candidate) {
    if (!fs.existsSync(candidate))
        return false;
    if (process.platform === 'win32')
        return true;
    try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
function firstUsableFile(candidates) {
    return (candidates.find(candidate => {
        try {
            return fs.statSync(candidate).isFile();
        }
        catch {
            return false;
        }
    }) ?? null);
}
function firstUsableTemplateDirectory(candidates) {
    return (candidates.find(candidate => {
        try {
            return (fs.statSync(candidate).isDirectory() &&
                fs.statSync(path.join(candidate, 'index.html')).isFile());
        }
        catch {
            return false;
        }
    }) ?? null);
}
function bundledRunnerCandidates() {
    return [
        ...(electron_1.app.isPackaged
            ? [path.join(process.resourcesPath, HYPERFRAMES_ASSETS_DIR, 'runner.js')]
            : []),
        path.join(electron_1.app.getAppPath(), 'scripts', 'hyperframes-runner.js'),
        path.join(getBundledHyperFramesRuntimeDir(), 'runner.js'),
    ];
}
function bundledTemplateDirCandidates() {
    return [
        ...(electron_1.app.isPackaged
            ? [path.join(process.resourcesPath, HYPERFRAMES_ASSETS_DIR, 'templates', 'basic-composition')]
            : []),
        path.join(getBundledHyperFramesRuntimeDir(), 'templates', 'basic-composition'),
        path.join(electron_1.app.getAppPath(), 'templates', 'hyperframes', 'basic-composition'),
    ];
}
function resolveBundledHyperFramesCli() {
    const runtimeDir = getHyperFramesRuntimeDir();
    const packageJsonPath = path.join(runtimeDir, 'node_modules', 'hyperframes', 'package.json');
    const bootstrapPath = path.join(runtimeDir, 'bootstrap.js');
    if (!fs.existsSync(packageJsonPath) || !fs.existsSync(bootstrapPath))
        return null;
    try {
        const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
        const binField = pkg.bin;
        const entry = typeof binField === 'string'
            ? binField
            : (binField?.hyperframes ?? Object.values(binField ?? {})[0]);
        if (typeof entry !== 'string')
            return null;
        const scriptPath = path.join(path.dirname(packageJsonPath), entry);
        if (!fs.existsSync(scriptPath))
            return null;
        return { scriptPath, bootstrapPath, packageJsonPath };
    }
    catch {
        return null;
    }
}
async function readHyperFramesCliVersion(resolved) {
    if (!resolved)
        return null;
    try {
        const { stdout, stderr } = await execFileAsync(process.execPath, [resolved.bootstrapPath, resolved.scriptPath, '--version'], {
            timeout: 5000,
            windowsHide: true,
            env: {
                ...process.env,
                ELECTRON_RUN_AS_NODE: '1',
                HYPERFRAMES_SKIP_SKILLS: '1',
            },
        });
        return `${stdout || stderr}`.trim().split('\n')[0] || null;
    }
    catch {
        return null;
    }
}
async function getCliStatus() {
    const resolved = resolveBundledHyperFramesCli();
    if (!resolved) {
        return {
            available: false,
            path: null,
            bootstrapPath: null,
            version: null,
            error: `HyperFrames 运行时未安装（${getHyperFramesRuntimeDir()}），请在插件页安装视频运行时`,
        };
    }
    let version = null;
    try {
        const pkg = JSON.parse(fs.readFileSync(resolved.packageJsonPath, 'utf8'));
        version = typeof pkg.version === 'string' ? pkg.version : null;
    }
    catch {
        version = await readHyperFramesCliVersion(resolved);
    }
    return {
        available: true,
        path: resolved.scriptPath,
        bootstrapPath: resolved.bootstrapPath,
        version,
        error: null,
    };
}
function managedBinaryCandidates(binaryName) {
    const executable = process.platform === 'win32' ? `${binaryName}.exe` : binaryName;
    const runtimeDir = getHyperFramesRuntimeDir();
    return [
        path.join(runtimeDir, 'bin', executable),
        path.join(runtimeDir, 'ffmpeg', 'bin', executable),
    ];
}
function systemBinaryCandidates(binaryName) {
    const executable = process.platform === 'win32' ? `${binaryName}.exe` : binaryName;
    const candidates = [executable];
    if (process.platform === 'darwin') {
        candidates.push(path.join('/opt/homebrew/bin', executable), path.join('/usr/local/bin', executable), path.join('/usr/bin', executable));
    }
    else if (process.platform === 'linux') {
        candidates.push(path.join('/usr/bin', executable), path.join('/usr/local/bin', executable));
    }
    return candidates;
}
function findSystemBinary(candidates) {
    const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const candidate of candidates) {
        if (path.isAbsolute(candidate) && executableExists(candidate))
            return candidate;
        for (const entry of pathEntries) {
            const fullPath = path.join(entry, candidate);
            if (executableExists(fullPath))
                return fullPath;
        }
    }
    return null;
}
function allowSystemHyperFramesRuntime() {
    return process.env.OFFICEV3_HYPERFRAMES_ALLOW_SYSTEM_RUNTIME === '1';
}
async function readVersion(binaryPath) {
    try {
        const { stdout, stderr } = await execFileAsync(binaryPath, ['-version'], {
            timeout: 5000,
            windowsHide: true,
        });
        return `${stdout || stderr}`.trim().split('\n')[0] || null;
    }
    catch {
        return null;
    }
}
async function checkBinary(binaryName) {
    const managed = firstUsableFile(managedBinaryCandidates(binaryName));
    if (managed && executableExists(managed)) {
        return {
            available: true,
            path: managed,
            source: 'managed',
            version: await readVersion(managed),
        };
    }
    const system = findSystemBinary(systemBinaryCandidates(binaryName));
    if (system) {
        return {
            available: allowSystemHyperFramesRuntime(),
            path: system,
            source: 'system',
            version: await readVersion(system),
            ignoredReason: allowSystemHyperFramesRuntime()
                ? null
                : '检测到系统版本，但视频生成默认只使用小浣熊托管运行时',
        };
    }
    return { available: false, path: null, source: null, version: null };
}
function getBrowserStatus() {
    const browser = (0, electronBrowserRuntime_1.getElectronBrowserRuntimeStatus)();
    return {
        available: browser.available,
        path: browser.path,
        source: browser.available ? 'electron' : null,
        browsersDir: (0, electronBrowserRuntime_1.getElectronBrowserJobsDir)(),
    };
}
function getTemplateStatus() {
    const activeTemplateDir = path.join(getHyperFramesRuntimeDir(), 'templates', 'basic-composition');
    const templateDir = firstUsableTemplateDirectory([
        activeTemplateDir,
        ...bundledTemplateDirCandidates(),
    ]);
    const templatePath = templateDir
        ? path.join(templateDir, 'index.html')
        : path.join(getHyperFramesRuntimeDir(), 'templates', 'basic-composition', 'index.html');
    return {
        available: fs.existsSync(templatePath),
        path: fs.existsSync(templatePath) ? path.dirname(templatePath) : null,
    };
}
function getRunnerPath() {
    // The app owns this adapter; an already-installed CLI may carry an older runner.
    const runnerPath = firstUsableFile(bundledRunnerCandidates());
    return runnerPath ?? null;
}
function buildHyperFramesRuntimeEnvOverrides(status) {
    const cli = status?.cli ?? {
        available: false,
        path: resolveBundledHyperFramesCli()?.scriptPath ?? null,
        bootstrapPath: resolveBundledHyperFramesCli()?.bootstrapPath ?? null,
    };
    const browser = status?.browser ?? getBrowserStatus();
    const managedFfmpeg = firstUsableFile(managedBinaryCandidates('ffmpeg'));
    const managedFfprobe = firstUsableFile(managedBinaryCandidates('ffprobe'));
    const ffmpegPath = status?.ffmpeg?.available && status.ffmpeg.source === 'managed'
        ? status.ffmpeg.path
        : allowSystemHyperFramesRuntime() && status?.ffmpeg?.available
            ? status.ffmpeg.path
            : managedFfmpeg;
    const ffprobePath = status?.ffprobe?.available && status.ffprobe.source === 'managed'
        ? status.ffprobe.path
        : allowSystemHyperFramesRuntime() && status?.ffprobe?.available
            ? status.ffprobe.path
            : managedFfprobe;
    const template = status?.template ?? getTemplateStatus();
    const env = {
        HYPERFRAMES_RUNTIME_DIR: getHyperFramesRuntimeDir(),
        HYPERFRAMES_SKIP_SKILLS: '1',
        ...(0, electronBrowserRuntime_1.getElectronBrowserRuntimeEnv)(),
        RACCOON_ELECTRON_PUPPETEER_PRELOAD: path.join((0, electronBrowserRuntime_1.getElectronBrowserRuntimeDir)(), 'puppeteer.mjs'),
        RACCOON_PUPPETEER_MODULE: path.join(getHyperFramesRuntimeDir(), 'node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js'),
        PRODUCER_FORCE_SCREENSHOT: 'true',
    };
    if (cli.path)
        env.HYPERFRAMES_CLI_PATH = cli.path;
    if (cli.bootstrapPath)
        env.HYPERFRAMES_BOOTSTRAP_PATH = cli.bootstrapPath;
    const runnerPath = getRunnerPath();
    if (runnerPath)
        env.HYPERFRAMES_RUNNER_PATH = runnerPath;
    if (browser.available && browser.path) {
        env.HYPERFRAMES_BROWSER_PATH = browser.path;
        env.PRODUCER_HEADLESS_SHELL_PATH = browser.path;
    }
    if (ffmpegPath)
        env.HYPERFRAMES_FFMPEG_PATH = ffmpegPath;
    if (ffprobePath)
        env.HYPERFRAMES_FFPROBE_PATH = ffprobePath;
    if (template.path)
        env.HYPERFRAMES_TEMPLATE_DIR = template.path;
    return env;
}
async function getHyperFramesRuntimeStatus() {
    const [cli, ffmpeg, ffprobe] = await Promise.all([
        getCliStatus(),
        checkBinary('ffmpeg'),
        checkBinary('ffprobe'),
    ]);
    const browser = getBrowserStatus();
    const template = getTemplateStatus();
    const statusBase = {
        runtimeDir: getHyperFramesRuntimeDir(),
        cli,
        browser,
        ffmpeg,
        ffprobe,
        template,
        ready: cli.available &&
            browser.available &&
            ffmpeg.available &&
            ffprobe.available &&
            template.available &&
            Boolean(getRunnerPath()),
    };
    return {
        ...statusBase,
        env: buildHyperFramesRuntimeEnvOverrides(statusBase),
    };
}
//# sourceMappingURL=hyperframesRuntimeManager.js.map