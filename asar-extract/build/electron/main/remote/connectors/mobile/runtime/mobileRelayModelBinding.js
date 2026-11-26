"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MobileRelayModelBindingResolver = void 0;
exports.resolveDesktopModelCatalogApiOrigin = resolveDesktopModelCatalogApiOrigin;
const localAgentModelRoutingCore_1 = require("../../../../../../src/lib/agent/localAgentModelRoutingCore");
function resolveDesktopModelCatalogApiOrigin(environment = process.env) {
    const configured = environment.NEXT_PUBLIC_DESKTOP_REMOTE_API_URL?.trim() ||
        environment.NEXT_PUBLIC_REMOTE_AUTH_ORIGIN?.trim() ||
        environment.NEXT_PUBLIC_MAIN_SITE_URL?.trim() ||
        environment.NEXT_PUBLIC_API_URL?.trim() ||
        '';
    if (!configured)
        return '';
    try {
        const url = new URL(configured);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '';
    }
    catch {
        return '';
    }
}
class MobileRelayModelBindingResolver {
    options;
    baseURL;
    fetchImpl;
    resolvedModelBySession = new Map();
    constructor(options) {
        this.options = options;
        this.baseURL = new URL(options.baseURL).origin;
        this.fetchImpl = options.fetchImpl || fetch;
    }
    async resolve(input) {
        try {
            const catalog = await this.fetchCatalog();
            const autoRoutingModels = catalog.models.filter(localAgentModelRoutingCore_1.isTemporaryAutoRoutingModel);
            if (autoRoutingModels.length === 0) {
                throw new Error('自动选模暂无可用的 Raccoon 或 DeepSeek 模型');
            }
            const autoRoutingCatalog = { ...catalog, models: autoRoutingModels };
            const previousModel = this.resolvedModelBySession.get(input.sessionId);
            const resolved = (0, localAgentModelRoutingCore_1.resolveAutoCatalogModel)({
                catalog: autoRoutingCatalog,
                selection: { mode: 'auto', ...(previousModel ? { resolvedModel: previousModel } : {}) },
                requirements: (0, localAgentModelRoutingCore_1.resolveAutoModelRequirements)({
                    content: input.content,
                    ...(input.workspaceModeHint === 'code_project'
                        ? { workspaceModeHint: 'code_project' }
                        : {}),
                }),
            });
            this.resolvedModelBySession.set(input.sessionId, resolved.name);
            return (0, localAgentModelRoutingCore_1.toSessionModelBinding)(resolved, autoRoutingModels);
        }
        catch (error) {
            this.options.onDiagnostic?.({
                kind: 'model_catalog_unavailable',
                message: error instanceof Error ? error.message : String(error),
            });
            return undefined;
        }
    }
    async fetchCatalog() {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 10_000);
        try {
            const accessToken = await this.options.getAccessToken();
            const response = await this.fetchImpl(`${this.baseURL}/api/web/llm/v2/model_catalog`, {
                method: 'GET',
                headers: { Authorization: `Bearer ${accessToken}` },
                signal: controller.signal,
            });
            if (!response.ok)
                throw new Error(`模型目录请求失败（HTTP ${response.status}）`);
            const catalog = (0, localAgentModelRoutingCore_1.normalizeLocalAgentRoutingCatalog)(await response.json());
            if (!catalog)
                throw new Error('模型目录响应无效');
            return catalog;
        }
        finally {
            clearTimeout(timer);
        }
    }
}
exports.MobileRelayModelBindingResolver = MobileRelayModelBindingResolver;
//# sourceMappingURL=mobileRelayModelBinding.js.map