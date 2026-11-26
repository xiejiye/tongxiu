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
exports.startKernel = startKernel;
exports.executeCode = executeCode;
exports.run = run;
// kernelManager.ts
const services = __importStar(require("@jupyterlab/services"));
// import createStore, { CustomStore } from '../store';
// import log from 'electron-log';
// 设置日志配置
// log.transports.file.fileName = 'raccoon.log';
// @ts-ignore
// log.transports.file.prefix = 'Raccoon: ';
let log = console;
let serverSettings;
// let store: CustomStore;
/**
 * 获取 Jupyter 服务器设置
 * @param baseUrl Jupyter 服务器基础 URL
 * @param token Jupyter 服务器访问令牌
 * @returns Jupyter 服务器连接设置
 */
function getServerSettings(baseUrl, token) {
    if (!serverSettings) {
        serverSettings = services.ServerConnection.makeSettings({
            baseUrl: baseUrl,
            token: token,
        });
    }
    return serverSettings;
}
/**
 * 启动 Jupyter 内核
 * @param port Jupyter 服务器端口
 * @param token Jupyter 服务器访问令牌
 * @returns 内核管理器实例
 */
async function startKernel(port, token) {
    try {
        if (!port || !token) {
            log.error('无法获取 Jupyter 端口或令牌，请确保 Jupyter 服务器已启动');
            throw new Error('无法获取 Jupyter 端口或令牌');
        }
        log.info(`使用端口 ${port} 和令牌 ${token} 连接 Jupyter 服务器`);
        // 获取服务器设置
        serverSettings = getServerSettings(`http://localhost:${port}`, token);
        // 创建内核管理器
        return new services.KernelManager({ serverSettings });
    }
    catch (error) {
        log.error(`启动内核失败: ${error.message}`);
        throw error;
    }
}
/**
 * 执行代码
 * @param kernelManager 内核管理器实例
 * @param code 要执行的代码
 * @returns 执行结果的 Promise
 */
async function executeCode(kernelManager, code) {
    try {
        // 创建会话管理器
        const sessionManager = new services.SessionManager({
            serverSettings,
            kernelManager,
        });
        // 启动新内核
        const kernel = await kernelManager.startNew({ name: 'python3' });
        // 创建新会话
        const sessionOptions = {
            kernel,
            name: 'temp.ipynb',
            path: 'temp.ipynb',
            type: 'notebook',
        };
        const session = await sessionManager.startNew(sessionOptions);
        return new Promise((resolve, reject) => {
            // 添加中文字体支持和其他预处理
            // "plt.rcParams['font.sans-serif'] = ['SimHei']\n" +
            code =
                'import matplotlib.pyplot as plt\n' + "plt.rcParams['axes.unicode_minus'] = False\n" + code;
            // 创建将要执行的代码单元
            const content = {
                code: code,
                silent: false,
                store_history: true,
                user_expressions: {},
                allow_stdin: false,
                stop_on_error: true,
            };
            // 确保 session.kernel 不为 null
            if (!session.kernel) {
                reject(new Error('内核未初始化'));
                return;
            }
            // 执行代码并处理结果
            session.kernel.requestExecute(content).onIOPub = (msg) => {
                const msgType = msg.header.msg_type;
                if (msgType === 'execute_result' || msgType === 'display_data') {
                    const data = msg.content.data;
                    resolve(data);
                    session
                        .shutdown()
                        .then(() => {
                        log.info('会话已关闭');
                    })
                        .catch((err) => {
                        log.error(`关闭会话时出错: ${err}`);
                    });
                }
                else if (msgType === 'error') {
                    const content = msg.content;
                    const errorMsg = `${content.ename}: ${content.evalue}\n${content.traceback.join('\n')}`;
                    reject(new Error(errorMsg));
                    session.shutdown().catch((err) => {
                        log.error(`关闭会话时出错: ${err}`);
                    });
                }
            };
        });
    }
    catch (error) {
        log.error(`执行代码失败: ${error.message}`);
        throw error;
    }
}
/**
 * 执行 Python 代码并返回结果
 * @param port Jupyter 服务器端口
 * @param token Jupyter 服务器访问令牌
 * @param code 要执行的 Python 代码
 * @returns 执行结果
 */
async function run(port, token, code) {
    try {
        // 获取服务器设置
        serverSettings = getServerSettings(`http://localhost:${port}`, token);
        // 创建内核管理器
        const kernelManager = new services.KernelManager({ serverSettings });
        // 执行代码
        const result = await executeCode(kernelManager, code);
        // 处理结果
        const processedResults = [];
        // 处理不同类型的结果
        if (result) {
            // 处理文本结果
            if (result['text/plain']) {
                processedResults.push({
                    type: 'text',
                    data: result['text/plain'],
                });
            }
            // 处理 HTML 结果
            if (result['text/html']) {
                processedResults.push({
                    type: 'html',
                    data: result['text/html'],
                });
            }
            // 处理图像结果
            if (result['image/png']) {
                processedResults.push({
                    type: 'image',
                    data: result['image/png'],
                });
            }
        }
        log.info(`代码执行结果: ${JSON.stringify(processedResults.map(r => r.type))}`);
        return processedResults;
    }
    catch (error) {
        log.error(`执行代码失败: ${error.message}`);
        // 返回错误信息
        return [
            {
                type: 'text',
                data: `执行错误: ${error.message}`,
            },
        ];
    }
}
//# sourceMappingURL=kernelManager.js.map