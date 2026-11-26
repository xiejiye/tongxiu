"use strict";
/**
 * Llama 启动器
 * 负责在 Electron 主进程中按用户配置启动和管理 llama-server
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isLlamaServerRunning = isLlamaServerRunning;
exports.startLlama = startLlama;
exports.stopLlama = stopLlama;
exports.forceStopLlama = forceStopLlama;
exports.getLlamaStatus = getLlamaStatus;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const http = __importStar(require("http"));
const electron_log_1 = __importDefault(require("electron-log"));
let llamaProcess = null;
let isLlamaRunning = false;
let currentConfig = null;
function fileExistsMaybe(commandOrPath) {
    if (!commandOrPath.includes('/') && !commandOrPath.includes('\\')) {
        return true;
    }
    return fs.existsSync(commandOrPath);
}
function getLlamaBaseUrl(port) {
    return `http://127.0.0.1:${port}/v1`;
}
async function isServerRunning(port) {
    return new Promise(resolve => {
        const request = http.get(`http://127.0.0.1:${port}/health`, response => {
            resolve(response.statusCode === 200);
        });
        request.on('error', () => {
            resolve(false);
        });
    });
}
function buildLlamaArgs(config) {
    const args = [
        '-m',
        config.modelPath,
        '--port',
        String(config.port),
        '--ctx-size',
        '32768',
        '--n-gpu-layers',
        '999',
        '--threads',
        '-1',
        '--parallel',
        '1',
        '--temp',
        '0.6',
        '--top-k',
        '20',
        '--top-p',
        '0.95',
        '--min-p',
        '0',
        '--presence-penalty',
        '1.5',
    ];
    if (config.templateFile) {
        args.push('--jinja', '--chat-template-file', config.templateFile);
    }
    else {
        args.push('--jinja');
    }
    if (config.extraArgs?.length) {
        args.push(...config.extraArgs);
    }
    return args;
}
async function waitForLlamaServer(port, timeout) {
    const startTime = Date.now();
    return new Promise((resolve, reject) => {
        const checkServer = async () => {
            try {
                const isRunning = await isServerRunning(port);
                if (isRunning) {
                    resolve();
                    return;
                }
                if (Date.now() - startTime > timeout) {
                    reject(new Error('Llama-server 启动超时'));
                    return;
                }
                setTimeout(checkServer, 500);
            }
            catch (error) {
                reject(error);
            }
        };
        checkServer();
    });
}
async function isLlamaServerRunning(port) {
    const targetPort = port || currentConfig?.port || 11435;
    return isServerRunning(targetPort);
}
async function startLlama(config) {
    currentConfig = config;
    if (!fileExistsMaybe(config.serverPath)) {
        throw new Error(`llama-server 启动程序不存在: ${config.serverPath}`);
    }
    if (!fs.existsSync(config.modelPath)) {
        throw new Error(`Llama 模型文件不存在: ${config.modelPath}`);
    }
    if (config.templateFile && !fs.existsSync(config.templateFile)) {
        throw new Error(`Chat template 文件不存在: ${config.templateFile}`);
    }
    const alreadyRunning = await isServerRunning(config.port);
    if (alreadyRunning) {
        electron_log_1.default.info('检测到外部 llama-server 已在运行，跳过启动', {
            port: config.port,
            baseUrl: getLlamaBaseUrl(config.port),
        });
        isLlamaRunning = true;
        return;
    }
    if (llamaProcess) {
        await stopLlama();
    }
    const args = buildLlamaArgs(config);
    electron_log_1.default.info('启动 llama-server', {
        command: config.serverPath,
        args,
        port: config.port,
        modelPath: config.modelPath,
    });
    llamaProcess = (0, child_process_1.spawn)(config.serverPath, args, {
        stdio: 'pipe',
    });
    llamaProcess.stdout?.on('data', (data) => {
        electron_log_1.default.info(`[llama-server stdout]: ${data}`);
    });
    llamaProcess.stderr?.on('data', (data) => {
        electron_log_1.default.warn(`[llama-server stderr]: ${data}`);
    });
    llamaProcess.on('error', (err) => {
        electron_log_1.default.error('Llama-server 进程启动失败:', err);
        isLlamaRunning = false;
    });
    llamaProcess.on('exit', (code) => {
        electron_log_1.default.info(`Llama-server 进程退出，退出码: ${code}`);
        isLlamaRunning = false;
        llamaProcess = null;
    });
    await waitForLlamaServer(config.port, 30000);
    isLlamaRunning = true;
    electron_log_1.default.info('Llama-server 启动成功', {
        baseUrl: getLlamaBaseUrl(config.port),
        modelId: config.modelId,
    });
}
async function stopLlama() {
    return new Promise(resolve => {
        if (!llamaProcess) {
            isLlamaRunning = false;
            resolve();
            return;
        }
        electron_log_1.default.info('停止 Llama-server...');
        const timeout = setTimeout(() => {
            electron_log_1.default.warn('Llama-server 停止超时，强制终止');
            if (llamaProcess) {
                llamaProcess.kill('SIGKILL');
            }
            isLlamaRunning = false;
            resolve();
        }, 5000);
        llamaProcess.once('exit', () => {
            clearTimeout(timeout);
            isLlamaRunning = false;
            resolve();
        });
        llamaProcess.kill('SIGTERM');
    });
}
function forceStopLlama() {
    if (llamaProcess) {
        electron_log_1.default.info('强制停止 Llama-server');
        llamaProcess.kill('SIGKILL');
        llamaProcess = null;
    }
    isLlamaRunning = false;
}
function getLlamaStatus() {
    const port = currentConfig?.port || 11435;
    return {
        running: isLlamaRunning,
        port,
        url: getLlamaBaseUrl(port),
        managed: !!llamaProcess,
        modelId: currentConfig?.modelId || '',
        modelPath: currentConfig?.modelPath || '',
        serverPath: currentConfig?.serverPath || '',
    };
}
//# sourceMappingURL=llamaManager.js.map