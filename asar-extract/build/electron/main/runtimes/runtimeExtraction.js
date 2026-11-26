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
exports.removeWithRetry = removeWithRetry;
exports.cleanupTemp = cleanupTemp;
exports.runExtractionProcess = runExtractionProcess;
exports.shouldUseSevenZip = shouldUseSevenZip;
exports.extractArchive = extractArchive;
exports.extractGit = extractGit;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const fs = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const windowsProcessJob_1 = require("../platform/windowsProcessJob");
const RM_RETRY = { force: true, recursive: true, maxRetries: 5, retryDelay: 300 };
const OUTPUT_LIMIT = 64 * 1024;
const TERMINATION_GRACE_MS = 5_000;
/** Windows 杀软/退出中的解压器可能占用文件；异步退避不能阻塞其他组件下载。 */
async function removeWithRetry(target) {
    await fs.rm(target, RM_RETRY);
}
async function cleanupTemp(target) {
    try {
        await removeWithRetry(target);
    }
    catch {
        // 临时件清理失败不能覆盖原始错误或让已完成的安装变成失败。
    }
}
/** 解压已经是外部程序，异步等待即可让下载数据和空闲计时器继续运行。 */
function runExtractionProcess(executable, args, label, signal) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
        const child = (0, windowsProcessJob_1.spawnAppProcess)(executable, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            detached: process.platform !== 'win32',
        });
        let stderr = Buffer.alloc(0);
        let failure;
        let settled = false;
        let cancelled = false;
        let escalation;
        const cleanup = () => {
            clearTimeout(escalation);
            signal?.removeEventListener('abort', onAbort);
        };
        const kill = (force) => {
            if (settled || !child.pid)
                return;
            if (process.platform === 'win32') {
                const killer = (0, node_child_process_1.spawn)(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
                const fallback = () => {
                    if (!settled)
                        child.kill('SIGKILL');
                };
                killer.once('error', fallback);
                killer.once('close', code => {
                    if (code !== 0)
                        fallback();
                });
            }
            else {
                try {
                    process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM');
                }
                catch {
                    child.kill(force ? 'SIGKILL' : 'SIGTERM');
                }
            }
        };
        const onAbort = () => {
            if (settled || cancelled)
                return;
            cancelled = true;
            kill(false);
            escalation = setTimeout(() => kill(true), TERMINATION_GRACE_MS);
            escalation.unref?.();
            // 必须等待 close 释放文件句柄，再允许调用方清理；不能仅收到 abort 就返回。
        };
        child.stdout?.resume();
        child.stderr?.on('data', (chunk) => {
            stderr = Buffer.concat([stderr, chunk]).subarray(-OUTPUT_LIMIT);
        });
        child.once('error', error => {
            failure = error;
            if (!child.pid) {
                settled = true;
                cleanup();
                reject(cancelled ? signal?.reason : error);
            }
        });
        child.once('close', (code, exitSignal) => {
            if (settled)
                return;
            settled = true;
            cleanup();
            if (cancelled)
                reject(signal?.reason);
            else if (failure)
                reject(failure);
            else if (code === 0)
                resolve();
            else
                reject(new Error(`${label}失败（exit ${code ?? exitSignal}）：${stderr.toString()}`));
        });
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted)
            onAbort();
    });
}
/** 7za 仅随 Windows 提供；Mac/Linux 保留系统 tar 处理软链接的行为。 */
function shouldUseSevenZip(sevenZipPath, platform = process.platform) {
    return platform === 'win32' && !!sevenZipPath && (0, node_fs_1.existsSync)(sevenZipPath);
}
async function extractArchive(archive, destDir, sevenZipPath, signal) {
    signal?.throwIfAborted();
    await fs.mkdir(destDir, { recursive: true });
    if (shouldUseSevenZip(sevenZipPath)) {
        if (/\.(tar\.gz|tgz)$/i.test(archive)) {
            const gzOutDir = path.join(destDir, '.7za-gz');
            await fs.mkdir(gzOutDir, { recursive: true });
            try {
                await runExtractionProcess(sevenZipPath, ['x', archive, `-o${gzOutDir}`, '-y', '-bso0', '-bse0'], '7za 解 gz ', signal);
                signal?.throwIfAborted();
                const tarName = (await fs.readdir(gzOutDir)).find(name => name.toLowerCase().endsWith('.tar'));
                if (!tarName)
                    throw new Error(`7za 解 gz 后未找到 .tar：${archive}`);
                await runExtractionProcess(sevenZipPath, ['x', path.join(gzOutDir, tarName), `-o${destDir}`, '-y', '-bso0', '-bse0'], '7za 解 tar ', signal);
            }
            finally {
                await cleanupTemp(gzOutDir);
            }
        }
        else {
            await runExtractionProcess(sevenZipPath, ['x', archive, `-o${destDir}`, '-y', '-bso0', '-bse0'], '7za 解压', signal);
        }
        return;
    }
    const candidates = [
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'),
        'tar',
    ];
    for (const tarBin of candidates) {
        try {
            await runExtractionProcess(tarBin, ['-xf', archive, '-C', destDir], 'tar 解压', signal);
            return;
        }
        catch (error) {
            signal?.throwIfAborted();
            if (error.code !== 'ENOENT')
                throw error;
        }
    }
    throw new Error('未找到可用解压器（无随包 7za、System32\\tar.exe 缺失、PATH 无 tar）');
}
async function extractGit(archive, target, sevenZipPath, signal) {
    signal?.throwIfAborted();
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (!shouldUseSevenZip(sevenZipPath))
        throw new Error('PortableGit 静默解压器 7za 缺失，请修复客户端运行时资源');
    await runExtractionProcess(sevenZipPath, ['x', archive, `-o${target}`, '-y'], 'PortableGit 静默解压', signal);
}
//# sourceMappingURL=runtimeExtraction.js.map