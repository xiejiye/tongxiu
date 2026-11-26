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
exports.startJupyter = startJupyter;
exports.stopJupyter = stopJupyter;
exports.forceStopJupyter = forceStopJupyter;
// jupyterManager.ts
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const llmSettings_1 = require("../agent/llmSettings");
const electron_updater_1 = require("electron-updater");
const utils_1 = require("./utils");
const store_1 = __importDefault(require("../../store"));
// 设置日志配置
electron_log_1.default.transports.file.fileName = 'raccoon.log';
// @ts-ignore
electron_log_1.default.transports.file.prefix = 'Raccoon: ';
// 设置自动更新日志
electron_updater_1.autoUpdater.logger = electron_log_1.default;
// @ts-ignore
electron_updater_1.autoUpdater.logger.transports.file.level = 'info';
let jupyterProcess = null;
let store;
let logStream = null;
function getLogStream() {
    if (!logStream || logStream.destroyed) {
        const userDataDir = electron_1.app.getPath('userData');
        electron_log_1.default.info(userDataDir, 'userdatadir');
        const logFilePath = path.join(userDataDir, 'jupyter_process.log');
        logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
    }
    return logStream;
}
function writeJupyterLog(message) {
    getLogStream().write(message);
}
function closeJupyterLogStream() {
    if (logStream && !logStream.destroyed) {
        logStream.end();
    }
    logStream = null;
}
// 初始化 store
(async () => {
    store = await (0, store_1.default)();
})();
/**
 * 启动 Jupyter Enterprise Gateway 进程
 */
async function startJupyter() {
    try {
        const { pythonExecutable, jupyterExecutable, venvPath, isWin, basePath } = await (0, utils_1.py)();
        console.log(pythonExecutable, jupyterExecutable, venvPath, isWin, basePath);
        // 设置 Jupyter 启动参数，根据平台调整
        // --ServerApp.disable_check_xsrf=True 禁用 XSRF 检查，避免 @jupyterlab/services POST 请求被 403 拒绝
        const jupyterArgs = ['-m', 'jupyter_server', '--ServerApp.disable_check_xsrf=True'];
        electron_log_1.default.info(jupyterArgs);
        // 打包的中文兜底字体目录（SourceHanSans），供 matplotlib 在系统缺少 CJK 字体时使用
        const fontsDir = path.join(basePath, 'electron', 'main', 'fonts');
        // 启动 Jupyter 进程，捕获 stdout 和 stderr
        jupyterProcess = (0, child_process_1.spawn)(pythonExecutable, jupyterArgs, {
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd: isWin ? path.join(venvPath, 'Lib', 'site-packages') : venvPath,
            env: {
                ...process.env,
                BUNDLED_FONTS_DIR: fontsDir,
            },
        });
        // 捕获 stdout，查看正常输出
        jupyterProcess.stdout.on('data', (data) => {
            const stdoutData = data.toString();
            electron_log_1.default.info(`stdout: ${stdoutData}`);
            writeJupyterLog(`stdout: ${stdoutData}`); // 写入日志文件
        });
        // 捕获 stderr，查看错误信息
        jupyterProcess.stderr.on('data', async (data) => {
            const stderrOutput = data.toString();
            electron_log_1.default.info(`stderr: ${stderrOutput}`); // 记录错误日志
            writeJupyterLog(`stderr: ${stderrOutput}`); // 写入日志文件
            // 匹配 Jupyter 启动时的 URL 信息
            const infoMatch = stderrOutput.match(/http:\/\/localhost:(\d+).*token=([a-f0-9]+)/);
            if (infoMatch) {
                const info = {
                    port: infoMatch[1],
                    token: infoMatch[2],
                };
                electron_log_1.default.info(`Jupyter Info: Port ${info.port}, Token ${info.token}`);
                try {
                    // 获取当前系统设置
                    const currentSettings = store.get('systemSetting') || {};
                    // 获取userData目录
                    const userDataDir = electron_1.app.getPath('userData');
                    // 更新系统设置，添加 Jupyter 信息
                    const updatedSettings = (0, llmSettings_1.stripLlmStorageFields)((0, llmSettings_1.normalizeStoredSystemSettings)({
                        ...(0, llmSettings_1.stripLlmStorageFields)(currentSettings),
                        jupyterPort: info.port,
                        jupyterToken: info.token,
                        userDataDir,
                        pythonPath: pythonExecutable,
                        basePath,
                        jupyterUrl: `http://localhost:${info.port}?token=${info.token}`,
                    }));
                    // 保存更新后的设置
                    await store.set('systemSetting', updatedSettings);
                    electron_log_1.default.info('Jupyter 信息已保存到系统设置');
                    // 通知所有窗口设置已更新
                    electron_1.BrowserWindow.getAllWindows().forEach(window => {
                        if (window && !window.isDestroyed()) {
                            window.webContents.send('settings-updated', updatedSettings);
                            electron_log_1.default.info('已通知窗口 Jupyter 设置更新');
                        }
                    });
                }
                catch (error) {
                    electron_log_1.default.error(`保存 Jupyter 信息到系统设置失败: ${error.message}`);
                }
            }
        });
        // 捕获 exit 事件，输出退出信号
        jupyterProcess.on('exit', (code, signal) => {
            electron_log_1.default.info(`Jupyter process exited with code ${code} and signal ${signal}`);
            writeJupyterLog(`Jupyter process exited with code ${code} and signal ${signal}\n`);
        });
        // 捕获错误事件，记录异常
        jupyterProcess.on('error', (err) => {
            electron_log_1.default.error(`Jupyter process error: ${err.message}`);
            writeJupyterLog(`Jupyter process error: ${err.message}\n`);
        });
        // 捕获进程关闭时的状态码，并输出详细日志
        jupyterProcess.on('close', (code) => {
            if (code === 0) {
                electron_log_1.default.info('Jupyter process exited successfully');
            }
            else {
                electron_log_1.default.info(`Jupyter process exited with code ${code}`);
                writeJupyterLog(`Jupyter process exited with code ${code}\n`);
            }
            closeJupyterLogStream(); // 关闭日志流
        });
    }
    catch (error) {
        console.error('Error starting Jupyter:', error.message);
        writeJupyterLog(`Error starting Jupyter: ${error.message}\n`);
        closeJupyterLogStream(); // 关闭日志流
    }
}
/**
 * 关闭 Jupyter Enterprise Gateway 进程
 * @returns Promise 表示进程终止的状态
 */
function stopJupyter() {
    return new Promise((resolve, reject) => {
        if (!jupyterProcess) {
            electron_log_1.default.info('Jupyter Enterprise Gateway is not running');
            return resolve();
        }
        electron_log_1.default.info('Stopping Jupyter Enterprise Gateway');
        // 设置超时，确保不会无限等待
        const timeout = setTimeout(() => {
            electron_log_1.default.warn('Jupyter shutdown timeout, forcing kill...');
            try {
                jupyterProcess.kill('SIGKILL');
                electron_log_1.default.info('Sent SIGKILL to Jupyter process');
            }
            catch (e) {
                electron_log_1.default.error('Failed to force kill Jupyter process:', e);
            }
            resolve(); // 即使强制终止失败，也继续执行
        }, 5000); // 5秒超时
        // 监听进程退出
        jupyterProcess.once('exit', () => {
            electron_log_1.default.info('Jupyter process successfully terminated');
            clearTimeout(timeout);
            resolve();
        });
        // 先尝试优雅地终止进程
        try {
            jupyterProcess.kill('SIGTERM');
            electron_log_1.default.info('Sent SIGTERM to Jupyter process');
        }
        catch (error) {
            electron_log_1.default.error('Error sending SIGTERM to Jupyter process:', error);
            clearTimeout(timeout);
            // 如果 SIGTERM 失败，立即尝试 SIGKILL
            try {
                jupyterProcess.kill('SIGKILL');
                electron_log_1.default.info('Sent SIGKILL to Jupyter process after SIGTERM failed');
            }
            catch (e) {
                electron_log_1.default.error('Failed to force kill Jupyter process:', e);
            }
            resolve(); // 继续执行
        }
    });
}
/**
 * 强制停止 Jupyter 进程，用于紧急情况
 */
function forceStopJupyter() {
    if (jupyterProcess) {
        try {
            jupyterProcess.kill('SIGKILL');
            electron_log_1.default.info('Force stopped Jupyter process with SIGKILL');
        }
        catch (error) {
            electron_log_1.default.error('Failed to force stop Jupyter process:', error);
        }
    }
}
//# sourceMappingURL=jupyterManager.js.map