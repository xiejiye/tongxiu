"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withBuiltinServiceSettings = withBuiltinServiceSettings;
const hostedGateway_1 = require("../../api/hostedGateway");
/** OfficeV3 2a0dec5, electron/config/default-llm-config.json and
 * electron/main.ts resolveEffectiveSystemSettings/getDefaultRemoteLlmPresetMetadata.
 * Keep account authentication in the native auth store, never in this preset.
 */
function withBuiltinServiceSettings(current, environment = process.env) {
    const origin = (0, hostedGateway_1.getDesktopHostedGatewayOrigin)(environment) || 'https://xiaohuanxiong.com';
    const image = {
        type: 'remote',
        endpoint: `${origin}/api/web/llm/v2/images/gen`,
        apiKey: '',
        timeout: 1000,
    };
    // Earlier Lab profiles persisted chat settings without the bundled image preset.
    // Repair that omission, but preserve explicitly configured/custom saved services.
    const useBuiltin = current.useDefaultImageGenerationPreset === true ||
        (!current.imageGeneration?.endpoint?.trim() && !current.activeSavedImageGenerationId);
    const remoteBaseUrl = current.useDefaultRemotePreset === true
        ? (0, hostedGateway_1.resolveBuiltInHostedServiceUrl)(current.remoteBaseUrl || '', environment)
        : current.remoteBaseUrl;
    return {
        ...current,
        remoteBaseUrl,
        defaultImageGeneration: image,
        ...(useBuiltin
            ? {
                imageGeneration: image,
                useDefaultImageGenerationPreset: true,
                activeSavedImageGenerationId: '',
            }
            : {}),
    };
}
//# sourceMappingURL=builtinServiceSettings.js.map