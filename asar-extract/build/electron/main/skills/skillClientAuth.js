"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SkillClientRequestError = void 0;
exports.isSkillClientRequestError = isSkillClientRequestError;
exports.isSkillLoginRequiredError = isSkillLoginRequiredError;
exports.fetchWithMainSiteSkillAuth = fetchWithMainSiteSkillAuth;
const desktopAuthState_1 = require("../account/desktopAuthState");
const scheduleAuth_1 = require("../schedules/scheduleAuth");
const IDENTITY_UNAVAILABLE_RETRY_DELAY_MS = 100;
class SkillClientRequestError extends Error {
    code;
    status;
    constructor(code, status, message) {
        super(message || code);
        this.code = code;
        this.status = status;
        this.name = 'SkillClientRequestError';
    }
}
exports.SkillClientRequestError = SkillClientRequestError;
function isSkillClientRequestError(error) {
    return error instanceof SkillClientRequestError;
}
function isSkillLoginRequiredError(error) {
    return (error instanceof SkillClientRequestError &&
        (error.code === 'OFFICEV3_AUTHENTICATION_REQUIRED' || error.code === 'OFFICEV3_SESSION_INVALID'));
}
function delay(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}
async function readResponseError(response) {
    // ZIP 等二进制响应可能很大。克隆后调用 json() 会先读完整个文件，
    // 让下载器无法边接收边校验，还会额外缓存一份包内容。
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    if (!contentType.includes('json')) {
        return { code: null, message: undefined };
    }
    try {
        const body = (await response.clone().json());
        if (!body || typeof body !== 'object')
            return { code: null, message: undefined };
        const error = 'error' in body && body.error && typeof body.error === 'object' ? body.error : body;
        const code = 'code' in error && typeof error.code === 'string' ? error.code : null;
        const message = 'message' in error && typeof error.message === 'string' ? error.message : undefined;
        if (code === 'OFFICEV3_AUTHENTICATION_REQUIRED' ||
            code === 'OFFICEV3_SESSION_INVALID' ||
            code === 'OFFICEV3_IDENTITY_UNAVAILABLE' ||
            code === 'OFFICEV3_IDENTITY_NOT_CONFIGURED') {
            return { code, message };
        }
    }
    catch {
        // Keep the existing caller's generic HTTP error handling for non-JSON failures.
    }
    return { code: null, message: undefined };
}
async function requireMainSiteAccessToken() {
    const warmup = await (0, scheduleAuth_1.prepareBoxAgentAuthForWarmup)();
    const token = (0, desktopAuthState_1.readDesktopAuthState)().accessToken?.trim() || '';
    if (warmup.status === 'ready' && token)
        return token;
    if (warmup.status === 'missing' || !token) {
        throw new SkillClientRequestError('OFFICEV3_AUTHENTICATION_REQUIRED', 401, '请先登录后再访问 Skill');
    }
    throw new SkillClientRequestError('OFFICEV3_SESSION_INVALID', 401, warmup.status === 'failed' ? warmup.error : undefined);
}
function skillErrorMessage(code, message) {
    if (message?.trim())
        return message;
    switch (code) {
        case 'OFFICEV3_AUTHENTICATION_REQUIRED':
            return '请先登录后再访问 Skill';
        case 'OFFICEV3_SESSION_INVALID':
            return '登录状态已失效，请重新登录';
        case 'OFFICEV3_IDENTITY_UNAVAILABLE':
            return '身份服务暂不可用，请稍后重试';
        case 'OFFICEV3_IDENTITY_NOT_CONFIGURED':
            return 'Skill 服务未配置身份入口，请联系服务端';
    }
}
/**
 * Adds the OfficeV3 main-site access token to a SkillHub request. It deliberately
 * does not perform any team-token exchange: these client endpoints accept the
 * desktop login token directly.
 */
async function fetchWithMainSiteSkillAuth(input, init = {}, fetchImpl = fetch) {
    const accessToken = await requireMainSiteAccessToken();
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await fetchImpl(input, { ...init, headers });
        const responseError = await readResponseError(response);
        if (responseError.code === 'OFFICEV3_IDENTITY_UNAVAILABLE' && attempt === 0) {
            await delay(IDENTITY_UNAVAILABLE_RETRY_DELAY_MS);
            continue;
        }
        if (responseError.code) {
            throw new SkillClientRequestError(responseError.code, response.status, skillErrorMessage(responseError.code, responseError.message));
        }
        if (response.status === 401) {
            throw new SkillClientRequestError('OFFICEV3_SESSION_INVALID', 401, skillErrorMessage('OFFICEV3_SESSION_INVALID'));
        }
        return response;
    }
    // The loop either returns or throws. This keeps TypeScript's control flow explicit.
    throw new SkillClientRequestError('OFFICEV3_IDENTITY_UNAVAILABLE', 502);
}
//# sourceMappingURL=skillClientAuth.js.map