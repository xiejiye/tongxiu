"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.proxyTeamServiceDevLogin = exports.proxyTeamServiceRequest = exports.buildTeamServiceTarget = exports.resolveTeamServiceBaseUrl = void 0;
const DEVELOPMENT_TEAM_SERVICE_URL = 'http://127.0.0.1:3300';
const FORBIDDEN_GENERIC_PATHS = new Set(['auth/dev-login', 'dev-login', 'dev/bootstrap']);
const resolveTeamServiceBaseUrl = (environment = process.env, nodeEnvironment = process.env.NODE_ENV) => {
    const configured = environment.TEAM_SERVICE_URL?.trim();
    if (!configured) {
        return nodeEnvironment === 'development' ? DEVELOPMENT_TEAM_SERVICE_URL : null;
    }
    const url = new URL(configured);
    const isLoopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) ||
        url.username ||
        url.password) {
        throw new Error('TEAM_SERVICE_URL must use HTTPS or loopback HTTP without credentials.');
    }
    url.pathname = url.pathname.replace(/\/+$/, '');
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/+$/, '');
};
exports.resolveTeamServiceBaseUrl = resolveTeamServiceBaseUrl;
const buildTeamServiceTarget = (baseUrl, pathSegments, search) => {
    if (pathSegments.length === 0 ||
        pathSegments.some(segment => !segment ||
            segment === '.' ||
            segment === '..' ||
            segment.includes('/') ||
            segment.includes('\\'))) {
        throw new Error('Invalid team service path.');
    }
    const normalizedPath = pathSegments.join('/');
    if (FORBIDDEN_GENERIC_PATHS.has(normalizedPath)) {
        throw new Error('Development authentication must use the dedicated bridge.');
    }
    const target = new URL(pathSegments.map(segment => encodeURIComponent(segment)).join('/'), `${baseUrl}/`);
    target.search = search;
    return target;
};
exports.buildTeamServiceTarget = buildTeamServiceTarget;
const errorResponse = (status, code, message) => Response.json({
    error: { code, message },
}, { status });
const copyResponse = async (upstream) => {
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const name of [
        'content-length',
        'content-range',
        'accept-ranges',
        'content-disposition',
        'etag',
        'retry-after',
        'x-content-type-options',
    ]) {
        const value = upstream.headers.get(name);
        if (value)
            headers.set(name, value);
    }
    const contentType = upstream.headers.get('content-type');
    const replayed = upstream.headers.get('idempotent-replayed');
    if (contentType)
        headers.set('Content-Type', contentType);
    if (replayed)
        headers.set('idempotent-replayed', replayed);
    return new Response(upstream.body, {
        status: upstream.status,
        headers,
    });
};
const proxyTeamServiceRequest = async (request, pathSegments) => {
    let baseUrl;
    let target;
    try {
        baseUrl = (0, exports.resolveTeamServiceBaseUrl)();
        if (!baseUrl) {
            return errorResponse(503, 'TEAM_SERVICE_NOT_CONFIGURED', 'The team service is not configured.');
        }
        target = (0, exports.buildTeamServiceTarget)(baseUrl, pathSegments, new URL(request.url).search);
    }
    catch (error) {
        return errorResponse(400, 'TEAM_SERVICE_PROXY_PATH_INVALID', error instanceof Error ? error.message : 'Invalid team service request.');
    }
    const headers = new Headers({ Accept: 'application/json' });
    const authorization = request.headers.get('authorization');
    const contentType = request.headers.get('content-type');
    if (authorization)
        headers.set('Authorization', authorization);
    if (contentType)
        headers.set('Content-Type', contentType);
    for (const name of ['range', 'if-range', 'x-team-space']) {
        const value = request.headers.get(name);
        if (value)
            headers.set(name, value);
    }
    const isFileRequest = pathSegments.includes('files');
    try {
        const upstream = await fetch(target, {
            method: request.method,
            headers,
            ...(request.method === 'GET' || request.method === 'HEAD'
                ? {}
                : { body: request.body, duplex: 'half' }),
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.any([
                request.signal,
                AbortSignal.timeout(isFileRequest ? 600_000 : 30_000),
            ]),
        });
        return copyResponse(upstream);
    }
    catch {
        return errorResponse(502, 'TEAM_SERVICE_UNAVAILABLE', 'The team service is unavailable.');
    }
};
exports.proxyTeamServiceRequest = proxyTeamServiceRequest;
const proxyTeamServiceDevLogin = async (request) => {
    const bootstrapSecret = process.env.TEAM_SERVICE_BOOTSTRAP_SECRET?.trim();
    if (process.env.NODE_ENV === 'production' || !bootstrapSecret) {
        return errorResponse(404, 'TEAM_DEV_LOGIN_DISABLED', 'Development team login is disabled.');
    }
    const baseUrl = (0, exports.resolveTeamServiceBaseUrl)();
    if (!baseUrl) {
        return errorResponse(503, 'TEAM_SERVICE_NOT_CONFIGURED', 'The team service is not configured.');
    }
    let body;
    try {
        body = (await request.json());
    }
    catch {
        return errorResponse(400, 'TEAM_DEV_LOGIN_INVALID', 'Invalid JSON body.');
    }
    if (typeof body.organizationSlug !== 'string' ||
        !body.organizationSlug.trim() ||
        typeof body.email !== 'string' ||
        !body.email.trim()) {
        return errorResponse(400, 'TEAM_DEV_LOGIN_INVALID', 'organizationSlug and email are required.');
    }
    try {
        const upstream = await fetch(new URL('auth/dev-login', `${baseUrl}/`), {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'x-bootstrap-secret': bootstrapSecret,
            },
            body: JSON.stringify({
                organizationSlug: body.organizationSlug.trim(),
                email: body.email.trim(),
            }),
            cache: 'no-store',
            signal: AbortSignal.timeout(15_000),
        });
        return copyResponse(upstream);
    }
    catch {
        return errorResponse(502, 'TEAM_SERVICE_UNAVAILABLE', 'The team service is unavailable.');
    }
};
exports.proxyTeamServiceDevLogin = proxyTeamServiceDevLogin;
//# sourceMappingURL=teamServiceProxy.js.map