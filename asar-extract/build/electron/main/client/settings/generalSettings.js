"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicGeneralSettings = publicGeneralSettings;
exports.generalSettingsPatch = generalSettingsPatch;
function publicGeneralSettings(settings, autoLaunch, autoDownloadUpdates = true) {
    return {
        autoLaunchEnabled: autoLaunch.enabled,
        autoLaunchSupported: autoLaunch.supported,
        autoDownloadUpdates,
        language: settings.language === 'en' || settings.language === 'ja' ? settings.language : 'zh',
        enableLanguagePolish: settings.enableLanguagePolish !== false,
        autoSkipPlanApproval: settings.autoSkipLocalAgentPlanApproval !== false,
        enableMemory: settings.enableMemory !== false,
    };
}
function generalSettingsPatch(current, value) {
    for (const key of [
        'enableLanguagePolish',
        'autoSkipPlanApproval',
        'enableMemory',
        'autoDownloadUpdates',
    ]) {
        if (value[key] !== undefined && typeof value[key] !== 'boolean')
            throw new Error('通用设置参数无效');
    }
    if (value.language !== undefined && !['zh', 'en', 'ja'].includes(String(value.language)))
        throw new Error('语言设置无效');
    return {
        ...current,
        ...(value.language !== undefined ? { language: value.language } : {}),
        ...(value.enableLanguagePolish !== undefined
            ? { enableLanguagePolish: value.enableLanguagePolish }
            : {}),
        ...(value.autoSkipPlanApproval !== undefined
            ? { autoSkipLocalAgentPlanApproval: value.autoSkipPlanApproval }
            : {}),
        ...(value.enableMemory !== undefined ? { enableMemory: value.enableMemory } : {}),
    };
}
//# sourceMappingURL=generalSettings.js.map