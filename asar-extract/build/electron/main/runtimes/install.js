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
exports.installPythonDependencies = installPythonDependencies;
const utils_1 = require("./utils");
const path = __importStar(require("node:path"));
const electron_log_1 = __importDefault(require("electron-log"));
const fs = __importStar(require("fs"));
const utils_2 = require("./utils");
electron_log_1.default.transports.file.fileName = 'raccoon.log';
// @ts-ignore
electron_log_1.default.transports.file.prefix = 'Raccoon: ';
electron_log_1.default.info('install...');
async function installPythonDependencies() {
    try {
        // 获取应用的根目录
        const { basePath, pythonExecutable, venvPath } = await (0, utils_1.py)();
        // 检查 Python 虚拟环境是否存在
        if (!fs.existsSync(venvPath)) {
            electron_log_1.default.info(`Python 虚拟环境不存在，请先运行 npm run setup-python 创建环境`);
            throw new Error('Python 虚拟环境不存在');
        }
        electron_log_1.default.info(`Python 可执行文件: ${pythonExecutable}`);
        // 检查 Python 可执行文件是否存在
        if (!fs.existsSync(pythonExecutable)) {
            throw new Error(`Python 可执行文件不存在: ${pythonExecutable}`);
        }
        // 检查 Jupyter 是否已安装
        const jupyterExecutable = utils_2.isWin
            ? path.join(venvPath, 'Scripts', 'jupyter.exe')
            : path.join(venvPath, 'bin', 'jupyter');
        if (!fs.existsSync(jupyterExecutable)) {
            electron_log_1.default.info(`Jupyter 未安装，请先运行 npm run setup-embedded-python 安装依赖`);
            throw new Error('Jupyter 未安装');
        }
        electron_log_1.default.info('Python 环境检查完成，所有依赖已安装');
        return;
    }
    catch (error) {
        electron_log_1.default.error(`检查 Python 环境时出错: ${error.message}`);
        throw error;
    }
}
//# sourceMappingURL=install.js.map