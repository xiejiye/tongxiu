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
exports.DESKTOP_RENDERER_URL = exports.DESKTOP_SHELL_URL = exports.APP_PROTOCOL_PROBE_URL = exports.APP_PROTOCOL_ORIGIN = exports.APP_PROTOCOL_HOST = exports.APP_PROTOCOL_SCHEME = void 0;
exports.resolveSettingsWindowUrl = resolveSettingsWindowUrl;
exports.resolveAppProtocolAssetPath = resolveAppProtocolAssetPath;
exports.resolveLegacyWorkspaceRedirectUrl = resolveLegacyWorkspaceRedirectUrl;
exports.resolveAppProtocolPublicAssetPath = resolveAppProtocolPublicAssetPath;
exports.resolveDesktopTeamServicePath = resolveDesktopTeamServicePath;
exports.shouldRunAppProtocolProbe = shouldRunAppProtocolProbe;
exports.shouldUseDesktopRendererAsMain = shouldUseDesktopRendererAsMain;
exports.resolveMainRendererUrl = resolveMainRendererUrl;
exports.registerAppProtocolHandler = registerAppProtocolHandler;
exports.runAppProtocolProbe = runAppProtocolProbe;
exports.runDesktopShellProbe = runDesktopShellProbe;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const mime_types_1 = __importDefault(require("mime-types"));
const localApi_1 = require("./localApi");
const desktopOnlineExportProxy_1 = require("../../../src/lib/server/desktopOnlineExportProxy");
const teamServiceProxy_1 = require("../../../src/lib/server/teamServiceProxy");
exports.APP_PROTOCOL_SCHEME = 'app';
exports.APP_PROTOCOL_HOST = 'raccoon';
exports.APP_PROTOCOL_ORIGIN = `${exports.APP_PROTOCOL_SCHEME}://${exports.APP_PROTOCOL_HOST}`;
exports.APP_PROTOCOL_PROBE_URL = `${exports.APP_PROTOCOL_ORIGIN}/__probe/`;
exports.DESKTOP_SHELL_URL = `${exports.APP_PROTOCOL_ORIGIN}/`;
exports.DESKTOP_RENDERER_URL = `${exports.APP_PROTOCOL_ORIGIN}/local-agent/`;
function resolveSettingsWindowUrl({ route = '/electron-settings', staticRendererEnabled, mainAppOrigin, localDesktopOrigin, }) {
    const targetRoute = route.startsWith('/electron-settings') ? route : '/electron-settings';
    const origin = staticRendererEnabled ? exports.APP_PROTOCOL_ORIGIN : mainAppOrigin || localDesktopOrigin;
    return `${origin.replace(/\/+$/, '')}${targetRoute}`;
}
const APP_PROTOCOL_PROBE_ASSET_PATHS = new Map([
    ['/__probe', 'index.html'],
    ['/__probe/', 'index.html'],
    ['/__probe/index.html', 'index.html'],
    ['/__probe/probe.js', 'probe.js'],
    ['/__probe/probe.json', 'probe.json'],
]);
const TEAM_SERVICE_API_PREFIX = '/api/team-service/';
const ERROR_FEEDBACK_API_PATH = '/api/error-feedback';
function resolveContainedAssetPath(root, relativePath) {
    const normalizedRoot = path_1.default.resolve(root);
    const candidate = path_1.default.resolve(normalizedRoot, relativePath);
    if (candidate === normalizedRoot || candidate.startsWith(`${normalizedRoot}${path_1.default.sep}`)) {
        return candidate;
    }
    return null;
}
function resolveAppProtocolAssetPath(requestUrl, { probeAssetsRoot, rendererAssetsRoot }) {
    let url;
    try {
        url = new URL(requestUrl);
    }
    catch {
        return null;
    }
    if (url.protocol !== `${exports.APP_PROTOCOL_SCHEME}:` || url.hostname !== exports.APP_PROTOCOL_HOST) {
        return null;
    }
    const probeRelativePath = APP_PROTOCOL_PROBE_ASSET_PATHS.get(url.pathname);
    if (probeRelativePath) {
        return path_1.default.join(probeAssetsRoot, probeRelativePath);
    }
    if (url.pathname.startsWith('/__probe')) {
        return null;
    }
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(url.pathname);
    }
    catch {
        return null;
    }
    if (decodedPath.includes('\0'))
        return null;
    let relativePath = decodedPath.replace(/^\/+/, '');
    // Next static export uses files such as /workspace/index.txt for client-side
    // navigation. Only collapse extensionless legacy routes; real assets must
    // keep their exact path or Next falls back to a full document navigation.
    if (!path_1.default.posix.extname(relativePath)) {
        if (relativePath.startsWith('workspace/')) {
            relativePath = 'workspace/';
        }
        else if (relativePath.startsWith('chat-history/') && relativePath !== 'chat-history/') {
            relativePath = 'analysis/';
        }
        else if (relativePath.startsWith('chat/')) {
            relativePath = 'chat/';
        }
        else if (relativePath.startsWith('ppt/')) {
            relativePath = 'ppt/';
        }
        else if (relativePath.startsWith('schedule/')) {
            relativePath = 'schedule/';
        }
    }
    if (!relativePath || relativePath.endsWith('/')) {
        relativePath = `${relativePath}index.html`;
    }
    else if (!path_1.default.posix.extname(relativePath)) {
        relativePath = `${relativePath}/index.html`;
    }
    return resolveContainedAssetPath(rendererAssetsRoot, relativePath);
}
function resolveLegacyWorkspaceRedirectUrl(requestUrl) {
    let url;
    try {
        url = new URL(requestUrl);
    }
    catch {
        return null;
    }
    if (url.protocol !== `${exports.APP_PROTOCOL_SCHEME}:` || url.hostname !== exports.APP_PROTOCOL_HOST) {
        return null;
    }
    const match = url.pathname.match(/^\/workspace\/([^/]+)\/([^/]+)\/?$/);
    if (!match)
        return null;
    const params = new URLSearchParams(url.search);
    params.set('workspaceId', decodeURIComponent(match[1]));
    params.set('documentId', decodeURIComponent(match[2]));
    return `${exports.APP_PROTOCOL_ORIGIN}/workspace?${params.toString()}`;
}
function resolveAppProtocolPublicAssetPath(requestUrl, { publicAssetsRoot }) {
    let url;
    try {
        url = new URL(requestUrl);
    }
    catch {
        return null;
    }
    if (url.protocol !== `${exports.APP_PROTOCOL_SCHEME}:` ||
        url.hostname !== exports.APP_PROTOCOL_HOST ||
        url.pathname.startsWith('/__probe') ||
        url.pathname.startsWith('/_next/')) {
        return null;
    }
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(url.pathname);
    }
    catch {
        return null;
    }
    if (decodedPath.includes('\0') || !path_1.default.posix.extname(decodedPath)) {
        return null;
    }
    return resolveContainedAssetPath(publicAssetsRoot, decodedPath.replace(/^\/+/, ''));
}
function resolveDesktopTeamServicePath(requestUrl) {
    let url;
    try {
        url = new URL(requestUrl);
    }
    catch {
        return null;
    }
    if (url.protocol !== `${exports.APP_PROTOCOL_SCHEME}:` ||
        url.hostname !== exports.APP_PROTOCOL_HOST ||
        !url.pathname.startsWith(TEAM_SERVICE_API_PREFIX)) {
        return null;
    }
    try {
        const encodedSegments = url.pathname.slice(TEAM_SERVICE_API_PREFIX.length).split('/');
        if (encodedSegments.some(segment => !segment))
            return null;
        return encodedSegments.map(segment => decodeURIComponent(segment));
    }
    catch {
        return null;
    }
}
function shouldRunAppProtocolProbe(isPackaged, configuredValue = process.env.RACCOON_APP_PROTOCOL_PROBE) {
    if (configuredValue === 'true')
        return true;
    if (configuredValue === 'false')
        return false;
    return !isPackaged;
}
function shouldUseDesktopRendererAsMain(configuredValue = process.env.RACCOON_USE_DESKTOP_RENDERER) {
    return configuredValue !== 'false';
}
function resolveMainRendererUrl(nextAppUrl, configuredValue = process.env.RACCOON_USE_DESKTOP_RENDERER) {
    return shouldUseDesktopRendererAsMain(configuredValue) ? exports.DESKTOP_RENDERER_URL : nextAppUrl;
}
function isAppProtocolProbeResult(value) {
    if (!value || typeof value !== 'object')
        return false;
    const result = value;
    return (result.origin === exports.APP_PROTOCOL_ORIGIN &&
        result.scriptLoaded === true &&
        result.fetchSupported === true &&
        result.localStorageSupported === true &&
        typeof result.cookieSupported === 'boolean');
}
function isDesktopShellProbeResult(value) {
    if (!value || typeof value !== 'object')
        return false;
    const result = value;
    return (result.origin === exports.APP_PROTOCOL_ORIGIN &&
        result.hydrated === true &&
        result.electronBridge === true &&
        typeof result.hasAccessToken === 'boolean');
}
async function createAppProtocolResponse(request, roots) {
    const requestPathname = new URL(request.url).pathname;
    const teamServicePath = resolveDesktopTeamServicePath(request.url);
    if (teamServicePath) {
        return (0, teamServiceProxy_1.proxyTeamServiceRequest)(request, teamServicePath);
    }
    if ((0, localApi_1.isDesktopLocalApiRequest)(request.url)) {
        const localResponse = await (0, localApi_1.handleDesktopLocalApiRequest)(request);
        if (localResponse) {
            return localResponse;
        }
    }
    if (requestPathname === ERROR_FEEDBACK_API_PATH) {
        if (request.method !== 'POST') {
            return Response.json({ error: '问题反馈接口仅支持 POST 请求' }, { status: 405, headers: { Allow: 'POST' } });
        }
        // 反馈 Route 原本由本地 Next 服务执行。静态桌面壳不再启动 Next，
        // 因此在主进程中延迟加载同一个标准 Request/Response handler。
        // 延迟加载也确保 .env.electron 已在 electron/main.ts 中完成初始化。
        const { POST } = await Promise.resolve().then(() => __importStar(require('../../../src/app/api/error-feedback/route')));
        return POST(request);
    }
    const onlineExportResponse = await (0, desktopOnlineExportProxy_1.proxyDesktopOnlineExportRequest)(request, requestPathname);
    if (onlineExportResponse) {
        return onlineExportResponse;
    }
    if (requestPathname.startsWith('/api/')) {
        return Response.json({
            code: 'DESKTOP_LOCAL_API_NOT_FOUND',
            message: '当前桌面客户端未提供此本地接口',
        }, { status: 404 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', {
            status: 405,
            headers: { Allow: 'GET, HEAD' },
        });
    }
    const workspaceRedirectUrl = resolveLegacyWorkspaceRedirectUrl(request.url);
    if (workspaceRedirectUrl) {
        return Response.redirect(workspaceRedirectUrl, 302);
    }
    const rendererAssetPath = resolveAppProtocolAssetPath(request.url, roots);
    if (!rendererAssetPath) {
        return new Response('Not found', { status: 404 });
    }
    const readAsset = async (assetPath) => {
        if (request.method === 'HEAD') {
            await fs_1.default.promises.access(assetPath, fs_1.default.constants.R_OK);
            return null;
        }
        return fs_1.default.promises.readFile(assetPath);
    };
    try {
        let assetPath = rendererAssetPath;
        let body;
        try {
            body = await readAsset(assetPath);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw error;
            }
            const publicAssetPath = resolveAppProtocolPublicAssetPath(request.url, roots);
            if (!publicAssetPath) {
                throw error;
            }
            assetPath = publicAssetPath;
            body = await readAsset(assetPath);
        }
        const isProbeAsset = new URL(request.url).pathname.startsWith('/__probe');
        const responseBody = body ? Uint8Array.from(body).buffer : null;
        return new Response(responseBody, {
            headers: {
                'Cache-Control': 'no-store',
                'Content-Security-Policy': isProbeAsset
                    ? "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'"
                    : "default-src 'self'; script-src 'self' 'unsafe-inline' https://o.alicdn.com https://g.alicdn.com https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js; style-src 'self' 'unsafe-inline' https://g.alicdn.com; connect-src 'self' blob: https: wss: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*; img-src 'self' data: blob: scenario-cache: https: http://127.0.0.1:* http://localhost:*; media-src 'self' data: blob: https: http://127.0.0.1:* http://localhost:*; font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' data: blob: scenario-cache: https: http://127.0.0.1:* http://localhost:*; object-src 'none'; base-uri 'none'",
                'Content-Type': mime_types_1.default.lookup(assetPath) || 'application/octet-stream',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    }
    catch (error) {
        if (error.code === 'ENOENT') {
            return new Response('Not found', { status: 404 });
        }
        return new Response('Failed to read app resource', { status: 500 });
    }
}
function registerAppProtocolHandler(roots) {
    const resolvedRoots = {
        probeAssetsRoot: roots?.probeAssetsRoot ||
            path_1.default.join(electron_1.app.getAppPath(), 'electron', 'public', 'app-protocol-probe'),
        rendererAssetsRoot: roots?.rendererAssetsRoot || path_1.default.join(electron_1.app.getAppPath(), 'build', 'desktop-renderer'),
        publicAssetsRoot: roots?.publicAssetsRoot || path_1.default.join(electron_1.app.getAppPath(), 'public'),
    };
    electron_1.protocol.handle(exports.APP_PROTOCOL_SCHEME, request => createAppProtocolResponse(request, resolvedRoots));
    return resolvedRoots;
}
async function runAppProtocolProbe() {
    const probeWindow = new electron_1.BrowserWindow({
        show: false,
        width: 480,
        height: 320,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    try {
        await probeWindow.loadURL(exports.APP_PROTOCOL_PROBE_URL);
        const result = (await probeWindow.webContents.executeJavaScript('window.__RACCOON_APP_PROTOCOL_PROBE__', true));
        if (!isAppProtocolProbeResult(result)) {
            throw new Error(`app protocol probe failed: ${JSON.stringify(result)}`);
        }
        return result;
    }
    finally {
        if (!probeWindow.isDestroyed()) {
            probeWindow.destroy();
        }
    }
}
async function runDesktopShellProbe(preloadPath) {
    const probeWindow = new electron_1.BrowserWindow({
        show: false,
        width: 640,
        height: 480,
        webPreferences: {
            preload: preloadPath,
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    try {
        await probeWindow.loadURL(exports.DESKTOP_SHELL_URL);
        const result = (await probeWindow.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const timer = setInterval(() => {
          if (window.__RACCOON_DESKTOP_SHELL_READY__) {
            clearInterval(timer);
            resolve(window.__RACCOON_DESKTOP_SHELL_READY__);
            return;
          }
          if (Date.now() - startedAt > 10000) {
            clearInterval(timer);
            reject(new Error('desktop shell hydration timed out'));
          }
        }, 50);
      })`, true));
        if (!isDesktopShellProbeResult(result)) {
            throw new Error(`desktop shell probe failed: ${JSON.stringify(result)}`);
        }
        return result;
    }
    finally {
        if (!probeWindow.isDestroyed()) {
            probeWindow.destroy();
        }
    }
}
//# sourceMappingURL=appProtocol.js.map