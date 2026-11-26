"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicAdvancedModelSettings = publicAdvancedModelSettings;
exports.advancedModelSettingsPatch = advancedModelSettingsPatch;
function publicAdvancedModelSettings(current) {
    return {
        contextWindow: current.contextWindow ?? null,
        maxOutputTokens: current.maxOutputTokens ?? null,
        imageGeneration: {
            endpoint: current.imageGeneration?.endpoint || '',
            model: current.imageGeneration?.model || '',
            timeout: current.imageGeneration?.timeout ?? null,
            hasApiKey: !!current.imageGeneration?.apiKey,
            readOnly: current.useDefaultImageGenerationPreset === true,
        },
    };
}
function positiveInteger(value, current, label) {
    if (value === undefined)
        return current;
    if (value === null)
        return undefined;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
        throw new Error(`${label}必须是正整数，或留空使用默认值`);
    return value;
}
/** Preserve the Office serializer and retired lightweight routing; only adapt explicit UI fields. */
function advancedModelSettingsPatch(current, raw) {
    if (raw === undefined)
        return current;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('高级模型参数无效');
    const value = raw;
    const next = {
        ...current,
        contextWindow: positiveInteger(value.contextWindow, current.contextWindow, '上下文窗口'),
        maxOutputTokens: positiveInteger(value.maxOutputTokens, current.maxOutputTokens, '最大输出长度'),
    };
    if (value.imageGeneration === undefined)
        return next;
    if (!value.imageGeneration ||
        typeof value.imageGeneration !== 'object' ||
        Array.isArray(value.imageGeneration))
        throw new Error('生图配置无效');
    const image = value.imageGeneration;
    if (typeof image.endpoint !== 'string' ||
        typeof image.apiKey !== 'string' ||
        typeof image.model !== 'string' ||
        image.model.length > 200 ||
        /[\u0000-\u001f\u007f]/.test(image.model) ||
        (image.clearApiKey !== undefined && typeof image.clearApiKey !== 'boolean'))
        throw new Error('生图地址、模型或密钥参数无效');
    const previous = current.imageGeneration;
    // The original Office writer retains an existing image block when its endpoint is absent.
    const requested = image.endpoint.trim() || previous?.endpoint || '';
    const key = image.apiKey.trim();
    if (image.clearApiKey && key)
        throw new Error('清除生图密钥时不能同时填写新密钥');
    const timeout = positiveInteger(image.timeout, previous?.timeout, '生图超时');
    if (!requested) {
        if (key || image.model.trim() || timeout !== undefined)
            throw new Error('请先填写生图服务地址');
        return next;
    }
    let url;
    try {
        url = new URL(requested);
    }
    catch {
        throw new Error('生图服务地址格式无效');
    }
    if (!['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        /[\u0000-\u0020\u007f]/.test(requested))
        throw new Error('生图地址必须是不含登录凭据的 HTTP(S) 地址');
    const endpoint = url.href;
    let sameEndpoint = false;
    try {
        sameEndpoint = !!previous?.endpoint && new URL(previous.endpoint).href === endpoint;
    }
    catch {
        /* A new explicit endpoint/key may repair invalid stored settings. */
    }
    if (previous?.apiKey && !sameEndpoint && !key && !image.clearApiKey)
        throw new Error('更换生图地址时请重新填写或明确清除密钥，避免发送原服务密钥');
    const imageGeneration = {
        ...previous,
        type: previous?.type || 'remote',
        endpoint,
        apiKey: image.clearApiKey ? '' : key || (sameEndpoint ? previous?.apiKey || '' : ''),
        model: image.model.trim(),
        timeout,
    };
    if (sameEndpoint &&
        imageGeneration.apiKey === (previous?.apiKey || '') &&
        imageGeneration.model === (previous?.model || '') &&
        imageGeneration.timeout === previous?.timeout)
        return next;
    return { ...next, imageGeneration, useDefaultImageGenerationPreset: false };
}
//# sourceMappingURL=advancedModelSettings.js.map