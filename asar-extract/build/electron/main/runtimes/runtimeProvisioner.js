"use strict";
/**
 * runtimeProvisioner.ts —— box-agent 稳定运行时（python / node / git）provision。
 *
 * 背景：瘦身后安装包只随包发 acp，公共件 python/node/git 不进包，由设置页的运行时
 * 面板首启检测 + 下载 + 解压到用户目录 `~/.box-agent/box-agent-runtime/`
 * （照 browserToolsManager 把 Chromium 下到 ~/.box-agent 的模式：electron-updater
 * 自动更新不会动它，换 app 不重下）。
 *
 * 版本/下载源严格对齐 box-agent（D:\box-agent scripts/build_runtime.py、tools/runtime.py），
 * 保证下到的东西和 box-agent 构建期产出的完全一致。
 *
 * 设计：
 *   - 下载主源走 npmmirror（CN 友好），官方兜底；可被 env 覆盖。
 *   - python/git 钉死 sha256 强校验；node 走官方 SHASUMS256.txt。
 *   - python 包不预打进 tar，而是裸 CPython + `pip install`（清华源）——加包只改清单，
 *     客户端按"import 不了就装"增量补，不必重打整包。
 *   - 解压用系统 tar（Windows 优先 System32\tar.exe，能解 .zip 和 .tar.gz）；
 *     PortableGit 仅 Windows 需要，是 7z 自解压 .exe。
 */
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
exports.PROVISION_INCOMPLETE_MARKER = exports.PROVISION_MARKER = exports.DEFAULT_NPM_REGISTRY_URL = exports.DEFAULT_PIP_INDEX_URL = exports.PYTHON_PACKAGE_PROBE_TIMEOUT_MS = exports.PYTHON_HEALTHCHECK_TIMEOUT_MS = exports.shouldUseSevenZip = exports.extractGit = void 0;
exports.resolveStableRuntimeTarget = resolveStableRuntimeTarget;
exports.resolvePipIndexUrl = resolvePipIndexUrl;
exports.pipIndexCandidates = pipIndexCandidates;
exports.resolveNpmRegistryUrl = resolveNpmRegistryUrl;
exports.npmRegistryCandidates = npmRegistryCandidates;
exports.isPythonRuntimeHealthy = isPythonRuntimeHealthy;
exports.detectBinaries = detectBinaries;
exports.detectInstalledRuntime = detectInstalledRuntime;
exports.verifyBinariesFunctional = verifyBinariesFunctional;
exports.buildPythonPackageProbeCode = buildPythonPackageProbeCode;
exports.detectPythonPackages = detectPythonPackages;
exports.detectNodePackagesWithNode = detectNodePackagesWithNode;
exports.detectNodePackages = detectNodePackages;
exports.detectAll = detectAll;
exports.provisionManagedNodePackagesWithTools = provisionManagedNodePackagesWithTools;
exports.provisionAll = provisionAll;
const child_process_1 = require("child_process");
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const fsp = __importStar(require("node:fs/promises"));
const http = __importStar(require("node:http"));
const https = __importStar(require("node:https"));
const path = __importStar(require("path"));
const managedNodeDependencies_1 = require("./managedNodeDependencies");
const managedNodeDependencyConfig_1 = require("./managedNodeDependencyConfig");
const runtimeBundleInstaller_1 = require("./runtimeBundleInstaller");
const runtimeExtraction_1 = require("./runtimeExtraction");
const runtimePythonPackagePolicy_1 = require("./runtimePythonPackagePolicy");
const runtimeResourceIndex_1 = require("./runtimeResourceIndex");
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
var runtimeExtraction_2 = require("./runtimeExtraction");
Object.defineProperty(exports, "extractGit", { enumerable: true, get: function () { return runtimeExtraction_2.extractGit; } });
Object.defineProperty(exports, "shouldUseSevenZip", { enumerable: true, get: function () { return runtimeExtraction_2.shouldUseSevenZip; } });
/**
 * 写进 userData/package.json 的 Node 依赖 = REQUIRED 去掉已被随包内置目录满足的（render 包）。
 * 这样有内置目录时只剩 playwright 等未内置项走 npm 下载；无内置目录（dev/linux）退化为全量。
 * 与下方 detectNodePackagesWithNode 把内置目录并进 lookupPaths 配套，保证 PPT 包免重复下载。
 */
function nodePackagesForUserInstall() {
    const bundled = (0, managedNodeDependencies_1.getBundledRenderNodeModulesDir)();
    if (!bundled)
        return managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCIES;
    const result = {};
    for (const [name, version] of Object.entries(managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCIES)) {
        try {
            require.resolve(name, { paths: [bundled] });
        }
        catch {
            result[name] = version;
        }
    }
    return result;
}
// ── 版本常量（对齐 box-agent）─────────────────────────────────────────────────
const NODE_VERSION = 'v24.15.0';
const NODE_ARCHIVE = `node-${NODE_VERSION}-win-x64.zip`;
const NODE_DIR_NAME = `node-${NODE_VERSION}-win-x64`;
const GIT_VERSION = '2.46.0';
const GIT_TAG = 'v2.46.0.windows.1';
const GIT_ARCHIVE = `PortableGit-${GIT_VERSION}-64-bit.7z.exe`;
const GIT_SHA256 = 'dedae83f4d0851bcbf473c516701e2da6a5d7c574d694d5eceec46d1307132ea';
const PY_VERSION = '3.12.6';
const PY_RELEASE = '20240909';
const PY_ARCHIVE = `cpython-${PY_VERSION}+${PY_RELEASE}-x86_64-pc-windows-msvc-install_only.tar.gz`;
const PY_SHA256 = '6280ce84c87ebaca2c4b42040bad48e7efbfd1b3f323579378ecf043e9fb023d';
exports.PYTHON_HEALTHCHECK_TIMEOUT_MS = 20_000;
exports.PYTHON_PACKAGE_PROBE_TIMEOUT_MS = 60_000;
const MAC_PYTHON_TARGETS = {
    arm64: {
        triple: 'aarch64-apple-darwin',
        sha256: '899f46eb592fcac4e834c064e4c901e8a4a6b5864e80b18efd2f0b7c3c050584',
    },
    x64: {
        triple: 'x86_64-apple-darwin',
        sha256: '8c56da91436bee158b0d592aed3393c1fe3da3694ca35950ee1c52935ba8bfd5',
    },
};
const LINUX_PYTHON_TARGETS = {
    arm64: {
        triple: 'aarch64-unknown-linux-gnu',
        sha256: 'caac1033f68f69d8978dc8c6b6964cfb9d8a111abc55c03403bd4ece63f331f3',
    },
    x64: {
        triple: 'x86_64-unknown-linux-gnu',
        sha256: '68ff386c923c59a33a272bd984b8a33fe8117c56ad7f7552e0c2b21937ee3c0b',
    },
};
function normalizeTargetArch(arch) {
    return arch === 'arm64' ? 'arm64' : 'x64';
}
function resolveLegacyStableRuntimeTarget(env = process.env) {
    const platform = (env.OFFICEV3_RUNTIME_PLATFORM ||
        process.env.OFFICEV3_RUNTIME_PLATFORM ||
        process.platform);
    const arch = normalizeTargetArch(env.OFFICEV3_RUNTIME_ARCH || process.env.OFFICEV3_RUNTIME_ARCH || process.arch);
    if (platform === 'darwin') {
        const py = MAC_PYTHON_TARGETS[arch];
        const nodePlatformId = `darwin-${arch}`;
        const nodeArchive = `node-${NODE_VERSION}-${nodePlatformId}.tar.gz`;
        return {
            platform,
            arch,
            nodeArchive,
            nodeDirName: `node-${NODE_VERSION}-${nodePlatformId}`,
            pythonArchive: `cpython-${PY_VERSION}+${PY_RELEASE}-${py.triple}-install_only.tar.gz`,
            pythonSha256: py.sha256,
            pythonExecutable: path.join('runtime', 'python', 'bin', 'python3'),
            nodeExecutable: path.join('runtimes', 'node', 'versions', `node-${NODE_VERSION}-${nodePlatformId}`, 'bin', 'node'),
            requiresGit: false,
        };
    }
    if (platform === 'linux') {
        const py = LINUX_PYTHON_TARGETS[arch];
        const nodePlatformId = `linux-${arch}`;
        const nodeArchive = `node-${NODE_VERSION}-${nodePlatformId}.tar.gz`;
        return {
            platform,
            arch,
            nodeArchive,
            nodeDirName: `node-${NODE_VERSION}-${nodePlatformId}`,
            pythonArchive: `cpython-${PY_VERSION}+${PY_RELEASE}-${py.triple}-install_only.tar.gz`,
            pythonSha256: py.sha256,
            pythonExecutable: path.join('runtime', 'python', 'bin', 'python3'),
            nodeExecutable: path.join('runtimes', 'node', 'versions', `node-${NODE_VERSION}-${nodePlatformId}`, 'bin', 'node'),
            requiresGit: false,
        };
    }
    return {
        platform: 'win32',
        arch: 'x64',
        nodeArchive: NODE_ARCHIVE,
        nodeDirName: NODE_DIR_NAME,
        pythonArchive: PY_ARCHIVE,
        pythonSha256: PY_SHA256,
        pythonExecutable: path.join('runtime', 'python', 'python.exe'),
        nodeExecutable: path.join('runtimes', 'node', 'versions', NODE_DIR_NAME, 'node.exe'),
        requiresGit: true,
    };
}
function requiredBinaryComponents(target = resolveStableRuntimeTarget()) {
    return target.requiresGit ? ['python', 'node', 'git'] : ['python', 'node'];
}
function cachedResource(kind, target) {
    return (0, runtimeResourceIndex_1.getRuntimeResourceClient)()
        ?.cached()
        ?.artifacts.find(item => item.kind === kind && item.platforms.includes(`${target.platform}-${target.arch}`));
}
function resolveStableRuntimeTarget(env = process.env) {
    const target = resolveLegacyStableRuntimeTarget(env);
    const node = cachedResource('node', target);
    const python = cachedResource('python', target);
    if (node) {
        target.nodeArchive = path.posix.basename(node.path);
        target.nodeDirName = `node-${node.version?.startsWith('v') ? node.version : `v${node.version}`}-${target.platform === 'win32' ? 'win' : target.platform}-${target.arch}`;
        target.nodeExecutable = path.join('runtimes', 'node', 'versions', target.nodeDirName, ...(target.platform === 'win32' ? ['node.exe'] : ['bin', 'node']));
    }
    if (python) {
        target.pythonArchive = path.posix.basename(python.path);
        target.pythonSha256 = python.sha256;
    }
    return target;
}
const CDN_RECEIPT = '.cdn-resources.json';
function recordResource(runtimeDir, resource) {
    if (!resource)
        return;
    let receipt = {};
    try {
        receipt = JSON.parse(fs.readFileSync(path.join(runtimeDir, CDN_RECEIPT), 'utf8'));
    }
    catch {
        /* 首次安装 */
    }
    receipt[resource.kind] = resource.sha256;
    // 各分支同步合并，不能在读取与写入之间 await，否则并行安装会丢失其他组件的凭证。
    const temporary = path.join(runtimeDir, `${CDN_RECEIPT}.tmp`);
    fs.writeFileSync(temporary, JSON.stringify(receipt));
    fs.renameSync(temporary, path.join(runtimeDir, CDN_RECEIPT));
}
async function indexedResource(kind, target = resolveStableRuntimeTarget()) {
    return (0, runtimeResourceIndex_1.getRuntimeResourceClient)()?.resource(kind, `${target.platform}-${target.arch}`);
}
/**
 * 与 box-agent 构建期预装集严格对齐：`jupyter_tool.SANDBOX_DEFAULT_PACKAGES` + `ipykernel`
 * （见 box-agent build_runtime.py:_SANDBOX_BUNDLED_PACKAGES）。
 *
 * ⚠️ ipykernel 是 execute_code 的命脉：Windows frozen acp.exe 跑不了进程内内核，
 *    boxAgentManager 会用 BOX_AGENT_BUNDLED_PYTHON 起子进程内核，该 python 必须有
 *    ipykernel（连带拉 jupyter_client / pyzmq / debugpy）。漏了 → KERNEL_START_FAILED。
 *    requests / pyyaml 同属 SANDBOX_DEFAULT_PACKAGES，一并补齐，保证与 dev/fat 行为一致。
 */
const PYTHON_PACKAGES = [
    'numpy',
    'pandas',
    'matplotlib',
    'seaborn',
    'requests',
    'openpyxl',
    'xlrd',
    'scikit-learn',
    'python-docx',
    'pypdf',
    'pdfplumber',
    'reportlab',
    'python-pptx',
    'beautifulsoup4',
    'lxml',
    'pillow',
    'pyyaml',
    'python-dateutil',
    'chardet',
    'ipykernel',
    'pip',
];
/** pip 包名 → import 名（用于检测"装没装"）。未列出的默认与包名同名（去掉 -）。 */
const PY_IMPORT_NAME = {
    'scikit-learn': 'sklearn',
    'python-docx': 'docx',
    'python-pptx': 'pptx',
    'python-dateutil': 'dateutil',
    beautifulsoup4: 'bs4',
    pillow: 'PIL',
    pyyaml: 'yaml',
};
function importNameOf(pkg) {
    return PY_IMPORT_NAME[pkg] || pkg.replace(/-/g, '_');
}
// ── 下载源（主：npmmirror，兜底：官方；env 可整条覆盖）────────────────────────
const NPMMIRROR = 'https://registry.npmmirror.com/-/binary';
exports.DEFAULT_PIP_INDEX_URL = 'https://pypi.tuna.tsinghua.edu.cn/simple';
/** pip 源失败转移的兜底链（主源之后依次尝试）：阿里云 → 官方 PyPI。 */
const PIP_INDEX_ALIYUN = 'https://mirrors.aliyun.com/pypi/simple';
const PIP_INDEX_OFFICIAL = 'https://pypi.org/simple';
exports.DEFAULT_NPM_REGISTRY_URL = 'https://registry.npmmirror.com/';
const NPM_REGISTRY_OFFICIAL = 'https://registry.npmjs.org';
function nodeUrls(env, target = resolveStableRuntimeTarget(env)) {
    const override = normalizeUrl(env.OFFICEV3_RUNTIME_NODE_URL);
    return [
        override,
        `${NPMMIRROR}/node/${NODE_VERSION}/${target.nodeArchive}`,
        `https://nodejs.org/dist/${NODE_VERSION}/${target.nodeArchive}`,
    ].filter(Boolean);
}
function nodeShasumsUrls(env) {
    if (normalizeUrl(env.OFFICEV3_RUNTIME_NODE_URL))
        return []; // 自定义源不强求 SHASUMS
    return [
        `${NPMMIRROR}/node/${NODE_VERSION}/SHASUMS256.txt`,
        `https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt`,
    ];
}
function gitUrls(env) {
    const override = normalizeUrl(env.OFFICEV3_RUNTIME_GIT_URL);
    return [
        override,
        `${NPMMIRROR}/git-for-windows/${GIT_TAG}/${GIT_ARCHIVE}`,
        `https://github.com/git-for-windows/git/releases/download/${GIT_TAG}/${GIT_ARCHIVE}`,
    ].filter(Boolean);
}
function pythonUrls(env, target = resolveStableRuntimeTarget(env)) {
    const override = normalizeUrl(env.OFFICEV3_RUNTIME_PYTHON_URL);
    return [
        override,
        `${NPMMIRROR}/python-build-standalone/${PY_RELEASE}/${target.pythonArchive}`,
        `https://github.com/astral-sh/python-build-standalone/releases/download/${PY_RELEASE}/${target.pythonArchive}`,
    ].filter(Boolean);
}
function resolvePipIndexUrl(env = process.env) {
    return normalizeUrl(env.OFFICEV3_PIP_INDEX_URL || env.PIP_INDEX_URL) || exports.DEFAULT_PIP_INDEX_URL;
}
/**
 * pip 源失败转移链（按序尝试，去重去空）：主源(env 覆盖 / 清华) → 阿里云 → 官方 PyPI。
 * 实测有用户的网络对清华域名返回空包列表（`from versions: none`），换阿里云即好——单源没兜底会无限撞墙。
 */
function pipIndexCandidates(env = process.env) {
    const primary = resolvePipIndexUrl(env); // env 覆盖优先，否则清华
    const all = [primary, exports.DEFAULT_PIP_INDEX_URL, PIP_INDEX_ALIYUN, PIP_INDEX_OFFICIAL];
    return Array.from(new Set(all.map(normalizeUrl).filter(Boolean)));
}
function resolveNpmRegistryUrl(env = process.env) {
    return (normalizeUrl(env.OFFICEV3_NPM_REGISTRY_URL || env.NPM_CONFIG_REGISTRY || env.npm_config_registry) || exports.DEFAULT_NPM_REGISTRY_URL);
}
/**
 * npm 源失败转移链（按序尝试，去重去空）：主源(env 覆盖 / npmmirror) → 官方 npm。
 * 与 pip 一样保留 env 覆盖，方便企业网络/离线镜像接管。
 */
function npmRegistryCandidates(env = process.env) {
    const primary = resolveNpmRegistryUrl(env);
    const all = [primary, exports.DEFAULT_NPM_REGISTRY_URL, NPM_REGISTRY_OFFICIAL];
    return Array.from(new Set(all.map(normalizeUrl).filter(Boolean)));
}
function pipIndexArgs(index) {
    const args = ['--index-url', index];
    try {
        const host = new URL(index).hostname;
        if (index.startsWith('http://') && host)
            args.push('--trusted-host', host);
    }
    catch {
        /* noop */
    }
    return args;
}
// ── 目标路径（三件套相对布局，与 box-agent 一致）──────────────────────────────
function pythonExe(runtimeDir, target = resolveStableRuntimeTarget()) {
    return path.join(runtimeDir, target.pythonExecutable);
}
function bashExe(runtimeDir) {
    return path.join(runtimeDir, 'runtime', 'PortableGit', 'usr', 'bin', 'bash.exe');
}
function nodeExe(runtimeDir, target = resolveStableRuntimeTarget()) {
    return ((0, managedNodeDependencies_1.findManagedNodeTools)(runtimeDir, target.platform, target.arch)?.node ||
        path.join(runtimeDir, target.nodeExecutable));
}
function npmExe(runtimeDir, target = resolveStableRuntimeTarget()) {
    return path.join(path.dirname(nodeExe(runtimeDir, target)), target.platform === 'win32' ? 'npm.cmd' : 'npm');
}
function npxExe(runtimeDir, target = resolveStableRuntimeTarget()) {
    return path.join(path.dirname(nodeExe(runtimeDir, target)), target.platform === 'win32' ? 'npx.cmd' : 'npx');
}
exports.PROVISION_MARKER = '.provision-complete';
exports.PROVISION_INCOMPLETE_MARKER = '.provision-incomplete';
// ── URL / http 工具 ──────────────────────────────────────────────────────────
function normalizeUrl(value) {
    const s = String(value || '').trim();
    if (!s)
        return '';
    try {
        const u = new URL(s);
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
    }
    catch {
        return '';
    }
}
function httpGet(url, onResponse, onError) {
    const proto = url.startsWith('https://') ? https : http;
    const req = proto.get(url, res => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            httpGet(new URL(res.headers.location, url).toString(), onResponse, onError);
            return;
        }
        onResponse(res);
    });
    req.on('error', onError);
    return req;
}
function fetchText(url, timeoutMs = 20_000) {
    return new Promise((resolve, reject) => {
        const req = httpGet(url, res => {
            if (!res.statusCode || res.statusCode >= 400) {
                res.resume();
                reject(new Error(`HTTP ${res.statusCode} for ${url}`));
                return;
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            res.on('error', reject);
        }, reject);
        req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout: ${url}`)));
    });
}
function downloadToFile(url, dest, opts = {}) {
    return new Promise((resolve, reject) => {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const file = fs.createWriteStream(dest);
        let req = null;
        let settled = false;
        const fail = (err) => {
            if (settled)
                return;
            settled = true;
            try {
                req?.destroy();
            }
            catch {
                /* noop */
            }
            file.close(() => fs.rm(dest, { force: true }, () => reject(err)));
        };
        if (opts.signal?.aborted)
            return fail(new Error('aborted'));
        const onAbort = () => fail(new Error('aborted'));
        opts.signal?.addEventListener('abort', onAbort, { once: true });
        req = httpGet(url, res => {
            if (!res.statusCode || res.statusCode >= 400) {
                res.resume();
                fail(new Error(`HTTP ${res.statusCode} for ${url}`));
                return;
            }
            const total = parseInt(String(res.headers['content-length'] || '0'), 10) || 0;
            let downloaded = 0;
            res.on('data', (chunk) => {
                downloaded += chunk.length;
                opts.onProgress?.(downloaded, total);
            });
            res.pipe(file);
            file.on('finish', () => {
                if (settled)
                    return;
                settled = true;
                opts.signal?.removeEventListener('abort', onAbort);
                file.close(() => resolve());
            });
            res.on('error', fail);
            file.on('error', fail);
        }, fail);
    });
}
/** 逐个候选源下载到 dest，第一个成功即返回（镜像兜底）。 */
async function downloadWithFallback(urls, dest, opts = {}) {
    let lastErr = null;
    for (const url of urls) {
        try {
            opts.onLog?.(`下载尝试：${url}`);
            await downloadToFile(url, dest, opts);
            opts.onLog?.(`下载成功：${url} → ${dest}`);
            return url;
        }
        catch (e) {
            lastErr = e;
            opts.onLog?.(`下载失败：${url}（${e.message}）`);
            if (opts.signal?.aborted)
                throw lastErr;
        }
    }
    throw new Error(`所有下载源均失败：${lastErr?.message ?? 'unknown'}`);
}
function sha256File(filePath) {
    return new Promise((resolve, reject) => {
        const h = crypto.createHash('sha256');
        const s = fs.createReadStream(filePath);
        s.on('data', d => h.update(d));
        s.on('end', () => resolve(h.digest('hex')));
        s.on('error', reject);
    });
}
// ── 检测 ─────────────────────────────────────────────────────────────────────
function canRun(executable, args, timeout) {
    if (!fs.existsSync(executable))
        return false;
    try {
        return ((0, child_process_1.spawnSync)(executable, args, { stdio: 'ignore', windowsHide: true, timeout }).status === 0);
    }
    catch {
        return false;
    }
}
/** Node 运行时必须是同一托管目录中的 node/npm/npx 完整组合。 */
function isNodeRuntimeHealthy(runtimeDir, target = resolveStableRuntimeTarget()) {
    const tools = [
        nodeExe(runtimeDir, target),
        npmExe(runtimeDir, target),
        npxExe(runtimeDir, target),
    ];
    return tools.every(executable => {
        if (!fs.existsSync(executable))
            return false;
        const useShell = target.platform === 'win32' && /\.(cmd|bat)$/i.test(executable);
        const command = useShell ? `"${executable}"` : executable;
        try {
            return ((0, child_process_1.spawnSync)(command, ['--version'], {
                env: {
                    ...process.env,
                    PATH: [path.dirname(executable), process.env.PATH].filter(Boolean).join(path.delimiter),
                },
                stdio: 'ignore',
                windowsHide: true,
                timeout: 5_000,
                shell: useShell,
            }).status === 0);
        }
        catch {
            return false;
        }
    });
}
/** Python 本体只检查解释器；pip CLI 和业务包完整性由 detectPythonPackages 单独判断。 */
function isPythonRuntimeHealthy(pythonPath) {
    return canRun(pythonPath, ['--version'], exports.PYTHON_HEALTHCHECK_TIMEOUT_MS);
}
/** 检测某个解释器/工具是否就位（同步）。python 包的检测见 detectPythonPackages。 */
function detectBinaries(runtimeDir, target = resolveStableRuntimeTarget()) {
    const pythonPath = pythonExe(runtimeDir, target);
    const statuses = [
        { id: 'python', ready: isPythonRuntimeHealthy(pythonPath), detail: PY_VERSION },
        { id: 'node', ready: isNodeRuntimeHealthy(runtimeDir, target), detail: NODE_VERSION },
    ];
    if (target.requiresGit) {
        statuses.push({
            id: 'git',
            ready: canRun(bashExe(runtimeDir), ['-c', 'exit 0'], 3_000),
            detail: cachedResource('portable-git', target)?.version ?? GIT_VERSION,
        });
    }
    return statuses;
}
function isInstalledExecutable(executable, target) {
    try {
        if (!fs.statSync(executable).isFile())
            return false;
        if (target.platform !== 'win32')
            fs.accessSync(executable, fs.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
function readProvisionMarker(runtimeDir) {
    try {
        const marker = JSON.parse(fs.readFileSync(path.join(runtimeDir, exports.PROVISION_MARKER), 'utf8'));
        return marker;
    }
    catch {
        return null;
    }
}
function hasBundledStableRuntimeReceipt(runtimeDir, target = resolveStableRuntimeTarget()) {
    try {
        const manifest = JSON.parse(fs.readFileSync(path.join(runtimeDir, 'manifest.json'), 'utf8'));
        const bundled = Array.isArray(manifest.bundled_stable_runtimes)
            ? manifest.bundled_stable_runtimes
            : [];
        return (bundled.includes('python') &&
            bundled.includes('node') &&
            (!target.requiresGit || bundled.includes('portable_git')));
    }
    catch {
        return false;
    }
}
/**
 * 轻量安装检测：只读文件、权限与 provision 凭证，绝不 spawn Python/Node/Git。
 * 供应用开局检测和设置页主动“重新检测”使用。
 */
function detectInstalledRuntime(runtimeDir, target = resolveStableRuntimeTarget()) {
    const nodeTools = [
        nodeExe(runtimeDir, target),
        npmExe(runtimeDir, target),
        npxExe(runtimeDir, target),
    ];
    const statuses = [
        {
            id: 'python',
            ready: isInstalledExecutable(pythonExe(runtimeDir, target), target),
            detail: cachedResource('python', target)?.version ?? PY_VERSION,
        },
        {
            id: 'node',
            ready: nodeTools.every(executable => isInstalledExecutable(executable, target)),
            detail: cachedResource('node', target)?.version ?? NODE_VERSION,
        },
    ];
    if (target.requiresGit) {
        statuses.push({
            id: 'git',
            ready: isInstalledExecutable(bashExe(runtimeDir), target),
            detail: cachedResource('portable-git', target)?.version ?? GIT_VERSION,
        });
    }
    // Receipts cache completed package checks, not a required download source/version.
    // Without one, provisioning probes the existing packages before installing anything.
    const complete = !fs.existsSync(path.join(runtimeDir, exports.PROVISION_INCOMPLETE_MARKER));
    const marker = readProvisionMarker(runtimeDir);
    const bundled = hasBundledStableRuntimeReceipt(runtimeDir, target);
    const pythonPackagesReady = complete &&
        (bundled ||
            (Array.isArray(marker?.packages) &&
                PYTHON_PACKAGES.every(name => marker.packages.includes(name))));
    const nodePackagesReady = complete &&
        (bundled ||
            (Array.isArray(marker?.nodePackages) &&
                managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES.every(name => marker.nodePackages.includes(name))));
    statuses.push({
        id: 'python-packages',
        ready: pythonPackagesReady,
        detail: pythonPackagesReady ? undefined : 'package check required',
    }, {
        id: 'node-packages',
        ready: nodePackagesReady,
        detail: nodePackagesReady ? undefined : 'package check required',
    });
    return statuses;
}
/**
 * 功能性校验：真跑一下三个二进制。Python 额外要求 pip CLI 可完整加载，
 * 返回每个组件 true=能跑 / false=缺失或损坏。
 */
function verifyBinariesFunctional(runtimeDir, target = resolveStableRuntimeTarget()) {
    return {
        python: isPythonRuntimeHealthy(pythonExe(runtimeDir, target)),
        node: isNodeRuntimeHealthy(runtimeDir, target),
        git: target.requiresGit ? canRun(bashExe(runtimeDir), ['-c', 'exit 0'], 3_000) : true,
        'python-packages': true, // 包的校验交给 detectPythonPackages（按缺失项增量补齐）。
        'node-packages': true, // 包的校验交给 detectNodePackages；启动闸只看二进制。
    };
}
function buildPythonPackageProbeCode() {
    const checks = PYTHON_PACKAGES.map(p => `${p}:${importNameOf(p)}`);
    return [
        'import importlib, importlib.util',
        `pairs = ${JSON.stringify(checks)}`,
        'def present(pkg, imp):',
        '    try:',
        '        if pkg == "pip":',
        '            importlib.import_module("pip._internal.cli.main")',
        '            return True',
        '        return importlib.util.find_spec(imp) is not None',
        '    except Exception:',
        '        return False',
        'missing = [pkg for pkg, imp in (s.split(":",1) for s in pairs) if not present(pkg, imp)]',
        'print("MISSING:" + ",".join(missing))',
    ].join('\n');
}
/** 跑一次 python 子进程，按清单逐个 import，返回缺失的包名。python 不在则返回全部。 */
function detectPythonPackages(runtimeDir, target = resolveStableRuntimeTarget(), timeoutMs = exports.PYTHON_PACKAGE_PROBE_TIMEOUT_MS) {
    return new Promise(resolve => {
        const py = pythonExe(runtimeDir, target);
        if (!fs.existsSync(py)) {
            resolve({ id: 'python-packages', ready: false, missing: [...PYTHON_PACKAGES] });
            return;
        }
        const code = buildPythonPackageProbeCode();
        let child;
        try {
            child = (0, windowsProcessJob_1.spawnAppProcess)(py, ['-c', code], {
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true,
            });
        }
        catch (error) {
            resolve({
                id: 'python-packages',
                ready: false,
                missing: [...PYTHON_PACKAGES],
                detail: `python package probe failed: ${error?.message ?? String(error)}`,
            });
            return;
        }
        let out = '';
        let err = '';
        let settled = false;
        const finish = (status) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve(status);
        };
        const timer = setTimeout(() => {
            child.kill();
            finish({
                id: 'python-packages',
                ready: false,
                missing: [...PYTHON_PACKAGES],
                detail: `python package probe timed out after ${timeoutMs}ms`,
            });
        }, timeoutMs);
        child.stdout.on('data', d => (out += d.toString()));
        child.stderr.on('data', d => (err += d.toString()));
        child.on('error', error => finish({
            id: 'python-packages',
            ready: false,
            missing: [...PYTHON_PACKAGES],
            detail: `python package probe failed: ${error.message}`,
        }));
        child.on('close', codeNum => {
            const m = out.match(/MISSING:(.*)/);
            if (codeNum !== 0 || !m) {
                finish({
                    id: 'python-packages',
                    ready: false,
                    missing: [...PYTHON_PACKAGES],
                    detail: err.trim() || `python package probe exited ${codeNum}`,
                });
                return;
            }
            const missing = m
                ? m[1]
                    .split(',')
                    .map(s => s.trim())
                    .filter(Boolean)
                : [];
            finish({ id: 'python-packages', ready: missing.length === 0, missing });
        });
    });
}
/** 跑一次 node 子进程，按清单逐个 require.resolve，返回缺失的包名。node 不在则返回全部。 */
function detectNodePackagesWithNode(nodePath, installRoot) {
    return new Promise(resolve => {
        if (!fs.existsSync(nodePath)) {
            resolve({ id: 'node-packages', ready: false, missing: [...managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES] });
            return;
        }
        const bundledRenderDir = (0, managedNodeDependencies_1.getBundledRenderNodeModulesDir)();
        const lookupPaths = [
            ...(0, managedNodeDependencies_1.installedNodeModulesPaths)(installRoot),
            installRoot,
            // 随包内置的 render 依赖目录也算"已满足"，避免把内置已有的 pptxgenjs/canvas 等判成缺失。
            ...(bundledRenderDir ? [bundledRenderDir] : []),
        ];
        const code = [
            `const packages = ${JSON.stringify(managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES)};`,
            `const lookupPaths = ${JSON.stringify(lookupPaths)};`,
            'const missing = [];',
            'for (const packageName of packages) {',
            '  try { require.resolve(packageName, { paths: lookupPaths }); }',
            '  catch { missing.push(packageName); }',
            '}',
            'console.log("MISSING:" + missing.join(","));',
        ].join('\n');
        const child = (0, windowsProcessJob_1.spawnAppProcess)(nodePath, ['-e', code], {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let out = '';
        let err = '';
        child.stdout.on('data', d => (out += d.toString()));
        child.stderr.on('data', d => (err += d.toString()));
        child.on('error', () => resolve({ id: 'node-packages', ready: false, missing: [...managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES] }));
        child.on('close', codeNum => {
            const m = out.match(/MISSING:(.*)/);
            if (codeNum !== 0 || !m) {
                resolve({
                    id: 'node-packages',
                    ready: false,
                    missing: [...managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES],
                    detail: err.trim() || `node package probe exited ${codeNum}`,
                });
                return;
            }
            const missing = m[1]
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);
            resolve({ id: 'node-packages', ready: missing.length === 0, missing });
        });
    });
}
function detectNodePackages(runtimeDir, installRoot, target = resolveStableRuntimeTarget()) {
    return detectNodePackagesWithNode(nodeExe(runtimeDir, target), installRoot);
}
/** 一次性检测运行时二进制 + Python 包；传入 nodePackageRoot 时额外检测 Node 包。 */
async function detectAll(runtimeDir, target = resolveStableRuntimeTarget(), nodePackageRoot) {
    const bins = detectBinaries(runtimeDir, target);
    const pkgs = await detectPythonPackages(runtimeDir, target);
    const nodePkgs = nodePackageRoot
        ? await detectNodePackages(runtimeDir, nodePackageRoot, target)
        : { id: 'node-packages', ready: true, missing: [] };
    return [...bins, pkgs, nodePkgs];
}
// ── 各组件 provision ──────────────────────────────────────────────────────────
function tmpDownloadDir(runtimeDir) {
    return path.join(runtimeDir, '.downloads');
}
async function provisionNode(runtimeDir, env, onProgress, signal, onLog, sevenZipPath) {
    const target = resolveStableRuntimeTarget(env);
    onLog?.(`[node] 开始安装 ${NODE_VERSION} (${target.platform}-${target.arch}) → ${runtimeDir}`);
    const cache = tmpDownloadDir(runtimeDir);
    const resource = await indexedResource('node', target);
    const archive = resource
        ? await (0, runtimeResourceIndex_1.getRuntimeResourceClient)().download(resource, signal, (d, t) => onProgress?.({ phase: 'download', component: 'node', downloaded: d, total: t }))
        : path.join(cache, target.nodeArchive);
    if (!resource)
        await downloadWithFallback(nodeUrls(env, target), archive, {
            signal,
            onLog,
            onProgress: (d, t) => onProgress?.({ phase: 'download', component: 'node', downloaded: d, total: t }),
        });
    // 校验：官方 SHASUMS256.txt（镜像通常同步）；取不到则跳过（vendor 签名件）。
    onProgress?.({ phase: 'verify', component: 'node' });
    const expected = resource?.sha256 ?? (await fetchNodeSha(nodeShasumsUrls(env), target.nodeArchive));
    if (expected) {
        const got = (await sha256File(archive)).toLowerCase();
        onLog?.(`[node] sha256 want=${expected} got=${got}`);
        if (got !== expected.toLowerCase()) {
            await (0, runtimeExtraction_1.cleanupTemp)(archive);
            throw new Error(`node sha256 不匹配：want ${expected}, got ${got}`);
        }
    }
    else {
        onLog?.(`[node] 未取到 SHASUMS256，跳过校验`);
    }
    onProgress?.({ phase: 'extract', component: 'node' });
    const versionsDir = path.join(runtimeDir, 'runtimes', 'node', 'versions');
    onLog?.(`[node] 解压 → ${versionsDir}`);
    signal?.throwIfAborted();
    await (0, runtimeExtraction_1.removeWithRetry)(path.join(versionsDir, target.nodeDirName));
    await (0, runtimeExtraction_1.extractArchive)(archive, versionsDir, sevenZipPath, signal); // 归档内含 node-<ver>-<platform>/ 文件夹
    if (!fs.existsSync(path.join(runtimeDir, target.nodeExecutable)))
        throw new Error('node 解压后可执行文件缺失');
    if (!resource)
        await (0, runtimeExtraction_1.cleanupTemp)(archive);
    signal?.throwIfAborted();
    recordResource(runtimeDir, resource);
    onLog?.(`[node] 完成`);
    onProgress?.({ phase: 'component-done', component: 'node' });
}
async function fetchNodeSha(urls, archiveName = NODE_ARCHIVE) {
    for (const url of urls) {
        try {
            const txt = await fetchText(url);
            const line = txt.split('\n').find(l => l.includes(archiveName));
            const sha = line?.trim().split(/\s+/)[0];
            if (sha && /^[0-9a-f]{64}$/i.test(sha))
                return sha;
        }
        catch {
            /* 试下一个 */
        }
    }
    return null;
}
async function provisionGit(runtimeDir, env, onProgress, signal, onLog, sevenZipPath) {
    onLog?.(`[git] 开始安装 PortableGit ${GIT_VERSION} → ${runtimeDir}`);
    if (!(0, runtimeExtraction_1.shouldUseSevenZip)(sevenZipPath)) {
        throw new Error('PortableGit 静默解压器 7za 缺失，请修复客户端运行时资源');
    }
    const cache = tmpDownloadDir(runtimeDir);
    const resource = await indexedResource('portable-git', resolveStableRuntimeTarget(env));
    const expected = resource?.sha256 ?? GIT_SHA256;
    const archive = resource
        ? await (0, runtimeResourceIndex_1.getRuntimeResourceClient)().download(resource, signal, (d, t) => onProgress?.({ phase: 'download', component: 'git', downloaded: d, total: t }))
        : path.join(cache, GIT_ARCHIVE);
    if (!resource)
        await downloadWithFallback(gitUrls(env), archive, {
            signal,
            onLog,
            onProgress: (d, t) => onProgress?.({ phase: 'download', component: 'git', downloaded: d, total: t }),
        });
    onProgress?.({ phase: 'verify', component: 'git' });
    const got = (await sha256File(archive)).toLowerCase();
    onLog?.(`[git] sha256 want=${expected} got=${got}`);
    if (got !== expected) {
        await (0, runtimeExtraction_1.cleanupTemp)(archive);
        throw new Error(`PortableGit sha256 不匹配：want ${expected}, got ${got}`);
    }
    onProgress?.({ phase: 'extract', component: 'git' });
    const target = path.join(runtimeDir, 'runtime', 'PortableGit');
    onLog?.(`[git] 解压 → ${target}（7za 静默）`);
    signal?.throwIfAborted();
    await (0, runtimeExtraction_1.removeWithRetry)(target);
    await (0, runtimeExtraction_1.extractGit)(archive, target, sevenZipPath, signal);
    if (!fs.existsSync(bashExe(runtimeDir)))
        throw new Error('PortableGit 解压后 bash.exe 缺失');
    if (!resource)
        await (0, runtimeExtraction_1.cleanupTemp)(archive);
    signal?.throwIfAborted();
    recordResource(runtimeDir, resource);
    onLog?.(`[git] 完成`);
    onProgress?.({ phase: 'component-done', component: 'git' });
}
async function provisionPython(runtimeDir, env, onProgress, signal, onLog, sevenZipPath) {
    const targetInfo = resolveStableRuntimeTarget(env);
    onLog?.(`[python] 开始安装 cpython ${PY_VERSION} (${targetInfo.platform}-${targetInfo.arch}) → ${runtimeDir}`);
    const cache = tmpDownloadDir(runtimeDir);
    const resource = await indexedResource('python', targetInfo);
    const archive = resource
        ? await (0, runtimeResourceIndex_1.getRuntimeResourceClient)().download(resource, signal, (d, t) => onProgress?.({ phase: 'download', component: 'python', downloaded: d, total: t }))
        : path.join(cache, targetInfo.pythonArchive);
    if (!resource)
        await downloadWithFallback(pythonUrls(env, targetInfo), archive, {
            signal,
            onLog,
            onProgress: (d, t) => onProgress?.({ phase: 'download', component: 'python', downloaded: d, total: t }),
        });
    onProgress?.({ phase: 'verify', component: 'python' });
    const got = (await sha256File(archive)).toLowerCase();
    onLog?.(`[python] sha256 want=${targetInfo.pythonSha256} got=${got}`);
    if (got !== targetInfo.pythonSha256) {
        await (0, runtimeExtraction_1.cleanupTemp)(archive);
        throw new Error(`python sha256 不匹配：want ${targetInfo.pythonSha256}, got ${got}`);
    }
    onProgress?.({ phase: 'extract', component: 'python' });
    onLog?.(`[python] 解压 install_only → runtime/python`);
    // install_only 布局：归档内顶层 python/。解到临时后把 python/ 挪到 runtime/python。
    const extractRoot = path.join(cache, '.python-extract');
    signal?.throwIfAborted();
    await (0, runtimeExtraction_1.removeWithRetry)(extractRoot);
    const target = path.join(runtimeDir, 'runtime', 'python');
    try {
        await (0, runtimeExtraction_1.extractArchive)(archive, extractRoot, sevenZipPath, signal);
        signal?.throwIfAborted();
        const inner = path.join(extractRoot, 'python');
        if (!fs.existsSync(inner))
            throw new Error("python 归档缺少 'python/' 顶层目录");
        await (0, runtimeExtraction_1.removeWithRetry)(target);
        signal?.throwIfAborted();
        await fsp.mkdir(path.dirname(target), { recursive: true });
        try {
            await fsp.rename(inner, target);
        }
        catch {
            signal?.throwIfAborted();
            await fsp.cp(inner, target, { recursive: true });
        }
        signal?.throwIfAborted();
    }
    finally {
        await (0, runtimeExtraction_1.cleanupTemp)(extractRoot);
    }
    if (!resource)
        await (0, runtimeExtraction_1.cleanupTemp)(archive);
    signal?.throwIfAborted();
    // python-build-standalone 一般不带 EXTERNALLY-MANAGED；若存在则删，避免 pip 拒装。
    const stdlibDirs = [
        path.join(target, 'Lib'),
        path.join(target, 'lib', `python${(resource?.version ?? PY_VERSION).split('.').slice(0, 2).join('.')}`),
    ];
    for (const stdlibDir of stdlibDirs) {
        for (const f of ['EXTERNALLY-MANAGED']) {
            const p = path.join(stdlibDir, f);
            await fsp.rm(p, { force: true });
        }
    }
    if (!fs.existsSync(pythonExe(runtimeDir, targetInfo)))
        throw new Error('python 解压后可执行文件缺失');
    signal?.throwIfAborted();
    recordResource(runtimeDir, resource);
    onLog?.(`[python] 完成`);
    onProgress?.({ phase: 'component-done', component: 'python' });
}
/** pip 安装缺失的包（清华源）。一条命令装全部缺失项；输出按行回传给进度 UI。 */
function runPythonProvisionCommand(py, args, label, onProgress, signal, onLog) {
    return new Promise((resolve, reject) => {
        onLog?.(`[${label}] ${py} ${args.join(' ')}`);
        if (signal?.aborted) {
            reject(new Error('aborted'));
            return;
        }
        const child = (0, windowsProcessJob_1.spawnAppProcess)(py, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        const onAbort = () => child.kill();
        signal?.addEventListener('abort', onAbort, { once: true });
        const emit = (buf) => {
            const line = buf.toString().trim();
            if (line) {
                onProgress?.({ phase: 'pip', line });
                onLog?.(`[${label}] ${line}`);
            }
        };
        child.stdout.on('data', emit);
        child.stderr.on('data', emit);
        child.on('error', reject);
        child.on('close', codeNum => {
            signal?.removeEventListener('abort', onAbort);
            if (signal?.aborted)
                return reject(new Error('aborted'));
            if (codeNum === 0) {
                resolve();
            }
            else {
                reject(new Error(`${label} 失败（exit ${codeNum}）`));
            }
        });
    });
}
async function provisionPythonPackages(runtimeDir, missing, env, onProgress, signal, onLog, target = resolveStableRuntimeTarget(env), forceInstall = false) {
    const py = pythonExe(runtimeDir, target);
    if (!fs.existsSync(py))
        throw new Error('python 未就绪，无法装包');
    if (missing.includes('pip')) {
        await runPythonProvisionCommand(py, ['-m', 'ensurepip', '--upgrade'], 'ensurepip', onProgress, signal, onLog);
    }
    const pkgs = missing.filter(p => p !== 'pip');
    if (pkgs.length === 0) {
        onProgress?.({ phase: 'component-done', component: 'python-packages' });
        return;
    }
    const resource = await indexedResource('python-offline-dependencies', target);
    if (resource) {
        fs.mkdirSync(tmpDownloadDir(runtimeDir), { recursive: true });
        const directory = fs.mkdtempSync(path.join(tmpDownloadDir(runtimeDir), 'wheelhouse-'));
        try {
            await (0, runtimeBundleInstaller_1.materializeRuntimeBundle)((0, runtimeResourceIndex_1.getRuntimeResourceClient)(), resource, directory, signal, (d, t) => onProgress?.({
                phase: 'download',
                component: 'python-packages',
                downloaded: d,
                total: t,
            }));
            signal?.throwIfAborted();
            await runPythonProvisionCommand(py, [
                '-m',
                'pip',
                'install',
                '--no-index',
                '--find-links',
                path.join(directory, 'wheels'),
                '--only-binary=:all:',
                '--disable-pip-version-check',
                // The downloaded wheelhouse is integrity-checked before use. Automatic
                // preparation installs only missing packages; explicit repair keeps the lock.
                ...(forceInstall
                    ? ['--require-hashes', '-r', path.join(directory, 'requirements.lock')]
                    : pkgs),
            ], 'pip install', onProgress, signal, onLog);
            recordResource(runtimeDir, resource);
            onProgress?.({ phase: 'component-done', component: 'python-packages' });
            return;
        }
        finally {
            await (0, runtimeExtraction_1.cleanupTemp)(directory);
        }
    }
    if (pkgs.length > 0) {
        // 镜像失败转移：主源(env/清华) → 阿里云 → 官方，逐个整条重试，任一成功即停。
        // 已装好的包在换源重试时是 "Requirement already satisfied" 秒过，重试幂等且廉价。
        const indexes = pipIndexCandidates(env);
        let lastErr;
        for (let i = 0; i < indexes.length; i++) {
            const index = indexes[i];
            try {
                await runPythonProvisionCommand(py, [
                    '-m',
                    'pip',
                    'install',
                    '--no-warn-script-location',
                    '--disable-pip-version-check',
                    ...pipIndexArgs(index),
                    ...(0, runtimePythonPackagePolicy_1.pythonPackageInstallPolicyArgs)(target),
                    ...pkgs,
                ], 'pip install', onProgress, signal, onLog);
                lastErr = undefined;
                break; // 装成功即停
            }
            catch (e) {
                if (signal?.aborted)
                    throw e; // 用户取消：不再换源重试
                lastErr = e;
                const next = indexes[i + 1];
                onLog?.(next
                    ? `[pip] 源 ${index} 失败（${e?.message ?? e}），切换镜像重试：${next}`
                    : `[pip] 源 ${index} 失败（${e?.message ?? e}），已无更多镜像可试`);
            }
        }
        if (lastErr)
            throw lastErr;
        onLog?.(`[pip] 完成（${pkgs.length} 个包）`);
    }
    onProgress?.({ phase: 'component-done', component: 'python-packages' });
}
function readPackageJson(packageJsonPath) {
    try {
        const parsed = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
        return isRecord(parsed) ? parsed : {};
    }
    catch {
        return {};
    }
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function ensureNodePackageJson(installRoot, missing) {
    fs.mkdirSync(installRoot, { recursive: true });
    const packageJsonPath = path.join(installRoot, 'package.json');
    const existing = readPackageJson(packageJsonPath);
    const dependencies = isRecord(existing.dependencies) ? { ...existing.dependencies } : {};
    delete dependencies.playwright;
    const next = {
        ...existing,
        private: true,
        name: typeof existing.name === 'string' ? existing.name : 'office-raccoon-managed-node-deps',
        dependencies: {
            ...dependencies,
            ...Object.fromEntries(Object.entries(nodePackagesForUserInstall()).filter(([name]) => missing.includes(name))),
        },
    };
    const nextText = `${JSON.stringify(next, null, 2)}\n`;
    if (fs.existsSync(packageJsonPath) && fs.readFileSync(packageJsonPath, 'utf8') === nextText) {
        return false;
    }
    fs.writeFileSync(packageJsonPath, nextText);
    return true;
}
function runNodeProvisionCommand(npmPath, installRoot, args, label, env, onProgress, signal, onLog) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new Error('aborted'));
            return;
        }
        // Windows: npm 是 .cmd shim，必须经 shell 才能 spawn；含空格路径要显式加引号。
        const useShell = process.platform === 'win32' || npmPath.toLowerCase().endsWith('.cmd');
        const command = useShell ? `"${npmPath}"` : npmPath;
        // npm 的可执行文件虽然来自 Officev3 托管的 Node runtime，但 npm 默认会
        // 把下载缓存写到用户的 ~/.npm / %LocalAppData%\\npm-cache。那里可能残留
        // 管理员/root 创建的文件，导致普通用户安装 playwright 等依赖时 EACCES。
        // 把缓存放在安装根目录，和 node_modules 一样由客户端自己管理，避免继承
        // 用户机器上的 npm cache 与 user .npmrc 状态。
        const npmCacheDir = path.join(installRoot, '.npm-cache');
        fs.mkdirSync(npmCacheDir, { recursive: true });
        const nextEnv = {
            ...process.env,
            ...env,
            PATH: [path.dirname(npmPath), env.PATH || process.env.PATH]
                .filter(Boolean)
                .join(path.delimiter),
            NPM_CONFIG_CACHE: npmCacheDir,
            npm_config_cache: npmCacheDir,
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
        };
        onLog?.(`[${label}] ${npmPath} ${args.join(' ')}`);
        const child = (0, windowsProcessJob_1.spawnAppProcess)(command, args, {
            cwd: installRoot,
            env: nextEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            shell: useShell,
        });
        const onAbort = () => child.kill();
        signal?.addEventListener('abort', onAbort, { once: true });
        const emit = (buf) => {
            const line = buf.toString().trim();
            if (line) {
                onProgress?.({ phase: 'npm', line });
                onLog?.(`[${label}] ${line}`);
            }
        };
        child.stdout.on('data', emit);
        child.stderr.on('data', emit);
        child.on('error', reject);
        child.on('close', codeNum => {
            signal?.removeEventListener('abort', onAbort);
            if (signal?.aborted)
                return reject(new Error('aborted'));
            if (codeNum === 0) {
                resolve();
            }
            else {
                reject(new Error(`${label} 失败（exit ${codeNum}）`));
            }
        });
    });
}
async function provisionManagedNodePackagesWithTools({ nodePath, npmPath, installRoot, env = process.env, onProgress, signal, onLog, forceInstall = false, }) {
    const status = await detectNodePackagesWithNode(nodePath, installRoot);
    onProgress?.({
        phase: 'detect',
        component: 'node-packages',
        ready: status.ready,
        missing: status.missing,
    });
    const missing = forceInstall ? managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES : (status.missing ?? []);
    onLog?.(`检测 Node 包：缺失 [${(status.missing ?? []).join(', ')}]，本次安装 [${missing.join(', ')}]`);
    if (status.ready && !forceInstall) {
        onProgress?.({ phase: 'component-done', component: 'node-packages' });
        return;
    }
    const client = (0, runtimeResourceIndex_1.getRuntimeResourceClient)();
    if (client) {
        const target = resolveStableRuntimeTarget(env);
        const resource = await client.resource('node-offline-dependencies', `${target.platform}-${target.arch}`);
        const directory = await (0, runtimeBundleInstaller_1.ensureRuntimeBundle)({
            client,
            resource,
            root: path.join(installRoot, 'node-packages'),
            signal,
            onProgress: (d, t) => onProgress?.({ phase: 'download', component: 'node-packages', downloaded: d, total: t }),
            healthCheck: directory => new Promise((resolve, reject) => {
                const code = `const fs=require('fs'),p=require('path');for(const [name,version] of Object.entries(${JSON.stringify(managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCIES)})){if(JSON.parse(fs.readFileSync(p.join(process.cwd(),'node_modules',name,'package.json'))).version!==version)throw Error('NODE_PACKAGE_VERSION_MISMATCH');}if(!require('@napi-rs/canvas').createCanvas(2,2).toBuffer('image/png').length)throw Error('NODE_CANVAS_UNAVAILABLE');import('pdfjs-dist/legacy/build/pdf.mjs').catch(e=>{console.error(e);process.exitCode=1});`;
                (0, windowsProcessJob_1.execAppFile)(nodePath, ['-e', code], {
                    cwd: directory,
                    timeout: 60000,
                    windowsHide: true,
                    signal,
                    env: { ...process.env, NODE_PATH: path.join(directory, 'node_modules') },
                }, error => (error ? reject(error) : resolve()));
            }),
        });
        if (forceInstall)
            (0, managedNodeDependencies_1.activateNodeBundle)(installRoot, directory);
        onProgress?.({ phase: 'component-done', component: 'node-packages' });
        return;
    }
    if (!fs.existsSync(npmPath))
        throw new Error('npm 未就绪，无法装 Node 依赖包');
    ensureNodePackageJson(installRoot, missing);
    const registries = npmRegistryCandidates(env);
    let lastErr;
    for (let i = 0; i < registries.length; i++) {
        const registry = registries[i];
        try {
            await runNodeProvisionCommand(npmPath, installRoot, ['install', '--omit=dev', '--no-audit', '--no-fund', '--registry', registry], 'npm install', env, onProgress, signal, onLog);
            lastErr = undefined;
            break;
        }
        catch (e) {
            if (signal?.aborted)
                throw e;
            lastErr = e;
            const next = registries[i + 1];
            onLog?.(next
                ? `[npm] 源 ${registry} 失败（${e?.message ?? e}），切换镜像重试：${next}`
                : `[npm] 源 ${registry} 失败（${e?.message ?? e}），已无更多镜像可试`);
        }
    }
    if (lastErr)
        throw lastErr;
    onLog?.(`[npm] 完成（${missing.length || managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES.length} 个包）`);
    onProgress?.({ phase: 'component-done', component: 'node-packages' });
}
function writeMarker(runtimeDir, target = resolveStableRuntimeTarget()) {
    const marker = {
        pythonVersion: cachedResource('python', target)?.version ?? PY_VERSION,
        nodeVersion: cachedResource('node', target)?.version ?? NODE_VERSION,
        gitVersion: cachedResource('portable-git', target)?.version ?? GIT_VERSION,
        packages: PYTHON_PACKAGES,
        nodePackages: managedNodeDependencyConfig_1.REQUIRED_NODE_DEPENDENCY_NAMES,
        completedAt: new Date().toISOString(),
    };
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.writeFileSync(path.join(runtimeDir, exports.PROVISION_MARKER), JSON.stringify(marker, null, 2) + '\n', 'utf8');
}
/**
 * 检测 → 缺啥装啥（python→node→git→python 包）→ 写标记。
 * 幂等：已就绪的组件跳过；python 包按缺失增量装。
 */
async function provisionAll(opts) {
    const { runtimeDir, nodePackageRoot, env = process.env, onProgress, signal, force, components, missingOnly, onLog, sevenZipPath, } = opts;
    fs.mkdirSync(runtimeDir, { recursive: true });
    // want：本次是否处理该组件（未指定 components = 全部）；
    // forced：是否强制重装（force 全部，或该组件被点名修复）。
    const want = (id) => !components || components.includes(id);
    const forced = (id) => !!force || (!missingOnly && (components?.includes(id) ?? false));
    try {
        signal?.throwIfAborted();
        await (0, runtimeResourceIndex_1.getRuntimeResourceClient)()?.load();
        signal?.throwIfAborted();
        const target = resolveStableRuntimeTarget(env);
        const requiredComponents = requiredBinaryComponents(target);
        const supports = (id) => id === 'python-packages' || id === 'node-packages' || requiredComponents.includes(id);
        onLog?.(`==== provision 开始 runtimeDir=${runtimeDir} force=${!!force} components=[${(components ?? ['全部']).join(', ')}] ====`);
        fs.writeFileSync(path.join(runtimeDir, exports.PROVISION_INCOMPLETE_MARKER), 'incomplete\n');
        fs.rmSync(path.join(runtimeDir, exports.PROVISION_MARKER), { force: true });
        if (signal?.aborted)
            throw new Error('aborted');
        const bins = detectBinaries(runtimeDir, target);
        const byId = (id) => bins.find(b => b.id === id)?.ready ?? false;
        for (const b of bins) {
            onProgress?.({ phase: 'detect', component: b.id, ready: b.ready });
            onLog?.(`检测 ${b.id}：${b.ready ? '已就绪' : '缺失'}`);
        }
        const tasks = [];
        const runPythonBranch = async () => {
            let pythonReinstalled = false;
            if (want('python') && (forced('python') || !byId('python'))) {
                await provisionPython(runtimeDir, env, onProgress, signal, onLog, sevenZipPath);
                pythonReinstalled = true;
            }
            // python 包：python 装好后再检测缺失项。点名修复包 → 装全 18；否则只补缺失。
            // ⚠️ 包装在 python 的 site-packages 里：刚（重）装过 python → 包全没了，
            //    必须级联补回（即使本次没点名 python-packages）。
            if (pythonReinstalled)
                onLog?.(`python 已重装 → 级联补装依赖包`);
            if (want('python-packages') || pythonReinstalled) {
                const pkgStatus = await detectPythonPackages(runtimeDir, target);
                onProgress?.({
                    phase: 'detect',
                    component: 'python-packages',
                    ready: pkgStatus.ready,
                    missing: pkgStatus.missing,
                });
                if (pkgStatus.detail) {
                    onLog?.(`python 包探测异常：${pkgStatus.detail}；按全量依赖修复`);
                }
                const toInstall = forced('python-packages') ? PYTHON_PACKAGES : (pkgStatus.missing ?? []);
                onLog?.(`检测 python 包：缺失 [${(pkgStatus.missing ?? []).join(', ')}]，本次安装 [${toInstall.join(', ')}]`);
                if (toInstall.length > 0) {
                    await provisionPythonPackages(runtimeDir, toInstall, env, onProgress, signal, onLog, target, forced('python-packages'));
                }
            }
        };
        const runNodeBranch = async () => {
            let nodeReinstalled = false;
            if (want('node') && (forced('node') || !byId('node'))) {
                await provisionNode(runtimeDir, env, onProgress, signal, onLog, sevenZipPath);
                nodeReinstalled = true;
            }
            // Node 包：node 装好后再检测。用户显式点名 / node 刚重装时，用 npm install 校验清单；
            // 平时只补缺失项。包落在 userData/node_modules，不进 box-agent runtime 目录。
            if (nodePackageRoot && (want('node-packages') || nodeReinstalled)) {
                // Node 包不位于 Node 二进制目录，重装解释器不应重复下载已满足的随包依赖。
                const forceNodePackages = forced('node-packages');
                const nodePackagesRequired = components?.includes('node-packages') ?? false;
                try {
                    await provisionManagedNodePackagesWithTools({
                        nodePath: nodeExe(runtimeDir, target),
                        npmPath: npmExe(runtimeDir, target),
                        installRoot: nodePackageRoot,
                        env,
                        onProgress,
                        signal,
                        onLog,
                        forceInstall: forceNodePackages,
                    });
                }
                catch (e) {
                    if (nodePackagesRequired)
                        throw e;
                    onLog?.(`[npm] Node 依赖包安装失败（软组件，不阻断本地 Agent 启动）：${e?.message ?? String(e)}`);
                }
            }
            else if (components?.includes('node-packages')) {
                throw new Error('Node 依赖包安装目录未配置');
            }
        };
        const runGitBranch = async () => {
            if (supports('git') && want('git') && (forced('git') || !byId('git'))) {
                await provisionGit(runtimeDir, env, onProgress, signal, onLog, sevenZipPath);
            }
        };
        if (want('python') || want('python-packages'))
            tasks.push(runPythonBranch());
        if (want('node') || want('node-packages'))
            tasks.push(runNodeBranch());
        if (supports('git') && want('git'))
            tasks.push(runGitBranch());
        const results = await Promise.allSettled(tasks);
        const rejected = results.find((result) => result.status === 'rejected');
        if (rejected) {
            throw rejected.reason;
        }
        // 仅当三件套 + 依赖包【全部】就绪才写 marker —— marker 是“此用户目录为完整运行时”的凭证，
        // getActiveStableRuntimeDir 据它优先用户目录。单组件修复（components=[node] 等）末尾 python/git
        // 可能还没齐，过早写会让 fat fallback 被提前绕开。
        // detectBinaries 已经实际执行 python/node/git；不要再调用 verifyBinariesFunctional
        // 重复启动同一批进程。受安全软件扫描影响的机器上，重复的短超时会把已完成安装的
        // Python 误判为损坏，并在下一次 provision 时触发整套重装。
        const finalBins = detectBinaries(runtimeDir, target);
        const finalPkgs = await detectPythonPackages(runtimeDir, target);
        const finalNodePkgs = nodePackageRoot
            ? await detectNodePackages(runtimeDir, nodePackageRoot, target)
            : { id: 'node-packages', ready: true, missing: [] };
        if (signal?.aborted)
            throw new Error('aborted');
        if (finalBins.every(b => b.ready) && finalPkgs.ready && finalNodePkgs.ready) {
            writeMarker(runtimeDir, target);
            fs.rmSync(path.join(runtimeDir, exports.PROVISION_INCOMPLETE_MARKER), { force: true });
        }
        else {
            onLog?.(`未写 .provision-complete：尚未全就绪（${finalBins
                .map(b => `${b.id}=${b.ready ? 'ok' : '缺'}`)
                .join(' ')} packages=${finalPkgs.ready ? 'ok' : `缺${finalPkgs.missing?.length ?? 0}`} nodePackages=${finalNodePkgs.ready ? 'ok' : `缺${finalNodePkgs.missing?.length ?? 0}`}）`);
            const finalStatuses = [...finalBins, finalPkgs, finalNodePkgs];
            const requestedReady = components?.every(id => finalStatuses.some(component => component.id === id && component.ready));
            if (!missingOnly || !components?.length || !requestedReady)
                throw new Error('运行环境校验未通过，请重试安装');
        }
        onLog?.(`==== provision 完成 ====`);
        onProgress?.({ phase: 'all-done' });
    }
    catch (e) {
        const message = e?.message ?? String(e);
        onLog?.(`!!!! provision 失败：${message}`);
        onProgress?.({ phase: 'error', message });
        throw e;
    }
}
//# sourceMappingURL=runtimeProvisioner.js.map