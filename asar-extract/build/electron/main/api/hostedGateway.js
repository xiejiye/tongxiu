"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isOfficialHostedGatewayUrl = isOfficialHostedGatewayUrl;
exports.getDesktopHostedGatewayOrigin = getDesktopHostedGatewayOrigin;
exports.resolveBuiltInHostedServiceUrl = resolveBuiltInHostedServiceUrl;
const DESKTOP_REMOTE_ORIGIN_KEYS = [
    'NEXT_PUBLIC_DESKTOP_REMOTE_API_URL',
    'NEXT_PUBLIC_REMOTE_AUTH_ORIGIN',
    'NEXT_PUBLIC_MAIN_SITE_URL',
    'NEXT_PUBLIC_API_URL',
];
const OFFICIAL_HOST_SUFFIX = 'xiaohuanxiong.com';
const OFFICIAL_HOST_IPS = new Set(['10.158.136.99']);
function parseHttpUrl(value) {
    const normalized = String(value || '').trim();
    if (!normalized)
        return null;
    try {
        const url = new URL(normalized);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    }
    catch {
        return null;
    }
}
function isOfficialHostedGatewayHost(hostname) {
    const normalized = hostname.toLowerCase().replace(/\.$/, '');
    return (normalized === OFFICIAL_HOST_SUFFIX ||
        normalized.endsWith(`.${OFFICIAL_HOST_SUFFIX}`) ||
        OFFICIAL_HOST_IPS.has(normalized));
}
function isOfficialHostedGatewayUrl(value) {
    const url = parseHttpUrl(value);
    return Boolean(url && isOfficialHostedGatewayHost(url.hostname));
}
function getDesktopHostedGatewayOrigin(env = process.env) {
    for (const key of DESKTOP_REMOTE_ORIGIN_KEYS) {
        const configuredValue = String(env[key] || '').trim();
        if (!configuredValue)
            continue;
        const url = parseHttpUrl(configuredValue);
        return url && isOfficialHostedGatewayHost(url.hostname) ? url.origin : '';
    }
    return '';
}
/**
 * Align app-owned hosted service URLs with the active desktop environment.
 * User-configured provider URLs are deliberately left untouched.
 */
function resolveBuiltInHostedServiceUrl(configuredUrl, env = process.env) {
    const configured = parseHttpUrl(configuredUrl);
    if (!configured || !isOfficialHostedGatewayHost(configured.hostname)) {
        return configuredUrl;
    }
    const desktopOrigin = getDesktopHostedGatewayOrigin(env);
    if (!desktopOrigin || configured.origin === desktopOrigin) {
        return configuredUrl;
    }
    return new URL(`${configured.pathname}${configured.search}`, desktopOrigin).toString();
}
//# sourceMappingURL=hostedGateway.js.map