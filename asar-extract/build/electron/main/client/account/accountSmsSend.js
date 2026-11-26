"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAccountSmsSend = createAccountSmsSend;
const accountRequests_1 = require("./accountRequests");
function createAccountSmsSend(options) {
    const now = options.now ?? Date.now;
    let deadline = 0, sending = false, retired = false, generation = 0;
    let status = 'idle';
    const snapshot = () => ({
        status,
        sending,
        retryAfterSeconds: Math.max(0, Math.ceil((deadline - now()) / 1000)),
    });
    return {
        snapshot,
        async send(input, guard) {
            guard();
            const request = (0, accountRequests_1.validatedSmsRequest)(input);
            if (retired)
                throw new Error('短信发送已关闭');
            if (sending || now() < deadline)
                throw new Error('请等待短信发送冷却结束');
            const owner = ++generation;
            deadline = now() + 60000;
            sending = true;
            status = 'sending';
            try {
                const result = await options.send(request);
                guard();
                if (retired || owner !== generation)
                    throw new Error('短信发送结果已失效');
                status = result.captchaValid && result.sent ? 'sent' : 'rejected';
                if (!result.sent)
                    deadline = 0;
                return {
                    ...snapshot(),
                    sending: false,
                    verification: { captchaResult: result.captchaValid, bizResult: result.sent },
                };
            }
            catch {
                if (owner === generation)
                    status = 'uncertain';
                throw new Error('短信发送结果尚未确认，请等待后重试');
            }
            finally {
                if (owner === generation)
                    sending = false;
            }
        },
        retire() {
            retired = true;
            generation++;
            sending = false;
            if (status === 'sending')
                status = 'uncertain';
            options.cancel();
        },
    };
}
//# sourceMappingURL=accountSmsSend.js.map