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
exports.startMcpConfigWatcher = startMcpConfigWatcher;
exports.stopMcpConfigWatcher = stopMcpConfigWatcher;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
let lastKnownContent = null;
let watcher = null;
let watchingFile = false;
/**
 * 记录当前 watch 的文件 inode（POSIX 上稳定；Windows 上恒为 0 —— stat.ino 在
 * ReadDirectoryChangesW 语义下无意义，但重挂 watch 的判断本身就靠 fs.watch 事件+
 * exists 变化就够了，ino 分支在 win32 上永不触发，等价 no-op）。
 * 目的：macOS/Linux 编辑器的 atomic-save（rename → 新 inode）不会触发 error
 * 回调，此时原 watcher 已挂在死 inode 上，靠 ino !== lastIno 兜底 rewatch。
 */
let watchingIno = null;
let debounceTimer = null;
let rewatchTimer = null;
let disposed = false;
let handling = false;
let pending = false;
const DEBOUNCE_MS = 250;
const REWATCH_DELAY_MS = 1000;
function safeStatIno(filePath) {
    try {
        return fs.statSync(filePath).ino;
    }
    catch {
        return null;
    }
}
function startMcpConfigWatcher(deps) {
    if (watcher)
        return;
    disposed = false;
    // 初始化基线：记下当前内容，后续 diff 都参照它。
    try {
        const initial = (0, boxAgentConfig_1.readBoxAgentMcpConfig)();
        lastKnownContent = initial.exists ? initial.content : '';
    }
    catch (error) {
        electron_log_1.default.warn('[mcp-watcher] 初始化读取 mcp.json 失败:', error);
        lastKnownContent = '';
    }
    attach(deps);
}
function stopMcpConfigWatcher() {
    disposed = true;
    if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
    }
    if (rewatchTimer) {
        clearTimeout(rewatchTimer);
        rewatchTimer = null;
    }
    if (watcher) {
        try {
            watcher.close();
        }
        catch {
            /* ignore */
        }
        watcher = null;
    }
}
function attach(deps) {
    if (disposed)
        return;
    // 文件可能还不存在（首次启动用户没保存过）→ 退化到监听父目录，文件创建出来后
    // 再切换到文件级 watch。避免错过首次保存的事件。
    const filePath = boxAgentConfig_1.BOX_AGENT_MCP_CONFIG_PATH;
    const dirPath = path.dirname(filePath);
    try {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    catch {
        /* ignore */
    }
    const targetExists = fs.existsSync(filePath);
    const watchTarget = targetExists ? filePath : dirPath;
    const filenameFilter = targetExists ? null : path.basename(filePath);
    try {
        watcher = fs.watch(watchTarget, { persistent: false }, (_eventType, filename) => {
            if (filenameFilter && filename && String(filename) !== filenameFilter)
                return;
            scheduleHandle(deps);
        });
        watchingFile = targetExists;
        watchingIno = targetExists ? safeStatIno(filePath) : null;
        watcher.on('error', err => {
            electron_log_1.default.warn('[mcp-watcher] fs.watch error, will rewatch:', err);
            scheduleRewatch(deps);
        });
        electron_log_1.default.info('[mcp-watcher] 已启动', { watchTarget, watchingFile, watchingIno });
    }
    catch (error) {
        electron_log_1.default.warn('[mcp-watcher] 启动失败，稍后重试:', error);
        scheduleRewatch(deps);
    }
}
function scheduleRewatch(deps) {
    if (disposed)
        return;
    if (rewatchTimer)
        return;
    if (watcher) {
        try {
            watcher.close();
        }
        catch {
            /* ignore */
        }
        watcher = null;
    }
    rewatchTimer = setTimeout(() => {
        rewatchTimer = null;
        attach(deps);
    }, REWATCH_DELAY_MS);
}
/**
 * inode 变化专用的立即 rewatch：宿主原子写（temp → renameSync）会让 ino 每次都变，
 * 走 scheduleRewatch 的 1s 延时会造成 save 死窗，紧跟一次的写盘事件全丢。
 * 这里直接同步关旧 watcher + attach 新的，attach 内部会读回当前磁盘的 ino 作为
 * baseline。attach 是同步注册 fs.watch，不需要 await。
 */
function rewatchNow(deps) {
    if (disposed)
        return;
    if (rewatchTimer) {
        clearTimeout(rewatchTimer);
        rewatchTimer = null;
    }
    if (watcher) {
        try {
            watcher.close();
        }
        catch {
            /* ignore */
        }
        watcher = null;
    }
    attach(deps);
}
function scheduleHandle(deps) {
    if (debounceTimer)
        clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void runHandle(deps);
    }, DEBOUNCE_MS);
}
/**
 * 串行守护：上一次 diff 还在跑（reconnect 可能要几秒）时又来了变更，记一个
 * pending 位，跑完直接再跑一次。避免并发 diff 互相覆盖 lastKnownContent。
 */
async function runHandle(deps) {
    if (handling) {
        pending = true;
        return;
    }
    handling = true;
    try {
        await handleChange(deps);
        while (pending && !disposed) {
            pending = false;
            await handleChange(deps);
        }
    }
    finally {
        handling = false;
    }
}
async function handleChange(deps) {
    if (disposed)
        return;
    // Atomic saves replace the watched inode. Rebind before awaiting any network work,
    // including same-content saves, so later changes are still observable.
    refreshWatch(deps);
    let current;
    try {
        current = (0, boxAgentConfig_1.readBoxAgentMcpConfig)();
    }
    catch (error) {
        electron_log_1.default.warn('[mcp-watcher] 读取 mcp.json 失败:', error);
        return;
    }
    // 文件不存在 → 把所有已知 server 都视为移除，让 box-agent 断开。
    const onDiskContent = current.exists ? current.content : '';
    if (onDiskContent === lastKnownContent) {
        // 内容没变（编辑器 touch 一下、用户来回 toggle 抵消等）→ 跳过。
        return;
    }
    let oldServers, newServers;
    try {
        oldServers = lastKnownContent ? deps.parseServers(lastKnownContent) : {};
    }
    catch {
        oldServers = {};
    }
    try {
        newServers = onDiskContent ? deps.parseServers(onDiskContent) : {};
    }
    catch {
        // An editor may publish incomplete JSON. Keep the previous runtime baseline.
        rewatchNow(deps);
        return;
    }
    lastKnownContent = onDiskContent;
    electron_log_1.default.info('[mcp-watcher] mcp.json 变更，开始热更新', {
        oldCount: Object.keys(oldServers).length,
        newCount: Object.keys(newServers).length,
    });
    let hotResults = [];
    try {
        hotResults = await deps.diffAndHotReload(oldServers, newServers);
    }
    catch (error) {
        electron_log_1.default.warn('[mcp-watcher] 热更新失败:', error);
    }
    try {
        deps.broadcastExternalChange({
            hotResults,
            configPath: boxAgentConfig_1.BOX_AGENT_MCP_CONFIG_PATH,
        });
    }
    catch (error) {
        electron_log_1.default.warn('[mcp-watcher] 广播变更失败:', error);
    }
    // A write can occur on an inode we stopped observing while the async reload
    // was in flight. Always compare disk once more before declaring this drain idle.
    if (!disposed)
        pending = true;
}
function refreshWatch(deps) {
    // 文件存在性变化时切换 watch 模式：
    //   - 文件被删 → 立即切回目录监听（等待重建）
    //   - 文件被创建 → 立即切回文件监听
    // 或者路径存在但 inode 变了（编辑器 atomic-save / 宿主 renameSync 原子写）：
    // 立即同步 rewatch，避免 1s 延时窗口内的下一次写盘丢事件。
    // win32 上 stat.ino 恒为 0，两侧都是 0 → 该分支永不触发，等同 no-op。
    const targetExists = fs.existsSync(boxAgentConfig_1.BOX_AGENT_MCP_CONFIG_PATH);
    const currentIno = targetExists ? safeStatIno(boxAgentConfig_1.BOX_AGENT_MCP_CONFIG_PATH) : null;
    const inoChanged = watchingFile &&
        targetExists &&
        watchingIno !== null &&
        currentIno !== null &&
        currentIno !== 0 &&
        watchingIno !== 0 &&
        currentIno !== watchingIno;
    if (watchingFile !== targetExists) {
        rewatchNow(deps);
    }
    else if (inoChanged) {
        electron_log_1.default.info('[mcp-watcher] inode 变更（atomic-save/rename），立即重挂 watcher', {
            oldIno: watchingIno,
            newIno: currentIno,
        });
        rewatchNow(deps);
    }
}
//# sourceMappingURL=mcpConfigWatcher.js.map