"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientServiceEnvironment = clientServiceEnvironment;
/** Public service defaults only; never load another app's .env or user credentials. */
function clientServiceEnvironment(environment) {
    // Lab 3be33a17 apps/office/env/.env.app.production; desktop SkillHub routing
    // retains Office 52aece457 .env.electron's main-site proxy base path.
    return {
        NEXT_PUBLIC_API_URL: environment.NEXT_PUBLIC_API_URL ?? 'https://xiaohuanxiong.com',
        NEXT_PUBLIC_MAIN_SITE_URL: environment.NEXT_PUBLIC_MAIN_SITE_URL ?? 'https://xiaohuanxiong.com',
        NEXT_PUBLIC_BASIC_API_PREFIX: environment.NEXT_PUBLIC_BASIC_API_PREFIX ?? '/api/web',
        TEAM_SERVICE_URL: environment.TEAM_SERVICE_URL ?? 'https://xiaohuanxiong.com/agentapi',
    };
}
//# sourceMappingURL=clientEnvironment.js.map