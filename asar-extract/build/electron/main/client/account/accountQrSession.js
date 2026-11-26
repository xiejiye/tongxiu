"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAccountQrSession = createAccountQrSession;
const node_crypto_1 = require("node:crypto");
const accountProfile_1 = require("./accountProfile");
/** Private nonce owner. Polling and credential validation are injected native operations. */
function createAccountQrSession(options) {
    const now = options.now ?? Date.now;
    let current, retired = false;
    const snapshot = (lease) => structuredClone(lease.view);
    function invalidate() {
        current = undefined;
        options.cancelPoll();
    }
    function owned(id) {
        if (retired || !current || current.view.id !== id)
            throw new Error('扫码会话已失效');
        return current;
    }
    return {
        begin() {
            if (retired)
                throw new Error('扫码功能已关闭');
            invalidate();
            current = {
                view: {
                    id: (0, node_crypto_1.randomUUID)(),
                    code: `${now()}${(0, node_crypto_1.randomBytes)(16).toString('hex')}`,
                    status: 'pending',
                },
                nextPoll: 0,
            };
            return snapshot(current);
        },
        async poll(id, assertCaller) {
            assertCaller();
            const lease = owned(id);
            const check = () => {
                assertCaller();
                if (owned(id) !== lease)
                    throw new Error('扫码会话已失效');
            };
            if (['success', 'canceled', 'expired'].includes(lease.view.status))
                return snapshot(lease);
            if (lease.view.expiresAt && now() >= lease.view.expiresAt * 1000) {
                lease.view = { ...lease.view, status: 'expired' };
                options.cancelPoll();
            }
            if (['success', 'canceled', 'expired'].includes(lease.view.status))
                return snapshot(lease);
            if (!lease.pending && now() >= lease.nextPoll) {
                lease.nextPoll = now() + 2000;
                lease.pending = (async () => {
                    const result = await options.poll(lease.view.code);
                    check();
                    if (lease.view.status === 'expired')
                        return snapshot(lease);
                    if (result.status === 'success') {
                        const beforeCommit = () => {
                            check();
                            if (lease.view.expiresAt && now() >= lease.view.expiresAt * 1000) {
                                lease.view = { ...lease.view, status: 'expired' };
                                throw new Error('扫码会话已过期');
                            }
                        };
                        beforeCommit();
                        const accepted = await options.accept(result.tokens, beforeCommit);
                        check();
                        if (accepted.status !== 'signed-in' || accepted.busy || !accepted.profile)
                            throw new Error('扫码登录尚未完成');
                        const account = {
                            status: 'signed-in',
                            busy: false,
                            profile: (0, accountProfile_1.clientAccountProfile)(accepted.profile),
                        };
                        lease.view = { ...lease.view, status: 'success', account };
                    }
                    else {
                        lease.view = {
                            ...lease.view,
                            status: result.status,
                            ...('expiresAt' in result ? { expiresAt: result.expiresAt } : {}),
                        };
                    }
                    return snapshot(lease);
                })().finally(() => {
                    lease.pending = undefined;
                });
            }
            const result = lease.pending ? await lease.pending : snapshot(lease);
            check();
            return structuredClone(result);
        },
        cancel(id) {
            if (current?.view.id !== id)
                return false;
            invalidate();
            return true;
        },
        cancelAll: invalidate,
        retire() {
            retired = true;
            invalidate();
        },
    };
}
//# sourceMappingURL=accountQrSession.js.map