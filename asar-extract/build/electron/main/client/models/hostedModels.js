"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createHostedModels = createHostedModels;
const node_crypto_1 = require("node:crypto");
const electron_log_1 = __importDefault(require("electron-log"));
const hostedModelPresentation_1 = require("./hostedModelPresentation");
const localAgentModelRoutingCore_1 = require("../../../../src/lib/agent/localAgentModelRoutingCore");
const defaultSessionModelBindingStore_1 = require("../../agent/defaultSessionModelBindingStore");
const hostedGateway_1 = require("../../api/hostedGateway");
const CATALOG_ENDPOINT = '/api/web/llm/v2/model_catalog';
const REQUEST_TIMEOUT_MS = 10_000;
const TIMEOUT_RETRY_DELAY_MS = 500;
/** Account-owned catalog; credentials and provider endpoints never come from the renderer. */
function createHostedModels(options) {
    const environment = options.environment ?? process.env;
    const catalogEndpoint = options.catalogPath || CATALOG_ENDPOINT;
    const origin = (0, hostedGateway_1.getDesktopHostedGatewayOrigin)(environment) || 'https://xiaohuanxiong.com';
    async function request(endpoint, loginError = '请先登录') {
        const accountId = options.getAccountId?.();
        const identity = options.getOfficeIdentity?.();
        const catalogRequest = endpoint === catalogEndpoint;
        const requestId = catalogRequest ? (0, node_crypto_1.randomUUID)() : undefined;
        const orgCode = environment.NEXT_PUBLIC_IS_TOB === 'true'
            ? environment.NEXT_PUBLIC_ORG_CODE
            : identity && identity !== 'personal'
                ? identity
                : undefined;
        const checkIdentity = () => {
            if (options.getAccountId?.() !== accountId || options.getOfficeIdentity?.() !== identity)
                throw new Error('账户请求已取消或超时');
        };
        let token = await options.getAccessToken();
        if (!token)
            throw new Error(loginError);
        let timeoutRetries = 0;
        let attempt = 0;
        const send = async () => {
            for (;;) {
                checkIdentity();
                const startedAt = Date.now();
                const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
                attempt++;
                const fields = { requestId, origin, endpoint, attempt, timeoutMs: REQUEST_TIMEOUT_MS };
                try {
                    const response = await (options.fetchImpl || fetch)(`${origin}${endpoint}`, {
                        redirect: 'error',
                        headers: {
                            Authorization: `Bearer ${token}`,
                            // 企业扣费与查询必须使用相同组织；原 OfficeV3 公共请求层会自动附带该头。
                            ...(orgCode ? { 'X-Org-Code': orgCode } : {}),
                        },
                        signal,
                    });
                    checkIdentity();
                    // 读取响应体也受同一个截止时间约束，避免已收到响应头的超时绕过重试。
                    const payload = response.ok ? await response.json() : undefined;
                    checkIdentity();
                    if (catalogRequest) {
                        (response.ok ? electron_log_1.default.info : electron_log_1.default.warn)('[hosted-models] catalog response', {
                            ...fields,
                            elapsedMs: Date.now() - startedAt,
                            status: response.status,
                        });
                    }
                    return { response, payload };
                }
                catch (error) {
                    checkIdentity();
                    const timedOut = (signal.aborted && signal.reason?.name === 'TimeoutError') ||
                        (error instanceof Error && error.name === 'TimeoutError');
                    const willRetry = catalogRequest && timedOut && timeoutRetries === 0;
                    if (catalogRequest) {
                        // 不记录凭据、响应体或原始异常，避免网络错误携带账户信息进入日志。
                        electron_log_1.default.warn('[hosted-models] catalog request failed', {
                            ...fields,
                            elapsedMs: Date.now() - startedAt,
                            reason: timedOut ? 'timeout' : 'request-failed',
                            willRetry,
                            ...(willRetry ? { retryDelayMs: TIMEOUT_RETRY_DELAY_MS } : {}),
                        });
                    }
                    if (!willRetry) {
                        if (catalogRequest && timedOut)
                            throw new Error('HOSTED_MODEL_CATALOG_TIMEOUT');
                        throw error;
                    }
                }
                // 只重试幂等的模型目录读取；整个请求共享一次超时重试，不增加 401 刷新次数。
                timeoutRetries++;
                await new Promise(resolve => setTimeout(resolve, TIMEOUT_RETRY_DELAY_MS));
                checkIdentity();
                token = await options.getAccessToken();
                if (!token)
                    throw new Error(loginError);
            }
        };
        let result = await send();
        checkIdentity();
        if (result.response.status === 401) {
            token = await options.getAccessToken(token);
            if (!token)
                throw new Error(loginError);
            result = await send();
            checkIdentity();
        }
        return result;
    }
    async function catalog() {
        const { response, payload } = await request(catalogEndpoint, '请先登录后再加载内置模型');
        if (!response.ok)
            throw new Error('内置模型加载失败，请重试');
        const result = (0, localAgentModelRoutingCore_1.normalizeLocalAgentRoutingCatalog)(payload);
        if (!result)
            throw new Error('内置模型目录暂不可用，请重试');
        return {
            ...result,
            models: result.models.map(model => ({
                ...model,
                ...(0, hostedModelPresentation_1.hostedModelPresentation)(payload, model.name),
            })),
        };
    }
    function modelSettings(current, model) {
        return {
            ...current,
            llmMode: 'remote_server',
            useDefaultRemotePreset: true,
            remoteProvider: 'openai',
            remoteBaseUrl: `${origin}/api/web/llm/v2`,
            remoteApiKey: '',
            remoteModelId: model.name,
            hostedModelImageInput: model.tags.includes('vision'),
            model: model.name,
            contextWindow: model.contextWindow,
            maxOutputTokens: model.maxTokens,
            activeSavedModelId: '',
        };
    }
    async function settings(current, modelName, loadedCatalog) {
        if (modelName === undefined && current.remoteModelId && current.useDefaultRemotePreset !== true)
            return current;
        const available = loadedCatalog ?? (await catalog());
        const name = modelName ??
            (current.useDefaultRemotePreset ? current.remoteModelId?.trim() || undefined : undefined) ??
            available.defaultModel;
        const model = available.models.find(item => item.name === name);
        if (!model)
            throw new Error('所选内置模型已不可用，请重新选择');
        return modelSettings(current, model);
    }
    async function selection(current, modelName) {
        const available = await catalog();
        const model = available.models.find(item => item.name === modelName);
        if (!model)
            throw new Error('所选内置模型已不可用，请重新选择');
        if (modelName !== available.defaultModel)
            return {
                settings: modelSettings(current, model),
                binding: { ...(0, localAgentModelRoutingCore_1.toSessionModelBinding)(model), source: 'builtin' },
            };
        return {
            settings: modelSettings(current, model),
            binding: (0, defaultSessionModelBindingStore_1.resolveBuiltinAutoModelBinding)(available),
        };
    }
    async function sessionPoints(sessionId) {
        const { response, payload: result } = await request(`/api/web/desktop/v1/sessions/${encodeURIComponent(sessionId)}/points-consumed`);
        if (!response.ok)
            throw new Error('会话积分暂不可用');
        const payload = result;
        if (payload?.code !== undefined && payload.code !== 0)
            throw new Error('会话积分暂不可用');
        const value = payload?.data?.total_points_consumed;
        return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    }
    return { catalog, settings, selection, sessionPoints };
}
//# sourceMappingURL=hostedModels.js.map