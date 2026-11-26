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
exports.getAppshotSettings = getAppshotSettings;
exports.saveAppshotSettings = saveAppshotSettings;
exports.getAppshotPermissionStatus = getAppshotPermissionStatus;
exports.requestAccessibilityPermission = requestAccessibilityPermission;
exports.requestScreenCapturePermission = requestScreenCapturePermission;
exports.startAppshotHotkeyHelper = startAppshotHotkeyHelper;
exports.stopAppshotHotkeyHelper = stopAppshotHotkeyHelper;
exports.captureAppshot = captureAppshot;
exports.openAppshotPermissionSettings = openAppshotPermissionSettings;
exports.revealAppBundleInFinder = revealAppBundleInFinder;
exports.registerAppshotIpc = registerAppshotIpc;
const electron_1 = require("electron");
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const electron_log_1 = __importDefault(require("electron-log"));
const quickBarContext_1 = require("./quick-bar/quickBarContext");
const store_1 = __importDefault(require("../../store"));
let hotkeyHelperProcess = null;
let hotkeyHelperStarting = false;
let hotkeyHelperStopping = false;
let lastScreenCaptureProbeError = null;
let lastPermissionStatusLogKey = null;
let appshotManagerOptions = {};
const APPSHOT_SETTINGS_KEY = 'appshot.settings';
const DEFAULT_APPSHOT_SETTINGS = {
    hotkey: 'double-shift',
};
function normalizeAppshotHotkey(value) {
    return value === 'double-shift' ? 'double-shift' : 'double-command';
}
function normalizeAppshotSettings(value) {
    const settings = value && typeof value === 'object' ? value : {};
    return {
        ...DEFAULT_APPSHOT_SETTINGS,
        hotkey: normalizeAppshotHotkey(settings.hotkey),
    };
}
async function getAppshotSettings() {
    const store = await (0, store_1.default)();
    return normalizeAppshotSettings(store.get(APPSHOT_SETTINGS_KEY));
}
async function saveAppshotSettings(patch) {
    const store = await (0, store_1.default)();
    const current = normalizeAppshotSettings(store.get(APPSHOT_SETTINGS_KEY));
    const next = normalizeAppshotSettings({
        ...current,
        ...patch,
    });
    await store.set(APPSHOT_SETTINGS_KEY, next);
    return next;
}
function runAppleScript(lines) {
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)('osascript', lines.flatMap(line => ['-e', line]), { maxBuffer: 8 * 1024 * 1024, timeout: 8000 }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || error.message || 'AppleScript 执行失败').trim()));
                return;
            }
            resolve(String(stdout || '').trim());
        });
    });
}
function sanitizeFilePart(value) {
    const sanitized = String(value || '')
        .trim()
        .replace(/[^\w\u4e00-\u9fa5.-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return sanitized || 'window';
}
function filePathToApiFileUrl(filePath) {
    return `/api/local-file?filePath=${encodeURIComponent(filePath)}`;
}
async function ensureAppshotDir() {
    const dir = path.join(electron_1.app.getPath('userData'), 'appshots');
    await fs.promises.mkdir(dir, { recursive: true });
    return dir;
}
function runExecFile(command, args, options = {}) {
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)(command, args, {
            maxBuffer: options.maxBuffer,
            timeout: options.timeout ?? 15_000,
        }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || error.message || `${command} 执行失败`).trim()));
                return;
            }
            resolve(String(stdout || '').trim());
        });
    });
}
function normalizeAccessibilityTree(text, maxChars = 120_000) {
    const seen = new Set();
    const lines = String(text || '')
        .split(/\r?\n/)
        .map(line => line.replace(/[ \t]+$/g, ''))
        .filter(line => {
        const comparable = line.trim().toLocaleLowerCase();
        if (!comparable || comparable === 'missing value')
            return false;
        if (seen.has(comparable))
            return false;
        seen.add(comparable);
        return true;
    });
    return lines.join('\n').slice(0, maxChars);
}
function normalizeComparableText(value) {
    return String(value || '')
        .replace(/\s+/g, '')
        .toLocaleLowerCase();
}
function getIndentLevel(line) {
    return line.match(/^\s*/)?.[0].length ?? 0;
}
function preferWebAreaSubtree(lines) {
    const webAreaIndex = lines.findIndex(line => /\bAXWebArea\b/.test(line));
    if (webAreaIndex === -1) {
        return lines;
    }
    const webAreaIndent = getIndentLevel(lines[webAreaIndex]);
    const subtree = [lines[webAreaIndex]];
    for (const line of lines.slice(webAreaIndex + 1)) {
        if (getIndentLevel(line) <= webAreaIndent) {
            break;
        }
        subtree.push(line);
    }
    return subtree;
}
function formatAccessibilityTreeText(text, context) {
    const appName = normalizeComparableText(context?.appName);
    const windowTitle = normalizeComparableText(context?.windowTitle);
    const genericPatterns = [
        /此按钮也可以执行缩放窗口的操作/,
        /执行缩放窗口的操作/,
        /zoom window/i,
        /minimize window/i,
        /close window/i,
    ];
    const lines = preferWebAreaSubtree(normalizeAccessibilityTree(text).split(/\r?\n/))
        .filter(line => {
        const comparable = normalizeComparableText(line);
        if (!comparable)
            return false;
        if (comparable === appName || comparable === windowTitle)
            return false;
        return !genericPatterns.some(pattern => pattern.test(line));
    });
    const meaningfulLines = lines.filter(line => {
        const comparable = normalizeComparableText(line);
        if (comparable === 'window' || comparable === 'standardwindow')
            return false;
        return comparable.length >= 2;
    });
    if (meaningfulLines.length <= 1 && meaningfulLines.join('').length < 20) {
        return '';
    }
    const headerParts = [
        context?.windowTitle ? `Window: "${context.windowTitle}"` : '',
        context?.appName ? `App: ${context.appName}` : '',
    ].filter(Boolean);
    return [headerParts.length ? `${headerParts.join(', ')}.` : '', ...lines]
        .filter(Boolean)
        .join('\n');
}
function resolveAppBundlePath() {
    if (process.platform !== 'darwin') {
        return null;
    }
    let current = process.execPath;
    while (current && current !== path.dirname(current)) {
        if (current.endsWith('.app')) {
            return fs.existsSync(current) ? current : null;
        }
        current = path.dirname(current);
    }
    return null;
}
function resolveDragIconPath() {
    const candidates = [
        path.join(process.resourcesPath || '', 'app/public/imgs/raccoon-logo.png'),
        path.join(process.resourcesPath || '', 'app/public/imgs/raccoon-box.png'),
        path.join(process.resourcesPath || '', 'app/public/local-agent/huanxiong_claw.png'),
        path.join(electron_1.app.getAppPath(), 'public/imgs/raccoon-logo.png'),
        path.join(electron_1.app.getAppPath(), 'public/imgs/raccoon-box.png'),
        path.join(electron_1.app.getAppPath(), 'electron/assets/icons/128x128.png'),
        path.join(process.cwd(), 'electron/assets/icons/128x128.png'),
    ];
    for (const candidate of candidates) {
        if (!candidate || !fs.existsSync(candidate))
            continue;
        const image = electron_1.nativeImage.createFromPath(candidate);
        if (!image.isEmpty()) {
            return candidate;
        }
        electron_log_1.default.warn('[Appshot] drag icon candidate is not loadable', { candidate });
    }
    return null;
}
function getAppshotPermissionStatus() {
    const isMac = process.platform === 'darwin';
    const appBundlePath = resolveAppBundlePath();
    const screenStatus = isMac ? electron_1.systemPreferences.getMediaAccessStatus('screen') : 'not-applicable';
    const status = {
        platform: process.platform,
        applicable: isMac,
        appName: electron_1.app.getName(),
        appVersion: electron_1.app.getVersion(),
        appExecutablePath: process.execPath,
        accessibility: {
            applicable: isMac,
            granted: !isMac || electron_1.systemPreferences.isTrustedAccessibilityClient(false),
        },
        screenCapture: {
            applicable: isMac,
            status: screenStatus,
            granted: !isMac || screenStatus === 'granted',
            lastProbeError: lastScreenCaptureProbeError,
        },
        appBundlePath,
        canDragAppBundle: Boolean(appBundlePath),
    };
    const logKey = JSON.stringify({
        platform: status.platform,
        accessibility: status.accessibility.granted,
        screenCapture: status.screenCapture.granted,
        screenCaptureStatus: status.screenCapture.status,
        appBundlePath: status.appBundlePath,
        appExecutablePath: status.appExecutablePath,
    });
    if (logKey !== lastPermissionStatusLogKey) {
        lastPermissionStatusLogKey = logKey;
        electron_log_1.default.info('[Appshot] permission status', {
            platform: status.platform,
            accessibility: status.accessibility.granted,
            screenCapture: status.screenCapture.granted,
            screenCaptureStatus: status.screenCapture.status,
            appName: status.appName,
            appVersion: status.appVersion,
            appBundlePath: status.appBundlePath,
            appExecutablePath: status.appExecutablePath,
            screenCaptureProbeError: status.screenCapture.lastProbeError,
        });
    }
    return status;
}
function requestAccessibilityPermission() {
    if (process.platform === 'darwin') {
        electron_1.systemPreferences.isTrustedAccessibilityClient(true);
    }
    return getAppshotPermissionStatus();
}
async function requestScreenCapturePermission() {
    if (process.platform === 'darwin') {
        try {
            lastScreenCaptureProbeError = null;
            await electron_1.desktopCapturer.getSources({
                types: ['screen'],
                thumbnailSize: { width: 1, height: 1 },
            });
        }
        catch (error) {
            lastScreenCaptureProbeError = error instanceof Error ? error.message : String(error);
            electron_log_1.default.info('[Appshot] screen capture permission probe did not return sources', {
                error: lastScreenCaptureProbeError,
            });
        }
    }
    return getAppshotPermissionStatus();
}
function getBundledHotkeyHelperPath() {
    const candidates = [
        path.join(process.resourcesPath || '', 'appshot-hotkey-helper'),
        path.join(electron_1.app.getAppPath(), 'electron/native/appshot-hotkey-helper'),
    ];
    return candidates.find(candidate => candidate && fs.existsSync(candidate)) || null;
}
function getBundledTextCaptureHelperPath() {
    const candidates = [
        path.join(process.resourcesPath || '', 'appshot-text-capture-helper'),
        path.join(electron_1.app.getAppPath(), 'electron/native/appshot-text-capture-helper'),
    ];
    return candidates.find(candidate => candidate && fs.existsSync(candidate)) || null;
}
async function ensureDevHotkeyHelperPath() {
    const bundled = getBundledHotkeyHelperPath();
    if (bundled)
        return bundled;
    if (electron_1.app.isPackaged || process.platform !== 'darwin')
        return null;
    const sourcePath = path.join(electron_1.app.getAppPath(), 'electron/native/AppshotHotkeyHelper.swift');
    if (!fs.existsSync(sourcePath))
        return null;
    const outputPath = path.join(electron_1.app.getPath('userData'), 'appshot-hotkey-helper');
    const [sourceStat, outputStat] = await Promise.all([
        fs.promises.stat(sourcePath),
        fs.promises.stat(outputPath).catch(() => null),
    ]);
    if (outputStat && outputStat.mtimeMs >= sourceStat.mtimeMs) {
        return outputPath;
    }
    await runExecFile('xcrun', ['swiftc', sourcePath, '-o', outputPath]);
    await fs.promises.chmod(outputPath, 0o755);
    return outputPath;
}
async function ensureDevTextCaptureHelperPath() {
    const bundled = getBundledTextCaptureHelperPath();
    if (bundled)
        return bundled;
    if (electron_1.app.isPackaged || process.platform !== 'darwin')
        return null;
    const sourcePath = path.join(electron_1.app.getAppPath(), 'electron/native/AppshotTextCapture.swift');
    if (!fs.existsSync(sourcePath))
        return null;
    const outputPath = path.join(electron_1.app.getPath('userData'), 'appshot-text-capture-helper');
    const [sourceStat, outputStat] = await Promise.all([
        fs.promises.stat(sourcePath),
        fs.promises.stat(outputPath).catch(() => null),
    ]);
    if (outputStat && outputStat.mtimeMs >= sourceStat.mtimeMs) {
        return outputPath;
    }
    await runExecFile('xcrun', ['swiftc', sourcePath, '-o', outputPath]);
    await fs.promises.chmod(outputPath, 0o755);
    return outputPath;
}
function broadcastAppshotCaptureResult(result) {
    for (const window of electron_1.BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
            window.webContents.send('appshot:capture-result', result);
        }
    }
}
async function captureAndBroadcastAppshot() {
    try {
        const result = await captureAppshot();
        electron_log_1.default.info('[Appshot] capture result', {
            success: result.success,
            imageSource: result.imageSource,
            textLength: result.textLength,
            error: result.error,
        });
        await appshotManagerOptions.focusMainWindow?.();
        broadcastAppshotCaptureResult(result);
    }
    catch (error) {
        electron_log_1.default.warn('[Appshot] capture failed', { error: String(error) });
        await appshotManagerOptions.focusMainWindow?.();
        broadcastAppshotCaptureResult({
            success: false,
            capturedAt: new Date().toISOString(),
            context: null,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
function handleHotkeyHelperLine(line) {
    const raw = line.trim();
    if (!raw)
        return;
    try {
        const payload = JSON.parse(raw);
        if (payload.event === 'appshot-trigger') {
            electron_log_1.default.info('[Appshot] hotkey trigger received');
            void captureAndBroadcastAppshot();
            return;
        }
        if (payload.event === 'appshot-helper-ready') {
            electron_log_1.default.info('[Appshot] hotkey helper ready', { hotkey: payload.hotkey });
            return;
        }
        electron_log_1.default.warn('[Appshot] hotkey helper event', payload);
    }
    catch {
        electron_log_1.default.info('[Appshot] hotkey helper output', raw);
    }
}
function bindHotkeyHelperOutput(child) {
    let buffer = '';
    child.stdout?.on('data', chunk => {
        buffer += String(chunk || '');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
            handleHotkeyHelperLine(line);
        }
    });
    child.stderr?.on('data', chunk => {
        electron_log_1.default.warn('[Appshot] hotkey helper stderr', String(chunk || '').trim());
    });
    child.on('exit', (code, signal) => {
        if (hotkeyHelperStopping) {
            electron_log_1.default.info('[Appshot] hotkey helper stopped', { code, signal });
        }
        else {
            electron_log_1.default.warn('[Appshot] hotkey helper exited', { code, signal });
        }
        hotkeyHelperProcess = null;
        hotkeyHelperStopping = false;
    });
}
async function startAppshotHotkeyHelper() {
    if (process.platform !== 'darwin' || hotkeyHelperProcess || hotkeyHelperStarting) {
        return;
    }
    hotkeyHelperStarting = true;
    try {
        const helperPath = await ensureDevHotkeyHelperPath();
        if (!helperPath) {
            electron_log_1.default.warn('[Appshot] hotkey helper unavailable');
            return;
        }
        const settings = await getAppshotSettings();
        const child = (0, child_process_1.spawn)(helperPath, [`--hotkey=${settings.hotkey}`], {
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        electron_log_1.default.info('[Appshot] hotkey helper starting', { hotkey: settings.hotkey });
        hotkeyHelperProcess = child;
        bindHotkeyHelperOutput(child);
    }
    catch (error) {
        electron_log_1.default.warn('[Appshot] failed to start hotkey helper', { error: String(error) });
    }
    finally {
        hotkeyHelperStarting = false;
    }
}
function stopAppshotHotkeyHelper() {
    if (!hotkeyHelperProcess)
        return;
    hotkeyHelperStopping = true;
    hotkeyHelperProcess.kill();
    hotkeyHelperProcess = null;
}
async function restartAppshotHotkeyHelper() {
    stopAppshotHotkeyHelper();
    await new Promise(resolve => setTimeout(resolve, 150));
    await startAppshotHotkeyHelper();
}
async function captureAccessibilityTextViaNativeHelper() {
    const helperPath = await ensureDevTextCaptureHelperPath();
    if (!helperPath)
        return '';
    return normalizeAccessibilityTree(await runExecFile(helperPath, [], { maxBuffer: 8 * 1024 * 1024 }));
}
async function captureAccessibilityTextViaAppleScript() {
    if (process.platform !== 'darwin') {
        return '';
    }
    const text = await runAppleScript([
        'on getAttr(elem, attrName)',
        '  try',
        '    tell application "System Events"',
        '      set attrValue to value of attribute (attrName as text) of elem',
        '    end tell',
        '    if attrValue is missing value then return ""',
        '    return attrValue as text',
        '  on error',
        '    return ""',
        '  end try',
        'end getAttr',
        '',
        'on appendPart(parts, labelText, rawValue)',
        '  try',
        '    set textValue to rawValue as text',
        '    if textValue is not "" and textValue is not "missing value" then',
        '      if labelText is "" then',
        '        set end of parts to textValue',
        '      else',
        '        set end of parts to labelText & ": " & textValue',
        '      end if',
        '    end if',
        '  end try',
        '  return parts',
        'end appendPart',
        '',
        'on joinParts(parts)',
        '  set oldDelimiters to AppleScript\'s text item delimiters',
        '  set AppleScript\'s text item delimiters to ", "',
        '  set joinedText to parts as text',
        '  set AppleScript\'s text item delimiters to oldDelimiters',
        '  return joinedText',
        'end joinParts',
        '',
        'on indentText(depth)',
        '  set prefixText to ""',
        '  repeat depth times',
        '    set prefixText to prefixText & "  "',
        '  end repeat',
        '  return prefixText',
        'end indentText',
        '',
        'on describeElement(elem)',
        '  set parts to {}',
        '  set roleText to my getAttr(elem, "AXRoleDescription")',
        '  if roleText is "" then set roleText to my getAttr(elem, "AXRole")',
        '  set titleText to my getAttr(elem, "AXTitle")',
        '  set valueText to my getAttr(elem, "AXValue")',
        '  set descriptionText to my getAttr(elem, "AXDescription")',
        '  set helpText to my getAttr(elem, "AXHelp")',
        '  set placeholderText to my getAttr(elem, "AXPlaceholderValue")',
        '  set identifierText to my getAttr(elem, "AXIdentifier")',
        '  set parts to my appendPart(parts, "", roleText)',
        '  set parts to my appendPart(parts, "", titleText)',
        '  if valueText is not titleText then set parts to my appendPart(parts, "Value", valueText)',
        '  if descriptionText is not titleText and descriptionText is not valueText then set parts to my appendPart(parts, "Description", descriptionText)',
        '  set parts to my appendPart(parts, "Placeholder", placeholderText)',
        '  set parts to my appendPart(parts, "Help", helpText)',
        '  set parts to my appendPart(parts, "ID", identifierText)',
        '  return my joinParts(parts)',
        'end describeElement',
        '',
        'on collectTree(elem, depth, treeLines)',
        '  if depth > 9 then return treeLines',
        '  set lineText to my describeElement(elem)',
        '  if lineText is not "" then set end of treeLines to (my indentText(depth)) & lineText',
        '  try',
        '    tell application "System Events"',
        '      set childItems to UI elements of elem',
        '    end tell',
        '    repeat with childElem in childItems',
        '      set nextDepth to depth + 1',
        '      set treeLines to my collectTree(childElem, nextDepth, treeLines)',
        '      if (count of treeLines) > 900 then return treeLines',
        '    end repeat',
        '  end try',
        '  return treeLines',
        'end collectTree',
        '',
        'set collectedLines to {}',
        'tell application "System Events"',
        '  set frontApp to first application process whose frontmost is true',
        '  try',
        '    set rootElem to front window of frontApp',
        '  on error',
        '    set rootElem to frontApp',
        '  end try',
        'end tell',
        'set collectedLines to my collectTree(rootElem, 0, collectedLines)',
        'set oldDelimiters to AppleScript\'s text item delimiters',
        'set AppleScript\'s text item delimiters to linefeed',
        'set outputText to collectedLines as text',
        'set AppleScript\'s text item delimiters to oldDelimiters',
        'return outputText',
    ]);
    return normalizeAccessibilityTree(text);
}
async function captureAccessibilityText() {
    if (process.platform !== 'darwin') {
        return '';
    }
    try {
        const nativeText = await captureAccessibilityTextViaNativeHelper();
        if (nativeText)
            return nativeText;
    }
    catch (error) {
        electron_log_1.default.warn('[Appshot] native accessibility text capture failed', { error: String(error) });
    }
    return captureAccessibilityTextViaAppleScript();
}
function scoreWindowSource(sourceName, context) {
    const name = sourceName.trim().toLocaleLowerCase();
    const title = String(context?.windowTitle || '')
        .trim()
        .toLocaleLowerCase();
    const appName = String(context?.appName || '')
        .trim()
        .toLocaleLowerCase();
    if (!name)
        return 0;
    if (title && name === title)
        return 100;
    if (title && (name.includes(title) || title.includes(name)))
        return 80;
    if (appName && name.includes(appName))
        return 35;
    return 0;
}
async function captureWindowImage(context) {
    const thumbnailSize = { width: 2880, height: 1800 };
    const windowSources = await electron_1.desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize,
        fetchWindowIcons: false,
    });
    const bestWindow = windowSources
        .map(source => ({ source, score: scoreWindowSource(source.name, context) }))
        .filter(item => item.score > 0 && !item.source.thumbnail.isEmpty())
        .sort((a, b) => b.score - a.score)[0]?.source;
    const source = bestWindow ||
        (await electron_1.desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize,
            fetchWindowIcons: false,
        })).find(item => !item.thumbnail.isEmpty());
    if (!source || source.thumbnail.isEmpty()) {
        throw new Error('没有找到可捕获的窗口或屏幕');
    }
    const capturedAt = new Date();
    const dir = await ensureAppshotDir();
    const fileName = `${capturedAt
        .toISOString()
        .replace(/[:.]/g, '-')}-${sanitizeFilePart(context?.appName || source.name)}.png`;
    const imagePath = path.join(dir, fileName);
    await fs.promises.writeFile(imagePath, source.thumbnail.toPNG());
    return {
        imagePath,
        imageUrl: filePathToApiFileUrl(imagePath),
        imageSource: bestWindow ? 'window' : 'screen',
    };
}
async function captureAppshot() {
    const capturedAt = new Date().toISOString();
    if (process.platform !== 'darwin') {
        return {
            success: false,
            capturedAt,
            context: null,
            error: 'Appshot 当前仅支持 macOS',
        };
    }
    const permission = getAppshotPermissionStatus();
    if (!permission.accessibility.granted || !permission.screenCapture.granted) {
        return {
            success: false,
            capturedAt,
            context: null,
            error: '缺少辅助功能或屏幕录制权限',
        };
    }
    const context = await (0, quickBarContext_1.captureFrontmostContext)();
    const [image, text] = await Promise.all([
        captureWindowImage(context),
        captureAccessibilityText().catch(error => {
            electron_log_1.default.warn('[Appshot] accessibility text capture failed', { error: String(error) });
            return '';
        }),
    ]);
    const accessibilityText = formatAccessibilityTreeText(text, context);
    return {
        success: true,
        capturedAt,
        context,
        ...image,
        accessibilityText,
        textPreview: accessibilityText.slice(0, 800),
        textLength: accessibilityText.length,
    };
}
async function openAppshotPermissionSettings(target) {
    if (process.platform !== 'darwin') {
        return;
    }
    const pane = target === 'accessibility' ? 'Privacy_Accessibility' : 'Privacy_ScreenCapture';
    await electron_1.shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
}
async function revealAppBundleInFinder() {
    const appBundlePath = resolveAppBundlePath();
    if (!appBundlePath) {
        return { success: false, error: '当前运行环境不是可拖拽的 macOS 应用包' };
    }
    electron_1.shell.showItemInFolder(appBundlePath);
    return { success: true };
}
function startAppBundleDrag(event) {
    const appBundlePath = resolveAppBundlePath();
    if (!appBundlePath) {
        electron_log_1.default.warn('[Appshot] start app drag ignored: app bundle path unavailable');
        return;
    }
    const icon = resolveDragIconPath();
    if (!icon) {
        electron_log_1.default.warn('[Appshot] start app drag ignored: drag icon unavailable', { appBundlePath });
        return;
    }
    try {
        event.sender.startDrag({
            file: appBundlePath,
            icon,
        });
    }
    catch (error) {
        electron_log_1.default.error('[Appshot] start app drag failed', {
            appBundlePath,
            icon,
            error: String(error),
        });
    }
}
function registerAppshotIpc(ipcMain, options = {}) {
    appshotManagerOptions = options;
    electron_1.app.once('before-quit', stopAppshotHotkeyHelper);
    ipcMain.handle('appshot:get-permission-status', () => getAppshotPermissionStatus());
    ipcMain.handle('appshot:get-settings', () => getAppshotSettings());
    ipcMain.handle('appshot:save-settings', async (_event, params) => {
        const nextSettings = await saveAppshotSettings({
            hotkey: normalizeAppshotHotkey(params?.hotkey),
        });
        await restartAppshotHotkeyHelper();
        return nextSettings;
    });
    ipcMain.handle('appshot:request-accessibility-permission', () => requestAccessibilityPermission());
    ipcMain.handle('appshot:request-screen-capture-permission', () => requestScreenCapturePermission());
    ipcMain.handle('appshot:open-permission-settings', async (_event, params) => {
        const target = params?.target === 'screen-capture' ? 'screen-capture' : 'accessibility';
        await openAppshotPermissionSettings(target);
        return { success: true };
    });
    ipcMain.handle('appshot:reveal-app-bundle', () => revealAppBundleInFinder());
    ipcMain.handle('appshot:capture', () => captureAppshot());
    ipcMain.handle('appshot:start-hotkey-helper', async () => {
        await startAppshotHotkeyHelper();
        return { success: Boolean(hotkeyHelperProcess) };
    });
    ipcMain.on('appshot:start-app-drag', startAppBundleDrag);
}
//# sourceMappingURL=appshotManager.js.map