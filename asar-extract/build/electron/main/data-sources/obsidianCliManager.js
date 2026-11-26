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
exports.findObsidianCliExecutable = findObsidianCliExecutable;
exports.installObsidianCli = installObsidianCli;
exports.checkObsidianCliStatus = checkObsidianCliStatus;
exports.writeObsidianCliNote = writeObsidianCliNote;
const electron_1 = require("electron");
const fs = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_child_process_1 = require("node:child_process");
function getManagedCliPath() {
    const baseDir = process.env.OBSIDIAN_CLI_INSTALL_DIR || path.join(electron_1.app.getPath('userData'), 'bin');
    return path.join(baseDir, process.platform === 'win32' ? 'obsidian.cmd' : 'obsidian');
}
function isManagedCliPath(executablePath) {
    return Boolean(executablePath && path.resolve(executablePath) === path.resolve(getManagedCliPath()));
}
function compactCommandError(error) {
    const cliOutput = [error?.stderr, error?.stdout]
        .filter(Boolean)
        .map(value => String(value).replace(/\s+/g, ' ').trim())
        .filter(Boolean);
    if (cliOutput.length > 0) {
        const message = cliOutput[0];
        return message.length > 600 ? `${message.slice(0, 600)}...` : message;
    }
    const rawMessage = String(error?.message || '')
        .replace(/\s+/g, ' ')
        .trim();
    const commandFailed = /^Command failed:/i.test(rawMessage);
    const message = commandFailed
        ? `Obsidian CLI 执行失败${error?.code ? `（退出码 ${error.code}）` : ''}。请确认 Obsidian 已启动并且 CLI 已启用。`
        : rawMessage || 'Obsidian CLI 执行失败。';
    return message.length > 240 ? `${message.slice(0, 240)}...` : message;
}
function execFileAsync(file, args, options = {}) {
    return new Promise((resolve, reject) => {
        (0, node_child_process_1.execFile)(file, args, {
            cwd: options.cwd,
            timeout: options.timeout ?? 30000,
            maxBuffer: 4 * 1024 * 1024,
        }, (error, stdout, stderr) => {
            if (error) {
                reject(Object.assign(error, { stdout, stderr }));
                return;
            }
            resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
        });
    });
}
async function pathExists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
async function findInPath(command) {
    const locator = process.platform === 'win32' ? 'where' : 'which';
    try {
        const result = await execFileAsync(locator, [command], { timeout: 3000 });
        const first = result.stdout
            .split(/\r?\n/)
            .map(line => line.trim())
            .find(Boolean);
        return first || null;
    }
    catch {
        return null;
    }
}
async function findObsidianCliExecutable() {
    const envPath = String(process.env.OBSIDIAN_CLI_PATH || '').trim();
    if (envPath && (await pathExists(envPath)))
        return envPath;
    const managedPath = getManagedCliPath();
    if (await pathExists(managedPath))
        return managedPath;
    const pathHit = await findInPath('obsidian');
    if (pathHit)
        return pathHit;
    if (process.platform === 'win32') {
        const windowsHit = await findInPath('Obsidian.com');
        if (windowsHit)
            return windowsHit;
    }
    if (process.env.OBSIDIAN_CLI_SKIP_SYSTEM_CANDIDATES === '1') {
        return null;
    }
    const candidates = process.platform === 'darwin'
        ? [
            '/usr/local/bin/obsidian',
            '/opt/homebrew/bin/obsidian',
            '/Applications/Obsidian.app/Contents/MacOS/obsidian-cli',
        ]
        : process.platform === 'win32'
            ? []
            : [
                path.join(os.homedir(), '.local/bin/obsidian'),
                '/usr/local/bin/obsidian',
                '/usr/bin/obsidian',
            ];
    for (const candidate of candidates) {
        if (await pathExists(candidate))
            return candidate;
    }
    return null;
}
async function findObsidianAppExecutable() {
    const envPath = String(process.env.OBSIDIAN_APP_CLI_PATH || '').trim();
    if (envPath && (await pathExists(envPath)))
        return envPath;
    const candidates = process.platform === 'darwin'
        ? [
            '/Applications/Obsidian.app/Contents/MacOS/obsidian-cli',
            '/Applications/Obsidian.app/Contents/MacOS/obsidian',
            '/Applications/Obsidian.app/Contents/MacOS/Obsidian',
        ]
        : process.platform === 'win32'
            ? [
                path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Obsidian', 'Obsidian.exe'),
                path.join(process.env.ProgramFiles || '', 'Obsidian', 'Obsidian.exe'),
                path.join(process.env['ProgramFiles(x86)'] || '', 'Obsidian', 'Obsidian.exe'),
            ]
            : [
                '/usr/bin/obsidian',
                '/usr/local/bin/obsidian',
                '/snap/bin/obsidian',
                '/var/lib/flatpak/exports/bin/md.obsidian.Obsidian',
                path.join(os.homedir(), '.local/bin/obsidian'),
            ];
    for (const candidate of candidates.filter(Boolean)) {
        if (await pathExists(candidate))
            return candidate;
    }
    return null;
}
async function findObsidianAppLaunchTarget() {
    const envPath = String(process.env.OBSIDIAN_APP_PATH || '').trim();
    if (envPath && (await pathExists(envPath)))
        return envPath;
    if (process.platform === 'darwin') {
        const candidates = [
            '/Applications/Obsidian.app',
            path.join(os.homedir(), 'Applications', 'Obsidian.app'),
        ];
        for (const candidate of candidates) {
            if (await pathExists(candidate))
                return candidate;
        }
    }
    return findObsidianAppExecutable();
}
async function installObsidianCli() {
    const existing = await findObsidianCliExecutable();
    const appRunning = await isObsidianAppRunning();
    if (existing) {
        return {
            available: true,
            executablePath: existing,
            appRunning,
            managed: isManagedCliPath(existing),
            message: 'Obsidian CLI 已安装。',
        };
    }
    const appExecutable = await findObsidianAppExecutable();
    if (!appExecutable) {
        return {
            available: false,
            appRunning,
            message: '未找到 Obsidian 应用，无法自动安装 CLI。请安装 Obsidian 1.12.7+ 后重试。',
        };
    }
    const managedPath = getManagedCliPath();
    await fs.mkdir(path.dirname(managedPath), { recursive: true });
    if (process.platform === 'win32') {
        await fs.writeFile(managedPath, `@"${appExecutable}" %*\r\n`, 'utf8');
    }
    else {
        await fs.writeFile(managedPath, `#!/bin/sh\nexec "${appExecutable}" "$@"\n`, 'utf8');
        await fs.chmod(managedPath, 0o755);
    }
    return {
        available: true,
        executablePath: managedPath,
        appRunning,
        managed: true,
        message: '已安装 Obsidian CLI。',
    };
}
async function isObsidianAppRunning() {
    try {
        if (process.platform === 'darwin') {
            const result = await execFileAsync('pgrep', ['-x', 'Obsidian'], { timeout: 3000 });
            return Boolean(result.stdout.trim());
        }
        if (process.platform === 'win32') {
            const result = await execFileAsync('tasklist', ['/FI', 'IMAGENAME eq Obsidian.exe'], {
                timeout: 5000,
            });
            return /Obsidian\.exe/i.test(result.stdout);
        }
        const result = await execFileAsync('pgrep', ['-x', 'obsidian'], { timeout: 3000 });
        return Boolean(result.stdout.trim());
    }
    catch {
        return false;
    }
}
async function waitForObsidianCliReady(executablePath, cwd, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
        try {
            await execFileAsync(executablePath, ['version'], {
                cwd,
                timeout: 5000,
            });
            return true;
        }
        catch (error) {
            lastError = error;
            await delay(1000);
        }
    }
    if (lastError) {
        throw lastError;
    }
    return false;
}
async function launchObsidianApp() {
    const launchTarget = await findObsidianAppLaunchTarget();
    if (launchTarget) {
        const openError = await electron_1.shell.openPath(launchTarget);
        if (!openError)
            return;
        if (process.platform !== 'darwin') {
            throw new Error(`无法启动 Obsidian：${openError}`);
        }
    }
    if (process.platform === 'darwin') {
        await execFileAsync('open', ['-a', 'Obsidian'], { timeout: 10000 });
        return;
    }
    throw new Error('未找到 Obsidian 应用，无法自动启动。请先手动打开 Obsidian 后再导出。');
}
async function triggerObsidianLaunch() {
    await launchObsidianApp();
    await delay(1500);
}
function normalizeVaultNotePath(value) {
    const raw = String(value || '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
        .trim();
    if (!raw) {
        throw new Error('缺少 Obsidian 笔记路径。');
    }
    const normalized = path.posix.normalize(raw);
    if (normalized === '.' || normalized.startsWith('../') || normalized.includes('/../')) {
        throw new Error('Obsidian 笔记路径不合法。');
    }
    if (!normalized.toLowerCase().endsWith('.md')) {
        throw new Error('Obsidian 导出目标必须是 .md 笔记。');
    }
    return normalized;
}
function encodeCliTextParam(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
}
function buildObsidianCliWriteArgs(notePath, markdown, mode) {
    const contentArg = `content=${encodeCliTextParam(markdown)}`;
    if (mode === 'append') {
        return ['append', `path=${notePath}`, contentArg];
    }
    const args = ['create', `path=${notePath}`, contentArg];
    if (mode === 'overwrite') {
        args.push('overwrite');
    }
    return args;
}
async function assertVaultRoot(rootPath) {
    const resolved = path.resolve(String(rootPath || ''));
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
        throw new Error('Obsidian Vault 路径不是目录。');
    }
    const obsidianDir = path.join(resolved, '.obsidian');
    const obsidianStat = await fs.stat(obsidianDir);
    if (!obsidianStat.isDirectory()) {
        throw new Error('请选择 Obsidian Vault 根目录（需包含 .obsidian 文件夹）。');
    }
    return resolved;
}
async function checkObsidianCliStatus() {
    const executablePath = await findObsidianCliExecutable();
    const appRunning = await isObsidianAppRunning();
    if (!executablePath) {
        return {
            available: false,
            appRunning,
            message: '未检测到 Obsidian CLI。请在 Obsidian 设置 → 通用中启用 Command line interface。',
        };
    }
    let version;
    if (appRunning) {
        try {
            const result = await execFileAsync(executablePath, ['version'], { timeout: 8000 });
            version = result.stdout.trim() || undefined;
        }
        catch {
            // version 失败不影响基础可用性，写入时会返回更具体的 CLI 错误。
        }
    }
    return {
        available: true,
        executablePath,
        appRunning,
        version,
        managed: isManagedCliPath(executablePath),
    };
}
async function writeObsidianCliNote(params) {
    try {
        const notePath = normalizeVaultNotePath(params.relativePath);
        const markdown = String(params.markdown || '');
        if (!markdown.trim()) {
            throw new Error('没有可导出的内容。');
        }
        const vaultRootPath = await assertVaultRoot(params.vaultRootPath);
        const executablePath = await findObsidianCliExecutable();
        if (!executablePath) {
            return {
                ok: false,
                needsSetup: true,
                message: '未检测到 Obsidian CLI。请在 Obsidian 设置 → 通用中启用 Command line interface。',
            };
        }
        const appRunning = await isObsidianAppRunning();
        if (appRunning === false && params.allowLaunch !== true) {
            return {
                ok: false,
                needsLaunchPermission: true,
                message: '导出 Obsidian 需要启动 Obsidian 应用。是否允许现在打开并继续导出？',
            };
        }
        if (appRunning === false && params.allowLaunch === true) {
            await triggerObsidianLaunch();
            await waitForObsidianCliReady(executablePath, vaultRootPath);
        }
        await execFileAsync(executablePath, buildObsidianCliWriteArgs(notePath, markdown, params.mode), {
            cwd: vaultRootPath,
            timeout: 60000,
        });
        if (params.openAfter !== true) {
            return { ok: true, relativePath: notePath, openOk: true };
        }
        try {
            await execFileAsync(executablePath, ['open', `path=${notePath}`], {
                cwd: vaultRootPath,
                timeout: 30000,
            });
            return { ok: true, relativePath: notePath, openOk: true };
        }
        catch (error) {
            return {
                ok: true,
                relativePath: notePath,
                openOk: false,
                openError: compactCommandError(error),
            };
        }
    }
    catch (error) {
        return {
            ok: false,
            message: compactCommandError(error),
        };
    }
}
//# sourceMappingURL=obsidianCliManager.js.map