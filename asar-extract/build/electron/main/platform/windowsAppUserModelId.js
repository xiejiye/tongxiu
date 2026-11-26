"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WINDOWS_APP_USER_MODEL_ID = void 0;
const electron_1 = require("electron");
const enterprise_1 = require("../../../shared/client/enterprise");
// Windows AppUserModelID（AUMID）—— Windows shell 用它做任务栏聚合、跳转列表、通知分组的身份 key。
//
// ⚠️ 修改规则：
// - 值必须跟 lnk 里写入的 AUMID 完全一致（installer.nsh customInstall / ensureWindowsStartMenuShortcut）。
// - 一旦线上用户装了，就不要随便再改；每改一次，用户先前的任务栏 pin/跳转列表/通知历史都会孤儿化。
// - electron-builder 的 `appId` 是另一个概念（NSIS 卸载 key），跟 AUMID 无关，不要一起改。
//
// 版本历史：
// - v1: `com.sensetime.desktop.raccoon` —— 早期版本未给窗口设 icon，导致部分老用户的
//        iconcache_*.db 里 (v1 AUMID → 空白图标) 被固化；即使后来修好窗口 icon，Windows 也
//        继续读缓存，任务栏运行时显示空文档图。
// - v2: `com.sensetime.desktop.raccoon.v2` —— 一次性甩掉 v1 脏缓存。配合：
//        (1) BrowserWindow 后同步 setIcon（时序兜底）
//        (2) installer.nsh customInstall 给 lnk 显式写 v2 AUMID
//        (3) ensureWindowsShellShortcuts 首启自愈桌面/开始菜单 lnk
//        三管齐下，老用户升级后无需任何手动操作即可恢复正常图标。
// - v3: `com.sensetime.desktop.raccoon.v3` —— 配合应用名称和第一版新图标更新，使用新的
//        Shell 身份避开仍绑定 v2 的图标缓存。
// - v4: `com.sensetime.desktop.raccoon.v4` —— 第一版 Windows 紧凑图标测试身份。
// - v5: `com.sensetime.desktop.raccoon.v5` —— 修正为白色底板和主体整体等比放大的图标。
// - v6: `com.sensetime.desktop.raccoon.v6` —— 为最终 Windows 图标包使用新的 Shell 身份，
//        避免继续复用测试安装产生的 v5 图标缓存；electron-builder appId 继续保持不变。
const WINDOWS_APP_USER_MODEL_ID_PROD = 'com.sensetime.desktop.raccoon.v6';
// dev 与打包版必须用不同 AUMID：开发时 electron.exe（ProductName=Electron）若与正式版
// 共用同一 AUMID，会把 Windows shell 对该 AUMID 的应用身份（图标/显示名）污染成 dev 版，
// 导致任务栏图标错乱、开始菜单搜不到中文名。
const WINDOWS_APP_USER_MODEL_ID_DEV = 'com.sensetime.desktop.raccoon.v6.dev';
exports.WINDOWS_APP_USER_MODEL_ID = enterprise_1.enterprise.enterpriseId !== 'raccoon'
    ? `com.raccoon.lab.enterprise.${enterprise_1.enterprise.enterpriseId}${electron_1.app.isPackaged ? '' : '.dev'}`
    : electron_1.app.isPackaged
        ? WINDOWS_APP_USER_MODEL_ID_PROD
        : WINDOWS_APP_USER_MODEL_ID_DEV;
// 供 installer.nsh 校对的常量（脚本 grep 用）：
//   WINDOWS_APP_USER_MODEL_ID_PROD = com.sensetime.desktop.raccoon.v6
//# sourceMappingURL=windowsAppUserModelId.js.map