"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAccountState = createAccountState;
const jwt_decode_1 = require("jwt-decode");
const accountProfile_1 = require("./accountProfile");
const accountRequests_1 = require("./accountRequests");
const iamToken_1 = require("../../../../shared/client/iamToken");
function tokenNeedsRefresh(accessToken) {
    try {
        const { exp } = (0, jwt_decode_1.jwtDecode)(accessToken);
        if (typeof exp === 'number' && Number.isFinite(exp))
            return exp <= Math.floor(Date.now() / 1000) + ((0, iamToken_1.isIamToken)(accessToken) ? 0 : 300);
    }
    catch {
        // Unknown expiry needs server validation or token refresh.
    }
}
/** Per-host coordinator; persistence is explicit and synchronous at the ownership boundary. */
function createAccountState(requests, credentials, options = {}) {
    let state = { status: 'unknown' };
    // Token readers survive overlapping refreshes, but never an account transition.
    let revision = 0, accountRevision = 0, retired = false;
    const listeners = new Set();
    let phase;
    let refreshing;
    let refreshingTokens = false;
    let callerCheck = () => { };
    const snapshot = () => ({
        status: state.status,
        ...(state.profile ? { profile: { ...state.profile } } : {}),
        busy: !!phase,
    });
    const check = (owner) => {
        if (retired || revision !== owner)
            throw new accountRequests_1.AccountRequestError('cancelled');
        callerCheck();
    };
    function begin(next, guard) {
        if (retired)
            throw new accountRequests_1.AccountRequestError('cancelled');
        guard();
        revision++;
        if (next === 'login' || next === 'logout')
            accountRevision++;
        requests.invalidate();
        phase = next;
        callerCheck = guard;
        return revision;
    }
    function notify() {
        for (const listener of listeners) {
            try {
                listener(snapshot());
            }
            catch {
                console.warn('[account] State listener failed');
            }
        }
    }
    function finish(owner) {
        if (revision === owner) {
            phase = undefined;
            notify();
        }
    }
    function failure(owner, reason, preserveAccount = false) {
        check(owner);
        if (!preserveAccount ||
            state.status !== 'signed-in' ||
            !(reason instanceof accountRequests_1.AccountRequestError))
            state = { status: 'unavailable' };
        throw reason instanceof accountRequests_1.AccountRequestError ? reason : new accountRequests_1.AccountRequestError('service');
    }
    async function refreshOwned(tokenOnly = false, rejectedToken) {
        // 刷新属于主进程账号；页面退出只取消自己的结果，不能取消其他页面共用的刷新。
        const owner = begin('refresh', () => { });
        try {
            const stored = credentials.read();
            if (!stored) {
                state = { status: 'signed-out' };
                return;
            }
            if ((0, iamToken_1.isIamToken)(stored.accessToken) && stored.refreshToken) {
                stored.refreshToken = undefined;
                credentials.write(stored, 'refresh');
            }
            if ((0, iamToken_1.isIamToken)(stored.accessToken) && rejectedToken === stored.accessToken)
                throw new accountRequests_1.AccountRequestError('unauthorized');
            let next = { ...stored }, rotated = false;
            if (tokenOnly && state.status === 'signed-in' && next.refreshToken) {
                const refreshed = await requests.refresh(next.accessToken, next.refreshToken);
                check(owner);
                if ((0, iamToken_1.isIamToken)(refreshed.accessToken)) {
                    // Migration consumes the legacy grant. Never retain it after acquiring IAM.
                    credentials.clear();
                    state = { status: 'signed-out' };
                    const profile = (0, accountProfile_1.clientAccountProfile)(await requests.userInfo(refreshed.accessToken));
                    check(owner);
                    credentials.write({ ...next, ...refreshed, refreshToken: undefined }, 'refresh');
                    state = { status: 'signed-in', profile };
                }
                else {
                    // 依赖账号权限/私密集成的客户，令牌轮换后重新读取资料，不能沿用旧权限和 Secret。
                    const profile = options.refreshProfileOnTokenRefresh
                        ? (0, accountProfile_1.clientAccountProfile)(await requests.userInfo(refreshed.accessToken))
                        : undefined;
                    check(owner);
                    credentials.write({
                        ...next,
                        accessToken: refreshed.accessToken,
                        refreshToken: refreshed.refreshToken ?? next.refreshToken,
                        ...(profile?.officeIdentity ? { officeIdentity: profile.officeIdentity } : {}),
                    }, 'refresh');
                    if (profile)
                        state = { status: 'signed-in', profile };
                }
                return;
            }
            if (tokenOnly && !next.refreshToken && rejectedToken === next.accessToken)
                throw new accountRequests_1.AccountRequestError('unauthorized');
            let profile;
            try {
                profile = await requests.userInfo(next.accessToken);
            }
            catch (reason) {
                check(owner);
                if (!(reason instanceof accountRequests_1.AccountRequestError) ||
                    reason.code !== 'unauthorized' ||
                    !next.refreshToken)
                    throw reason;
                const refreshed = await requests.refresh(next.accessToken, next.refreshToken);
                check(owner);
                const migrated = (0, iamToken_1.isIamToken)(refreshed.accessToken);
                if (migrated) {
                    credentials.clear();
                    state = { status: 'signed-out' };
                }
                next = {
                    ...next,
                    accessToken: refreshed.accessToken,
                    refreshToken: migrated ? undefined : (refreshed.refreshToken ?? next.refreshToken),
                };
                rotated = true;
                profile = await requests.userInfo(next.accessToken);
            }
            check(owner);
            const safeProfile = (0, accountProfile_1.clientAccountProfile)(profile);
            // 旧凭据可能缺少身份；即使 Token 未轮换，也要保存资料确认的身份供 getWebAuth 使用。
            if (safeProfile.officeIdentity && safeProfile.officeIdentity !== next.officeIdentity) {
                next.officeIdentity = safeProfile.officeIdentity;
                rotated = true;
            }
            if (rotated)
                credentials.write(next, 'refresh');
            state = { status: 'signed-in', profile: safeProfile };
        }
        catch (reason) {
            check(owner);
            if (reason instanceof accountRequests_1.AccountRequestError && reason.code === 'unauthorized') {
                try {
                    credentials.clear();
                }
                catch (error) {
                    failure(owner, error);
                }
                state = { status: 'signed-out' };
            }
            else
                failure(owner, reason, true);
        }
        finally {
            finish(owner);
        }
    }
    function refreshAccount(tokenOnly = false, rejectedToken) {
        if (retired)
            return Promise.reject(new accountRequests_1.AccountRequestError('cancelled'));
        if (phase === 'login' || phase === 'logout')
            return Promise.resolve(snapshot());
        if (refreshing)
            return refreshing;
        if (tokenOnly && state.status === 'signed-in') {
            const stored = credentials.read();
            if (stored &&
                stored.accessToken !== rejectedToken &&
                tokenNeedsRefresh(stored.accessToken) === false)
                return Promise.resolve(snapshot());
        }
        const task = refreshOwned(tokenOnly, rejectedToken).then(snapshot);
        refreshingTokens = tokenOnly;
        refreshing = task;
        void task
            .finally(() => {
            if (refreshing === task)
                refreshing = undefined;
        })
            .catch(() => { });
        return task;
    }
    async function authenticate(acquire, guard) {
        if (phase === 'login')
            throw new accountRequests_1.AccountRequestError('service');
        const owner = begin('login', guard);
        refreshing = undefined;
        try {
            const tokens = await acquire();
            check(owner);
            // An acquired IAM identity supersedes the legacy account even if validation fails.
            // Do not restore the old file on the next application launch.
            if ((0, iamToken_1.isIamToken)(tokens.accessToken)) {
                credentials.clear();
                state = { status: 'signed-out' };
                tokens.refreshToken = undefined;
            }
            const profile = (0, accountProfile_1.clientAccountProfile)(await requests.userInfo(tokens.accessToken));
            check(owner);
            credentials.write({ ...tokens }, 'login');
            state = { status: 'signed-in', profile };
        }
        catch (reason) {
            failure(owner, reason);
        }
        finally {
            finish(owner);
        }
        return snapshot();
    }
    return {
        snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        async refresh(guard = () => { }) {
            guard();
            const owner = accountRevision;
            if (refreshing && refreshingTokens) {
                await refreshing;
                if (retired || accountRevision !== owner)
                    throw new accountRequests_1.AccountRequestError('cancelled');
                guard();
            }
            const result = await refreshAccount();
            if (retired || accountRevision !== owner)
                throw new accountRequests_1.AccountRequestError('cancelled');
            guard();
            return result;
        },
        async getAccessToken(guard = () => { }, rejectedToken) {
            const owner = accountRevision;
            if (phase === 'login' || phase === 'logout')
                throw new accountRequests_1.AccountRequestError('cancelled');
            guard();
            if (refreshing && !refreshingTokens) {
                await refreshing;
                if (retired || accountRevision !== owner)
                    throw new accountRequests_1.AccountRequestError('cancelled');
            }
            guard();
            const task = refreshAccount(true, rejectedToken);
            await task;
            if (retired || accountRevision !== owner)
                throw new accountRequests_1.AccountRequestError('cancelled');
            guard();
            return state.status === 'signed-in' ? credentials.read()?.accessToken || '' : '';
        },
        async confirmIam(accessToken, guard) {
            const owner = revision;
            check(owner);
            guard();
            if (phase || credentials.read()?.accessToken !== accessToken)
                throw new accountRequests_1.AccountRequestError('cancelled');
            try {
                await requests.confirmIam(accessToken);
            }
            catch (reason) {
                check(owner);
                guard();
                if (reason instanceof accountRequests_1.AccountRequestError &&
                    reason.code === 'unauthorized' &&
                    credentials.read()?.accessToken === accessToken) {
                    credentials.clear();
                    state = { status: 'signed-out' };
                    notify();
                }
                throw reason;
            }
            check(owner);
            guard();
            if (credentials.read()?.accessToken !== accessToken)
                throw new accountRequests_1.AccountRequestError('cancelled');
        },
        login: (input, guard = () => { }) => authenticate(() => requests.loginWithPassword(input), guard),
        loginWithCode: (code, guard) => authenticate(() => requests.loginWithAuthorizationCode(code), guard),
        acceptQr: (tokens, guard) => authenticate(async () => ({ ...tokens }), guard),
        async logout(guard = () => { }) {
            const owner = begin('logout', guard);
            refreshing = undefined;
            let revoked = false;
            try {
                const stored = credentials.read();
                credentials.clear();
                state = { status: 'signed-out' };
                notify();
                if (stored) {
                    try {
                        await requests.logout(stored.accessToken);
                        check(owner);
                        revoked = true;
                    }
                    catch {
                        check(owner);
                    }
                }
                else
                    revoked = true;
            }
            catch (reason) {
                failure(owner, reason);
            }
            finally {
                finish(owner);
            }
            return { state: snapshot(), revoked };
        },
        retire() {
            retired = true;
            revision++;
            accountRevision++;
            phase = undefined;
            state = { status: 'unknown' };
            refreshing = undefined;
            requests.retire();
            listeners.clear();
        },
    };
}
//# sourceMappingURL=accountState.js.map