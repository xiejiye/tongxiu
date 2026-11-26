"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createWebviewBrowserServer = createWebviewBrowserServer;
const node_crypto_1 = require("node:crypto");
const node_http_1 = __importDefault(require("node:http"));
const electron_1 = require("electron");
const ws_1 = require("ws");
const agentCursor_1 = require("../../../shared/browser/agentCursor");
// A tool deadline cannot cancel a native CDP request. Keep its surface fenced
// even after the caller fails, until Chromium has actually restored the page.
const pendingNativeCaptures = new WeakSet();
const captures = new WeakMap();
// A guest's compositor surface cannot reliably grow to a whole document. Capture
// document-coordinate tiles through CDP without scrolling or resizing the page.
async function captureDocumentRegion(contents, clip, viewport, current, captureBeyondViewport = true) {
    const width = captureBeyondViewport ? Math.ceil(clip.width) : Math.floor(clip.width), height = captureBeyondViewport ? Math.ceil(clip.height) : Math.floor(clip.height);
    const outputWidth = Math.ceil(clip.width * clip.scale), outputHeight = Math.ceil(clip.height * clip.scale);
    // Full-document clips are CSS pixels; native CDP uses zoomed document coordinates.
    // Keep the output in CSS pixels, and keep each native tile within the guest surface.
    const zoom = captureBeyondViewport ? contents.getZoomFactor() : 1;
    const stepWidth = Math.floor(viewport.width / zoom), stepHeight = Math.floor(viewport.height / zoom);
    if (![clip.x, clip.y, clip.width, clip.height, clip.scale].every(Number.isFinite) ||
        // Visible-region bounds are checked relative to the viewport by the caller.
        // RTL scrolling can place that valid viewport at a negative document origin.
        (captureBeyondViewport && (clip.x < 0 || clip.y < 0)) ||
        clip.width < 1 ||
        clip.height < 1 ||
        clip.scale <= 0 ||
        !Number.isFinite(zoom) ||
        zoom <= 0 ||
        ![stepWidth, stepHeight].every(n => Number.isSafeInteger(n) && n > 0) ||
        ![clip.x * zoom, clip.y * zoom].every(Number.isFinite) ||
        ![viewport.width, viewport.height].every(n => Number.isSafeInteger(n) && n > 0) ||
        width > 8192 ||
        height > (captureBeyondViewport ? 32768 : 8192) ||
        outputWidth > 8192 ||
        outputHeight > (captureBeyondViewport ? 32768 : 8192) ||
        (captureBeyondViewport &&
            (width * height > 16777216 || outputWidth * outputHeight > 16777216)) ||
        Math.ceil(width / stepWidth) * Math.ceil(height / stepHeight) > 256)
        throw new Error('BROWSER_VIEW_INVALID');
    const deadline = Date.now() + 15000;
    let nativeScale = 1;
    if (!captureBeyondViewport || zoom !== 1) {
        // Preserve native surface resolution, including Retina. Zoomed document
        // clips also need it to avoid a blank edge from fractional-pixel sampling.
        // This frame supplies surface dimensions only; all output pixels come from CDP.
        current();
        let surfaceTimer;
        let surface;
        try {
            surface = await Promise.race([
                contents.capturePage(undefined, { stayHidden: true, stayAwake: true }),
                new Promise((_, reject) => {
                    surfaceTimer = setTimeout(() => reject(new Error('BROWSER_CAPTURE_TIMEOUT')), Math.max(0, deadline - Date.now()));
                }),
            ]);
        }
        finally {
            clearTimeout(surfaceTimer);
        }
        current();
        if (surface.isEmpty())
            throw new Error('BROWSER_VIEW_EMPTY');
        const surfaceScale = surface.getSize().width / viewport.width;
        nativeScale = surfaceScale / (viewport.deviceScaleFactor || surfaceScale);
        if (!Number.isFinite(nativeScale) || nativeScale <= 0)
            throw new Error('BROWSER_VIEW_INVALID');
    }
    const pixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y += stepHeight) {
        for (let x = 0; x < width; x += stepWidth) {
            current();
            if (Date.now() >= deadline)
                throw new Error('BROWSER_CAPTURE_TIMEOUT');
            const tileWidth = Math.min(stepWidth, width - x);
            const tileHeight = Math.min(stepHeight, height - y);
            let timer;
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('BROWSER_CAPTURE_TIMEOUT')), Math.max(0, deadline - Date.now()));
            });
            try {
                let settled = false;
                // Use the guest's root debugger, which owns its emulation settings.
                pendingNativeCaptures.add(contents);
                const shot = Promise.resolve()
                    .then(() => {
                    current();
                    return contents.debugger.sendCommand('Page.captureScreenshot', {
                        format: 'png',
                        fromSurface: true,
                        captureBeyondViewport,
                        clip: {
                            x: (clip.x + x) * zoom,
                            y: (clip.y + y) * zoom,
                            width: tileWidth * zoom,
                            height: tileHeight * zoom,
                            scale: nativeScale,
                        },
                    });
                })
                    .then(value => {
                    settled = true;
                    pendingNativeCaptures.delete(contents);
                    return { value };
                }, error => {
                    settled = true;
                    pendingNativeCaptures.delete(contents);
                    return { error };
                });
                // Hidden guests need frames while CDP waits for its temporary surface.
                // A single wakeup can arrive too early; stop only on CDP completion.
                while (!settled) {
                    current();
                    await Promise.race([
                        shot,
                        contents.capturePage(undefined, { stayHidden: true, stayAwake: true }),
                        timeout,
                    ]);
                    await new Promise(resolve => setImmediate(resolve));
                }
                const result = await Promise.race([shot, timeout]);
                current();
                if ('error' in result)
                    throw result.error;
                const image = electron_1.nativeImage.createFromBuffer(Buffer.from(result.value.data, 'base64'));
                if (image.isEmpty())
                    throw new Error('BROWSER_VIEW_EMPTY');
                // Normalize Retina/device pixels once, before assembling CSS-pixel tiles.
                const bitmap = image
                    .resize({ width: tileWidth, height: tileHeight })
                    .toBitmap({ scaleFactor: 1 });
                if (bitmap.length !== tileWidth * tileHeight * 4)
                    throw new Error('BROWSER_VIEW_INVALID');
                for (let row = 0; row < tileHeight; row++)
                    bitmap.copy(pixels, ((y + row) * width + x) * 4, row * tileWidth * 4, (row + 1) * tileWidth * 4);
            }
            finally {
                clearTimeout(timer);
            }
        }
    }
    return electron_1.nativeImage
        .createFromBitmap(pixels, { width, height })
        .resize({ width: outputWidth, height: outputHeight });
}
function connectPageContext(context, socket, contextId) {
    const targets = new Map();
    const sessions = new Map();
    const cleanup = new Map();
    const targetIds = new Map();
    const browserSessions = new Set();
    const canAccessOpener = new Map();
    const backgroundOverrides = new Map();
    const lifecycleEventsEnabled = new Set();
    // Electron returns PDF bytes; CDP consumers (including unmodified Playwright) read streams.
    // Handles belong to this connection and page session, never to the app-wide IO domain.
    const pdfStreams = new Map();
    let autoAttach = false;
    const send = (message) => {
        if (socket.readyState === ws_1.WebSocket.OPEN)
            socket.send(JSON.stringify(message));
    };
    const info = (contents) => ({
        targetId: targetIds.get(contents) || '',
        type: 'page',
        title: contents.getTitle(),
        url: contents.getURL(),
        attached: true,
        canAccessOpener: canAccessOpener.get(contents) === true,
        ...(context.opener?.(contents) ? { openerId: targetIds.get(context.opener(contents)) } : {}),
        browserContextId: contextId,
    });
    const attach = async (contents) => {
        context.current();
        if (!context.pages().includes(contents))
            throw new Error('BROWSER_TARGET_INVALID');
        if (targetIds.has(contents))
            return;
        if (!contents.debugger.isAttached())
            contents.debugger.attach('1.3');
        const debuggerApi = contents.debugger;
        // Playwright keys its main frame by the real Chromium target ID.
        const { targetInfo } = await contents.debugger.sendCommand('Target.getTargetInfo');
        context.current();
        const targetId = targetInfo.targetId;
        targetIds.set(contents, targetId);
        canAccessOpener.set(contents, targetInfo.canAccessOpener === true);
        const sessionId = (0, node_crypto_1.randomUUID)();
        targets.set(targetId, { contents, sessionId });
        sessions.set(sessionId, { contents });
        const message = (_event, method, params, nativeId) => {
            let parent = sessionId;
            if (nativeId) {
                parent =
                    [...sessions].find(([, s]) => s.contents === contents && s.nativeId === nativeId)?.[0] ||
                        '';
                if (!parent)
                    return;
            }
            if (method === 'Target.attachedToTarget') {
                if (params.targetInfo?.targetId === targetId) {
                    // Explicit attaches to this admitted page have their own native event stream.
                    // The browser-level attach response registers them with the CDP client.
                    if (![...sessions.values()].some(s => s.contents === contents && s.nativeId === params.sessionId))
                        sessions.set((0, node_crypto_1.randomUUID)(), { contents, nativeId: params.sessionId, topLevel: true });
                    return;
                }
                // Child sessions can only originate from this admitted page's debugger.
                const child = (0, node_crypto_1.randomUUID)();
                sessions.set(child, { contents, nativeId: params.sessionId });
                params = { ...params, sessionId: child };
            }
            else if (method === 'Target.detachedFromTarget') {
                const child = [...sessions].find(([, s]) => s.contents === contents && s.nativeId === params.sessionId)?.[0];
                if (!child)
                    return;
                if (sessions.get(child)?.topLevel)
                    parent = sessions.get(child)?.parentId || '';
                sessions.delete(child);
                lifecycleEventsEnabled.delete(child);
                params = { ...params, sessionId: child };
            }
            send({ method, params, ...(parent ? { sessionId: parent } : {}) });
        };
        const destroyed = () => {
            const detached = [...sessions].filter(([, s]) => s.contents === contents && (!s.nativeId || s.topLevel));
            // Never synchronously detach a debugger while Chromium is destroying its guest.
            cleanup.get(contents)?.(false);
            for (const [id, session] of detached)
                send({
                    method: 'Target.detachedFromTarget',
                    params: { sessionId: id, targetId },
                    ...(session.parentId ? { sessionId: session.parentId } : {}),
                });
            send({ method: 'Target.targetDestroyed', params: { targetId } });
        };
        contents.debugger.on('message', message);
        contents.once('destroyed', destroyed);
        cleanup.set(contents, (detach = true) => {
            cleanup.delete(contents);
            targets.delete(targetId);
            targetIds.delete(contents);
            canAccessOpener.delete(contents);
            backgroundOverrides.delete(contents);
            for (const [handle, stream] of pdfStreams)
                if (stream.contents === contents)
                    pdfStreams.delete(handle);
            for (const [id, s] of sessions)
                if (s.contents === contents) {
                    sessions.delete(id);
                    lifecycleEventsEnabled.delete(id);
                }
            debuggerApi.removeListener('message', message);
            contents.removeListener('destroyed', destroyed);
            if (detach && !contents.isDestroyed() && debuggerApi.isAttached())
                debuggerApi.detach();
        });
        send({
            method: 'Target.attachedToTarget',
            params: { sessionId, targetInfo: info(contents), waitingForDebugger: false },
        });
    };
    async function command({ method, params = {}, sessionId }) {
        context.current();
        if (!sessionId || browserSessions.has(sessionId)) {
            if (method.startsWith('Storage.'))
                throw new Error('BROWSER_STORAGE_UNSUPPORTED');
            if (method === 'Browser.grantPermissions' || method === 'Browser.resetPermissions')
                throw new Error('BROWSER_PERMISSIONS_UNSUPPORTED');
            if (method === 'Browser.getVersion')
                return {
                    protocolVersion: '1.3',
                    product: `Chrome/${process.versions.chrome}`,
                    revision: '',
                    userAgent: `Chrome/${process.versions.chrome}`,
                    jsVersion: process.versions.v8,
                };
            if (method === 'Target.setAutoAttach') {
                autoAttach = params.autoAttach === true;
                if (autoAttach)
                    for (const page of context.pages())
                        await attach(page);
                return {};
            }
            if (method === 'Target.getTargetInfo')
                return {
                    targetInfo: { targetId: contextId, type: 'browser', title: '', url: '', attached: true },
                };
            if (method === 'Target.getTargets')
                return { targetInfos: context.pages().map(info) };
            if (method === 'Target.setDiscoverTargets')
                return {};
            if (method === 'Browser.setDownloadBehavior') {
                await context.command('downloadBehavior', params);
                return {};
            }
            if (method === 'Browser.cancelDownload') {
                await context.command('cancelDownload', { id: params.guid });
                return {};
            }
            if (method === 'Target.attachToBrowserTarget') {
                const id = (0, node_crypto_1.randomUUID)();
                browserSessions.add(id);
                return { sessionId: id };
            }
            if (method === 'Target.attachToTarget') {
                const page = targets.get(params.targetId)?.contents;
                if (!page || !context.pages().includes(page))
                    throw new Error('BROWSER_TARGET_INVALID');
                const { sessionId: nativeId } = await page.debugger.sendCommand('Target.attachToTarget', {
                    targetId: params.targetId,
                    flatten: true,
                });
                try {
                    context.current();
                    if (page.isDestroyed() ||
                        !targets.has(params.targetId) ||
                        socket.readyState !== ws_1.WebSocket.OPEN)
                        throw new Error('BROWSER_TARGET_EXPIRED');
                    const id = [...sessions].find(([, s]) => s.contents === page && s.nativeId === nativeId)?.[0] ||
                        (0, node_crypto_1.randomUUID)();
                    sessions.set(id, { contents: page, nativeId, topLevel: true, parentId: sessionId });
                    return { sessionId: id };
                }
                catch (error) {
                    await page.debugger
                        .sendCommand('Target.detachFromTarget', { sessionId: nativeId })
                        .catch(() => { });
                    throw error;
                }
            }
            if (method === 'Target.detachFromTarget') {
                if (!sessions.has(params.sessionId) && !browserSessions.has(params.sessionId))
                    throw new Error('BROWSER_TARGET_INVALID');
                const target = sessions.get(params.sessionId);
                if (target?.nativeId)
                    await target.contents.debugger.sendCommand('Target.detachFromTarget', {
                        sessionId: target.nativeId,
                    });
                sessions.delete(params.sessionId);
                lifecycleEventsEnabled.delete(params.sessionId);
                browserSessions.delete(params.sessionId);
                for (const [handle, stream] of pdfStreams)
                    if (stream.sessionId === params.sessionId)
                        pdfStreams.delete(handle);
                return {};
            }
            if (method === 'Browser.setWindowBounds' &&
                context.pages().some(page => page.id === params.windowId))
                return {};
            if (method === 'Target.closeTarget') {
                const page = targets.get(params.targetId)?.contents;
                if (!page)
                    throw new Error('BROWSER_TARGET_INVALID');
                await context.command('closePage', { id: page.id });
                return { success: true };
            }
            if (method === 'Browser.close') {
                context.dispose();
                return {};
            }
            throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
        }
        const target = sessions.get(sessionId);
        if (!target || !context.pages().includes(target.contents) || target.contents.isDestroyed())
            throw new Error('BROWSER_TARGET_EXPIRED');
        const { contents, nativeId } = target;
        const topLevel = !nativeId || target.topLevel === true;
        if (method.startsWith('IO.') && String(params.handle).startsWith('raccoon-pdf-')) {
            const stream = pdfStreams.get(params.handle);
            if (!stream || stream.sessionId !== sessionId || stream.contents !== contents)
                throw new Error('BROWSER_PDF_STREAM_INVALID');
            if (method === 'IO.close') {
                pdfStreams.delete(params.handle);
                return {};
            }
            if (method !== 'IO.read')
                throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
            const offset = params.offset ?? stream.offset;
            const size = params.size ?? 65536;
            if (!Number.isSafeInteger(offset) ||
                offset < 0 ||
                !Number.isSafeInteger(size) ||
                size < 1 ||
                size > 1048576)
                throw new Error('BROWSER_PDF_STREAM_INVALID');
            const bytes = stream.bytes.subarray(offset, offset + size);
            stream.offset = offset + bytes.length;
            return {
                data: bytes.toString('base64'),
                base64Encoded: true,
                eof: stream.offset >= stream.bytes.length,
            };
        }
        if (method === 'Page.printToPDF' && topLevel) {
            if (params.transferMode &&
                !['ReturnAsStream', 'ReturnAsBase64'].includes(params.transferMode))
                throw new Error('BROWSER_PDF_TRANSFER_UNSUPPORTED');
            if (pdfStreams.size >= 8)
                throw new Error('BROWSER_PDF_STREAM_LIMIT');
            const bytes = await contents.printToPDF({
                landscape: params.landscape,
                displayHeaderFooter: params.displayHeaderFooter,
                headerTemplate: params.headerTemplate,
                footerTemplate: params.footerTemplate,
                printBackground: params.printBackground,
                scale: params.scale,
                pageSize: { width: params.paperWidth ?? 8.5, height: params.paperHeight ?? 11 },
                margins: {
                    top: params.marginTop ?? 0.4,
                    bottom: params.marginBottom ?? 0.4,
                    left: params.marginLeft ?? 0.4,
                    right: params.marginRight ?? 0.4,
                },
                pageRanges: params.pageRanges,
                preferCSSPageSize: params.preferCSSPageSize,
                generateTaggedPDF: params.generateTaggedPDF,
                generateDocumentOutline: params.generateDocumentOutline,
            });
            context.current();
            if (contents.isDestroyed() ||
                !sessions.has(sessionId) ||
                socket.readyState !== ws_1.WebSocket.OPEN)
                throw new Error('BROWSER_TARGET_EXPIRED');
            if (params.transferMode !== 'ReturnAsStream')
                return { data: bytes.toString('base64') };
            const total = [...pdfStreams.values()].reduce((sum, stream) => sum + stream.bytes.length, bytes.length);
            if (pdfStreams.size >= 8 || total > 64 * 1024 * 1024)
                throw new Error('BROWSER_PDF_STREAM_LIMIT');
            const handle = `raccoon-pdf-${(0, node_crypto_1.randomUUID)()}`;
            pdfStreams.set(handle, { contents, sessionId, bytes, offset: 0 });
            return { data: '', stream: handle };
        }
        if (method.startsWith('Browser.') ||
            method.startsWith('Storage.') ||
            method.startsWith('Security.')) {
            if (method === 'Browser.getWindowForTarget')
                return {
                    windowId: contents.id,
                    bounds: { left: 0, top: 0, width: 1280, height: 720, windowState: 'normal' },
                };
            // A webview has no independent native window to resize; device metrics size the page.
            if (method === 'Browser.setWindowBounds' && params.windowId === contents.id)
                return {};
            throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
        }
        if (method.startsWith('Target.')) {
            if (method === 'Target.getTargetInfo' && topLevel)
                return { targetInfo: info(contents) };
            if (method !== 'Target.setAutoAttach')
                throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
            // Discover subframes/workers only; never attach another top-level app page.
            params = { ...params, filter: [{ type: 'page', exclude: true }, {}] };
        }
        if (method === 'Page.navigate')
            await context.command('validateUrl', { url: params.url });
        if (method === 'Page.navigate' &&
            topLevel &&
            contents.getType() === 'webview' &&
            params.url === 'about:blank' &&
            (!params.frameId || params.frameId === targetIds.get(contents))) {
            // Electron completes blank guest navigations without emitting CDP DOMContentLoaded/load.
            // Wait for native completion, then replay Chromium's real lifecycle state for this loader.
            await contents.loadURL('about:blank');
            context.current();
            if (lifecycleEventsEnabled.has(sessionId))
                await contents.debugger.sendCommand('Page.setLifecycleEventsEnabled', { enabled: true }, nativeId);
            const { frameTree } = await contents.debugger.sendCommand('Page.getFrameTree');
            context.current();
            return { frameId: frameTree.frame.id, loaderId: frameTree.frame.loaderId };
        }
        if (method === 'Page.close')
            return context.command('closePage', { id: contents.id });
        if (method === 'Page.reload' && topLevel) {
            // CDP reload on an Electron webview can reload its embedder instead of the guest.
            if (params.scriptToEvaluateOnLoad || params.loaderId)
                throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
            if (params.ignoreCache)
                contents.reloadIgnoringCache();
            else
                contents.reload();
            return {};
        }
        if (topLevel &&
            (method === 'Emulation.setDeviceMetricsOverride' ||
                method === 'Emulation.clearDeviceMetricsOverride')) {
            const result = await context.command('deviceMetrics', {
                id: contents.id,
                metrics: method === 'Emulation.setDeviceMetricsOverride' ? params : undefined,
            });
            return result;
        }
        if (method === 'Page.captureScreenshot' && topLevel) {
            if (pendingNativeCaptures.has(contents))
                throw new Error('BROWSER_CAPTURE_BUSY');
            // Capture the actual emulated viewport, which can exceed the visible sidebar surface.
            const { cssVisualViewport, visualViewport } = await contents.debugger.sendCommand('Page.getLayoutMetrics');
            const origin = cssVisualViewport || visualViewport;
            const viewport = await context.command('captureViewport', { id: contents.id });
            const captureBeyondViewport = params.captureBeyondViewport === true && !!params.clip;
            let clip = params.clip || { x: origin.pageX, y: origin.pageY, ...viewport, scale: 1 };
            let viewportCrop;
            if (!captureBeyondViewport) {
                const x = clip.x - origin.pageX, y = clip.y - origin.pageY;
                if (![x, y, clip.width, clip.height, clip.scale].every(Number.isFinite) ||
                    x < 0 ||
                    y < 0 ||
                    clip.width < 1 ||
                    clip.height < 1 ||
                    clip.scale <= 0 ||
                    clip.width * clip.scale > 8192 ||
                    clip.height * clip.scale > 8192)
                    throw new Error('BROWSER_VIEW_INVALID');
                if (x + clip.width > viewport.width || y + clip.height > viewport.height)
                    throw new Error('BROWSER_FULL_PAGE_CAPTURE_UNSUPPORTED');
                // Keep the existing visible-surface crop contract. CDP's document origin
                // follows browser zoom; relative viewport pixels retain integer cropping.
                const zoom = contents.getZoomFactor();
                clip = {
                    ...clip,
                    x: origin.pageX * zoom + Math.floor(x),
                    y: origin.pageY * zoom + Math.floor(y),
                };
                if (origin.pageX < 0 && params.clip) {
                    // Narrow native clips can shift an RTL guest's scroll origin. Capture
                    // the unchanged viewport through CDP, then crop its validated pixels.
                    viewportCrop = {
                        x: Math.floor(x),
                        y: Math.floor(y),
                        width: Math.floor(clip.width),
                        height: Math.floor(clip.height),
                    };
                    clip = {
                        x: origin.pageX * zoom,
                        y: origin.pageY * zoom,
                        width: viewport.width,
                        height: viewport.height,
                        scale: 1,
                    };
                }
            }
            const override = backgroundOverrides.get(contents);
            if (override === undefined)
                await contents.debugger.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
                    color: { r: 255, g: 255, b: 255, a: 1 },
                });
            let image;
            const captureId = (0, node_crypto_1.randomUUID)();
            try {
                // Suppress only our feedback, including markers created by concurrent input.
                // Tokens keep overlapping captures and navigation cleanup independent.
                await contents.executeJavaScript(`(async () => {
            (${agentCursor_1.agentCursorScript.toString()})(null, undefined, ${JSON.stringify({ id: captureId, hidden: true })});
            // The capture reads the compositor surface, not just the current DOM.
            // Hidden guests may stop animation frames, so bound the repaint wait.
            await new Promise(resolve => {
              const timer = setTimeout(resolve, 100);
              requestAnimationFrame(() => requestAnimationFrame(() => {
                clearTimeout(timer);
                resolve();
              }));
            });
          })()`);
                image = await captureDocumentRegion(contents, clip, viewport, () => {
                    context.current();
                    if (contents.isDestroyed() || !context.pages().includes(contents))
                        throw new Error('BROWSER_TARGET_EXPIRED');
                }, captureBeyondViewport);
                if (viewportCrop)
                    image = image.crop(viewportCrop).resize({
                        width: Math.ceil(params.clip.width * params.clip.scale),
                        height: Math.ceil(params.clip.height * params.clip.scale),
                    });
            }
            finally {
                if (!contents.isDestroyed())
                    await contents
                        .executeJavaScript(`window.__raccoonAgentCursor?.(null, undefined, ${JSON.stringify({ id: captureId, hidden: false })})`)
                        .catch(() => { });
                if (override === undefined && !contents.isDestroyed())
                    await contents.debugger
                        .sendCommand('Emulation.setDefaultBackgroundColorOverride', {})
                        .catch(() => { });
            }
            context.current();
            if (image.isEmpty())
                throw new Error('BROWSER_VIEW_EMPTY');
            let captured = image;
            if (params.format && !['png', 'jpeg'].includes(params.format))
                throw new Error('BROWSER_CAPTURE_FORMAT_UNSUPPORTED');
            if (override === undefined || params.format === 'jpeg') {
                // A guest surface omits the embedder's white backing. Composite premultiplied BGRA
                // onto white so ordinary screenshots keep the same readable background as the panel.
                const size = captured.getSize();
                const pixels = captured.toBitmap({ scaleFactor: 1 });
                if (pixels.length !== size.width * size.height * 4)
                    throw new Error('BROWSER_VIEW_INVALID');
                for (let offset = 0; offset < pixels.length; offset += 4) {
                    const white = 255 - pixels[offset + 3];
                    pixels[offset] = Math.min(255, pixels[offset] + white);
                    pixels[offset + 1] = Math.min(255, pixels[offset + 1] + white);
                    pixels[offset + 2] = Math.min(255, pixels[offset + 2] + white);
                    pixels[offset + 3] = 255;
                }
                captured = electron_1.nativeImage.createFromBitmap(pixels, size);
            }
            return {
                data: (params.format === 'jpeg'
                    ? captured.toJPEG(params.quality ?? 80)
                    : captured.toPNG()).toString('base64'),
            };
        }
        if (method.startsWith('Input.')) {
            if (![
                'Input.dispatchMouseEvent',
                'Input.dispatchKeyEvent',
                'Input.insertText',
                'Input.dispatchTouchEvent',
                'Input.setInterceptDrags',
                'Input.dispatchDragEvent',
                'Input.cancelDragging',
            ].includes(method))
                throw new Error('BROWSER_CDP_METHOD_UNSUPPORTED');
            await contents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }, nativeId);
            context.current();
            // Only agent CDP input reaches here; ordinary user mouse movement is untouched.
            if (topLevel) {
                const point = method === 'Input.dispatchMouseEvent' &&
                    Number.isFinite(params.x) &&
                    Number.isFinite(params.y)
                    ? JSON.stringify({ x: params.x, y: params.y, pressed: params.type === 'mousePressed' })
                    : ['Input.insertText', 'Input.dispatchKeyEvent'].includes(method)
                        ? `(() => {
                let e = document.activeElement;
                while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
                if (!e || e === document.body || e === document.documentElement) return null;
                const r = e.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
              })()`
                        : 'null';
                if (point !== 'null') {
                    await contents
                        .executeJavaScript(`(${agentCursor_1.agentCursorScript.toString()})(${point})`)
                        .catch(() => { });
                    context.current();
                }
            }
            if (method === 'Input.insertText' && topLevel) {
                if (typeof params.text !== 'string' || params.text.length > 16384)
                    throw new Error('BROWSER_INPUT_INVALID');
                const editable = await contents.executeJavaScript(`(() => {
          let e = document.activeElement;
          while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
          return !!e && (e.tagName === 'IFRAME' || e.isContentEditable ||
            (!e.disabled && !e.readOnly && (e.tagName === 'TEXTAREA' ||
              (e.tagName === 'INPUT' && !['button','submit','reset','checkbox','radio','range','color','file','hidden','image'].includes(e.type)))));
        })()`);
                context.current();
                if (!editable)
                    throw new Error('BROWSER_INPUT_TARGET_INVALID');
                // Electron guest widgets need their native text-input path after a user focus change.
                // This preserves Chromium editing/IME events without assigning DOM values or raising a window.
                await contents.insertText(params.text);
                context.current();
                return {};
            }
        }
        if (method === 'Emulation.setDefaultBackgroundColorOverride' && topLevel) {
            if (params.color === undefined)
                backgroundOverrides.delete(contents);
            else
                backgroundOverrides.set(contents, params.color);
        }
        const result = await contents.debugger.sendCommand(method, params, nativeId);
        context.current();
        if (method === 'Runtime.runIfWaitingForDebugger' && topLevel)
            await context.command('resumePage', { id: contents.id });
        if (method === 'Page.setLifecycleEventsEnabled' && topLevel) {
            if (params.enabled)
                lifecycleEventsEnabled.add(sessionId);
            else
                lifecycleEventsEnabled.delete(sessionId);
        }
        return result;
    }
    const offPage = context.onPage?.(page => {
        if (autoAttach)
            void attach(page).catch(() => socket.close(1011));
    });
    const offDownload = context.onDownload?.(event => send(event));
    socket.on('message', data => {
        let message;
        try {
            message = JSON.parse(String(data));
            if (!Number.isSafeInteger(message.id) || typeof message.method !== 'string')
                throw new Error();
        }
        catch {
            socket.close(1008);
            return;
        }
        // CDP temporarily changes the guest surface. Keep overlapping captures from
        // observing each other's temporary state, including ordinary capturePage.
        const captureTarget = message.method === 'Page.captureScreenshot'
            ? sessions.get(message.sessionId || '')?.contents
            : undefined;
        const operation = captureTarget
            ? (captures.get(captureTarget) || Promise.resolve())
                .catch(() => { })
                .then(() => command(message))
            : command(message);
        if (captureTarget) {
            captures.set(captureTarget, operation);
            void operation
                .finally(() => {
                if (captures.get(captureTarget) === operation)
                    captures.delete(captureTarget);
            })
                .catch(() => { });
        }
        void operation.then(result => send({
            id: message.id,
            result,
            ...(message.sessionId ? { sessionId: message.sessionId } : {}),
        }), error => send({
            id: message.id,
            error: {
                code: -32000,
                // Preserve only our machine-readable boundaries, never raw native errors/paths.
                message: `${error instanceof Error && /^BROWSER_[A-Z_]+$/.test(error.message) ? error.message : 'BROWSER_COMMAND_REJECTED'}: ${message.method}`,
            },
            ...(message.sessionId ? { sessionId: message.sessionId } : {}),
        }));
    });
    socket.once('close', () => {
        offPage?.();
        offDownload?.();
        for (const release of [...cleanup.values()])
            release();
    });
    return {
        dispose() {
            offPage?.();
            offDownload?.();
            for (const release of [...cleanup.values()])
                release();
        },
        async createPage() {
            const page = await context.createPage();
            context.current();
            if (autoAttach)
                await attach(page);
            return { id: page.id, url: page.getURL() };
        },
    };
}
async function createWebviewBrowserServer(options) {
    const jobs = new Map();
    const wss = new ws_1.WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
    let port = 0;
    let closed = false;
    const retire = (id, force = false) => {
        const job = jobs.get(id);
        if (!job)
            return;
        jobs.delete(id);
        clearTimeout(job.expiry);
        job.bridge?.dispose();
        if (force)
            job.socket?.terminate();
        else
            job.socket?.close();
        job.context.dispose();
    };
    // Allow initial CDP attachment and short reconnects, but bound abandoned capabilities.
    const expireDisconnected = (id) => {
        const job = jobs.get(id);
        if (!job || closed)
            return;
        clearTimeout(job.expiry);
        job.expiry = setTimeout(() => {
            if (jobs.get(id) === job && !job.socket)
                retire(id);
        }, 30_000);
        job.expiry.unref();
    };
    const server = node_http_1.default.createServer(async (request, response) => {
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'no-store');
        try {
            if (closed || request.method !== 'POST' || request.headers.origin)
                throw new Error();
            const id = request.url?.startsWith('/job/') ? request.url.slice(5) : '';
            const auth = id ? options.auth(id, port) : options.key;
            if (request.headers.authorization !== `Bearer ${auth}`)
                throw new Error();
            let body = '';
            for await (const chunk of request) {
                body += chunk.toString();
                // Screenshot scaling transfers an authenticated image; bound it like the CDP socket.
                if (body.length > 16 * 1024 * 1024)
                    throw new Error();
            }
            const { method, params = {} } = JSON.parse(body);
            let result;
            if (request.url === '/new' && method === 'create') {
                if (jobs.size >= 32)
                    throw new Error();
                const id = (0, node_crypto_1.randomUUID)();
                const viewer = options.descriptor(id, port);
                const context = options.create(viewer, params);
                jobs.set(id, { context });
                expireDisconnected(id);
                result = {
                    endpoint: `ws://127.0.0.1:${port}/cdp/${id}`,
                    auth: options.auth(id, port),
                    viewer,
                    downloadsPath: context.downloadsPath?.(),
                };
            }
            else {
                const job = jobs.get(id);
                if (!job)
                    throw new Error();
                if (method === 'close') {
                    retire(id);
                    result = {};
                }
                else if (method === 'newPage') {
                    job.context.current();
                    if (!job.bridge)
                        throw new Error();
                    result = await job.bridge.createPage();
                }
                else if (method === 'bind') {
                    job.context.current();
                    if (!options.bind)
                        throw new Error('BROWSER_BINDING_UNSUPPORTED');
                    await options.bind(options.descriptor(id, port), params.binding);
                    job.context.current();
                    result = {};
                }
                else {
                    job.context.current();
                    if (method === 'resizeScreenshot') {
                        if (typeof params.data !== 'string' ||
                            !Number.isFinite(params.scale) ||
                            params.scale <= 0 ||
                            !['png', 'jpeg'].includes(params.type))
                            throw new Error('BROWSER_CAPTURE_FORMAT_UNSUPPORTED');
                        const image = electron_1.nativeImage.createFromBuffer(Buffer.from(params.data, 'base64'));
                        if (image.isEmpty())
                            throw new Error('BROWSER_VIEW_EMPTY');
                        const size = image.getSize();
                        const width = Math.max(1, Math.round(size.width * params.scale));
                        const height = Math.max(1, Math.round(size.height * params.scale));
                        if (width > 8192 || height > 8192)
                            throw new Error('BROWSER_VIEW_INVALID');
                        const resized = image.resize({ width, height, quality: 'best' });
                        result = {
                            data: (params.type === 'jpeg'
                                ? resized.toJPEG(params.quality ?? 80)
                                : resized.toPNG()).toString('base64'),
                        };
                    }
                    else
                        result = await job.context.command(method, params);
                }
            }
            response.end(JSON.stringify({ result }));
        }
        catch {
            response.writeHead(400);
            response.end('{"error":"BROWSER_HOST_REQUEST_REJECTED"}');
        }
    });
    server.on('upgrade', (request, socket, head) => {
        const id = request.url?.startsWith('/cdp/') ? request.url.slice(5) : '';
        const job = jobs.get(id);
        try {
            if (closed ||
                request.headers.origin ||
                !job ||
                job.socket ||
                request.headers.authorization !== `Bearer ${options.auth(id, port)}`)
                throw new Error();
            job.context.current();
            wss.handleUpgrade(request, socket, head, ws => {
                clearTimeout(job.expiry);
                job.socket = ws;
                job.bridge = connectPageContext(job.context, ws, id);
                ws.once('close', () => {
                    job.socket = undefined;
                    job.bridge = undefined;
                    expireDisconnected(id);
                });
            });
        }
        catch {
            socket.destroy();
        }
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    port = server.address().port;
    return {
        port,
        close() {
            if (closed)
                return;
            closed = true;
            for (const id of jobs.keys())
                retire(id, true);
            wss.close();
            server.closeAllConnections();
            server.close();
        },
    };
}
//# sourceMappingURL=webviewBrowserHost.js.map