"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OAuthConnectorManager = void 0;
exports.createPkceCodeChallenge = createPkceCodeChallenge;
exports.isOAuthConnectorCallbackUrl = isOAuthConnectorCallbackUrl;
exports.findOAuthConnectorCallbackUrl = findOAuthConnectorCallbackUrl;
exports.redactOAuthConnectorUrlForLog = redactOAuthConnectorUrlForLog;
exports.applyOAuthAccessTokenToMcpContent = applyOAuthAccessTokenToMcpContent;
exports.setOAuthMcpEnabledInContent = setOAuthMcpEnabledInContent;
exports.removeOAuthMcpServersFromContent = removeOAuthMcpServersFromContent;
const node_crypto_1 = require("node:crypto");
const AUTHORIZATION_TIMEOUT_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const REFRESH_EARLY_MS = 60 * 1000;
const MIN_REFRESH_DELAY_MS = 1000;
const MAX_TIMER_DELAY_MS = 2_147_000_000;
const TRANSIENT_REFRESH_RETRY_MS = 60 * 1000;
class OAuthRequestError extends Error {
    oauthError;
    constructor(message, oauthError) {
        super(message);
        this.oauthError = oauthError;
        this.name = 'OAuthRequestError';
    }
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function parseMcpConfig(content) {
    const parsed = JSON.parse(content);
    if (!isRecord(parsed))
        throw new Error('MCP 配置必须是 JSON 对象');
    if (parsed.mcpServers !== undefined && !isRecord(parsed.mcpServers)) {
        throw new Error('MCP 配置中的 mcpServers 必须是 JSON 对象');
    }
    return parsed;
}
function providerServerNames(provider) {
    return Object.keys(provider.mcpServers);
}
function getProviderServers(provider, content) {
    try {
        const config = parseMcpConfig(content);
        const servers = isRecord(config.mcpServers) ? config.mcpServers : {};
        const values = providerServerNames(provider).map(name => servers[name]);
        return values.length > 0 && values.every(isRecord)
            ? values
            : null;
    }
    catch {
        return null;
    }
}
function normalizeTrustedEndpoint(provider, value, field) {
    if (typeof value !== 'string') {
        throw new Error(`${provider.oauthLabel} OAuth metadata 缺少 ${field}`);
    }
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' ||
        parsed.origin !== new URL(provider.issuer).origin ||
        parsed.username ||
        parsed.password) {
        throw new Error(`${provider.oauthLabel} OAuth metadata 的 ${field} 不可信`);
    }
    return parsed.toString();
}
async function readJsonResponse(response) {
    const text = await response.text();
    if (!text)
        return null;
    try {
        const parsed = JSON.parse(text);
        return isRecord(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
function responseErrorMessage(body, fallback) {
    const value = body?.error_description || body?.message || body?.error;
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}
function networkErrorMessage(provider, error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `${provider.oauthLabel} OAuth 网络请求失败：${detail}`;
}
function createPkceCodeChallenge(codeVerifier) {
    return (0, node_crypto_1.createHash)('sha256').update(codeVerifier).digest('base64url');
}
function normalizedCallbackPath(pathname) {
    return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}
function isOAuthConnectorCallbackUrl(provider, rawUrl) {
    try {
        const actual = new URL(rawUrl);
        const expected = new URL(provider.redirectUri);
        return (actual.protocol === expected.protocol &&
            actual.hostname === expected.hostname &&
            actual.port === expected.port &&
            normalizedCallbackPath(actual.pathname) === normalizedCallbackPath(expected.pathname));
    }
    catch {
        return false;
    }
}
function findOAuthConnectorCallbackUrl(provider, commandLine) {
    return commandLine.find(value => isOAuthConnectorCallbackUrl(provider, value)) || null;
}
function redactOAuthConnectorUrlForLog(provider, value) {
    return isOAuthConnectorCallbackUrl(provider, value)
        ? `${provider.redirectUri}?<redacted>`
        : value;
}
function applyOAuthAccessTokenToMcpContent(provider, content, accessToken, enable = true) {
    const token = accessToken
        .trim()
        .replace(/^Bearer\s+/i, '')
        .trim();
    if (!token)
        throw new Error(`${provider.oauthLabel} access_token 为空`);
    const config = parseMcpConfig(content);
    const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
    for (const [name, template] of Object.entries(provider.mcpServers)) {
        const existing = isRecord(servers[name]) ? servers[name] : {};
        const headers = {
            ...(isRecord(template.headers) ? template.headers : {}),
            ...(isRecord(existing.headers) ? existing.headers : {}),
        };
        delete headers.Authorization;
        delete headers.authorization;
        const nextServer = {
            ...existing,
            ...template,
            _connectorId: provider.id,
            _connectorName: provider.name,
            credentialRef: provider.credentialRef,
            headers,
            disabled: enable ? false : existing.disabled === true,
        };
        if (!Object.keys(headers).length)
            delete nextServer.headers;
        servers[name] = nextServer;
    }
    return `${JSON.stringify({ ...config, mcpServers: servers }, null, 4)}\n`;
}
function setOAuthMcpEnabledInContent(provider, content, enabled) {
    const config = parseMcpConfig(content);
    const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
    for (const name of providerServerNames(provider)) {
        const existing = servers[name];
        if (!isRecord(existing))
            throw new Error(`${provider.name}尚未完成 OAuth 授权`);
        servers[name] = { ...existing, disabled: !enabled };
    }
    return `${JSON.stringify({ ...config, mcpServers: servers }, null, 4)}\n`;
}
function removeOAuthMcpServersFromContent(provider, content) {
    const config = parseMcpConfig(content);
    const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
    let changed = false;
    for (const name of providerServerNames(provider)) {
        if (!(name in servers))
            continue;
        delete servers[name];
        changed = true;
    }
    return changed ? `${JSON.stringify({ ...config, mcpServers: servers }, null, 4)}\n` : content;
}
function hasSameState(expected, actual) {
    const left = Buffer.from(expected);
    const right = Buffer.from(actual);
    return left.length === right.length && (0, node_crypto_1.timingSafeEqual)(left, right);
}
class OAuthConnectorManager {
    provider;
    deps;
    authorizationAttempt = null;
    pending = null;
    phase = null;
    lastError = null;
    authorizationTimer = null;
    refreshTimer = null;
    refreshInFlight = null;
    credentialGeneration = 0;
    statusChanged = null;
    constructor(provider, dependencies) {
        this.provider = provider;
        this.deps = {
            fetchFn: fetch,
            now: Date.now,
            randomBase64Url: () => (0, node_crypto_1.randomBytes)(32).toString('base64url'),
            ...dependencies,
        };
    }
    onStatusChanged(callback) {
        this.statusChanged = callback;
    }
    getStatus() {
        const credential = this.deps.readCredential();
        const servers = getProviderServers(this.provider, this.deps.readMcpConfig().content);
        const hasCredential = Boolean(credential?.accessToken);
        const configured = Boolean(servers);
        const enabled = configured && servers.every(server => server.disabled !== true);
        const credentialExpired = credential?.expiresAt !== undefined && credential.expiresAt <= this.deps.now();
        let state = this.phase;
        if (configured && (!hasCredential || credentialExpired) && (!state || state === 'ready')) {
            state = 'needs_reauth';
        }
        else if (!state) {
            if (!hasCredential)
                state = 'not_connected';
            else if (credentialExpired) {
                state = 'needs_reauth';
            }
            else
                state = 'ready';
        }
        return {
            state,
            configured,
            enabled,
            expiresAt: credential?.expiresAt ?? null,
            error: this.lastError ||
                (!hasCredential && configured
                    ? `${this.provider.oauthLabel} OAuth 凭证不可用，请重新授权或解绑`
                    : null),
        };
    }
    getRuntimeCredential() {
        const credential = this.deps.readCredential();
        if (!credential?.accessToken)
            return null;
        return {
            credentialRef: this.provider.credentialRef,
            headers: { Authorization: `${credential.tokenType || 'Bearer'} ${credential.accessToken}` },
        };
    }
    async startAuthorization() {
        if (this.authorizationAttempt) {
            throw new Error(`${this.provider.oauthLabel} OAuth 授权正在进行中`);
        }
        const attempt = {};
        this.authorizationAttempt = attempt;
        this.credentialGeneration += 1;
        this.clearAuthorizationTimer();
        this.clearRefreshTimer();
        this.phase = 'authorizing';
        this.lastError = null;
        this.emitStatusChanged();
        try {
            const resource = await this.discoverProtectedResourceMetadata();
            if (!this.isAuthorizationActive(attempt))
                return this.getStatus();
            const metadata = await this.discoverMetadata();
            if (!this.isAuthorizationActive(attempt))
                return this.getStatus();
            const registration = await this.ensureRegistration(metadata.registrationEndpoint);
            if (!this.isAuthorizationActive(attempt))
                return this.getStatus();
            const existingServers = getProviderServers(this.provider, this.deps.readMcpConfig().content);
            const state = this.deps.randomBase64Url();
            const codeVerifier = this.deps.randomBase64Url();
            const authorizationUrl = new URL(metadata.authorizationEndpoint);
            authorizationUrl.searchParams.set('response_type', 'code');
            authorizationUrl.searchParams.set('client_id', registration.clientId);
            authorizationUrl.searchParams.set('redirect_uri', registration.redirectUri);
            authorizationUrl.searchParams.set('code_challenge', createPkceCodeChallenge(codeVerifier));
            authorizationUrl.searchParams.set('code_challenge_method', 'S256');
            authorizationUrl.searchParams.set('state', state);
            if (this.provider.scope)
                authorizationUrl.searchParams.set('scope', this.provider.scope);
            authorizationUrl.searchParams.set('resource', resource);
            this.pending = {
                attempt,
                exchangeStarted: false,
                enableAfterExchange: existingServers
                    ? existingServers.every(server => server.disabled !== true)
                    : true,
                state,
                codeVerifier,
                registration,
                tokenEndpoint: metadata.tokenEndpoint,
                resource,
                createdAt: this.deps.now(),
            };
            await this.deps.openExternal(authorizationUrl.toString());
            if (!this.isAuthorizationActive(attempt))
                return this.getStatus();
            this.authorizationTimer = setTimeout(() => {
                if (!this.isAuthorizationActive(attempt))
                    return;
                this.finishAuthorizationAttempt(attempt);
                this.phase = 'error';
                this.lastError = `${this.provider.oauthLabel} OAuth 授权已超时，请重新连接`;
                this.resumeCredentialTimer();
                this.emitStatusChanged();
            }, AUTHORIZATION_TIMEOUT_MS);
            this.authorizationTimer.unref?.();
            return this.getStatus();
        }
        catch (error) {
            if (!this.isAuthorizationActive(attempt))
                return this.getStatus();
            this.finishAuthorizationAttempt(attempt);
            this.setError(error);
            this.resumeCredentialTimer();
            throw error;
        }
    }
    cancelAuthorization() {
        const attempt = this.authorizationAttempt;
        if (!attempt)
            return this.getStatus();
        this.finishAuthorizationAttempt(attempt);
        this.phase = this.getStatus().configured ? 'ready' : 'not_connected';
        this.lastError = null;
        this.resumeCredentialTimer();
        this.emitStatusChanged();
        return this.getStatus();
    }
    async handleCallback(rawUrl) {
        if (!isOAuthConnectorCallbackUrl(this.provider, rawUrl)) {
            throw new Error(`不是${this.provider.oauthLabel} OAuth 回调地址`);
        }
        const pending = this.pending;
        if (!pending)
            throw new Error('授权会话不存在或已取消，请重新连接');
        const callbackUrl = new URL(rawUrl);
        const state = callbackUrl.searchParams.get('state') || '';
        if (!state || !hasSameState(pending.state, state)) {
            throw new Error(`${this.provider.oauthLabel} OAuth 回调校验失败，已忽略该回调`);
        }
        const callbackError = callbackUrl.searchParams.get('error');
        if (callbackError) {
            this.finishAuthorizationAttempt(pending.attempt);
            const description = callbackUrl.searchParams.get('error_description');
            const error = new Error(description || `${this.provider.oauthLabel}授权失败：${callbackError}`);
            this.setError(error);
            this.resumeCredentialTimer();
            throw error;
        }
        const code = callbackUrl.searchParams.get('code') || '';
        if (!code)
            throw new Error(`${this.provider.oauthLabel} OAuth 回调缺少授权码`);
        if (pending.exchangeStarted) {
            throw new Error(`${this.provider.oauthLabel} OAuth 授权码正在处理中`);
        }
        if (this.deps.now() - pending.createdAt > AUTHORIZATION_TIMEOUT_MS) {
            this.finishAuthorizationAttempt(pending.attempt);
            this.phase = 'needs_reauth';
            this.lastError = `${this.provider.oauthLabel} OAuth 授权已超时，请重新连接`;
            this.resumeCredentialTimer();
            this.emitStatusChanged();
            throw new Error(this.lastError);
        }
        pending.exchangeStarted = true;
        this.phase = 'exchanging';
        this.lastError = null;
        this.emitStatusChanged();
        try {
            const tokens = await this.requestTokens(pending.tokenEndpoint, {
                grant_type: 'authorization_code',
                client_id: pending.registration.clientId,
                code,
                redirect_uri: pending.registration.redirectUri,
                code_verifier: pending.codeVerifier,
                resource: pending.resource,
            });
            if (!this.isAuthorizationActive(pending.attempt) || this.pending !== pending) {
                return this.getStatus();
            }
            const credential = this.toCredential(tokens, pending.registration);
            this.deps.writeCredential(credential);
            this.applyAccessToken(credential.accessToken, pending.enableAfterExchange);
            this.finishAuthorizationAttempt(pending.attempt);
            this.phase = 'ready';
            this.lastError = null;
            this.scheduleCredentialTimer(credential);
            this.emitStatusChanged();
            return this.getStatus();
        }
        catch (error) {
            if (!this.isAuthorizationActive(pending.attempt) || this.pending !== pending) {
                return this.getStatus();
            }
            this.finishAuthorizationAttempt(pending.attempt);
            this.setError(error);
            this.resumeCredentialTimer();
            throw error;
        }
    }
    async restore() {
        const credential = this.deps.readCredential();
        if (!credential)
            return this.getStatus();
        if (credential.expiresAt !== undefined &&
            credential.expiresAt <= this.deps.now() + REFRESH_EARLY_MS) {
            if (!credential.refreshToken) {
                this.phase = 'needs_reauth';
                this.lastError = `${this.provider.oauthLabel}登录已过期，请重新连接`;
                this.disableMcpAfterCredentialFailure();
                this.emitStatusChanged();
                return this.getStatus();
            }
            return this.refresh();
        }
        this.applyAccessToken(credential.accessToken, false);
        this.phase = 'ready';
        this.lastError = null;
        this.scheduleCredentialTimer(credential);
        this.emitStatusChanged();
        return this.getStatus();
    }
    async setEnabled(enabled) {
        const current = this.deps.readMcpConfig();
        const credential = this.deps.readCredential();
        const credentialExpired = credential?.expiresAt !== undefined && credential.expiresAt <= this.deps.now();
        if (enabled &&
            (!credential?.accessToken || credentialExpired || this.phase === 'needs_reauth')) {
            throw new Error(`${this.provider.oauthLabel} OAuth 凭证不可用，请重新授权`);
        }
        if (!credential?.accessToken && !getProviderServers(this.provider, current.content)) {
            throw new Error(`${this.provider.name}尚未完成 OAuth 授权`);
        }
        const nextContent = setOAuthMcpEnabledInContent(this.provider, current.content, enabled);
        if (nextContent !== current.content)
            this.deps.writeMcpConfig(nextContent);
        this.emitStatusChanged();
        return this.getStatus();
    }
    unbind() {
        const attempt = this.authorizationAttempt;
        if (attempt)
            this.finishAuthorizationAttempt(attempt);
        this.credentialGeneration += 1;
        this.clearRefreshTimer();
        try {
            const current = this.deps.readMcpConfig();
            const nextContent = removeOAuthMcpServersFromContent(this.provider, current.content);
            if (nextContent !== current.content)
                this.deps.writeMcpConfig(nextContent);
            this.deps.clearCredential();
            this.phase = 'not_connected';
            this.lastError = null;
            this.emitStatusChanged();
            return this.getStatus();
        }
        catch (error) {
            this.phase = 'error';
            this.lastError = error instanceof Error ? error.message : String(error);
            this.emitStatusChanged();
            throw error;
        }
    }
    dispose() {
        // In-flight metadata/token/refresh requests may still resolve after the
        // window starts closing. Advance the credential generation so their
        // completion handlers cannot write credentials or MCP configuration back
        // into a retired client profile.
        this.credentialGeneration += 1;
        this.clearAuthorizationTimer();
        this.clearRefreshTimer();
        this.authorizationAttempt = null;
        this.pending = null;
        this.statusChanged = null;
    }
    async discoverMetadata() {
        const response = await this.fetch(this.provider.metadataUrl, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readJsonResponse(response);
        if (!response.ok) {
            throw new Error(`读取${this.provider.oauthLabel} OAuth metadata 失败（HTTP ${response.status}）：${responseErrorMessage(body, '请稍后重试')}`);
        }
        if (!body || body.issuer !== this.provider.issuer) {
            throw new Error(`${this.provider.oauthLabel} OAuth metadata 的 issuer 不匹配`);
        }
        return {
            issuer: body.issuer,
            authorizationEndpoint: normalizeTrustedEndpoint(this.provider, body.authorization_endpoint, 'authorization_endpoint'),
            tokenEndpoint: normalizeTrustedEndpoint(this.provider, body.token_endpoint, 'token_endpoint'),
            registrationEndpoint: this.provider.clientId
                ? undefined
                : normalizeTrustedEndpoint(this.provider, body.registration_endpoint, 'registration_endpoint'),
        };
    }
    async discoverProtectedResourceMetadata() {
        let metadataUrl = this.provider.protectedResourceMetadataUrl;
        let resource = this.provider.entryResource;
        if (this.provider.discoverResourceFromMcp) {
            const server = Object.values(this.provider.mcpServers)[0];
            const mcpUrl = server?.url;
            if (typeof mcpUrl !== 'string' || Object.keys(this.provider.mcpServers).length !== 1) {
                throw new Error(`${this.provider.oauthLabel} MCP 资源地址无效`);
            }
            const parsedMcpUrl = new URL(mcpUrl);
            if (parsedMcpUrl.protocol !== 'https:' || parsedMcpUrl.username || parsedMcpUrl.password) {
                throw new Error(`${this.provider.oauthLabel} MCP 资源地址不可信`);
            }
            const challenge = await this.fetch(parsedMcpUrl, {
                headers: { Accept: 'application/json' },
                redirect: 'error',
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (challenge.status !== 401) {
                throw new Error(`${this.provider.oauthLabel} MCP 未返回 OAuth 认证挑战（HTTP ${challenge.status}）`);
            }
            metadataUrl = /(?:^|[,\s])resource_metadata\s*=\s*"([^"]+)"/i.exec(challenge.headers.get('www-authenticate') || '')?.[1];
            if (!metadataUrl) {
                throw new Error(`${this.provider.oauthLabel} MCP 认证挑战缺少 resource_metadata`);
            }
            resource = parsedMcpUrl.toString();
        }
        if (!metadataUrl)
            return resource;
        const parsedUrl = new URL(metadataUrl);
        if (parsedUrl.protocol !== 'https:' ||
            parsedUrl.origin !== new URL(resource).origin ||
            parsedUrl.username ||
            parsedUrl.password) {
            throw new Error(`${this.provider.oauthLabel} Protected Resource Metadata 地址不可信`);
        }
        const response = await this.fetch(parsedUrl, {
            headers: { Accept: 'application/json' },
            redirect: this.provider.discoverResourceFromMcp ? 'error' : undefined,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readJsonResponse(response);
        if (!response.ok) {
            throw new Error(`读取${this.provider.oauthLabel} Protected Resource Metadata 失败（HTTP ${response.status}）：${responseErrorMessage(body, '请稍后重试')}`);
        }
        const authorizationServers = body?.authorization_servers;
        if (body?.resource !== resource ||
            !Array.isArray(authorizationServers) ||
            !authorizationServers.includes(this.provider.issuer)) {
            throw new Error(`${this.provider.oauthLabel} Protected Resource Metadata 与目标资源不匹配`);
        }
        return body.resource;
    }
    async ensureRegistration(registrationEndpoint) {
        if (this.provider.clientId) {
            return {
                clientId: this.provider.clientId,
                clientName: this.provider.clientName,
                redirectUri: this.provider.redirectUri,
                registeredAt: new Date(this.deps.now()).toISOString(),
            };
        }
        if (!registrationEndpoint)
            throw new Error('OAuth metadata 缺少 registration_endpoint');
        const saved = this.deps.readRegistration();
        if (saved?.clientId &&
            saved.clientName === this.provider.clientName &&
            saved.redirectUri === this.provider.redirectUri) {
            return saved;
        }
        const response = await this.fetch(registrationEndpoint, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_name: this.provider.clientName,
                redirect_uris: [this.provider.redirectUri],
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readJsonResponse(response);
        if (!response.ok) {
            throw new Error(`${this.provider.oauthLabel} OAuth 客户端注册失败（HTTP ${response.status}）：${responseErrorMessage(body, '请稍后重试')}`);
        }
        if (!body || typeof body.client_id !== 'string' || !body.client_id.trim()) {
            throw new Error(`${this.provider.oauthLabel} OAuth 客户端注册响应缺少 client_id`);
        }
        const registration = {
            clientId: body.client_id.trim(),
            clientName: this.provider.clientName,
            redirectUri: this.provider.redirectUri,
            registeredAt: new Date(this.deps.now()).toISOString(),
        };
        this.deps.writeRegistration(registration);
        return registration;
    }
    async requestTokens(tokenEndpoint, params) {
        const response = await this.fetch(tokenEndpoint, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(params).toString(),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await readJsonResponse(response);
        if (!response.ok) {
            const oauthError = typeof body?.error === 'string' ? body.error : undefined;
            throw new OAuthRequestError(`${this.provider.oauthLabel} Token 请求失败：${responseErrorMessage(body, `HTTP ${response.status}`)}`, oauthError);
        }
        if (!body || typeof body.access_token !== 'string' || !body.access_token.trim()) {
            throw new Error(`${this.provider.oauthLabel} Token 响应缺少 access_token`);
        }
        const expiresIn = typeof body.expires_in === 'number'
            ? body.expires_in
            : typeof body.expires_in === 'string' && body.expires_in.trim()
                ? Number(body.expires_in)
                : undefined;
        return {
            accessToken: body.access_token.trim(),
            refreshToken: typeof body.refresh_token === 'string' && body.refresh_token.trim()
                ? body.refresh_token.trim()
                : undefined,
            tokenType: typeof body.token_type === 'string' && body.token_type.trim()
                ? body.token_type.trim()
                : 'Bearer',
            scope: typeof body.scope === 'string' ? body.scope : undefined,
            expiresIn: expiresIn !== undefined && Number.isFinite(expiresIn) ? expiresIn : undefined,
        };
    }
    toCredential(tokens, registration, previous) {
        return {
            ...registration,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken || previous?.refreshToken,
            tokenType: tokens.tokenType,
            scope: tokens.scope || previous?.scope,
            expiresAt: tokens.expiresIn !== undefined
                ? this.deps.now() + Math.max(0, tokens.expiresIn) * 1000
                : undefined,
            authorizedResources: [...this.provider.authorizedResources],
        };
    }
    async fetch(input, init) {
        try {
            return await this.deps.fetchFn(input, init);
        }
        catch (error) {
            throw new Error(networkErrorMessage(this.provider, error));
        }
    }
    refresh() {
        if (this.refreshInFlight)
            return this.refreshInFlight;
        this.refreshInFlight = this.doRefresh().finally(() => {
            this.refreshInFlight = null;
        });
        return this.refreshInFlight;
    }
    async doRefresh() {
        const generation = this.credentialGeneration;
        const previous = this.deps.readCredential();
        if (!previous?.refreshToken) {
            this.phase = 'needs_reauth';
            this.lastError = `${this.provider.oauthLabel}登录已过期，请重新连接`;
            this.emitStatusChanged();
            return this.getStatus();
        }
        this.phase = 'refreshing';
        this.lastError = null;
        this.emitStatusChanged();
        try {
            const resource = this.provider.discoverResourceFromMcp
                ? await this.discoverProtectedResourceMetadata()
                : this.provider.entryResource;
            const metadata = await this.discoverMetadata();
            const tokens = await this.requestTokens(metadata.tokenEndpoint, {
                grant_type: 'refresh_token',
                client_id: previous.clientId,
                refresh_token: previous.refreshToken,
                resource,
            });
            if (generation !== this.credentialGeneration)
                return this.getStatus();
            const credential = this.toCredential(tokens, previous, previous);
            this.deps.writeCredential(credential);
            this.applyAccessToken(credential.accessToken, false);
            this.phase = 'ready';
            this.lastError = null;
            this.scheduleCredentialTimer(credential);
            this.emitStatusChanged();
            return this.getStatus();
        }
        catch (error) {
            if (generation !== this.credentialGeneration)
                return this.getStatus();
            if (error instanceof OAuthRequestError && error.oauthError === 'invalid_grant') {
                this.phase = 'needs_reauth';
                this.lastError = `${this.provider.oauthLabel}登录已失效，请重新连接`;
                this.disableMcpAfterCredentialFailure();
            }
            else {
                this.phase = 'error';
                this.lastError = error instanceof Error ? error.message : String(error);
                this.scheduleTransientRefreshRetry();
            }
            this.emitStatusChanged();
            return this.getStatus();
        }
    }
    applyAccessToken(accessToken, enable) {
        const current = this.deps.readMcpConfig();
        const nextContent = applyOAuthAccessTokenToMcpContent(this.provider, current.content, accessToken, enable);
        if (nextContent !== current.content)
            this.deps.writeMcpConfig(nextContent);
    }
    disableMcpAfterCredentialFailure() {
        try {
            const current = this.deps.readMcpConfig();
            if (!getProviderServers(this.provider, current.content))
                return;
            const nextContent = setOAuthMcpEnabledInContent(this.provider, current.content, false);
            if (nextContent !== current.content)
                this.deps.writeMcpConfig(nextContent);
        }
        catch {
            // OAuth 失效状态是主结果，不让配置停用失败覆盖它。
        }
    }
    isAuthorizationActive(attempt) {
        return this.authorizationAttempt === attempt;
    }
    finishAuthorizationAttempt(attempt) {
        if (!this.isAuthorizationActive(attempt))
            return;
        this.clearAuthorizationTimer();
        this.authorizationAttempt = null;
        if (this.pending?.attempt === attempt)
            this.pending = null;
    }
    resumeCredentialTimer() {
        const credential = this.deps.readCredential();
        if (credential)
            this.scheduleCredentialTimer(credential);
    }
    clearAuthorizationTimer() {
        if (this.authorizationTimer)
            clearTimeout(this.authorizationTimer);
        this.authorizationTimer = null;
    }
    scheduleCredentialTimer(credential) {
        this.clearRefreshTimer();
        if (credential.expiresAt === undefined)
            return;
        const delay = Math.min(MAX_TIMER_DELAY_MS, Math.max(MIN_REFRESH_DELAY_MS, credential.expiresAt - this.deps.now() - REFRESH_EARLY_MS));
        this.refreshTimer = setTimeout(() => {
            if (credential.refreshToken) {
                void this.refresh();
                return;
            }
            this.phase = 'needs_reauth';
            this.lastError = `${this.provider.oauthLabel}登录即将过期，请重新连接`;
            this.disableMcpAfterCredentialFailure();
            this.emitStatusChanged();
        }, delay);
        this.refreshTimer.unref?.();
    }
    scheduleTransientRefreshRetry() {
        this.clearRefreshTimer();
        this.refreshTimer = setTimeout(() => {
            void this.refresh();
        }, TRANSIENT_REFRESH_RETRY_MS);
        this.refreshTimer.unref?.();
    }
    clearRefreshTimer() {
        if (this.refreshTimer)
            clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
    }
    setError(error) {
        this.phase = 'error';
        this.lastError = error instanceof Error ? error.message : String(error);
        this.emitStatusChanged();
    }
    emitStatusChanged() {
        this.statusChanged?.(this.getStatus());
    }
}
exports.OAuthConnectorManager = OAuthConnectorManager;
//# sourceMappingURL=oauthConnectorManager.js.map