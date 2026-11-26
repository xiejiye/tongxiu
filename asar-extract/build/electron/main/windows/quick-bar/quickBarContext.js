"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isQuickBarPermissionSettingsContext = isQuickBarPermissionSettingsContext;
exports.checkAccessibilityPermission = checkAccessibilityPermission;
exports.openAccessibilitySettings = openAccessibilitySettings;
exports.captureFrontmostContext = captureFrontmostContext;
exports.normalizeFilePathCandidate = normalizeFilePathCandidate;
exports.readClipboardFilePathText = readClipboardFilePathText;
exports.captureSelectedTextFromApp = captureSelectedTextFromApp;
const electron_1 = require("electron");
const child_process_1 = require("child_process");
const electron_log_1 = __importDefault(require("electron-log"));
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
// ── 内部工具 ────────────────────────────────────────────────────
function runAppleScript(lines) {
    return new Promise((resolve, reject) => {
        const args = lines.flatMap(line => ['-e', line]);
        (0, child_process_1.execFile)('osascript', args, { maxBuffer: 1024 * 1024, timeout: 5000 }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || error.message || 'AppleScript 执行失败').trim()));
                return;
            }
            resolve(String(stdout || '').trim());
        });
    });
}
function escapeAppleScriptString(value) {
    return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
function snapshotClipboard() {
    const formats = electron_1.clipboard.availableFormats();
    return {
        formats: formats.map(format => ({
            format,
            buffer: electron_1.clipboard.readBuffer(format),
        })),
    };
}
function restoreClipboard(snapshot) {
    electron_1.clipboard.clear();
    for (const item of snapshot.formats) {
        electron_1.clipboard.writeBuffer(item.format, item.buffer);
    }
}
function isPermissionError(message) {
    return /not authorized|not permitted|accessibility|system events|1743|1002|1000/i.test(message);
}
/**
 * 轮询剪贴板直到出现文本内容，或超时返回空字符串。
 * 替代固定 sleep，自适应不同应用的剪贴板写入速度。
 */
async function pollClipboardForText(maxWaitMs = 1500, intervalMs = 50) {
    const start = Date.now();
    const deadline = start + maxWaitMs;
    let polls = 0;
    while (Date.now() < deadline) {
        const text = String(electron_1.clipboard.readText() || '').trim();
        polls++;
        if (text) {
            electron_log_1.default.info('[QuickBar] clipboard poll hit', {
                polls,
                elapsed: Date.now() - start,
                textLen: text.length,
            });
            return text;
        }
        await sleep(intervalMs);
    }
    electron_log_1.default.warn('[QuickBar] clipboard poll timeout', { polls, elapsed: Date.now() - start, maxWaitMs });
    return '';
}
function isExcelApp(appName) {
    return /microsoft excel/i.test(appName);
}
function isPowerPointApp(appName) {
    return /microsoft powerpoint/i.test(appName);
}
function isQuickBarPermissionSettingsContext(context) {
    const appName = String(context?.appName || '').trim();
    const windowTitle = String(context?.windowTitle || '').trim();
    if (!appName)
        return false;
    return (/^(system settings|system preferences|系统设置|系统偏好设置)$/i.test(appName) &&
        /accessibility|辅助功能/i.test(windowTitle));
}
// ── 权限检测与设置 ──────────────────────────────────────────────
/**
 * 检测辅助功能权限状态。
 * - macOS：调用 AXIsProcessTrusted
 * - Windows / Linux：不需要特殊权限，始终返回 granted: true
 */
function checkAccessibilityPermission() {
    if (!isMac) {
        return { applicable: false, granted: true };
    }
    // prompt: false → 静默检查，不弹系统提示
    const granted = electron_1.systemPreferences.isTrustedAccessibilityClient(false);
    return { applicable: true, granted };
}
/**
 * 打开系统权限设置页面。
 * - macOS：打开 辅助功能 隐私面板
 * - Windows：打开 隐私设置（仅供参考，Windows 无对应权限）
 * - Linux：无标准入口，打开系统设置
 */
async function openAccessibilitySettings() {
    if (isMac) {
        await electron_1.shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }
    else if (isWin) {
        await electron_1.shell.openExternal('ms-settings:privacy');
    }
    // Linux 暂不处理
}
// ── 获取前台窗口上下文 ──────────────────────────────────────────
async function captureFrontmostContext() {
    if (!isMac) {
        return null;
    }
    const start = Date.now();
    const output = await runAppleScript([
        'tell application "System Events"',
        'set frontApp to first application process whose frontmost is true',
        'set appName to name of frontApp',
        'set windowName to ""',
        'try',
        'set windowName to name of front window of frontApp',
        'end try',
        'return appName & linefeed & windowName',
        'end tell',
    ]);
    const [appNameRaw = '', windowTitleRaw = ''] = output.split(/\r?\n/);
    const appName = String(appNameRaw || '').trim();
    const windowTitle = String(windowTitleRaw || '').trim();
    if (!appName) {
        electron_log_1.default.warn('[QuickBar] captureFrontmostContext: empty appName', { elapsed: Date.now() - start });
        return null;
    }
    electron_log_1.default.info('[QuickBar] captureFrontmostContext', {
        appName,
        windowTitle,
        elapsed: Date.now() - start,
    });
    return {
        appName,
        windowTitle,
        capturedAt: new Date().toISOString(),
    };
}
// ── 方案 A：通过 Accessibility API 直接读取选中文本 ──────────────
/**
 * 通过 AXSelectedText 属性直接读取目标应用的选中文本。
 * 不需要模拟按键、不污染剪贴板。
 *
 * 原理：macOS 的 Accessibility 框架为每个应用维护一棵 UI 元素树，
 * 即使应用不在前台，也可以通过 AXFocusedUIElement + AXSelectedText 读取选中文本。
 */
async function captureSelectedTextViaAccessibility(appName) {
    const start = Date.now();
    const escaped = escapeAppleScriptString(appName);
    const text = await runAppleScript([
        'tell application "System Events"',
        `  set targetProc to application process "${escaped}"`,
        '  set focusedElem to value of attribute "AXFocusedUIElement" of targetProc',
        '  set selectedText to value of attribute "AXSelectedText" of focusedElem',
        '  return selectedText',
        'end tell',
    ]);
    const result = String(text || '').trim();
    // System Events returns the AppleScript sentinel for an unset AX value;
    // never expose that implementation detail as user-selected content.
    if (/^missing value$/i.test(result))
        return '';
    electron_log_1.default.info('[QuickBar] AX capture', {
        appName,
        textLen: result.length,
        elapsed: Date.now() - start,
    });
    return result;
}
// ── 方案 Excel：通过 Excel 原生 AppleScript 直接复制选区 ────────
/**
 * 通过 Excel 原生 AppleScript 直接读取选区值。
 * 不经过剪贴板，不需要激活窗口，不依赖按键事件。
 * 单/多单元格均支持，多单元格用 tab+换行分隔。
 */
async function captureSelectedTextFromExcel() {
    const start = Date.now();
    electron_log_1.default.info('[QuickBar] Excel: attempting native value read');
    const text = await runAppleScript([
        'tell application "Microsoft Excel"',
        '  set sel to selection',
        '  set n to count of cells of sel',
        '  if n = 1 then',
        '    set v to value of cell 1 of sel',
        '    if v is missing value then return ""',
        '    return v as text',
        '  end if',
        '  set rowCount to count of rows of sel',
        '  set colCount to count of columns of sel',
        '  set output to ""',
        '  repeat with r from 1 to rowCount',
        '    set rowStr to ""',
        '    repeat with c from 1 to colCount',
        '      set v to value of cell r of column c of sel',
        '      if v is missing value then set v to ""',
        '      if c = 1 then',
        '        set rowStr to (v as text)',
        '      else',
        '        set rowStr to rowStr & tab & (v as text)',
        '      end if',
        '    end repeat',
        '    if r = 1 then',
        '      set output to rowStr',
        '    else',
        '      set output to output & linefeed & rowStr',
        '    end if',
        '  end repeat',
        '  return output',
        'end tell',
    ]);
    const result = String(text || '').trim();
    electron_log_1.default.info('[QuickBar] Excel: value read result', {
        textLen: result.length,
        elapsed: Date.now() - start,
    });
    return result;
}
async function captureActivePowerPointFile() {
    const start = Date.now();
    electron_log_1.default.info('[QuickBar] PowerPoint: attempting active presentation path read');
    const filePath = await runAppleScript([
        'tell application "Microsoft PowerPoint"',
        '  if (count of presentations) = 0 then return ""',
        '  set p to active presentation',
        '  try',
        '    return full name of p',
        '  on error',
        '    return name of p',
        '  end try',
        'end tell',
    ]);
    const result = String(filePath || '').trim();
    electron_log_1.default.info('[QuickBar] PowerPoint: active presentation path result', {
        hasPath: !!result,
        elapsed: Date.now() - start,
    });
    return result ? `当前演示文稿文件：\n${result}` : '';
}
// ── 方案 B：通过模拟 Cmd+C 捕获剪贴板文本（fallback）────────────
function decodeClipboardText(format) {
    try {
        return electron_1.clipboard.readBuffer(format).toString('utf8').replace(/\0/g, '').trim();
    }
    catch {
        return '';
    }
}
function normalizeFilePathCandidate(value) {
    const raw = String(value || '').trim();
    if (!raw || raw.startsWith('#'))
        return '';
    if (/^file:\/\//i.test(raw)) {
        try {
            return decodeURIComponent(new URL(raw).pathname);
        }
        catch {
            return raw.replace(/^file:\/\//i, '');
        }
    }
    return raw.startsWith('/') ? raw : '';
}
function readClipboardFilePathText() {
    const formats = electron_1.clipboard.availableFormats();
    const candidates = [
        electron_1.clipboard.readText(),
        ...formats
            .filter(format => /file|url|uri|filename|path/i.test(format))
            .map(format => decodeClipboardText(format)),
    ];
    const paths = candidates
        .flatMap(value => String(value || '').split(/\r?\n/))
        .map(normalizeFilePathCandidate)
        .filter((path, index, all) => !!path && all.indexOf(path) === index);
    if (paths.length === 0) {
        electron_log_1.default.info('[QuickBar] clipboard file path scan miss', { formats });
        return '';
    }
    electron_log_1.default.info('[QuickBar] clipboard file path scan hit', { count: paths.length, formats });
    return `选中文件：\n${paths.join('\n')}`;
}
async function captureSelectedTextViaClipboard(appName) {
    const start = Date.now();
    electron_log_1.default.info('[QuickBar] Cmd+C fallback: starting', { appName });
    const clipboardSnapshot = snapshotClipboard();
    try {
        electron_1.clipboard.clear();
        await runAppleScript([`tell application "${escapeAppleScriptString(appName)}" to activate`]);
        const activateElapsed = Date.now() - start;
        electron_log_1.default.info('[QuickBar] Cmd+C fallback: activated', { elapsed: activateElapsed });
        await sleep(120);
        await runAppleScript([
            'tell application "System Events"',
            'keystroke "c" using command down',
            'end tell',
        ]);
        electron_log_1.default.info('[QuickBar] Cmd+C fallback: keystroke sent', { elapsed: Date.now() - start });
        // 轮询剪贴板替代固定延迟，自适应不同应用速度
        const text = await pollClipboardForText(1500);
        if (text) {
            electron_log_1.default.info('[QuickBar] Cmd+C fallback: result', {
                textLen: text.length,
                totalElapsed: Date.now() - start,
            });
            return text;
        }
        const filePathText = readClipboardFilePathText();
        electron_log_1.default.info('[QuickBar] Cmd+C fallback: result', {
            textLen: filePathText.length,
            totalElapsed: Date.now() - start,
        });
        return filePathText;
    }
    finally {
        restoreClipboard(clipboardSnapshot);
    }
}
// ── 统一入口：AX 优先，剪贴板兜底 ──────────────────────────────
async function captureSelectedTextFromApp(context, options = {}) {
    const start = Date.now();
    const allowClipboardFallback = options.allowClipboardFallback !== false;
    electron_log_1.default.info('[QuickBar] captureSelectedTextFromApp', {
        appName: context?.appName,
        windowTitle: context?.windowTitle,
        allowClipboardFallback,
    });
    if (isQuickBarPermissionSettingsContext(context)) {
        electron_log_1.default.info('[QuickBar] skip capture from accessibility settings window', {
            appName: context?.appName,
            windowTitle: context?.windowTitle,
        });
        return { text: '', context, method: 'none' };
    }
    if (!context?.appName) {
        throw new Error('当前没有可用的活跃窗口上下文');
    }
    const appName = context.appName;
    // ── macOS：先尝试应用原生接口，再走 AX / Cmd+C ────────────────────
    if (isMac) {
        if (isExcelApp(appName)) {
            try {
                const excelText = await captureSelectedTextFromExcel();
                if (excelText) {
                    electron_log_1.default.info('[QuickBar] DONE via Excel native', {
                        textLen: excelText.length,
                        totalElapsed: Date.now() - start,
                    });
                    return { text: excelText, context, method: 'clipboard' };
                }
                electron_log_1.default.info('[QuickBar] Excel native returned empty, falling through');
            }
            catch (error) {
                electron_log_1.default.warn('[QuickBar] Excel native threw, falling through', { error: String(error) });
            }
        }
        if (isPowerPointApp(appName)) {
            try {
                const powerPointFile = await captureActivePowerPointFile();
                if (powerPointFile) {
                    electron_log_1.default.info('[QuickBar] DONE via PowerPoint native', {
                        textLen: powerPointFile.length,
                        totalElapsed: Date.now() - start,
                    });
                    return { text: powerPointFile, context, method: 'clipboard' };
                }
                electron_log_1.default.info('[QuickBar] PowerPoint native returned empty, falling through');
            }
            catch (error) {
                electron_log_1.default.warn('[QuickBar] PowerPoint native threw, falling through', { error: String(error) });
            }
        }
        const permission = checkAccessibilityPermission();
        if (!permission.granted) {
            electron_log_1.default.warn('[QuickBar] permission denied');
            return {
                text: '',
                context,
                method: 'none',
                permissionDenied: true,
            };
        }
        // 尝试 Accessibility API
        try {
            const axText = await captureSelectedTextViaAccessibility(appName);
            if (axText) {
                electron_log_1.default.info('[QuickBar] DONE via AX', {
                    textLen: axText.length,
                    totalElapsed: Date.now() - start,
                });
                return { text: axText, context, method: 'ax' };
            }
            electron_log_1.default.info(allowClipboardFallback
                ? '[QuickBar] AX returned empty, falling through to Cmd+C'
                : '[QuickBar] AX returned empty, clipboard fallback disabled');
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error || '');
            electron_log_1.default.info(allowClipboardFallback
                ? '[QuickBar] AX error, falling through to Cmd+C'
                : '[QuickBar] AX error, clipboard fallback disabled', { message });
        }
        if (!allowClipboardFallback) {
            electron_log_1.default.warn('[QuickBar] ALL non-focus methods returned empty', {
                totalElapsed: Date.now() - start,
            });
            return { text: '', context, method: 'none' };
        }
        // 4) Fallback：模拟 Cmd+C（已改用剪贴板轮询）
        try {
            const cbText = await captureSelectedTextViaClipboard(appName);
            if (cbText) {
                electron_log_1.default.info('[QuickBar] DONE via Cmd+C', {
                    textLen: cbText.length,
                    totalElapsed: Date.now() - start,
                });
                return { text: cbText, context, method: 'clipboard' };
            }
            electron_log_1.default.warn('[QuickBar] ALL methods returned empty', { totalElapsed: Date.now() - start });
            return { text: '', context, method: 'none' };
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error || '');
            if (isPermissionError(message)) {
                electron_log_1.default.warn('[QuickBar] Cmd+C permission error', { message });
                return { text: '', context, method: 'none', permissionDenied: true };
            }
            throw error;
        }
    }
    // ── Windows / Linux：仅剪贴板方案 ─────────────────────────────
    return { text: '', context, method: 'none' };
}
//# sourceMappingURL=quickBarContext.js.map