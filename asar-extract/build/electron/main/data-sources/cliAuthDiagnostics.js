"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeCliAuthError = sanitizeCliAuthError;
exports.classifyCliAuthError = classifyCliAuthError;
exports.summarizeCliAuthRequest = summarizeCliAuthRequest;
exports.runCliAuthWithDiagnostics = runCliAuthWithDiagnostics;
const MAX_ERROR_LENGTH = 1600;
function hasEnvValue(env, upperName, lowerName) {
    return Boolean(env[upperName]?.trim() || env[lowerName]?.trim());
}
function redactUrlQuery(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        parsed.search = '';
        parsed.hash = '';
        return parsed.toString();
    }
    catch {
        return rawUrl.replace(/[?#].*$/, '');
    }
}
function sanitizeCliAuthError(error) {
    const raw = error instanceof Error ? error.message : String(error ?? '认证失败');
    const sanitized = raw
        .replace(/(["']?(?:app[_-]?secret|client[_-]?secret|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi, '$1[REDACTED]')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
        .replace(/https?:\/\/[^\s"'<>]+/gi, redactUrlQuery)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim();
    if (sanitized.length <= MAX_ERROR_LENGTH)
        return sanitized;
    return `${sanitized.slice(0, MAX_ERROR_LENGTH)}...`;
}
function classifyCliAuthError(error) {
    const normalized = error.toLowerCase();
    if (/context deadline exceeded|timed out|timeout|超时/.test(normalized)) {
        return 'network_timeout';
    }
    if (/no such host|getaddrinfo|enotfound|\bdns\b/.test(normalized))
        return 'dns';
    if (/\btls\b|certificate|x509/.test(normalized))
        return 'tls';
    if (/proxy/.test(normalized))
        return 'proxy';
    if (/pending approval|under review|审批中|待审批/.test(normalized)) {
        return 'pending_approval';
    }
    if (/missing_scope|no permission|forbidden|无权限/.test(normalized))
        return 'permission';
    if (/not configured|config init|配置未完成/.test(normalized))
        return 'configuration';
    if (/退出码|exit code|exited with code/.test(normalized))
        return 'process_exit';
    return 'unknown';
}
function extractExitCode(error) {
    const match = error.match(/(?:退出码|exit(?:ed)?(?:\s+with)?\s+code)\s*(-?\d+)/i);
    if (!match)
        return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) ? parsed : null;
}
function classifyRuntimePath(runtimePath) {
    if (!runtimePath)
        return 'unknown';
    const normalized = runtimePath.replace(/\\/g, '/');
    if (normalized.includes('/cli-bundle/'))
        return 'bundled';
    return 'system';
}
function summarizeCliAuthRequest(id, credentials, env) {
    const mode = id === 'lark' && credentials?.appId
        ? 'manual_app_credentials'
        : id === 'wecom' && credentials?.botId
            ? 'manual_bot_credentials'
            : 'browser';
    return {
        integrationId: id,
        mode,
        hasAppId: Boolean(credentials?.appId),
        hasAppSecret: Boolean(credentials?.appSecret),
        hasBotId: Boolean(credentials?.botId),
        hasBotSecret: Boolean(credentials?.secret),
        proxyEnv: {
            http: hasEnvValue(env, 'HTTP_PROXY', 'http_proxy'),
            https: hasEnvValue(env, 'HTTPS_PROXY', 'https_proxy'),
            all: hasEnvValue(env, 'ALL_PROXY', 'all_proxy'),
            noProxy: hasEnvValue(env, 'NO_PROXY', 'no_proxy'),
        },
    };
}
function summarizeCliAuthResult(result) {
    const sanitizedError = result.error ? sanitizeCliAuthError(result.error) : null;
    return {
        success: result.success,
        authState: result.status?.state ?? 'unknown',
        cliVersion: result.status?.version ?? null,
        runtimeSource: classifyRuntimePath(result.status?.path),
        errorCategory: sanitizedError ? classifyCliAuthError(sanitizedError) : null,
        exitCode: sanitizedError ? extractExitCode(sanitizedError) : null,
        error: sanitizedError,
    };
}
async function runCliAuthWithDiagnostics({ operationId, id, credentials, env, logger, execute, now = Date.now, }) {
    const startedAt = now();
    let lastPhase = 'received';
    logger.info('[cli-auth] start', {
        operationId,
        ...summarizeCliAuthRequest(id, credentials, env),
    });
    try {
        const result = await execute({
            onEvent: event => {
                lastPhase = event.phase;
                logger.info('[cli-auth] phase', {
                    operationId,
                    integrationId: id,
                    ...event,
                });
            },
        });
        const details = {
            operationId,
            integrationId: id,
            durationMs: Math.max(0, now() - startedAt),
            lastPhase,
            ...summarizeCliAuthResult(result),
        };
        if (result.success)
            logger.info('[cli-auth] finish', details);
        else
            logger.warn('[cli-auth] finish', details);
        return result;
    }
    catch (error) {
        const sanitizedError = sanitizeCliAuthError(error);
        logger.error('[cli-auth] failed', {
            operationId,
            integrationId: id,
            durationMs: Math.max(0, now() - startedAt),
            lastPhase,
            errorCategory: classifyCliAuthError(sanitizedError),
            exitCode: extractExitCode(sanitizedError),
            error: sanitizedError,
        });
        throw error;
    }
}
//# sourceMappingURL=cliAuthDiagnostics.js.map