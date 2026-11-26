"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerEmbeddedBrowser = registerEmbeddedBrowser;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const browserDownloads_1 = require("./browserDownloads");
const browserUrl_1 = require("./browserUrl");
const agentCursor_1 = require("../../../../shared/browser/agentCursor");
const artifacts_1 = require("../../../../shared/client/artifacts");
const embeddedBrowser_1 = require("../../../../shared/client/embeddedBrowser");
const agentBrowserSessions_1 = require("../../browser/agentBrowserSessions");
const artifactPreview_1 = require("../artifacts/artifactPreview");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
// Mirrors certificate exceptions for warning display only; never grants network access.
// Keep markers with the native session, including across tab recreation/account switching.
const certificateExceptionOrigins = new WeakMap();
// In-memory only: account sessions share exact site/certificate/error consent across tabs.
const certificateGrants = new WeakMap();
function hasCertificateException(ses, url) {
    try {
        const parsed = new URL(url);
        return (parsed.protocol === 'https:' &&
            !!ses &&
            !!certificateExceptionOrigins.get(ses)?.has(parsed.origin));
    }
    catch {
        return false;
    }
}
const MAX_TABS = 32;
const PAGE_LOAD_TIMEOUT_MS = 60_000;
const OVERRIDABLE_CERTIFICATE_ERRORS = new Set([
    'net::ERR_CERT_AUTHORITY_INVALID',
    'net::ERR_CERT_COMMON_NAME_INVALID',
    'net::ERR_CERT_DATE_INVALID',
]);
/** Keep credentials, paths, queries, fragments and raw Error messages out of exported logs. */
function logLoadFailure(page, source, url, code, description) {
    let origin = '[redacted]';
    try {
        const parsed = new URL(url);
        if (['http:', 'https:'].includes(parsed.protocol))
            origin = parsed.origin;
    }
    catch {
        // Invalid and local artifact URLs must not expose their raw contents.
    }
    electron_log_1.default.warn('[EmbeddedBrowser] load failed', {
        tabId: page.tab.id,
        source,
        origin,
        errorCode: typeof code === 'number' && Number.isFinite(code) ? code : undefined,
        errorName: typeof description === 'string'
            ? description.match(/\bERR_[A-Z0-9_]+\b/)?.[0] || 'UNKNOWN'
            : 'UNKNOWN',
    });
}
function syncPageViewport(page) {
    if (!page.deviceMetrics || !page.guest || page.guest.isDestroyed())
        return;
    // The panel owns presentation size; explicit Agent emulation owns page layout size.
    return page.guest.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        ...page.viewport,
        ...page.deviceMetrics,
    });
}
const ZOOM_FACTORS = [
    0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5,
];
const FAVICON_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+=*$/;
async function loadFavicon(ses, url, referrer) {
    if (url.length > 98304)
        return;
    const init = {
        signal: AbortSignal.timeout(5000),
        credentials: 'include',
        referrer,
        referrerPolicy: 'origin',
    };
    const response = await (url.startsWith('data:') ? fetch(url, init) : ses.fetch(url, init));
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok ||
        !mime ||
        !FAVICON_DATA_URL.test(`data:${mime};base64,AA==`) ||
        !response.body) {
        await response.body?.cancel();
        return;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > 65536)
                return;
            chunks.push(value);
        }
        if (size)
            return `data:${mime};base64,${Buffer.concat(chunks).toString('base64')}`;
    }
    finally {
        await reader.cancel();
    }
}
/** User and Agent tabs share account storage; page ownership remains task-scoped. */
function registerEmbeddedBrowser(options) {
    const resolvedOwner = options.ownerId === undefined ? undefined : electron_1.webContents?.fromId(options.ownerId);
    if (!resolvedOwner)
        return { dispose(_options) { }, closeScope(_scope) { } };
    // Preserve the validated type inside nested function declarations.
    const owner = resolvedOwner;
    const accountState = options.getAccount();
    const pages = new Map();
    const agentJobs = new Map();
    const deletedScopes = new Set();
    const agentRevisions = new Map();
    const partitions = new Map();
    const partitionCleanups = new Map();
    const clearingProfiles = new Set();
    const selected = new Map();
    const admitted = new Map();
    const attaching = new Set();
    let profile = '', retired = false, clearRevision = 0;
    let accountEpoch = 0;
    const snapshot = () => ({
        profile,
        selected: Object.fromEntries(selected),
        tabs: [...pages.values()]
            .filter(page => !page.downloadOnly)
            .map(p => ({
            ...p.tab,
            insecure: !!p.tab.certificate ||
                hasCertificateException(p.guest?.session || partitions.get(`persist:raccoon-browser-${profile}`), p.tab.url),
        })),
        downloads: [...agentJobs.values()]
            .filter(job => !job.retired && job.profile === profile)
            .flatMap(job => job.downloads?.snapshot(job.scope) || []),
    });
    const publish = () => {
        if (!owner.isDestroyed())
            owner.send('desktop-client:browser-changed', snapshot());
    };
    const statePath = () => node_path_1.default.join(options.userData, 'browser', `${profile}.json`);
    function save(required = false) {
        if (!profile || retired)
            return;
        try {
            const destination = statePath();
            (0, node_fs_1.mkdirSync)(node_path_1.default.dirname(destination), { recursive: true });
            (0, node_fs_1.writeFileSync)(`${destination}.tmp`, JSON.stringify({
                selected: Object.fromEntries([...selected].filter(([, id]) => pages.has(id) && !pages.get(id)?.agent)),
                tabs: [...pages.values()]
                    .filter(page => !page.agent)
                    .map(({ tab, openUrl }) => ({
                    id: tab.id,
                    scope: tab.scope,
                    url: tab.url,
                    title: tab.title,
                    artifactPath: tab.artifactPath,
                    sessionId: tab.sessionId,
                    openUrl: tab.artifactPath ? undefined : openUrl,
                })),
            }), { mode: 0o600 });
            (0, node_fs_1.renameSync)(`${destination}.tmp`, destination);
        }
        catch (error) {
            // A browser checkpoint must never prevent account retirement or host shutdown.
            console.warn('[embedded-browser] Checkpoint save failed', error?.code || 'UNKNOWN');
            if (required)
                throw new Error('BROWSER_CHECKPOINT_SAVE_FAILED');
        }
    }
    function reconcileSelection() {
        for (const [scope, id] of selected)
            if (!pages.has(id) || pages.get(id)?.downloadOnly) {
                const next = [...pages.values()]
                    .filter(page => page.tab.scope === scope && !page.downloadOnly)
                    .at(-1);
                if (next)
                    selected.set(scope, next.tab.id);
                else
                    selected.delete(scope);
            }
    }
    function revealPopup(page) {
        const popup = page.popup;
        if (!popup || popup.isDestroyed() || page.downloadOnly)
            return;
        if (electron_1.BrowserWindow.fromWebContents(owner)?.isFocused() || page.opener?.popup?.isFocused())
            popup.show();
        else
            popup.showInactive();
    }
    function clearLoadTimer(page) {
        clearTimeout(page.loadTimer);
        page.loadTimer = undefined;
    }
    function cancelCertificate(page) {
        const pending = page.certificateRequest;
        page.certificateRequest = undefined;
        delete page.tab.certificate;
        pending?.finish(false);
    }
    function retireAgentJobs(scope) {
        for (const job of agentJobs.values())
            if (!job.retired && (!scope || job.scope === scope)) {
                job.retired = true;
                job.downloads?.dispose();
                void (0, agentBrowserSessions_1.requestAgentBrowser)(job.descriptor, 'close').catch(() => { });
            }
    }
    function release(page, retireAgent = true) {
        cancelCertificate(page);
        if (retireAgent && page.agent && !page.agent.job.retired) {
            page.agent.job.retired = true;
            page.agent.job.downloads?.dispose();
            void (0, agentBrowserSessions_1.requestAgentBrowser)(page.agent.job.descriptor, 'close').catch(() => { });
        }
        clearLoadTimer(page);
        page.resumeAgentNavigation = undefined;
        page.nativeReady?.reject(new Error('BROWSER_PAGE_EXPIRED'));
        page.nativeReady = undefined;
        delete page.faviconRequest;
        if (page.ticket)
            admitted.delete(page.ticket);
        page.ticket = undefined;
        page.mounting = undefined;
        page.navigationTarget = undefined;
        page.preview?.retire();
        page.preview = undefined;
        const guest = page.guest;
        page.guest = undefined;
        if (guest && !guest.isDestroyed()) {
            if (page.tab.agent && guest.debugger.isAttached())
                guest.debugger.detach();
            if (page.popup && !page.popup.isDestroyed())
                page.popup.destroy();
            else
                guest.close({ waitForBeforeUnload: false });
        }
        page.tab.loading = false;
        page.tab.canGoBack = page.tab.canGoForward = false;
    }
    async function removeNativePage(page) {
        const agent = page.agent;
        if (!agent)
            throw new Error('BROWSER_AGENT_PAGE');
        const guest = page.guest;
        if (!guest || guest.isDestroyed()) {
            pages.delete(page.tab.id);
            publish();
            return;
        }
        agent.job.closedPages.add(agent.id);
        page.tab.closing = true;
        pages.delete(page.tab.id);
        clearLoadTimer(page);
        // The persistent DOM host owns its guest. Let its removal destroy the guest instead of
        // synchronously closing a debugged guest from its embedder's IPC callback.
        let timer;
        const destroyed = new Promise((resolve, reject) => {
            guest.once('destroyed', resolve);
            timer = setTimeout(() => {
                guest.removeListener('destroyed', resolve);
                reject(new Error('BROWSER_NATIVE_CLOSE_TIMEOUT'));
            }, 5000);
        });
        reconcileSelection();
        publish();
        if (page.popup)
            setImmediate(() => {
                if (!page.popup.isDestroyed())
                    page.popup.destroy();
            });
        try {
            await destroyed;
        }
        catch (error) {
            if (!retired && !agent.job.retired && profile === agent.job.profile && !guest.isDestroyed()) {
                agent.job.closedPages.delete(agent.id);
                page.tab.closing = false;
                pages.set(page.tab.id, page);
                publish();
            }
            throw error;
        }
        finally {
            clearTimeout(timer);
        }
    }
    function accountChanged() {
        const account = accountState.snapshot();
        const next = account.status === 'signed-in' && account.profile?.id
            ? (0, node_crypto_1.createHash)('sha256')
                .update(JSON.stringify([account.profile.id, account.profile.officeIdentity]))
                .digest('hex')
            : '';
        if (next === profile)
            return;
        accountEpoch++;
        retireAgentJobs();
        save();
        for (const p of pages.values())
            release(p);
        pages.clear();
        selected.clear();
        profile = next;
        if (profile)
            try {
                const stored = JSON.parse((0, node_fs_1.readFileSync)(statePath(), 'utf8'));
                const records = Array.isArray(stored) ? stored : stored?.tabs;
                if (Array.isArray(records))
                    for (const record of records.slice(0, MAX_TABS)) {
                        if (!record || typeof record !== 'object')
                            continue;
                        const r = record;
                        if (typeof r.scope !== 'string' ||
                            !/^(local|cloud):.{1,280}$/.test(r.scope) ||
                            typeof r.url !== 'string' ||
                            r.url.length > 16384)
                            continue;
                        const artifact = typeof r.artifactPath === 'string' && typeof r.sessionId === 'string';
                        let openUrl;
                        if (!artifact && r.url)
                            try {
                                openUrl = (0, browserUrl_1.browserUrl)(r.url, owner.getURL());
                            }
                            catch {
                                continue;
                            }
                        if (openUrl && typeof r.openUrl === 'string')
                            try {
                                openUrl = (0, browserUrl_1.browserUrl)(r.openUrl, owner.getURL());
                            }
                            catch {
                                /* An invalid reuse address does not invalidate the saved current page. */
                            }
                        const id = (0, node_crypto_1.randomUUID)();
                        if (stored?.selected?.[r.scope] === r.id)
                            selected.set(r.scope, id);
                        pages.set(id, {
                            openUrl,
                            tab: {
                                id,
                                generation: 0,
                                scope: r.scope,
                                url: artifact ? '' : r.url,
                                title: typeof r.title === 'string' ? r.title.slice(0, 300) : '',
                                ...(artifact
                                    ? { artifactPath: String(r.artifactPath), sessionId: String(r.sessionId) }
                                    : {}),
                                restore: true,
                                loading: false,
                                canGoBack: false,
                                canGoForward: false,
                            },
                        });
                    }
            }
            catch {
                /* Missing or invalid checkpoints start empty. */
            }
        publish();
    }
    function getPage(id, allowClosing = false) {
        accountChanged();
        const page = typeof id === 'string' && pages.get(id);
        if (!page || !profile || retired)
            throw new Error('BROWSER_PAGE_EXPIRED');
        if (page.tab.closing && !allowClosing)
            throw new Error('BROWSER_PAGE_CLOSING');
        if (clearingProfiles.has(profile) && !page.agent)
            throw new Error('BROWSER_DATA_CLEARING');
        return page;
    }
    async function zoomPage(page, action, check) {
        check();
        if (page.agent)
            currentAgent(page.agent.job);
        const guest = page.guest;
        if (!guest || guest.isDestroyed())
            throw new Error('BROWSER_PAGE_EXPIRED');
        const current = guest.getZoomFactor();
        const factor = action === 'resetZoom'
            ? 1
            : action === 'zoomIn'
                ? (ZOOM_FACTORS.find(value => value > current + 0.001) ?? 5)
                : ([...ZOOM_FACTORS].reverse().find(value => value < current - 0.001) ?? 0.25);
        guest.setZoomFactor(factor);
        // Chromium can share an origin's zoom across contents in the same session.
        for (const other of pages.values())
            if (other.guest && !other.guest.isDestroyed())
                other.tab.zoomFactor = other.guest.getZoomFactor();
        publish();
    }
    function currentAgent(job) {
        accountChanged();
        if (retired ||
            !profile ||
            profile !== job.profile ||
            accountEpoch !== job.epoch ||
            owner.isDestroyed() ||
            job.retired)
            throw new Error('BROWSER_PAGE_EXPIRED');
    }
    function syncAgentCursor(page) {
        if (!page.agent || !page.guest || page.guest.isDestroyed())
            return;
        void page.guest
            .executeJavaScript(`(${agentCursor_1.agentCursorScript.toString()})(null, ${page.tab.agentActive === true})`)
            .catch(() => { });
    }
    async function syncAgentTurn(job, turn) {
        currentAgent(job);
        // The first tool reports activity before its result binds this context to a task.
        const preserveActivity = job.turnRevision === 0 && turn.active;
        job.turn = turn;
        ++job.turnRevision;
        for (const page of pages.values())
            if (page.agent?.job === job && !preserveActivity) {
                page.tab.agentActive = false;
                page.tab.agentBusy = false;
                syncAgentCursor(page);
            }
        publish();
    }
    const unregisterAgent = (0, agentBrowserSessions_1.registerAgentBrowserOwner)(owner.id, async (sessionId, descriptor, acceptedTurn) => {
        accountChanged();
        if (deletedScopes.has(`local:${sessionId}`)) {
            void (0, agentBrowserSessions_1.requestAgentBrowser)(descriptor, 'close').catch(() => { });
            return;
        }
        const revision = (agentRevisions.get(descriptor.id) || 0) + 1;
        agentRevisions.set(descriptor.id, revision);
        const expectedProfile = profile;
        const expectedEpoch = accountEpoch;
        const expectedRevision = clearRevision;
        const check = () => {
            accountChanged();
            if (retired ||
                owner.isDestroyed() ||
                !profile ||
                profile !== expectedProfile ||
                accountEpoch !== expectedEpoch ||
                clearRevision !== expectedRevision) {
                if (!agentJobs.has(descriptor.id))
                    void (0, agentBrowserSessions_1.requestAgentBrowser)(descriptor, 'close').catch(() => { });
                throw new Error('BROWSER_PAGE_EXPIRED');
            }
        };
        check();
        await options.ownedSession({ sessionId }, check);
        check();
        const turn = (0, agentBrowserSessions_1.getAgentBrowserTurn)(owner.id, sessionId);
        if (acceptedTurn && !descriptor.closed && (!turn?.active || acceptedTurn.id !== turn.id))
            return;
        if (deletedScopes.has(`local:${sessionId}`)) {
            void (0, agentBrowserSessions_1.requestAgentBrowser)(descriptor, 'close').catch(() => { });
            return;
        }
        if (agentRevisions.get(descriptor.id) !== revision)
            return;
        const job = agentJobs.get(descriptor.id);
        if (job &&
            (job.retired ||
                job.profile !== profile ||
                (job.scope !== `local:${sessionId}` && job.bound)))
            return;
        if (!job)
            throw new Error('BROWSER_PAGE_EXPIRED');
        if (!job.bound) {
            job.scope = `local:${sessionId}`;
            job.bound = true;
            for (const page of pages.values())
                if (page.agent?.job === job) {
                    page.tab.scope = job.scope;
                    revealPopup(page);
                }
        }
        if (descriptor.closed) {
            job.retired = true;
            job.downloads?.dispose();
            void (0, agentBrowserSessions_1.requestAgentBrowser)(job.descriptor, 'close').catch(() => { });
            for (const page of pages.values())
                if (page.agent?.job === job)
                    pages.delete(page.tab.id);
            reconcileSelection();
            publish();
            return;
        }
        if (turn && job.turnRevision === 0)
            await syncAgentTurn(job, turn);
        currentAgent(job);
        publish();
        check();
        const currentTurn = (0, agentBrowserSessions_1.getAgentBrowserTurn)(owner.id, sessionId);
        if (acceptedTurn && (!currentTurn?.active || acceptedTurn.id !== currentTurn.id))
            return;
        if (agentRevisions.get(descriptor.id) !== revision)
            return;
        if (descriptor.selected !== undefined && job.closedPages.has(descriptor.selected))
            return;
        const choices = [...pages.values()].filter(p => p.agent?.job === job && !p.downloadOnly);
        const page = choices.find(p => p.tab.agentActive) ||
            choices.find(p => p.agent?.id === descriptor.selected) ||
            choices.at(-1);
        if (page) {
            selected.set(job.scope, page.tab.id);
            publish();
            owner.send('desktop-client:browser-reveal', { scope: job.scope, id: page.tab.id });
            revealPopup(page);
        }
    }, async (sessionId, turn) => {
        accountChanged();
        const jobs = [...agentJobs.values()].filter(job => !job.retired && job.scope === `local:${sessionId}` && job.profile === profile);
        await Promise.all(jobs.map(job => syncAgentTurn(job, turn).catch(error => {
            console.warn('[embedded-browser] turn synchronization failed', error);
        })));
    }, createNativeContext);
    function createNativeContext(descriptor, initial) {
        accountChanged();
        if (!profile || retired || clearingProfiles.has(profile))
            throw new Error('BROWSER_PAGE_EXPIRED');
        if (initial.javaScriptEnabled === false)
            throw new Error('BROWSER_NATIVE_OPTION_UNSUPPORTED');
        const job = {
            descriptor,
            scope: `pending:${descriptor.id}`,
            profile,
            epoch: accountEpoch,
            bound: false,
            pageListeners: new Set(),
            retired: false,
            closedPages: new Set(),
            turnRevision: 0,
        };
        agentJobs.set(descriptor.id, job);
        const current = () => currentAgent(job);
        job.downloads = (0, browserDownloads_1.createBrowserDownloads)({
            current,
            directory: () => electron_1.app.getPath('downloads'),
            changed: publish,
        });
        const ownPages = () => [...pages.values()].filter(page => page.agent?.job === job);
        const guest = (id) => {
            current();
            const page = ownPages().find(page => page.guest?.id === id);
            if (!page?.guest || page.guest.isDestroyed())
                throw new Error('BROWSER_PAGE_EXPIRED');
            return page;
        };
        const { ses } = browserSession();
        let disposed = false;
        const configureIdentity = (config) => {
            if (typeof config.userAgent === 'string')
                job.userAgent = config.userAgent;
            if (typeof config.locale === 'string')
                job.locale = config.locale;
            if (job.userAgent !== undefined || job.locale !== undefined)
                for (const page of ownPages())
                    if (page.guest && !page.guest.isDestroyed())
                        page.guest.setUserAgent(job.userAgent ?? ses.getUserAgent());
        };
        configureIdentity(initial);
        const context = {
            current,
            onPage(listener) {
                job.pageListeners.add(listener);
                return () => job.pageListeners.delete(listener);
            },
            onDownload: listener => job.downloads.subscribe(listener),
            downloadsPath: () => job.downloads.artifactsPath(),
            opener: contents => ownPages().find(page => page.guest === contents)?.opener?.guest,
            pages: () => {
                current();
                return ownPages().flatMap(page => page.guest && !page.guest.isDestroyed() ? [page.guest] : []);
            },
            async createPage() {
                current();
                if (pages.size >= MAX_TABS)
                    throw new Error('BROWSER_TAB_LIMIT');
                const id = (0, node_crypto_1.randomUUID)();
                const page = {
                    agent: { job, id: 0 },
                    tab: {
                        id,
                        scope: job.scope,
                        generation: 0,
                        title: '',
                        url: '',
                        agent: true,
                        restore: false,
                        loading: true,
                        canGoBack: false,
                        canGoForward: false,
                    },
                };
                const ready = new Promise((resolve, reject) => {
                    page.nativeReady = { resolve, reject };
                });
                pages.set(id, page);
                if (job.bound && job.turn?.active)
                    selected.set(job.scope, id);
                publish();
                if (job.bound && job.turn?.active)
                    owner.send('desktop-client:browser-reveal', { scope: job.scope, id });
                const timer = setTimeout(() => page.nativeReady?.reject(new Error('BROWSER_PAGE_ATTACH_TIMEOUT')), 15000);
                try {
                    const contents = await ready;
                    current();
                    return contents;
                }
                catch (error) {
                    pages.delete(id);
                    // Releasing one failed page must not close its other context pages.
                    const agent = page.agent;
                    page.agent = undefined;
                    release(page);
                    page.agent = agent;
                    publish();
                    throw error;
                }
                finally {
                    clearTimeout(timer);
                    page.nativeReady = undefined;
                }
            },
            async command(method, params) {
                current();
                if (method === 'configure') {
                    const config = params.options || {};
                    if (config.proxy || config.ignoreHTTPSErrors || config.javaScriptEnabled === false)
                        throw new Error('BROWSER_NATIVE_OPTION_UNSUPPORTED');
                    configureIdentity(config);
                    return {};
                }
                if (method === 'downloadBehavior') {
                    job.downloads.configure(params);
                    return {};
                }
                if (method === 'cancelDownload') {
                    job.downloads.cancel(params.id);
                    return {};
                }
                if (method === 'validateUrl') {
                    (0, browserUrl_1.browserUrl)(params.url, owner.getURL());
                    return {};
                }
                if (method === 'activity') {
                    if (params.turnRevision !== undefined && params.turnRevision !== job.turnRevision)
                        return {};
                    for (const page of ownPages()) {
                        const active = job.turn?.active !== false &&
                            (params.id === undefined || params.id === page.agent?.id);
                        page.tab.agentActive = active;
                        page.tab.agentBusy = active && params.phase === 'running';
                        syncAgentCursor(page);
                    }
                    publish();
                    return { turnRevision: job.turnRevision };
                }
                if (method === 'pages')
                    return ownPages().flatMap(page => page.guest ? [{ ...page.tab, id: page.guest.id }] : []);
                const page = guest(method === 'pageInfo' && typeof params.targetId === 'string'
                    ? electron_1.webContents.fromDevToolsTargetId(params.targetId)?.id
                    : params.id);
                const contents = page.guest;
                if (method === 'resumePage') {
                    const resume = page.resumeAgentNavigation;
                    page.resumeAgentNavigation = undefined;
                    resume?.();
                    return {};
                }
                if (method === 'pageInfo')
                    return { id: contents.id, userAgent: contents.getUserAgent() };
                if (method === 'presentationViewport')
                    return page.viewport || { width: 1280, height: 720 };
                if (method === 'captureViewport')
                    return {
                        ...(page.tab.agentViewport || page.viewport || { width: 1280, height: 720 }),
                        deviceScaleFactor: page.deviceMetrics?.deviceScaleFactor ?? 0,
                    };
                if (method === 'deviceMetrics') {
                    const width = params.metrics?.width, height = params.metrics?.height;
                    if (params.metrics &&
                        ![width, height].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 8192))
                        throw new Error('BROWSER_VIEW_INVALID');
                    page.deviceMetrics = params.metrics ?? undefined;
                    const viewport = typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0
                        ? { width, height }
                        : undefined;
                    if (viewport?.width !== page.tab.agentViewport?.width ||
                        viewport?.height !== page.tab.agentViewport?.height) {
                        page.tab.agentViewport = viewport;
                        publish();
                    }
                    if (page.deviceMetrics)
                        return syncPageViewport(page);
                    return contents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
                }
                if (method === 'closePage') {
                    await removeNativePage(page);
                    return { closed: true };
                }
                if (method === 'pdf')
                    return { data: (await contents.printToPDF(params.options)).toString('base64') };
                throw new Error('BROWSER_METHOD_INVALID');
            },
            dispose() {
                if (disposed)
                    return;
                disposed = true;
                job.retired = true;
                job.downloads?.dispose();
                job.pageListeners.clear();
                for (const page of ownPages()) {
                    pages.delete(page.tab.id);
                    release(page);
                }
                job.openLink = undefined;
                agentJobs.delete(descriptor.id);
                agentRevisions.delete(descriptor.id);
                reconcileSelection();
                publish();
            },
        };
        job.openLink = async (url, referrer, background, opener) => {
            const contents = await context.createPage();
            current();
            const page = guest(contents.id);
            page.opener = opener;
            page.initialPopupNavigation = true;
            for (const listener of job.pageListeners)
                listener(contents);
            if (job.bound && !background) {
                selected.set(job.scope, page.tab.id);
                publish();
                owner.send('desktop-client:browser-reveal', { scope: job.scope, id: page.tab.id });
            }
            await contents.loadURL(url, { httpReferrer: referrer });
        };
        return context;
    }
    function allowed(url, page, resource = false) {
        if (page.agent) {
            const job = page.agent.job;
            if (job.retired || job.profile !== profile || job.epoch !== accountEpoch)
                return false;
        }
        if (page.tab.popup && /^about:blank(?:#|$)/.test(url))
            return true;
        if (page.preview?.allows(url, owner.id))
            return (page.guest?.getURL().startsWith(`${artifacts_1.ARTIFACT_SCHEME}:`) === true ||
                page.navigationTarget === url);
        if (resource && /^(?:data:|blob:|about:blank|about:srcdoc)/.test(url))
            return true;
        try {
            (0, browserUrl_1.browserUrl)(resource ? url.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:') : url, owner.getURL());
            return true;
        }
        catch {
            return false;
        }
    }
    function browserSession() {
        const partition = `persist:raccoon-browser-${profile}`;
        let ses = partitions.get(partition);
        if (!ses) {
            ses = electron_1.session.fromPartition(partition);
            partitions.set(partition, ses);
            // Electron includes the localized app name in its default UA. Sites may copy
            // it into XHR headers, whose ByteString values cannot contain Chinese/Japanese.
            ses.setUserAgent(ses.getUserAgent().replace(/[^\x20-\x7e]+/g, 'RaccoonWork'));
            ses.setPermissionRequestHandler((_guest, _permission, callback) => callback(false));
            ses.setPermissionCheckHandler(() => false);
            ses.setDevicePermissionHandler(() => false);
            const willDownload = (event, item, guest) => {
                const page = [...pages.values()].find(p => p.guest === guest);
                const job = page?.agent?.job;
                if (job && page) {
                    try {
                        currentAgent(job);
                        const downloadGuest = !page.popup && page.initialPopupNavigation ? page.opener?.guest || guest : guest;
                        const started = job.downloads.start(item, downloadGuest, page.tab.id);
                        if (page.initialPopupNavigation) {
                            page.downloadOnly = true;
                            page.popup?.hide();
                            if (page.opener)
                                selected.set(job.scope, page.opener.tab.id);
                            publish();
                            const close = () => {
                                void started.finally(() => removeNativePage(page)).catch(() => { });
                            };
                            item.once('done', close);
                            if (item.getState() !== 'progressing' && !item.canResume())
                                close();
                        }
                        return;
                    }
                    catch { }
                }
                event.preventDefault();
                if (page) {
                    clearLoadTimer(page);
                    page.tab.error = 'blocked';
                    page.tab.loading = false;
                    publish();
                }
            };
            ses.on('will-download', willDownload);
            // Context language overrides must not mutate the shared account session.
            ses.webRequest.onBeforeSendHeaders((request, callback) => {
                const page = [...pages.values()].find(p => p.guest?.id === request.webContentsId);
                const locale = page?.agent?.job.locale;
                const headers = { ...request.requestHeaders };
                if (locale) {
                    for (const key of Object.keys(headers))
                        if (key.toLowerCase() === 'accept-language')
                            delete headers[key];
                    headers['Accept-Language'] = locale;
                }
                callback({ requestHeaders: headers });
            });
            // HTML deliverables are pages in this browser, even when served as attachments.
            ses.webRequest.onHeadersReceived((response, callback) => {
                const headers = { ...response.responseHeaders };
                const type = Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1]?.[0] ||
                    '';
                if (response.resourceType === 'mainFrame' && /^text\/html\b/i.test(type)) {
                    for (const key of Object.keys(headers))
                        if (key.toLowerCase() === 'content-disposition')
                            delete headers[key];
                }
                callback({ responseHeaders: headers });
            });
            ses.protocol.handle(artifacts_1.ARTIFACT_SCHEME, request => {
                for (const page of pages.values())
                    if (page.preview?.allows(request.url, owner.id))
                        return page.preview.respond(request);
                return new Response('Not found', { status: 404 });
            });
            ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (request, callback) => {
                if (retired ||
                    partition !== `persist:raccoon-browser-${profile}` ||
                    clearingProfiles.has(profile)) {
                    callback({ cancel: true });
                    return;
                }
                let page = [...pages.values()].find(p => p.guest && p.guest.session === ses && p.guest.id === request.webContentsId);
                // Main-process favicon fetches have no frame/referrer. Bind only the exact
                // URL currently supplied by a live guest, retaining the resource policy below.
                if (!page &&
                    request.webContentsId === undefined &&
                    !request.frame &&
                    request.resourceType === 'other')
                    page = [...pages.values()].find(p => p.guest &&
                        p.guest.session === ses &&
                        !p.guest.isDestroyed() &&
                        p.faviconRequest === request.url);
                // Workers can omit webContentsId/frame, and service-worker fetches can also
                // omit referrer. Bind those to a live page (including its pending navigation)
                // in this account's partition, while keeping unowned navigations blocked.
                if (!page &&
                    request.webContentsId === undefined &&
                    !request.frame &&
                    /^(?:https?|wss?):/.test(request.url) &&
                    request.resourceType !== 'mainFrame' &&
                    request.resourceType !== 'subFrame') {
                    try {
                        const origin = new URL((0, browserUrl_1.browserUrl)(request.referrer || request.url, owner.getURL()))
                            .origin;
                        page = [...pages.values()].find(p => {
                            if (!p.guest || p.guest.session !== ses || p.guest.isDestroyed())
                                return false;
                            return [p.guest.getURL(), p.navigationTarget].some(url => url !== undefined && /^https?:/.test(url) && new URL(url).origin === origin);
                        });
                    }
                    catch {
                        /* An invalid or unowned web origin does not establish worker ownership. */
                    }
                }
                callback({
                    cancel: !page || !allowed(request.url, page, request.resourceType !== 'mainFrame'),
                });
            });
            const ownedSession = ses;
            partitionCleanups.set(partition, () => {
                partitionCleanups.delete(partition);
                partitions.delete(partition);
                ownedSession.removeListener('will-download', willDownload);
                ownedSession.protocol.unhandle(artifacts_1.ARTIFACT_SCHEME);
                ownedSession.webRequest.onBeforeRequest(null);
                ownedSession.webRequest.onBeforeSendHeaders(null);
                ownedSession.webRequest.onHeadersReceived(null);
            });
        }
        return { partition, ses };
    }
    async function target(page, check) {
        if (page.tab.artifactPath && page.tab.sessionId) {
            const root = await options.workspaceFor({ sessionId: page.tab.sessionId }, check);
            if (!root || !/\.html?$/i.test(page.tab.artifactPath))
                throw new Error('BROWSER_ARTIFACT_INVALID');
            const preview = (0, artifactPreview_1.createArtifactPreview)(owner.id);
            try {
                const result = await preview.open(root, page.tab.artifactPath, check);
                check();
                if (pages.get(page.tab.id) !== page)
                    throw new Error('BROWSER_PAGE_EXPIRED');
                page.preview?.retire();
                page.preview = preview;
                page.artifactSource = {
                    path: page.tab.artifactPath,
                    sessionId: page.tab.sessionId,
                    name: result.name,
                };
                page.target = result.url;
                page.tab.title = result.name;
            }
            catch (error) {
                preview.retire();
                throw error;
            }
        }
        else
            page.target = page.tab.url ? (0, browserUrl_1.browserUrl)(page.tab.url, owner.getURL()) : undefined;
    }
    // A one-use ticket binds a trusted UI request to the actual guest at attachment.
    const willAttach = (event, preferences, params) => {
        const page = [...pages.values()].find(p => p.ticket === params.src);
        if (!page ||
            admitted.has(params.src) ||
            retired ||
            page.guest ||
            !profile ||
            clearingProfiles.has(profile) ||
            params.partition !== browserSession().partition) {
            event.preventDefault();
            return;
        }
        admitted.set(params.src, page);
        delete preferences.preload;
        Object.assign(preferences, {
            nodeIntegration: false,
            nodeIntegrationInSubFrames: false,
            nodeIntegrationInWorker: false,
            sandbox: true,
            contextIsolation: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            webviewTag: false,
            plugins: false,
            // Agent pages handle native dialogs through CDP; suppressing them leaves stale
            // Playwright dialog events whose accept/dismiss commands can no longer succeed.
            disableDialogs: !page.agent,
            backgroundColor: '#FFFFFF',
            partition: browserSession().partition,
            ...(page.agent ? { backgroundThrottling: false } : {}),
            additionalArguments: [],
        });
    };
    const bindGuest = (page, guest) => {
        if (pages.get(page.tab.id) !== page ||
            page.guest ||
            retired ||
            !profile ||
            guest.session !== browserSession().ses) {
            guest.close();
            return;
        }
        page.ticket = undefined;
        page.guest = guest;
        const replacingAgentGuest = !!page.agent?.id && page.agent.id !== guest.id;
        if (page.agent) {
            page.agent.id = guest.id;
            const job = page.agent.job;
            if (job.userAgent !== undefined || job.locale !== undefined)
                guest.setUserAgent(job.userAgent ?? guest.session.getUserAgent());
        }
        const current = () => pages.get(page.tab.id) === page && page.guest === guest && !guest.isDestroyed();
        let faviconRevision = 0;
        let faviconOrigin;
        const clearFavicon = (url) => {
            faviconRevision++;
            delete page.faviconRequest;
            // Keep a loaded icon within its origin, but never accept a previous document's fetch.
            if (!URL.canParse(url) || new URL(url).origin !== faviconOrigin) {
                delete page.tab.faviconUrl;
                faviconOrigin = undefined;
            }
        };
        guest.on('page-favicon-updated', (_event, urls) => {
            if (!current())
                return;
            const revision = ++faviconRevision;
            const url = urls.find(value => /^(https?:|data:image\/)/i.test(value));
            if (!url) {
                delete page.faviconRequest;
                publish();
                return;
            }
            // Keep HTTP/authenticated icons in the guest session and outside renderer CSP.
            page.faviconRequest = url;
            const documentUrl = guest.getURL();
            void loadFavicon(guest.session, url, documentUrl).then(data => {
                if (!current() || revision !== faviconRevision)
                    return;
                delete page.faviconRequest;
                if (data) {
                    page.tab.faviconUrl = data;
                    faviconOrigin = /^https?:/.test(documentUrl) ? new URL(documentUrl).origin : undefined;
                }
                publish();
            }, () => {
                if (!current() || revision !== faviconRevision)
                    return;
                delete page.faviconRequest;
                publish();
            });
        });
        const sync = () => {
            if (!current())
                return;
            page.tab.loading =
                page.tab.error === 'timeout' || page.certificateRequest ? false : guest.isLoading();
            const url = guest.getURL();
            if ((/^https?:/.test(url) || page.preview?.allows(url, owner.id)) &&
                guest.navigationHistory.getAllEntries()[0]?.url.startsWith('about:blank')) {
                guest.navigationHistory.clear();
            }
            page.tab.canGoBack = guest.navigationHistory.canGoBack();
            page.tab.canGoForward = guest.navigationHistory.canGoForward();
            page.tab.zoomFactor = guest.getZoomFactor();
            if (/^https?:/.test(url) && !page.certificateRequest) {
                delete page.tab.artifactPath;
                delete page.tab.sessionId;
                page.tab.url = url;
                page.openUrl ||= url;
            }
            if (!page.certificateRequest && page.preview?.allows(url, owner.id) && page.artifactSource) {
                page.tab.url = '';
                page.tab.artifactPath = page.artifactSource.path;
                page.tab.sessionId = page.artifactSource.sessionId;
                page.tab.title = page.artifactSource.name;
            }
            if (!page.tab.artifactPath && url !== 'about:blank' && !url.startsWith('about:blank#'))
                page.tab.title = guest.getTitle().slice(0, 300) || page.tab.title;
            publish();
            save();
        };
        const navigate = (event, url) => {
            if (!allowed(url, page)) {
                event.preventDefault();
                if (event.isMainFrame !== false)
                    page.navigationTarget = undefined;
                page.tab.error = 'blocked';
                publish();
            }
            else if (current() && event.isMainFrame !== false)
                page.navigationTarget = url;
        };
        guest.on('will-navigate', navigate);
        guest.on('will-redirect', navigate);
        guest.on('will-frame-navigate', event => {
            if (!allowed(event.url, page, !event.isMainFrame))
                event.preventDefault();
        });
        guest.on('certificate-error', (event, url, error, certificate, callback, isMainFrame) => {
            event.preventDefault();
            if (!current() || !allowed(url, page)) {
                callback(false);
                return;
            }
            const origin = new URL(url).origin;
            const fingerprint = certificate.fingerprint;
            const grants = certificateGrants.get(guest.session);
            if (!OVERRIDABLE_CERTIFICATE_ERRORS.has(error)) {
                grants?.delete(origin);
                callback(false);
                return;
            }
            const grant = grants?.get(origin);
            if (fingerprint && grant?.fingerprint === fingerprint && grant.error === error) {
                callback(true);
                return;
            }
            // A changed certificate or error must not reuse a previous approval.
            grants?.delete(origin);
            // Certificate requests omit URL fragments; bind confirmation to the main navigation.
            const target = page.navigationTarget;
            const withoutHash = (value) => value.split('#', 1)[0];
            if (!current() || !isMainFrame || !target || withoutHash(target) !== withoutHash(url)) {
                callback(false);
                return;
            }
            cancelCertificate(page);
            clearLoadTimer(page);
            const id = (0, node_crypto_1.randomUUID)();
            page.certificateRequest = {
                id,
                url: target,
                origin,
                fingerprint,
                error,
                finish: trusted => {
                    if (trusted)
                        startLoading();
                    callback(trusted);
                },
            };
            page.tab.certificate = {
                id,
                origin,
                error: error.match(/\bERR_[A-Z0-9_]+\b/)?.[0] || 'UNKNOWN',
                fingerprint: certificate.fingerprint,
            };
            delete page.tab.artifactPath;
            delete page.tab.sessionId;
            page.tab.url = target;
            page.tab.error = 'certificate';
            page.tab.loading = false;
            logLoadFailure(page, 'certificate-error', url, undefined, error);
            publish();
        });
        guest.on('will-attach-webview', event => event.preventDefault());
        guest.on('login', (event, _response, _authInfo, callback) => {
            event.preventDefault();
            callback();
        });
        // Chromium exposes implicit target=_blank noopener only on Page.windowOpen,
        // not in Electron's raw features string. Without that evidence keep native semantics.
        let pendingWindow;
        const windowOpening = (_event, method, params) => {
            if (method === 'Page.windowOpen')
                pendingWindow = {
                    url: params.url,
                    noopener: Array.isArray(params.windowFeatures) && params.windowFeatures.includes('noopener'),
                };
        };
        guest.debugger.on('message', windowOpening);
        guest.setWindowOpenHandler(details => {
            const opening = pendingWindow;
            pendingWindow = undefined;
            if (page.agent) {
                const job = page.agent.job;
                if (!current() ||
                    job.retired ||
                    pages.size >= MAX_TABS ||
                    !(details.url === 'about:blank' ||
                        (allowed(details.url, page) && /^https?:/.test(details.url))))
                    return { action: 'deny' };
                // Only plain tab requests can be replayed as a navigation. Keep native
                // creation for POST, named windows, blank-page writes and popup features.
                if (opening?.url === details.url &&
                    opening.noopener &&
                    /^https?:/.test(details.url) &&
                    !details.postBody &&
                    (!details.frameName || details.frameName === '_blank') &&
                    !details.features &&
                    ['foreground-tab', 'background-tab'].includes(details.disposition) &&
                    job.openLink) {
                    void job
                        .openLink(details.url, details.referrer, details.disposition === 'background-tab', page)
                        .catch(error => console.warn('[embedded-browser] open link failed', error));
                    return { action: 'deny' };
                }
                return {
                    action: 'allow',
                    outlivesOpener: true,
                    overrideBrowserWindowOptions: {
                        show: false,
                        width: 1000,
                        height: 760,
                        webPreferences: {
                            session: guest.session,
                            sandbox: true,
                            contextIsolation: true,
                            nodeIntegration: false,
                            nodeIntegrationInSubFrames: false,
                            nodeIntegrationInWorker: false,
                            webviewTag: false,
                            webSecurity: true,
                            allowRunningInsecureContent: false,
                            backgroundThrottling: false,
                            preload: undefined,
                            additionalArguments: [],
                        },
                    },
                };
            }
            if (allowed(details.url, page) && /^https?:/.test(details.url) && !details.postBody) {
                owner.send('desktop-client:browser-popup', {
                    scope: page.tab.scope,
                    url: details.url,
                    ...(page.tab.artifactPath ? { source: 'artifact' } : {}),
                });
            }
            return { action: 'deny' };
        });
        guest.on('did-create-window', (child, details) => {
            const job = page.agent?.job;
            if (!job || !current() || job.retired || pages.size >= MAX_TABS) {
                child.destroy();
                return;
            }
            const id = (0, node_crypto_1.randomUUID)();
            const popup = {
                popup: child,
                opener: page,
                initialPopupNavigation: /^https?:/.test(details.url),
                agent: { job, id: child.webContents.id },
                tab: {
                    id,
                    generation: 0,
                    scope: job.scope,
                    url: '',
                    title: '',
                    agent: true,
                    popup: true,
                    restore: false,
                    loading: true,
                    canGoBack: false,
                    canGoForward: false,
                },
            };
            pages.set(id, popup);
            bindGuest(popup, child.webContents);
            const resized = () => {
                const { width, height } = child.getContentBounds();
                popup.viewport = { width, height };
                void syncPageViewport(popup)?.catch(() => { });
            };
            resized();
            child.on('resize', resized);
            for (const listener of job.pageListeners)
                listener(child.webContents);
            if (job.bound) {
                selected.set(job.scope, id);
                publish();
                owner.send('desktop-client:browser-reveal', { scope: job.scope, id });
                child.once('ready-to-show', () => {
                    if (!job.retired && job.bound)
                        revealPopup(popup);
                });
            }
        });
        const startLoading = () => {
            if (page.certificateRequest)
                return;
            clearLoadTimer(page);
            delete page.tab.error;
            const timer = setTimeout(() => {
                if (!current() || page.loadTimer !== timer)
                    return;
                clearLoadTimer(page);
                if (!guest.isLoading()) {
                    page.navigationTarget = undefined;
                    sync();
                    return;
                }
                logLoadFailure(page, 'timeout', page.navigationTarget || guest.getURL(), -7, 'ERR_TIMED_OUT');
                // Set the terminal state before stop() emits stop/failure events or rejects loadURL.
                page.tab.error = 'timeout';
                page.tab.loading = false;
                page.navigationTarget = undefined;
                guest.stop();
                publish();
            }, PAGE_LOAD_TIMEOUT_MS);
            timer.unref();
            page.loadTimer = timer;
        };
        guest.on('did-start-navigation', event => {
            if (current() && event.isMainFrame && !event.isSameDocument) {
                cancelCertificate(page);
                clearFavicon(event.url);
                page.navigationTarget = allowed(event.url, page) ? event.url : undefined;
                startLoading();
            }
        });
        guest.on('did-redirect-navigation', event => {
            if (current() && event.isMainFrame) {
                clearFavicon(event.url);
                publish();
            }
        });
        guest.on('did-start-loading', () => {
            if (current()) {
                if (!page.loadTimer)
                    startLoading();
                sync();
            }
        });
        guest.on('did-stop-loading', () => {
            if (current() && !page.certificateRequest) {
                clearLoadTimer(page);
                page.navigationTarget = undefined;
                sync();
            }
        });
        guest.on('did-navigate', () => {
            if (current()) {
                if (/^https?:/.test(guest.getURL()))
                    page.initialPopupNavigation = false;
                page.navigationTarget = undefined;
                sync();
            }
        });
        guest.on('did-navigate-in-page', sync);
        guest.on('dom-ready', () => {
            if (current())
                syncAgentCursor(page);
        });
        guest.on('before-input-event', (event, input) => {
            if (!current())
                return;
            const action = (0, embeddedBrowser_1.browserZoomShortcut)(input);
            if (!action)
                return;
            event.preventDefault();
            if (input.type === 'keyDown')
                void zoomPage(page, action, () => {
                    if (getPage(page.tab.id) !== page || !current())
                        throw new Error('BROWSER_PAGE_EXPIRED');
                }).catch(() => { });
        });
        guest.on('focus', () => {
            if (!current())
                return;
            sync();
            owner.send('desktop-client:browser-page-focus', { id: page.tab.id });
        });
        guest.on('page-title-updated', sync);
        guest.on('did-fail-load', (_event, code, description, url, mainFrame) => {
            if (current() &&
                mainFrame &&
                code !== -3 &&
                page.tab.error !== 'timeout' &&
                !page.certificateRequest) {
                logLoadFailure(page, 'did-fail-load', url, code, description);
                clearLoadTimer(page);
                if (page.navigationTarget === url)
                    page.navigationTarget = undefined;
                page.tab.error = 'load';
                page.tab.loading = false;
                publish();
            }
        });
        guest.on('render-process-gone', () => {
            if (current()) {
                release(page, false);
                page.tab.error = 'crashed';
                page.tab.generation++;
                page.tab.restore = true;
                publish();
            }
        });
        guest.once('destroyed', () => {
            if (page.guest === guest) {
                cancelCertificate(page);
                clearLoadTimer(page);
                page.navigationTarget = undefined;
                page.guest = undefined;
                if (page.popup) {
                    pages.delete(page.tab.id);
                    reconcileSelection();
                    publish();
                    return;
                }
                page.tab.generation++;
                page.tab.error = 'crashed';
                page.tab.restore = true;
                page.tab.loading = false;
                publish();
            }
        });
        const loadTarget = () => {
            if (!current() || !page.target)
                return;
            const url = page.target;
            page.navigationTarget = url;
            void guest.loadURL(url).catch(error => {
                if (current() &&
                    page.tab.error !== 'timeout' &&
                    !page.certificateRequest &&
                    error?.code !== 'ERR_ABORTED' &&
                    error?.errno !== -3) {
                    logLoadFailure(page, 'initial-loadURL', url, error?.errno, error?.code);
                    clearLoadTimer(page);
                    if (page.navigationTarget === url)
                        page.navigationTarget = undefined;
                    page.tab.error = 'load';
                    page.tab.loading = false;
                    publish();
                }
            });
        };
        // Navigating across processes while CDP is still attaching can crash the new
        // guest. Resume once its debugger client finishes initialization.
        if (replacingAgentGuest && page.agent?.job.pageListeners.size)
            page.resumeAgentNavigation = loadTarget;
        else
            loadTarget();
        sync();
        syncAgentCursor(page);
        page.nativeReady?.resolve(guest);
        // A refreshed embedder creates a new native target in the same Agent context.
        if (replacingAgentGuest && page.agent && !page.agent.job.retired)
            for (const listener of page.agent.job.pageListeners)
                listener(guest);
    };
    const didAttach = (_event, guest) => {
        attaching.add(guest);
        let finished = false;
        const cleanup = () => {
            clearTimeout(timer);
            attaching.delete(guest);
            guest.removeListener('did-start-navigation', navigating);
            guest.removeListener('dom-ready', ready);
            guest.removeListener('destroyed', cleanup);
        };
        const bind = (url) => {
            if (finished)
                return;
            const page = admitted.get(url);
            if (!page)
                return;
            finished = true;
            admitted.delete(url);
            cleanup();
            bindGuest(page, guest);
        };
        const navigating = (event) => bind(event.url);
        const ready = () => bind(guest.getURL());
        const timer = setTimeout(() => {
            cleanup();
            if (!guest.isDestroyed())
                guest.close();
        }, 10_000);
        timer.unref();
        guest.on('did-start-navigation', navigating);
        guest.on('dom-ready', ready);
        guest.once('destroyed', cleanup);
        ready();
    };
    owner.on('will-attach-webview', willAttach);
    owner.on('did-attach-webview', didAttach);
    const ownerZoom = (event, input) => {
        const action = (0, embeddedBrowser_1.browserZoomShortcut)(input);
        if (!action)
            return;
        event.preventDefault();
        if (input.type === 'keyDown') {
            const guestZoom = [...pages.values()].flatMap(page => page.guest && !page.guest.isDestroyed()
                ? [{ guest: page.guest, factor: page.guest.getZoomFactor() }]
                : []);
            owner.setZoomLevel(action === 'resetZoom' ? 0 : owner.getZoomLevel() + (action === 'zoomIn' ? 0.5 : -0.5));
            // Electron propagates the embedder's zoom to webviews; preserve their independent zoom.
            for (const { guest, factor } of guestZoom)
                if (!guest.isDestroyed())
                    guest.setZoomFactor(factor);
        }
    };
    owner.on('before-input-event', ownerZoom);
    const unsubscribe = accountState.subscribe(accountChanged);
    accountChanged();
    const mainOnly = (event) => {
        if (event.sender !== owner || event.senderFrame !== owner.mainFrame)
            throw new Error('BROWSER_SENDER_INVALID');
    };
    options.handle('desktop-client:browser-list', (_payload, _check, event) => {
        mainOnly(event);
        accountChanged();
        return snapshot();
    });
    options.handle('desktop-client:browser-open', async (payload, check, event) => {
        mainOnly(event);
        accountChanged();
        const initialProfile = profile;
        const initialClearRevision = clearRevision;
        const current = () => {
            check();
            if (profile !== initialProfile || retired || clearRevision !== initialClearRevision)
                throw new Error('BROWSER_PAGE_EXPIRED');
        };
        if (clearingProfiles.has(profile))
            throw new Error('BROWSER_DATA_CLEARING');
        if (!profile ||
            typeof payload.scope !== 'string' ||
            !/^(local|cloud):.{1,280}$/.test(payload.scope))
            throw new Error('BROWSER_SCOPE_INVALID');
        if (payload.scope.startsWith('local:') && payload.scope !== 'local:home')
            await options.ownedSession({ sessionId: payload.scope.slice(6) }, current);
        current();
        const url = payload.url ? (0, browserUrl_1.browserUrl)(payload.url, owner.getURL()) : '';
        let artifactPath;
        if (payload.path !== undefined) {
            if (typeof payload.path !== 'string' ||
                typeof payload.sessionId !== 'string' ||
                payload.scope !== `local:${payload.sessionId}`)
                throw new Error('BROWSER_ARTIFACT_INVALID');
            const root = await options.workspaceFor({ sessionId: payload.sessionId }, current);
            if (!root)
                throw new Error('BROWSER_ARTIFACT_INVALID');
            const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, payload.path);
            if (!entry.stat.isFile() || !/\.html?$/i.test(entry.path))
                throw new Error('BROWSER_ARTIFACT_INVALID');
            artifactPath = node_path_1.default.relative(entry.root, entry.path).split(node_path_1.default.sep).join('/');
            const matches = [];
            for (const candidate of pages.values()) {
                if (candidate.tab.scope !== payload.scope || !candidate.tab.artifactPath)
                    continue;
                // Checkpoint paths from older versions may still be relative or local-file URLs.
                const resolved = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, candidate.tab.artifactPath).catch(() => undefined);
                if (resolved?.path === entry.path && pages.get(candidate.tab.id) === candidate)
                    matches.push(candidate);
            }
            current();
            const existing = matches.find(p => p.tab.id === selected.get(String(payload.scope))) || matches[0];
            if (existing) {
                await existing.opening;
                current();
                if (pages.get(existing.tab.id) !== existing)
                    throw new Error('BROWSER_PAGE_EXPIRED');
                existing.tab.artifactPath = artifactPath;
                // Merge only dormant checkpoint duplicates; keep live page state intact.
                for (const duplicate of matches)
                    if (duplicate !== existing &&
                        duplicate.tab.restore &&
                        !duplicate.guest &&
                        !duplicate.ticket &&
                        !duplicate.mounting &&
                        !duplicate.opening) {
                        pages.delete(duplicate.tab.id);
                        release(duplicate);
                    }
                selected.set(existing.tab.scope, existing.tab.id);
                save();
                publish();
                return { ...existing.tab };
            }
        }
        current();
        if (!artifactPath && url && payload.newTab !== true) {
            const matches = [...pages.values()].filter(page => page.tab.scope === payload.scope &&
                !page.tab.artifactPath &&
                (page.tab.url === url || page.openUrl === url));
            const existing = matches.find(page => page.tab.id === selected.get(String(payload.scope))) || matches[0];
            if (existing) {
                await existing.opening;
                current();
                if (pages.get(existing.tab.id) !== existing)
                    throw new Error('BROWSER_PAGE_EXPIRED');
                selected.set(existing.tab.scope, existing.tab.id);
                save();
                publish();
                return { ...existing.tab };
            }
        }
        if (pages.size >= MAX_TABS)
            throw new Error('BROWSER_TAB_LIMIT');
        const id = (0, node_crypto_1.randomUUID)();
        const tab = {
            id,
            generation: 0,
            scope: payload.scope,
            url,
            title: '',
            restore: false,
            loading: false,
            canGoBack: false,
            canGoForward: false,
            ...(artifactPath ? { artifactPath, sessionId: String(payload.sessionId) } : {}),
        };
        const page = { tab, ...(!artifactPath && url ? { openUrl: url } : {}) };
        pages.set(id, page);
        const opening = target(page, current);
        page.opening = opening;
        try {
            await opening;
        }
        catch (error) {
            pages.delete(id);
            release(page);
            throw error;
        }
        finally {
            page.opening = undefined;
        }
        current();
        selected.set(tab.scope, tab.id);
        save();
        publish();
        return { ...tab };
    });
    options.handle('desktop-client:browser-mount', async (payload, check, event) => {
        mainOnly(event);
        const page = getPage(payload.id);
        const initialProfile = profile;
        const generation = page.tab.generation;
        if (payload.generation !== generation || page.guest || page.ticket || page.mounting)
            throw new Error('BROWSER_PAGE_EXPIRED');
        const mounting = Symbol();
        page.mounting = mounting;
        const current = () => {
            check();
            if (generation !== page.tab.generation ||
                initialProfile !== profile ||
                pages.get(page.tab.id) !== page ||
                page.mounting !== mounting)
                throw new Error('BROWSER_PAGE_EXPIRED');
        };
        try {
            if (page.tab.scope.startsWith('local:') && page.tab.scope !== 'local:home')
                await options.ownedSession({ sessionId: page.tab.scope.slice(6) }, check);
            current();
            await target(page, current);
            current();
            const { partition } = browserSession();
            const src = `about:blank#raccoon-browser-${(0, node_crypto_1.randomUUID)()}`;
            page.ticket = src;
            page.tab.restore = false;
            delete page.tab.error;
            publish();
            return { partition, src };
        }
        finally {
            if (page.mounting === mounting)
                page.mounting = undefined;
        }
    });
    options.handle('desktop-client:browser-cancel-mount', (payload, _check, event) => {
        mainOnly(event);
        const page = getPage(payload.id);
        // A stale renderer can cancel only the unused ticket it received.
        if (typeof payload.src !== 'string' ||
            !page.ticket ||
            page.ticket !== payload.src ||
            page.guest)
            return;
        release(page, false);
        page.tab.generation++;
        page.tab.restore = true;
        publish();
    });
    options.handle('desktop-client:browser-viewport', (payload, check, event) => {
        mainOnly(event);
        check();
        const page = getPage(payload.id);
        if (!page.agent ||
            payload.generation !== page.tab.generation ||
            ![payload.width, payload.height].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 8192))
            throw new Error('BROWSER_VIEW_INVALID');
        page.viewport = { width: payload.width, height: payload.height };
        return syncPageViewport(page);
    });
    options.handle('desktop-client:browser-command', async (payload, check, event) => {
        mainOnly(event);
        const page = getPage(payload.id), guest = page.guest;
        if (payload.action === 'select') {
            if (page.popup && !page.popup.isDestroyed()) {
                page.popup.show();
                page.popup.focus();
            }
            selected.set(page.tab.scope, page.tab.id);
            save();
            publish();
            return;
        }
        if (payload.action === 'certificate-continue' || payload.action === 'certificate-back') {
            check();
            const pending = page.certificateRequest;
            if (!pending ||
                pending.id !== payload.certificateId ||
                !guest ||
                guest.isDestroyed() ||
                page.navigationTarget !== pending.url ||
                page.tab.error !== 'certificate')
                throw new Error('BROWSER_CERTIFICATE_EXPIRED');
            if (payload.action === 'certificate-back') {
                // Reject this navigation without retiring the Agent context or sibling pages.
                if (page.agent) {
                    cancelCertificate(page);
                    clearLoadTimer(page);
                    await guest.loadURL('about:blank');
                    check();
                    if (page.guest !== guest || guest.isDestroyed())
                        throw new Error('BROWSER_PAGE_EXPIRED');
                    guest.navigationHistory.clear();
                    page.navigationTarget = undefined;
                    page.tab.loading = false;
                    page.tab.canGoBack = page.tab.canGoForward = false;
                }
                else
                    release(page);
                delete page.tab.artifactPath;
                delete page.tab.sessionId;
                delete page.tab.error;
                page.artifactSource = undefined;
                page.tab.url = '';
                page.tab.title = '';
                page.target = undefined;
                page.openUrl = undefined;
                if (!page.agent)
                    page.tab.generation++;
                page.tab.restore = false;
                save();
                publish();
                return;
            }
            const exceptions = certificateExceptionOrigins.get(guest.session) || new Set();
            exceptions.add(pending.origin);
            certificateExceptionOrigins.set(guest.session, exceptions);
            if (pending.fingerprint) {
                const grants = certificateGrants.get(guest.session) || new Map();
                grants.set(pending.origin, { fingerprint: pending.fingerprint, error: pending.error });
                certificateGrants.set(guest.session, grants);
            }
            page.certificateRequest = undefined;
            delete page.tab.certificate;
            delete page.tab.error;
            page.tab.loading = true;
            publish();
            // Resume the exact request/certificate presented to the user, not a blanket bypass.
            pending.finish(true);
            return;
        }
        if (payload.action === 'syncZoom') {
            check();
            if (page.agent)
                currentAgent(page.agent.job);
            if (!guest || guest.isDestroyed())
                throw new Error('BROWSER_PAGE_EXPIRED');
            const factor = guest.getZoomFactor();
            if (page.tab.zoomFactor !== factor) {
                page.tab.zoomFactor = factor;
                publish();
            }
            return;
        }
        if (payload.action === 'zoomIn' ||
            payload.action === 'zoomOut' ||
            payload.action === 'resetZoom') {
            await zoomPage(page, payload.action, check);
            return;
        }
        if (payload.action === 'restore' || (payload.action === 'reload' && page.certificateRequest)) {
            // Rebuild this guest without closing its Agent context and sibling tabs.
            release(page, false);
            page.tab.generation++;
            page.tab.restore = false;
            delete page.tab.error;
            publish();
            return;
        }
        if (payload.action === 'external') {
            if (page.tab.artifactPath && page.tab.sessionId) {
                const root = await options.workspaceFor({ sessionId: page.tab.sessionId }, check);
                if (!root)
                    throw new Error('BROWSER_ARTIFACT_INVALID');
                const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, page.tab.artifactPath);
                check();
                const error = await electron_1.shell.openPath(entry.path);
                if (error)
                    throw new Error('BROWSER_EXTERNAL_FAILED');
                return;
            }
            if (!page.tab.url)
                throw new Error('BROWSER_ADDRESS_INVALID');
            await electron_1.shell.openExternal((0, browserUrl_1.browserUrl)(page.tab.url, owner.getURL()));
            return;
        }
        if (payload.action === 'navigate' ||
            (payload.action === 'reload' && page.tab.error && page.tab.url && !page.tab.artifactPath)) {
            // A failed initial navigation can leave the guest on its blank admission page.
            // Retry the displayed address instead of reloading that blank document.
            const url = (0, browserUrl_1.browserUrl)(payload.action === 'navigate' ? payload.url : page.tab.url, owner.getURL());
            check();
            cancelCertificate(page);
            delete page.tab.artifactPath;
            delete page.tab.sessionId;
            page.tab.url = url;
            page.target = url;
            page.openUrl = url;
            save();
            if (!guest || guest.isDestroyed()) {
                release(page, false);
                page.tab.generation++;
                page.tab.restore = false;
                publish();
            }
            else {
                page.navigationTarget = url;
                await guest.loadURL(url).catch(error => {
                    if (page.guest !== guest)
                        return;
                    if (error?.code !== 'ERR_ABORTED' && error?.errno !== -3) {
                        if (page.navigationTarget === url)
                            page.navigationTarget = undefined;
                        if (page.tab.error !== 'timeout' && !page.certificateRequest) {
                            logLoadFailure(page, 'navigate-loadURL', url, error?.errno, error?.code);
                            throw new Error('BROWSER_LOAD_FAILED');
                        }
                    }
                });
            }
        }
        else if (!guest || guest.isDestroyed())
            throw new Error('BROWSER_PAGE_EXPIRED');
        else if (payload.action === 'back' && guest.navigationHistory.canGoBack()) {
            cancelCertificate(page);
            page.navigationTarget =
                guest.navigationHistory.getAllEntries()[guest.navigationHistory.getActiveIndex() - 1]?.url;
            guest.navigationHistory.goBack();
        }
        else if (payload.action === 'forward' && guest.navigationHistory.canGoForward()) {
            cancelCertificate(page);
            page.navigationTarget =
                guest.navigationHistory.getAllEntries()[guest.navigationHistory.getActiveIndex() + 1]?.url;
            guest.navigationHistory.goForward();
        }
        else if (payload.action === 'reload') {
            cancelCertificate(page);
            guest.reload();
        }
        else
            throw new Error('BROWSER_COMMAND_INVALID');
    });
    options.handle('desktop-client:browser-download', (payload, check, event) => {
        mainOnly(event);
        check();
        accountChanged();
        if (typeof payload.id !== 'string')
            throw new Error('BROWSER_DOWNLOAD_EXPIRED');
        const id = payload.id;
        const job = [...agentJobs.values()].find(job => !job.retired &&
            job.profile === profile &&
            job.downloads?.snapshot(job.scope).some(item => item.id === id));
        if (!job?.downloads)
            throw new Error('BROWSER_DOWNLOAD_EXPIRED');
        currentAgent(job);
        if (payload.action === 'cancel')
            job.downloads.cancel(id);
        else if (payload.action === 'show')
            electron_1.shell.showItemInFolder(job.downloads.file(id));
        else
            throw new Error('BROWSER_DOWNLOAD_ACTION_INVALID');
    });
    options.handle('desktop-client:browser-close', (payload, check, event) => {
        mainOnly(event);
        check();
        const page = getPage(payload.id, true);
        if (page.agent) {
            currentAgent(page.agent.job);
            return removeNativePage(page);
        }
        pages.delete(page.tab.id);
        release(page);
        reconcileSelection();
        save();
        publish();
    });
    options.handle('desktop-client:browser-close-scope', (payload, _check, event) => {
        mainOnly(event);
        accountChanged();
        if (typeof payload.scope !== 'string' || !/^(local|cloud):.{1,280}$/.test(payload.scope))
            throw new Error('BROWSER_SCOPE_INVALID');
        retireAgentJobs(payload.scope);
        for (const page of pages.values())
            if (page.tab.scope === payload.scope) {
                pages.delete(page.tab.id);
                release(page);
            }
        selected.delete(String(payload.scope));
        save();
        publish();
    });
    options.handle('desktop-client:browser-clear-data', async (payload, check, event) => {
        mainOnly(event);
        accountChanged();
        const initialProfile = profile;
        if (!profile || retired)
            throw new Error('BROWSER_PAGE_EXPIRED');
        if (clearingProfiles.has(profile))
            throw new Error('BROWSER_DATA_CLEARING');
        check();
        const origin = payload.origin === undefined
            ? undefined
            : new URL((0, browserUrl_1.browserUrl)(payload.origin, owner.getURL())).origin;
        const { ses } = browserSession();
        clearRevision++;
        if (!origin) {
            retireAgentJobs();
            for (const page of pages.values())
                if (page.agent) {
                    pages.delete(page.tab.id);
                    release(page);
                }
            for (const [scope, id] of selected)
                if (!pages.has(id))
                    selected.delete(scope);
        }
        clearingProfiles.add(initialProfile);
        if (origin)
            certificateGrants.get(ses)?.delete(origin);
        else
            certificateGrants.delete(ses);
        for (const p of pages.values()) {
            if (p.agent)
                continue;
            release(p);
            p.tab.generation++;
            p.tab.restore = true;
        }
        const current = () => {
            check();
            if (profile !== initialProfile || retired)
                throw new Error('BROWSER_PAGE_EXPIRED');
        };
        try {
            // Revoke pooled TLS connections even if a later storage/cache cleanup fails.
            await ses.closeAllConnections();
            current();
            // Retain the unsafe indicator if connection closure failed.
            if (origin)
                certificateExceptionOrigins.get(ses)?.delete(origin);
            else
                certificateExceptionOrigins.delete(ses);
            await ses.clearStorageData(origin ? { origin } : {});
            current();
            if (!origin) {
                await ses.clearCache();
                current();
                await ses.clearAuthCache();
                current();
                pages.clear();
                selected.clear();
                save(true);
            }
        }
        finally {
            clearingProfiles.delete(initialProfile);
            if (profile === initialProfile && !retired) {
                // Also retry pages restored by an account transition during cleanup.
                for (const p of pages.values())
                    if (!p.agent)
                        p.tab.generation++;
                save();
                publish();
            }
        }
    });
    return {
        closeScope(scope) {
            deletedScopes.add(scope);
            retireAgentJobs(scope);
            selected.delete(scope);
            for (const p of pages.values())
                if (p.tab.scope === scope) {
                    pages.delete(p.tab.id);
                    release(p);
                }
            save();
            publish();
        },
        dispose({ clearTabs = false } = {}) {
            unregisterAgent();
            retireAgentJobs();
            if (clearTabs) {
                for (const p of pages.values())
                    release(p);
                pages.clear();
                selected.clear();
            }
            save();
            retired = true;
            unsubscribe();
            for (const p of pages.values())
                release(p);
            pages.clear();
            for (const guest of attaching)
                if (!guest.isDestroyed())
                    guest.close();
            admitted.clear();
            owner.removeListener('will-attach-webview', willAttach);
            owner.removeListener('did-attach-webview', didAttach);
            owner.removeListener('before-input-event', ownerZoom);
            for (const cleanup of partitionCleanups.values())
                cleanup();
        },
    };
}
//# sourceMappingURL=embeddedBrowser.js.map