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
exports.ensureWindowsShellShortcuts = ensureWindowsShellShortcuts;
exports.ensureWindowsStartMenuShortcut = ensureWindowsStartMenuShortcut;
const electron_1 = require("electron");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const windowsAppUserModelId_1 = require("./windowsAppUserModelId");
const WINDOWS_START_MENU_PROGRAMS_PARTS = ['Microsoft', 'Windows', 'Start Menu', 'Programs'];
function normalizeWindowsPath(value) {
    return path.normalize(value || '').toLocaleLowerCase('en-US');
}
function ensureShortcut(options) {
    const { shortcutPath, executablePath, description, createIfMissing } = options;
    const exists = fs.existsSync(shortcutPath);
    if (!exists && !createIfMissing)
        return 'skipped';
    if (exists) {
        try {
            const current = electron_1.shell.readShortcutLink(shortcutPath);
            const targetOk = normalizeWindowsPath(current.target) === normalizeWindowsPath(executablePath);
            const aumidOk = current.appUserModelId === windowsAppUserModelId_1.WINDOWS_APP_USER_MODEL_ID;
            const iconOk = normalizeWindowsPath(current.icon) === normalizeWindowsPath(executablePath) &&
                current.iconIndex === 0;
            if (targetOk && aumidOk && iconOk)
                return 'ok';
        }
        catch {
            // 损坏的 lnk 走下面覆盖重写路径
        }
    }
    fs.mkdirSync(path.dirname(shortcutPath), { recursive: true });
    const written = electron_1.shell.writeShortcutLink(shortcutPath, 'replace', {
        target: executablePath,
        cwd: path.dirname(executablePath),
        description,
        icon: executablePath,
        iconIndex: 0,
        appUserModelId: windowsAppUserModelId_1.WINDOWS_APP_USER_MODEL_ID,
    });
    if (!written)
        throw new Error(`写入快捷方式失败: ${shortcutPath}`);
    return exists ? 'updated' : 'created';
}
function readShortcutDiagnostic(shortcutPath, executablePath, status) {
    try {
        if (!fs.existsSync(shortcutPath)) {
            return { path: shortcutPath, status, expectedTarget: executablePath };
        }
        const current = electron_1.shell.readShortcutLink(shortcutPath);
        return {
            path: shortcutPath,
            status,
            expectedTarget: executablePath,
            actualTarget: current.target,
            appUserModelId: current.appUserModelId,
        };
    }
    catch (error) {
        return {
            path: shortcutPath,
            status: 'error',
            expectedTarget: executablePath,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
/**
 * 首启/每次启动时校验并按需修复 Windows 官方快捷方式。
 *
 * 背景：electron-builder NSIS 模板默认不给 lnk 写 PKEY_AppUserModel_ID（COM 属性），
 * 老版本装的用户 lnk 里 AUMID 缺失或过期 → 与当前运行时 `setAppUserModelId` 无法匹配 →
 * 任务栏图标解析走 AUMID→ImplicitAppShortcut 回退路径，容易踩到脏 iconcache，
 * 表现为运行时任务栏显示通用/空白图标。
 *
 * 这里的策略：
 *   - 开始菜单（用户级）：不存在则创建；已存在且 AUMID/target/icon 有一项不对，直接重写。
 *   - 桌面（用户级 + Public）：**仅在 lnk 已存在但字段不对时就地修复**，不会主动创建
 *     （用户可能有意删除桌面图标；主动创建会被视为骚扰）。
 *
 * 只在打包版 win32 生效，dev 环境跳过。
 */
function ensureWindowsShellShortcuts() {
    if (process.platform !== 'win32' || !electron_1.app.isPackaged)
        return null;
    const executablePath = electron_1.app.getPath('exe');
    const description = '商汤小浣熊';
    const result = {};
    // 1) 开始菜单（用户级） —— 允许主动创建
    const userStartMenuLnk = path.join(electron_1.app.getPath('appData'), ...WINDOWS_START_MENU_PROGRAMS_PARTS, '商汤小浣熊.lnk');
    try {
        const status = ensureShortcut({
            shortcutPath: userStartMenuLnk,
            executablePath,
            description,
            createIfMissing: true,
        });
        result.startMenu = readShortcutDiagnostic(userStartMenuLnk, executablePath, status);
    }
    catch (error) {
        result.startMenu = {
            path: userStartMenuLnk,
            status: 'error',
            expectedTarget: executablePath,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    // 2) 用户桌面 lnk —— 只修复，不创建
    try {
        const userDesktopLnk = path.join(electron_1.app.getPath('desktop'), '商汤小浣熊.lnk');
        const status = ensureShortcut({
            shortcutPath: userDesktopLnk,
            executablePath,
            description,
            createIfMissing: false,
        });
        result.userDesktop = readShortcutDiagnostic(userDesktopLnk, executablePath, status);
    }
    catch (error) {
        result.userDesktop = {
            path: path.join(electron_1.app.getPath('desktop'), '商汤小浣熊.lnk'),
            status: 'error',
            expectedTarget: executablePath,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    // 3) 公共桌面 lnk —— 只修复，不创建；且写公共目录一般需要管理员，
    //    非管理员情况下 shell.writeShortcutLink 会失败，静默忽略即可（NSIS 安装
    //    时已写过一次，之后老 AUMID 的场景由 installer.nsh 当前迁移段兜底）。
    try {
        const publicDesktop = process.env.PUBLIC
            ? path.join(process.env.PUBLIC, 'Desktop')
            : 'C:\\Users\\Public\\Desktop';
        const publicDesktopLnk = path.join(publicDesktop, '商汤小浣熊.lnk');
        const status = ensureShortcut({
            shortcutPath: publicDesktopLnk,
            executablePath,
            description,
            createIfMissing: false,
        });
        result.publicDesktop = readShortcutDiagnostic(publicDesktopLnk, executablePath, status);
    }
    catch (error) {
        const publicDesktop = process.env.PUBLIC
            ? path.join(process.env.PUBLIC, 'Desktop')
            : 'C:\\Users\\Public\\Desktop';
        result.publicDesktop = {
            path: path.join(publicDesktop, '商汤小浣熊.lnk'),
            status: 'error',
            expectedTarget: executablePath,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    return result;
}
/** @deprecated 保留兼容名字；新代码请用 ensureWindowsShellShortcuts。 */
function ensureWindowsStartMenuShortcut() {
    const r = ensureWindowsShellShortcuts();
    return r?.startMenu?.path ?? null;
}
//# sourceMappingURL=windowsStartMenuShortcut.js.map