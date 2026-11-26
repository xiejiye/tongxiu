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
exports.startChromaService = startChromaService;
exports.stopChromaService = stopChromaService;
exports.forceStopChromaService = forceStopChromaService;
// chromaManager.ts — ChromaDB 向量搜索服务进程管理
// 单进程模式：chroma-server 二进制（生产）或 python search_api.py（开发）
// 内嵌 ChromaDB PersistentClient，只需一个端口 (8000)
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const utils_1 = require("./utils");
const store_1 = __importDefault(require("../../store"));
const llmSettings_1 = require("../agent/llmSettings");
let chromaProcess = null;
let store;
let logStream = null;
function getChromaDataPath() {
    return path.join(electron_1.app.getPath('userData'), 'chroma_db');
}
function getLogStream() {
    if (!logStream || logStream.destroyed) {
        const logFilePath = path.join(electron_1.app.getPath('userData'), 'chroma_process.log');
        logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
    }
    return logStream;
}
function writeChromaLog(message) {
    getLogStream().write(message);
}
function closeChromaLogStream() {
    if (logStream && !logStream.destroyed) {
        logStream.end();
    }
    logStream = null;
}
// 只需要一个端口：FastAPI 搜索 API（内嵌 ChromaDB）
const CHROMA_API_PORT = 8000;
(async () => {
    store = await (0, store_1.default)();
})();
/**
 * 清理指定端口上的残留进程
 */
function cleanupPort(port) {
    try {
        if (utils_1.isWin) {
            (0, child_process_1.execSync)(`for /f "tokens=5" %a in ('netstat -aon ^| findstr :${port} ^| findstr LISTENING') do taskkill /PID %a /F`, { stdio: 'ignore' });
        }
        else {
            (0, child_process_1.execSync)(`lsof -ti :${port} | xargs kill -9`, { stdio: 'ignore' });
        }
        electron_log_1.default.info(`Cleaned up port ${port}`);
    }
    catch {
        // 没有进程占用端口，忽略
    }
}
/**
 * 解析 chroma-runtime 启动配置
 * 生产模式: 必须使用 PyInstaller 打包的 chroma-server 二进制（不依赖系统 Python）
 * 开发模式: chroma/.venv → 系统 python3
 */
function resolveChromaLaunch() {
    // 1. 查找打包的 chroma-runtime 二进制（开发态和生产态都优先使用）
    const runtimeDir = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'chroma-runtime')
        : path.join(electron_1.app.getAppPath(), 'build-resources', 'chroma-runtime');
    const manifestPath = path.join(runtimeDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            const entry = manifest.entry?.trim();
            if (entry) {
                const command = path.resolve(runtimeDir, entry);
                if (fs.existsSync(command)) {
                    electron_log_1.default.info(`Using bundled chroma-runtime: ${command}`);
                    return { command, args: [], cwd: runtimeDir };
                }
            }
        }
        catch (error) {
            electron_log_1.default.warn(`Failed to parse chroma-runtime manifest: ${error.message}`);
        }
    }
    // 生产模式下，必须有 chroma-runtime 二进制，没有就放弃启动
    if (electron_1.app.isPackaged) {
        electron_log_1.default.error('chroma-runtime binary not found in packaged app. Vector search will be unavailable.');
        return null;
    }
    // 以下仅限开发模式 ────────────────────────────────
    const basePath = electron_1.app.getAppPath();
    const chromaDir = path.join(basePath, 'chroma');
    // 2. 开发模式：使用 chroma/.venv 中的 Python
    const venvDir = path.join(chromaDir, '.venv');
    const venvPython = utils_1.isWin
        ? path.join(venvDir, 'Scripts', 'python.exe')
        : path.join(venvDir, 'bin', 'python');
    if (fs.existsSync(venvPython)) {
        electron_log_1.default.info(`[dev] Using chroma venv Python: ${venvPython}`);
        return {
            command: venvPython,
            args: [path.join(chromaDir, 'search_api.py')],
            cwd: chromaDir,
        };
    }
    // 3. 开发模式 fallback：系统 Python
    const systemPython = utils_1.isWin ? 'python' : 'python3';
    electron_log_1.default.warn(`[dev] Falling back to system Python: ${systemPython}`);
    return {
        command: systemPython,
        args: [path.join(chromaDir, 'search_api.py')],
        cwd: chromaDir,
    };
}
/**
 * 启动 ChromaDB 搜索服务（单进程）
 */
async function startChromaService() {
    try {
        // 启动前清理残留进程
        cleanupPort(CHROMA_API_PORT);
        // 确保数据目录存在
        const chromaDataPath = getChromaDataPath();
        if (!fs.existsSync(chromaDataPath)) {
            fs.mkdirSync(chromaDataPath, { recursive: true });
        }
        const launch = resolveChromaLaunch();
        if (!launch) {
            electron_log_1.default.warn('Chroma service not available — skipping startup');
            return;
        }
        electron_log_1.default.info(`Starting chroma service: ${launch.command} ${launch.args.join(' ')}`);
        // 清除可能存在的 Python 环境变量污染
        const cleanEnv = { ...process.env };
        delete cleanEnv.PYTHONHOME;
        delete cleanEnv.PYTHONPATH;
        delete cleanEnv.VIRTUAL_ENV;
        chromaProcess = (0, child_process_1.spawn)(launch.command, launch.args, {
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd: launch.cwd,
            env: {
                ...cleanEnv,
                CHROMA_DATA_PATH: chromaDataPath,
                CHROMA_API_PORT: String(CHROMA_API_PORT),
                ANONYMIZED_TELEMETRY: 'False',
                PYTHONUTF8: '1',
                PYTHONIOENCODING: 'utf-8',
            },
        });
        chromaProcess.stdout.on('data', (data) => {
            const output = data.toString();
            electron_log_1.default.info(`[Chroma] stdout: ${output}`);
            writeChromaLog(`[Chroma] stdout: ${output}`);
        });
        chromaProcess.stderr.on('data', async (data) => {
            const output = data.toString();
            electron_log_1.default.info(`[Chroma] stderr: ${output}`);
            writeChromaLog(`[Chroma] stderr: ${output}`);
            // 检测服务就绪
            if (output.includes('Uvicorn running') || output.includes('Application startup complete')) {
                electron_log_1.default.info(`Chroma service ready on port ${CHROMA_API_PORT}`);
                try {
                    const currentSettings = store.get('systemSetting') || {};
                    const updatedSettings = (0, llmSettings_1.stripLlmStorageFields)((0, llmSettings_1.normalizeStoredSystemSettings)({
                        ...(0, llmSettings_1.stripLlmStorageFields)(currentSettings),
                        chromaApiPort: CHROMA_API_PORT,
                    }));
                    await store.set('systemSetting', updatedSettings);
                    electron_1.BrowserWindow.getAllWindows().forEach(window => {
                        if (window && !window.isDestroyed()) {
                            window.webContents.send('settings-updated', updatedSettings);
                        }
                    });
                }
                catch (error) {
                    electron_log_1.default.error(`保存 ChromaDB 设置失败: ${error.message}`);
                }
            }
        });
        chromaProcess.on('exit', (code, signal) => {
            electron_log_1.default.info(`Chroma service exited with code ${code} and signal ${signal}`);
            writeChromaLog(`Chroma service exited with code ${code} and signal ${signal}\n`);
            closeChromaLogStream();
            chromaProcess = null;
        });
        chromaProcess.on('error', (err) => {
            electron_log_1.default.error(`Chroma service error: ${err.message}`);
            writeChromaLog(`Chroma service error: ${err.message}\n`);
        });
    }
    catch (error) {
        electron_log_1.default.error('Error starting chroma service:', error.message);
        writeChromaLog(`Error starting chroma service: ${error.message}\n`);
        closeChromaLogStream();
    }
}
/**
 * 优雅停止 ChromaDB 服务
 */
function stopChromaService() {
    return new Promise((resolve) => {
        if (!chromaProcess) {
            cleanupPort(CHROMA_API_PORT);
            resolve();
            return;
        }
        const proc = chromaProcess;
        const timeout = setTimeout(() => {
            try {
                proc.kill('SIGKILL');
            }
            catch { /* noop */ }
            cleanupPort(CHROMA_API_PORT);
            chromaProcess = null;
            resolve();
        }, 5000);
        proc.once('exit', () => {
            clearTimeout(timeout);
            cleanupPort(CHROMA_API_PORT);
            chromaProcess = null;
            resolve();
        });
        try {
            proc.kill('SIGTERM');
        }
        catch {
            clearTimeout(timeout);
            cleanupPort(CHROMA_API_PORT);
            chromaProcess = null;
            resolve();
        }
    });
}
/**
 * 强制停止 ChromaDB 服务
 */
function forceStopChromaService() {
    if (chromaProcess) {
        try {
            chromaProcess.kill('SIGKILL');
        }
        catch { /* noop */ }
        chromaProcess = null;
    }
    cleanupPort(CHROMA_API_PORT);
    electron_log_1.default.info('Force stopped chroma service');
}
//# sourceMappingURL=chromaManager.js.map