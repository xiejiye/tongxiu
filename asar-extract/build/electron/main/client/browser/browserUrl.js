"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.browserUrl = browserUrl;
/** Address-bar policy. Artifact URLs are admitted separately through workspace grants. */
function browserUrl(value, internalUrl) {
    if (typeof value !== 'string' || value.length > 16_384 || !value.trim())
        throw new Error('BROWSER_ADDRESS_INVALID');
    const input = value.trim();
    // eslint-disable-next-line no-control-regex -- Reject controls before URL parsing can strip them.
    if (/[\u0000-\u0020\u007f]/.test(input))
        throw new Error('BROWSER_ADDRESS_INVALID');
    // Allow the empty page for both address-bar navigation and Agent startup probes.
    if (input === 'about:blank')
        return input;
    const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
    const hostPort = /^[\w.-]+:\d+(?:\/|$)/.test(input);
    const url = new URL(hasScheme && !hostPort ? input : `https://${input}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new Error('BROWSER_ADDRESS_INVALID');
    if (internalUrl) {
        try {
            const internal = new URL(internalUrl);
            const loopback = (host) => {
                const name = host.replace(/\.$/, '');
                return (name === 'localhost' ||
                    name.endsWith('.localhost') ||
                    name === '[::1]' ||
                    /^127\./.test(name) ||
                    // URL serializes IPv4-mapped IPv6 addresses using hexadecimal IPv4 words.
                    /^\[::ffff:7f[\da-f]{2}:[\da-f]{1,4}\]$/.test(name));
            };
            const port = (value) => value.port || (value.protocol === 'https:' ? '443' : '80');
            if (url.origin === internal.origin ||
                (loopback(url.hostname) && loopback(internal.hostname) && port(url) === port(internal)))
                throw new Error('BROWSER_ADDRESS_INTERNAL');
        }
        catch (error) {
            if (error instanceof Error && error.message === 'BROWSER_ADDRESS_INTERNAL')
                throw error;
        }
    }
    return url.href;
}
//# sourceMappingURL=browserUrl.js.map