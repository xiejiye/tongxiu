"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerSettingsHandlers = registerSettingsHandlers;
const generalSettings_1 = require("./generalSettings");
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const llmSettings_1 = require("../../agent/llmSettings");
function registerSettingsHandlers(dependencies) {
    const { capabilities, handle, options } = dependencies;
    handle('desktop-client:get-general-settings', () => (0, generalSettings_1.publicGeneralSettings)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings, options.autoLaunch?.get() || { enabled: false, supported: false }, options.appUpdate.getAutoDownloadEnabled()));
    handle('desktop-client:update-general-settings', (payload, check) => capabilities.runConfigurationMutation(check, async () => {
        const current = (0, llmSettings_1.normalizeStoredSystemSettings)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings);
        const next = (0, llmSettings_1.normalizeStoredSystemSettings)((0, generalSettings_1.generalSettingsPatch)(current, payload));
        const generalKeys = [
            'language',
            'enableLanguagePolish',
            'autoSkipPlanApproval',
            'enableMemory',
        ];
        const updatesGeneralSettings = generalKeys.some(key => payload[key] !== undefined);
        let previousAutoLaunch;
        let previousAutoDownloadUpdates;
        if (payload.autoLaunchEnabled !== undefined) {
            if (typeof payload.autoLaunchEnabled !== 'boolean')
                throw new Error('开机启动设置无效');
            previousAutoLaunch = options.autoLaunch?.get();
            if (!previousAutoLaunch?.supported)
                throw new Error('当前环境不支持开机自动启动');
        }
        if (payload.autoDownloadUpdates !== undefined) {
            if (typeof payload.autoDownloadUpdates !== 'boolean')
                throw new Error('自动下载更新设置无效');
            previousAutoDownloadUpdates = options.appUpdate.getAutoDownloadEnabled();
        }
        const syncResult = updatesGeneralSettings
            ? (0, boxAgentConfig_1.syncBoxAgentGeneralSettings)(next)
            : { synced: false };
        try {
            if (payload.autoLaunchEnabled !== undefined)
                options.autoLaunch.set(payload.autoLaunchEnabled);
            if (payload.autoDownloadUpdates !== undefined)
                options.appUpdate.setAutoDownloadEnabled(payload.autoDownloadUpdates);
        }
        catch (error) {
            if (previousAutoLaunch)
                try {
                    options.autoLaunch.set(previousAutoLaunch.enabled);
                }
                catch {
                    // Preserve the original failure; the platform rejected both the update and rollback.
                }
            if (syncResult.synced)
                (0, boxAgentConfig_1.syncBoxAgentGeneralSettings)(current);
            if (previousAutoDownloadUpdates !== undefined)
                try {
                    options.appUpdate.setAutoDownloadEnabled(previousAutoDownloadUpdates);
                }
                catch {
                    // Preserve the original failure; the update preference rollback is best effort.
                }
            throw error;
        }
        if (syncResult.synced)
            boxAgentManager_1.boxAgentManager.markConfigDirty('desktop-general-settings');
        if (payload.language === 'zh' || payload.language === 'en' || payload.language === 'ja')
            options.onLanguageChanged?.(payload.language);
        return (0, generalSettings_1.publicGeneralSettings)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings, options.autoLaunch?.get() || { enabled: false, supported: false }, options.appUpdate.getAutoDownloadEnabled());
    }));
}
//# sourceMappingURL=registerSettingsHandlers.js.map