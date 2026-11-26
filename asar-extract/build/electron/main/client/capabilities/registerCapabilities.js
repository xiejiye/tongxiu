"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerClientCapabilities = registerClientCapabilities;
const capabilityService_1 = require("./capabilityService");
/** Reuse the owning client's sender, retirement and pending-request boundary. */
function registerClientCapabilities(handle, capabilities, prepareSkills) {
    handle('desktop-client:list-skill-market', async (payload, check) => {
        if (payload.page !== undefined &&
            (typeof payload.page !== 'number' ||
                !Number.isSafeInteger(payload.page) ||
                payload.page < 1 ||
                payload.page > 1000))
            throw new Error('Invalid market page');
        for (const field of ['search', 'category'])
            if (payload[field] !== undefined &&
                (typeof payload[field] !== 'string' || payload[field].length > 100))
                throw new Error('Invalid market filter');
        const market = await Promise.resolve().then(() => __importStar(require('../../skills/skillHubManager')));
        check();
        return typeof payload.search === 'string' && payload.search.trim()
            ? market.listSkillHubSkills({
                page: payload.page,
                search: payload.search,
            })
            : market.listSkillHubCatalog({
                page: payload.page,
                category: payload.category,
            });
    });
    handle('desktop-client:get-market-skill', async (payload, check) => {
        const market = await Promise.resolve().then(() => __importStar(require('../../skills/skillHubManager')));
        check();
        return market.getSkillHubSkillDetail(payload.id);
    });
    handle('desktop-client:install-market-skill', (payload, check) => capabilities.runConfigurationMutation(check, async () => {
        const market = await Promise.resolve().then(() => __importStar(require('../../skills/skillHubManager')));
        // Renderer recommendation metadata is only presentation. Fetch install identity again.
        const detail = await market.getSkillHubSkillDetail(payload.id);
        check();
        const result = await market.ensureSkillHubSkillInstalled({
            skillId: detail.id,
            slug: detail.slug,
            publisherDisplayName: detail.publisherDisplayName,
            displayName: detail.name,
        });
        return (0, capabilityService_1.clientSkill)(result.skill);
    }));
    handle('desktop-client:list-capabilities', async (_payload, check) => {
        await prepareSkills?.();
        check();
        return capabilities.list();
    });
    handle('desktop-client:get-skill', payload => capabilities.detail(payload));
    handle('desktop-client:set-skill-enabled', (payload, check) => capabilities.enable(payload, check));
    handle('desktop-client:create-skill', (payload, check) => capabilities.createSkill(payload, check));
    handle('desktop-client:update-skill', (payload, check) => capabilities.updateSkill(payload, check));
    handle('desktop-client:remove-skill', (payload, check) => capabilities.removeSkill(payload, check));
    handle('desktop-client:import-skill', (payload, check) => capabilities.importSkill(payload, check));
}
//# sourceMappingURL=registerCapabilities.js.map