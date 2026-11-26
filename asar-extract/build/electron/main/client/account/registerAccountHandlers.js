"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAccountHandlers = registerAccountHandlers;
const accountCredentials_1 = require("./accountCredentials");
const accountRequests_1 = require("./accountRequests");
function registerAccountHandlers(dependencies) {
    const { peekAccountQr, capabilities, getAccount, getAccountQr, handle, profile, syncAccountWork, webLogin, } = dependencies;
    handle('desktop-client:get-account-state', () => getAccount().snapshot());
    handle('desktop-client:get-web-auth', async (payload, check) => {
        const confirmationToken = payload.confirmationToken;
        if (confirmationToken !== undefined &&
            (typeof confirmationToken !== 'string' ||
                !confirmationToken ||
                confirmationToken.length > 65536))
            throw new Error('无效的客户端参数');
        const rejectedToken = payload.rejectedToken;
        if (rejectedToken !== undefined && (typeof rejectedToken !== 'string' || !rejectedToken))
            throw new Error('无效的客户端参数');
        const account = getAccount();
        let state;
        let accessToken;
        const checkAccount = () => {
            check();
            const current = account.snapshot();
            if (state?.status === 'signed-in' &&
                current.status === 'signed-in' &&
                (current.profile?.id !== state.profile?.id ||
                    current.profile?.officeIdentity !== state.profile?.officeIdentity))
                throw new accountRequests_1.AccountRequestError('cancelled');
        };
        try {
            if (typeof confirmationToken === 'string')
                await account.confirmIam(confirmationToken, check);
            state = await account.refresh(check);
            if (state.status === 'signed-in')
                accessToken = await account.getAccessToken(checkAccount, rejectedToken);
        }
        catch (reason) {
            checkAccount();
            if (confirmationToken && reason instanceof accountRequests_1.AccountRequestError && reason.businessCode)
                return { errorCode: reason.businessCode };
            throw reason;
        }
        finally {
            await syncAccountWork();
        }
        checkAccount();
        state = account.snapshot();
        if (state.status === 'signed-out')
            return null;
        if (state.busy)
            throw new accountRequests_1.AccountRequestError('cancelled');
        const auth = (0, accountCredentials_1.createAccountCredentials)(profile).readForWeb();
        if (state.status !== 'signed-in' || !state.profile || !accessToken)
            throw new Error('登录状态暂不可用，请重试');
        if (auth.accessToken !== accessToken)
            throw new accountRequests_1.AccountRequestError('cancelled');
        return {
            accessToken,
            officeIdentity: auth.officeIdentity || 'personal',
            accountId: state.profile.id,
            name: state.profile.name,
        };
    });
    handle('desktop-client:get-web-login-status', () => ({
        ...webLogin.snapshot(),
        account: getAccount().snapshot(),
    }));
    handle('desktop-client:start-web-login', (payload, check) => {
        if (Object.keys(payload).some(key => key !== 'mode') ||
            (payload.mode !== undefined &&
                payload.mode !== 'loopback' &&
                payload.mode !== 'cancel-loopback'))
            throw new Error('Invalid sign-in mode');
        // Cancellation only retires this receiver; it must interrupt an exchange
        // already holding the account mutation queue. start still checks the sender.
        if (payload.mode === 'cancel-loopback')
            return webLogin.start(check, payload.mode);
        return capabilities.runMutation(check, () => webLogin.start(check, payload.mode));
    });
    handle('desktop-client:start-account-qr', () => getAccountQr().begin());
    handle('desktop-client:poll-account-qr', (payload, check) => {
        if (typeof payload.id !== 'string')
            throw new Error('扫码会话标识无效');
        return getAccountQr().poll(payload.id, check);
    });
    handle('desktop-client:cancel-account-qr', payload => {
        if (typeof payload.id !== 'string')
            throw new Error('扫码会话标识无效');
        return { cancelled: peekAccountQr()?.cancel(payload.id) ?? false };
    });
    handle('desktop-client:refresh-account', async (_payload, check) => {
        try {
            return await getAccount().refresh(check);
        }
        finally {
            await syncAccountWork();
        }
    });
    handle('desktop-client:login-account-password', (payload, check) => {
        if (typeof payload.nation_code !== 'string' ||
            typeof payload.phone !== 'string' ||
            typeof payload.password !== 'string')
            throw new Error('登录参数无效');
        const input = {
            nation_code: payload.nation_code,
            phone: payload.phone,
            password: payload.password,
        };
        peekAccountQr()?.cancelAll();
        return capabilities.runMutation(check, () => getAccount().login(input, check));
    });
    handle('desktop-client:logout-account', (_payload, check) => {
        webLogin.reset();
        peekAccountQr()?.cancelAll();
        return capabilities.runMutation(check, async () => {
            const result = await getAccount().logout(check);
            await syncAccountWork();
            return result;
        });
    });
}
//# sourceMappingURL=registerAccountHandlers.js.map