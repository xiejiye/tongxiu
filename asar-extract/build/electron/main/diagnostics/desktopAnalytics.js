"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveDesktopActivityRequest = resolveDesktopActivityRequest;
exports.postDesktopActivity = postDesktopActivity;
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0';
const ACTIVITY_MACHINE_ID = 'simulator-f31d2afc795804bbff66711fdc50fd44228798698e70438c70d4ba1501b248b8';
const REQUEST_TIMEOUT_MS = 10_000;
function normalizeHttpOrigin(value) {
    try {
        const url = new URL(String(value || '').trim());
        if (url.protocol !== 'https:' && url.protocol !== 'http:')
            return '';
        return url.origin;
    }
    catch {
        return '';
    }
}
function normalizeApiPrefix(value, fallback) {
    const normalized = String(value || fallback).trim();
    if (!normalized)
        return fallback;
    return `/${normalized.replace(/^\/+|\/+$/g, '')}`;
}
function resolveDesktopActivityRequest(authState, environment = process.env) {
    const accessToken = String(authState.accessToken || '').trim();
    if (!accessToken)
        return null;
    const origin = normalizeHttpOrigin(environment.NEXT_PUBLIC_DESKTOP_REMOTE_API_URL ||
        environment.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN ||
        environment.NEXT_PUBLIC_MAIN_SITE_URL ||
        environment.NEXT_PUBLIC_API_URL);
    if (!origin)
        return null;
    const officeIdentity = String(authState.officeIdentity || '').trim();
    const isTeam = Boolean(officeIdentity && officeIdentity !== 'personal');
    const prefix = normalizeApiPrefix(isTeam ? environment.NEXT_PUBLIC_ORG_API_PREFIX : environment.NEXT_PUBLIC_BASIC_API_PREFIX, isTeam ? '/api/web/org' : '/api/web');
    return {
        url: `${origin}${prefix}/b/v1/m`,
        accessToken,
        orgCode: isTeam ? officeIdentity : '',
    };
}
async function postDesktopActivity({ authState, environment = process.env, fetchImpl = fetch, now = Date.now, userAgent, }) {
    const request = resolveDesktopActivityRequest(authState, environment);
    if (!request) {
        return { success: false, error: 'missing desktop analytics endpoint or access token' };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetchImpl(request.url, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${request.accessToken}`,
                'X-Org-Code': request.orgCode,
            },
            body: JSON.stringify({
                common_header: {
                    client_agent: String(userAgent || DEFAULT_USER_AGENT).slice(0, 1024),
                    machine_id: ACTIVITY_MACHINE_ID,
                },
                metrics: [
                    {
                        metric_type: 'event',
                        event: {
                            event_name: 'activity',
                            event_params: {
                                id: '1',
                                name: 'activity',
                                prompt: String(now()),
                            },
                        },
                    },
                ],
            }),
        });
        return response.ok
            ? { success: true, status: response.status }
            : { success: false, status: response.status, error: `HTTP ${response.status}` };
    }
    catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    finally {
        clearTimeout(timeout);
    }
}
//# sourceMappingURL=desktopAnalytics.js.map