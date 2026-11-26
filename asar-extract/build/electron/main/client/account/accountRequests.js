"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AccountRequestError = void 0;
exports.validatedSmsRequest = validatedSmsRequest;
exports.createAccountRequests = createAccountRequests;
const accountProfile_1 = require("./accountProfile");
const iamToken_1 = require("../../../../shared/client/iamToken");
function encryptedPhone(country, phone) {
    if (typeof country !== 'string' ||
        !/^\d{1,4}$/.test(country) ||
        typeof phone !== 'string' ||
        !phone ||
        phone.length > 16384 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(phone))
        throw new Error('手机号参数无效');
}
function validatedSmsRequest(input) {
    encryptedPhone(input.nation_code, input.phone);
    if (typeof input.captcha_param !== 'string' ||
        !input.captcha_param.trim() ||
        input.captcha_param.length > 65536)
        throw new Error('人机验证参数无效');
    return { nation_code: input.nation_code, phone: input.phone, captcha_param: input.captcha_param };
}
class AccountRequestError extends Error {
    code;
    businessCode;
    constructor(code, businessCode) {
        super({
            cancelled: '账户请求已取消或超时',
            unauthorized: '账户登录已失效',
            service: '账户请求失败，请重试',
            'invalid-response': '账户服务响应无效',
        }[code]);
        this.code = code;
        this.businessCode = businessCode;
    }
}
exports.AccountRequestError = AccountRequestError;
function token(value) {
    if (typeof value !== 'string' ||
        !value ||
        value.length > 65536 ||
        /\s/.test(value) ||
        Array.from(value).some(character => character.charCodeAt(0) < 32))
        throw new Error('账户凭据无效');
    return value;
}
function tokens(value, requireRefresh) {
    if (!value || typeof value !== 'object')
        throw new Error('账户服务响应无效');
    const data = value;
    return {
        accessToken: token(data.access_token),
        ...(!(0, iamToken_1.isIamToken)(String(data.access_token)) &&
            (data.refresh_token !== undefined || requireRefresh)
            ? { refreshToken: token(data.refresh_token) }
            : {}),
    };
}
function createAccountRequests(options) {
    let base;
    try {
        base = new URL(options.baseUrl);
    }
    catch {
        throw new Error('账户服务地址无效');
    }
    if (base.protocol !== 'https:' ||
        base.username ||
        base.password ||
        base.pathname !== '/' ||
        base.search ||
        base.hash ||
        base.port ||
        !(base.hostname === 'xiaohuanxiong.com' || base.hostname.endsWith('.xiaohuanxiong.com')))
        throw new Error('账户服务地址无效');
    const iamIssuer = options.iamIssuer || process.env.NEXT_PUBLIC_IAM_ISSUER || `${base.host}/iam`;
    const validateIam = (accessToken) => {
        if ((0, iamToken_1.isIamToken)(accessToken) && !(0, iamToken_1.iamTokenIsValid)(accessToken, iamIssuer))
            throw new AccountRequestError('unauthorized');
    };
    const timeout = options.timeoutMs ?? 30000;
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 120000)
        throw new Error('账户请求超时配置无效');
    const fetchImpl = options.fetch ?? fetch;
    const active = new Set();
    let revision = 0, retired = false;
    // 资料和令牌绑定；换号、退出或请求失效时统一清除，避免读取上一账号的数据。
    let cachedUserInfo;
    const invalidate = () => {
        cachedUserInfo = undefined;
        revision++;
        for (const controller of active)
            controller.abort();
    };
    async function request(endpoint, body, accessToken, confirmed = false) {
        if (retired)
            throw new Error('账户连接已关闭');
        const owner = revision;
        const controller = new AbortController();
        active.add(controller);
        let rejectAbort = () => { };
        const cancelled = new Promise((_, reject) => {
            rejectAbort = () => reject(new Error('账户请求已取消或超时'));
            controller.signal.addEventListener('abort', rejectAbort, { once: true });
        });
        const timer = setTimeout(() => controller.abort(), timeout);
        const check = () => {
            if (retired || owner !== revision || controller.signal.aborted)
                throw new Error('账户请求已失效');
        };
        try {
            return await Promise.race([
                cancelled,
                (async () => {
                    check();
                    const init = {
                        method: endpoint === 'user_info' ? 'GET' : 'POST',
                        redirect: 'error',
                        credentials: 'omit',
                        cache: 'no-store',
                        signal: controller.signal,
                        headers: {
                            'Content-Type': 'application/json',
                            ...(accessToken ? { Authorization: `Bearer ${token(accessToken)}` } : {}),
                        },
                        ...(body ? { body: JSON.stringify(body) } : {}),
                    };
                    let response;
                    for (let attempt = 0;; attempt++) {
                        check();
                        try {
                            response = await fetchImpl(endpoint === 'iam/logout'
                                ? `${base.origin}/api/iam/v1/auth/logout`
                                : `${base.origin}/api/web/auth/v1/${endpoint}`, init);
                            break;
                        }
                        catch (reason) {
                            check();
                            if (endpoint !== 'user_info' || attempt !== 0 || !(reason instanceof TypeError))
                                throw reason;
                        }
                    }
                    check();
                    if (response.status === 401)
                        throw new AccountRequestError('unauthorized');
                    if (endpoint === 'logout' && response.ok)
                        return undefined;
                    const payload = await response.json();
                    check();
                    const envelope = payload;
                    if (envelope?.code === 200901 &&
                        accessToken &&
                        (0, iamToken_1.isIamToken)(accessToken) &&
                        endpoint === 'user_info' &&
                        !confirmed) {
                        validateIam(accessToken);
                        await request('iam/confirm', {}, accessToken);
                        check();
                        return request(endpoint, body, accessToken, true);
                    }
                    if ([200003, 200009].includes(Number(envelope?.code)))
                        throw new AccountRequestError('unauthorized');
                    if ([200901, 200902, 200903, 200904, 200905].includes(Number(envelope?.code)))
                        throw new AccountRequestError('service', Number(envelope?.code));
                    if (!response.ok)
                        throw new AccountRequestError('service');
                    if (endpoint === 'iam/logout') {
                        if (envelope?.code !== 'OK' ||
                            payload.data?.revoked !== true)
                            throw new AccountRequestError('invalid-response');
                        return undefined;
                    }
                    if (endpoint === 'iam/confirm') {
                        if (envelope?.code !== 0)
                            throw new AccountRequestError('invalid-response');
                        return undefined;
                    }
                    if (endpoint === 'login_with_authorization_code' &&
                        payload &&
                        typeof payload === 'object' &&
                        'code' in payload &&
                        payload.code !== 0)
                        throw new AccountRequestError('invalid-response');
                    if (!payload || typeof payload !== 'object' || !('data' in payload))
                        throw new AccountRequestError('invalid-response');
                    return payload.data;
                })(),
            ]);
        }
        catch (reason) {
            // Server errors and transport exceptions can contain credentials or request bodies.
            if (controller.signal.aborted || owner !== revision || retired)
                throw new AccountRequestError('cancelled');
            throw reason instanceof AccountRequestError ? reason : new AccountRequestError('service');
        }
        finally {
            clearTimeout(timer);
            controller.signal.removeEventListener('abort', rejectAbort);
            active.delete(controller);
        }
    }
    return {
        async confirmIam(accessToken) {
            if (!(0, iamToken_1.isIamToken)(accessToken))
                throw new AccountRequestError('unauthorized');
            validateIam(accessToken);
            await request('iam/confirm', {}, accessToken);
        },
        async loginWithAuthorizationCode(code) {
            if (typeof code !== 'string' || !code.trim() || code.length > 8192)
                throw new Error('授权码无效');
            const value = await request('login_with_authorization_code', { authorization_code: code });
            const result = tokens(value, true);
            const data = value;
            for (const [source, target] of [
                ['office_identity', 'officeIdentity'],
                ['office_org_name', 'officeOrgName'],
                ['office_org_role', 'officeOrgRole'],
            ]) {
                const field = data[source];
                if (field !== undefined) {
                    if (typeof field !== 'string' || field.length > 1024)
                        throw new Error('账户身份信息无效');
                    if (field.trim())
                        result[target] = field.trim();
                }
            }
            return result;
        },
        async sendSms(input) {
            const result = await request('send_sms', validatedSmsRequest(input));
            if (!result || typeof result !== 'object')
                throw new AccountRequestError('invalid-response');
            const data = result;
            if (typeof data.captcha_result !== 'boolean' ||
                typeof data.sms_result !== 'boolean' ||
                (!data.captcha_result && data.sms_result))
                throw new AccountRequestError('invalid-response');
            return { captchaValid: data.captcha_result, sent: data.sms_result };
        },
        async loginWithSms(input) {
            encryptedPhone(input.nation_code, input.phone);
            if (typeof input.sms_code !== 'string' || !/^\d{6}$/.test(input.sms_code))
                throw new Error('短信验证码格式无效');
            return tokens(await request('login_with_sms', {
                nation_code: input.nation_code,
                phone: input.phone,
                sms_code: input.sms_code,
                utm_source: '',
                inviter_user_id: '',
            }), true);
        },
        async qrStatus(code) {
            // Lab QrCode.tsx uses Date.now() followed by a 16-byte random hex nonce.
            if (typeof code !== 'string' || !/^\d{13}[a-f0-9]{32}$/.test(code))
                throw new Error('扫码标识无效');
            const value = await request('login_with_qrcode_code', { qrcode_code: code });
            if (!value || typeof value !== 'object' || Array.isArray(value))
                throw new AccountRequestError('invalid-response');
            const data = value;
            if (data.status === 'success')
                return { status: 'success', tokens: tokens(data, true) };
            if (data.status !== 'pending' && data.status !== 'logging' && data.status !== 'canceled')
                throw new AccountRequestError('invalid-response');
            if (data.expired_at !== undefined &&
                (typeof data.expired_at !== 'number' ||
                    !Number.isSafeInteger(data.expired_at) ||
                    data.expired_at <= 0))
                throw new AccountRequestError('invalid-response');
            return {
                status: data.status,
                ...(typeof data.expired_at === 'number' ? { expiresAt: data.expired_at } : {}),
            };
        },
        async loginWithPassword(input) {
            if (!/^\d{1,4}$/.test(input.nation_code) ||
                [input.phone, input.password].some(value => typeof value !== 'string' ||
                    !value ||
                    value.length > 16384 ||
                    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)))
                throw new Error('登录参数无效');
            return tokens(await request('login_with_password', {
                nation_code: input.nation_code,
                phone: input.phone,
                password: input.password,
            }), true);
        },
        async refresh(accessToken, refreshToken) {
            // IAM has no legacy refresh grant, even if a stale refresh token remains on disk.
            if ((0, iamToken_1.isIamToken)(accessToken))
                throw new AccountRequestError('unauthorized');
            return tokens(await request('refresh', { refresh_token: token(refreshToken) }, token(accessToken)), false);
        },
        async userInfo(accessToken) {
            validateIam(accessToken);
            const owner = revision;
            const check = () => {
                if (retired || owner !== revision)
                    throw new AccountRequestError('cancelled');
            };
            const data = await request('user_info', undefined, token(accessToken));
            const profile = (0, accountProfile_1.clientAccountProfile)(data);
            const source = data;
            check();
            // 提供处理函数时缓存其返回值，否则缓存原始 user_info 响应。
            const info = options.onUserInfo ? await options.onUserInfo(profile, source, check) : source;
            check();
            cachedUserInfo = { token: accessToken, data: info };
            return (0, accountProfile_1.clientAccountProfile)(info);
        },
        readUserInfo(accessToken) {
            if (!cachedUserInfo || cachedUserInfo.token !== accessToken)
                throw new AccountRequestError('cancelled');
            // 返回副本，调用方修改展示字段时不会污染账号缓存。
            return structuredClone(cachedUserInfo.data);
        },
        async logout(accessToken) {
            await request((0, iamToken_1.isIamToken)(accessToken) ? 'iam/logout' : 'logout', undefined, token(accessToken));
        },
        invalidate,
        retire() {
            retired = true;
            invalidate();
        },
    };
}
//# sourceMappingURL=accountRequests.js.map