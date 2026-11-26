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
exports.isMac = exports.isDev = exports.isWin = void 0;
exports.saveFile = saveFile;
exports.py = py;
exports.replaceDir = replaceDir;
const fs = __importStar(require("fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const path_1 = require("path");
const node_fs_1 = require("node:fs");
const electron_log_1 = __importDefault(require("electron-log"));
// 检查是否是 Windows 系统
const isWin = process.platform === 'win32';
exports.isWin = isWin;
const isMac = process.platform === 'darwin';
exports.isMac = isMac;
// 检查是否是开发环境
const isDev = process.env.NODE_ENV !== 'production';
exports.isDev = isDev;
// 通过流式写入文件，避免占用大量内存
function saveFile(localPath, fileData) {
    return new Promise((resolve, reject) => {
        const fileStream = fs.createWriteStream(localPath);
        fileStream.write(Buffer.from(new Uint8Array(fileData)));
        fileStream.on('finish', resolve);
        fileStream.on('error', reject);
        fileStream.end();
    });
}
function replaceDir(dir, text, session) {
    const userDataDir = electron_1.app.getPath('userData');
    const uniqueDir = (0, path_1.join)(userDataDir, 'mnt', session);
    let replacedText = text;
    const uniqueDirWithSlash = uniqueDir.replace(/\\/g, '/'); // 确保路径统一使用正斜杠
    if (replacedText.includes(dir)) {
        if (!(0, node_fs_1.existsSync)(uniqueDir)) {
            (0, node_fs_1.mkdirSync)(uniqueDir, { recursive: true });
        }
        // 处理跨平台路径替换
        const escapedDir = dir.replace(/\\/g, '/'); // 替换为正斜杠，适用于 Windows
        // 进行路径替换
        replacedText = replacedText.split(escapedDir).join(uniqueDirWithSlash + '/');
        // replacedText = replacedText.replaceAll(dir, uniqueDir + path.sep);
    }
    else {
        replacedText = path.join(uniqueDirWithSlash, replacedText);
    }
    return { replacedText, uniqueDir };
}
// 通过流式写入文件，避免占用大量内存
function py() {
    return new Promise((resolve, reject) => {
        // 获取项目根目录
        const basePath = isDev ? electron_1.app.getAppPath() : path.join(process.resourcesPath, 'app.asar.unpacked');
        const venvPath = path.join(basePath, 'electron', 'main', 'python-venv');
        console.log('Python 虚拟环境路径:', venvPath);
        // 针对 Miniconda 环境的路径调整
        const pythonExecutable = isWin
            ? path.join(venvPath, 'python.exe')
            : isMac
                ? path.join(venvPath, 'bin', 'python')
                : path.join(venvPath, 'bin', 'python3');
        const jupyterExecutable = isWin
            ? path.join(venvPath, 'Scripts', 'jupyter.exe')
            : path.join(venvPath, 'bin', 'jupyter');
        // 检查操作系统
        if (process.platform === 'win32') {
            const venvScriptsPath = path.join(venvPath, 'Scripts');
            // 检查是否已经包含 venvScriptsPath
            if (!process.env.PATH?.includes(venvScriptsPath)) {
                process.env.VIRTUAL_ENV = venvPath;
                process.env.PYTHONHOME = venvPath;
                process.env.PYTHONPATH = path.join(venvPath, 'Lib', 'site-packages');
                process.env.PATH = `${venvScriptsPath};${process.env.PATH || ''}`;
            }
            electron_log_1.default.info(process.env.PATH);
        }
        else {
            const venvBinPath = path.join(venvPath, 'bin');
            // 检查是否已经包含 venvBinPath
            if (!process.env.PATH?.includes(venvBinPath)) {
                process.env.VIRTUAL_ENV = venvPath;
                process.env.PYTHONHOME = venvPath;
                // 动态检测 Python 版本目录（兼容 Miniconda 3.7/3.9 和 standalone 3.10）
                const libPath = path.join(venvPath, 'lib');
                let pythonLibDir = 'python3.7'; // fallback
                try {
                    const dirs = fs.readdirSync(libPath);
                    const pyDir = dirs.find((d) => /^python3\.\d+$/.test(d));
                    if (pyDir)
                        pythonLibDir = pyDir;
                }
                catch (e) {
                    // 如果读取失败，保持默认值
                }
                process.env.PYTHONPATH = path.join(venvPath, 'lib', pythonLibDir, 'site-packages');
                process.env.PATH = `${venvBinPath}:${process.env.PATH || ''}`;
            }
        }
        resolve({ pythonExecutable, venvPath, jupyterExecutable, basePath, isWin, isMac });
    });
}
//# sourceMappingURL=utils.js.map