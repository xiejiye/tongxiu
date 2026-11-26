"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTeamServicePathname = exports.resolveTeamServiceUrl = exports.buildTeamServiceUrl = exports.resolveTeamServiceBaseUrl = void 0;
const DEVELOPMENT_TEAM_SERVICE_URL = 'http://127.0.0.1:3300';
const normalizedBasePathname = (url) => url.pathname.replace(/\/+$/, '');
const isWithinTeamServiceBase = (base, target) => {
    if (target.origin !== base.origin)
        return false;
    const basePathname = normalizedBasePathname(base);
    return (!basePathname ||
        target.pathname === basePathname ||
        target.pathname.startsWith(`${basePathname}/`));
};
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
    url.pathname = normalizedBasePathname(url);
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/+$/, '');
};
exports.resolveTeamServiceBaseUrl = resolveTeamServiceBaseUrl;
const buildTeamServiceUrl = (baseUrl, servicePath) => {
    const base = new URL(baseUrl);
    base.pathname = `${normalizedBasePathname(base)}/`;
    base.search = '';
    base.hash = '';
    const normalizedServicePath = servicePath.trim();
    if (!normalizedServicePath ||
        normalizedServicePath.startsWith('//') ||
        normalizedServicePath.includes('\\')) {
        throw new Error('Invalid team service URL.');
    }
    const target = new URL(normalizedServicePath.replace(/^\/+/, ''), base);
    if (!isWithinTeamServiceBase(base, target)) {
        throw new Error('Team service URL is outside the configured base path.');
    }
    return target;
};
exports.buildTeamServiceUrl = buildTeamServiceUrl;
const resolveTeamServiceUrl = (baseUrl, reference) => {
    const normalizedReference = reference.trim();
    if (!normalizedReference)
        throw new Error('Invalid team service URL.');
    if (!/^[a-z][a-z\d+.-]*:/i.test(normalizedReference) && !normalizedReference.startsWith('//')) {
        return (0, exports.buildTeamServiceUrl)(baseUrl, normalizedReference);
    }
    const base = new URL(baseUrl);
    const target = new URL(normalizedReference, base);
    if (!isWithinTeamServiceBase(base, target)) {
        throw new Error('Team service URL is outside the configured base path.');
    }
    return target;
};
exports.resolveTeamServiceUrl = resolveTeamServiceUrl;
const getTeamServicePathname = (baseUrl, target) => {
    const base = new URL(baseUrl);
    if (!isWithinTeamServiceBase(base, target))
        return null;
    const basePathname = normalizedBasePathname(base);
    return basePathname ? target.pathname.slice(basePathname.length) || '/' : target.pathname;
};
exports.getTeamServicePathname = getTeamServicePathname;
//# sourceMappingURL=teamServiceBaseUrl.js.map