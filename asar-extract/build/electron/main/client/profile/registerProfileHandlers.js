"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerProfileHandlers = registerProfileHandlers;
function registerProfileHandlers(dependencies) {
    const { handle, localProfile, options, storage } = dependencies;
    handle('desktop-client:get-local-profile', () => localProfile.read());
    let profileStatisticsRead;
    handle('desktop-client:get-profile-statistics', async (_payload, check) => {
        const buildStatistics = options.buildProfileStatistics;
        if (!buildStatistics)
            throw new Error('本地统计尚不可用');
        profileStatisticsRead ??= (async () => {
            const source = await storage.getProfileSourceData();
            check();
            return buildStatistics(source);
        })().finally(() => {
            profileStatisticsRead = undefined;
        });
        const result = await profileStatisticsRead;
        check();
        return result;
    });
    handle('desktop-client:update-local-profile', payload => localProfile.update(payload));
}
//# sourceMappingURL=registerProfileHandlers.js.map