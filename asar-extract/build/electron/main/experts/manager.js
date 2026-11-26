"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.copyUserExpertTeam = exports.copyUserExpert = void 0;
exports.listExperts = listExperts;
exports.listExpertTeams = listExpertTeams;
exports.getExpert = getExpert;
exports.getExpertTeam = getExpertTeam;
exports.saveExpert = saveExpert;
exports.saveExpertTeam = saveExpertTeam;
exports.updateExpertProfile = updateExpertProfile;
exports.updateExpertTeamProfile = updateExpertTeamProfile;
exports.removeExpert = removeExpert;
exports.removeExpertTeam = removeExpertTeam;
exports.duplicateExpert = duplicateExpert;
exports.duplicateExpertTeam = duplicateExpertTeam;
const catalog_1 = require("./catalog");
const locales_1 = require("./locales");
const remote_1 = require("./packages/remote");
const profiles_1 = require("./profiles");
Object.defineProperty(exports, "copyUserExpert", { enumerable: true, get: function () { return profiles_1.copyUserExpert; } });
Object.defineProperty(exports, "copyUserExpertTeam", { enumerable: true, get: function () { return profiles_1.copyUserExpertTeam; } });
function ensureUniqueProfiles(items) {
    const byId = new Map();
    for (const item of items) {
        byId.set(item.id, item);
    }
    return Array.from(byId.values());
}
/** 按 BUNDLED 绑定的真实包身份读取名称；key 与目录名独立，不能据此猜测旧格式。 */
async function attachBundledSkillNames(profile) {
    const members = ('leader' in profile ? [profile.leader, ...(profile.members ?? [])] : [profile]);
    const hasBundledBinding = members.some(member => member?.skillBindings?.some(binding => binding.source === 'BUNDLED' && binding.key));
    const hasPackage = profile.packageReference || members.some(member => member?.packageReference);
    if (!hasBundledBinding || !hasPackage)
        return profile;
    try {
        const resolved = await (0, remote_1.attachLocalPackage)(profile);
        // attachLocalPackage 带有原生路径快照；此列表还会经过通用能力 IPC，不能返回私有路径。
        return JSON.parse(JSON.stringify(resolved, (key, value) => (key === 'packageSnapshot' ? undefined : value)));
    }
    catch {
        // 包丢失仍展示用户配置；启动时走权威读取并报告具体资源错误。
        return profile;
    }
}
async function listExperts() {
    const builtins = await (0, catalog_1.listRemoteExperts)().catch(error => {
        console.warn('[experts] 远端专家目录暂不可用，仅展示本地配置', error);
        return [];
    });
    const users = await Promise.all((await (0, profiles_1.listUserExperts)()).map(attachBundledSkillNames));
    return ensureUniqueProfiles([...builtins, ...users]);
}
async function listExpertTeams() {
    const builtins = await (0, catalog_1.listRemoteExpertTeams)().catch(error => {
        console.warn('[experts] 远端专家团目录暂不可用，仅展示本地配置', error);
        return [];
    });
    const users = await Promise.all((await (0, profiles_1.listUserExpertTeams)()).map(attachBundledSkillNames));
    return ensureUniqueProfiles([...builtins, ...users]);
}
// 启动时优先解析本地配置；官方配置必须走实时详情接口，不能使用目录降级结果。
async function getExpert(id) {
    const local = (await (0, profiles_1.listUserExperts)()).find(item => item.id === id);
    return local ? (0, remote_1.attachLocalPackage)(local) : (0, catalog_1.getRemoteExpert)(id);
}
async function getExpertTeam(id) {
    const local = (await (0, profiles_1.listUserExpertTeams)()).find(item => item.id === id);
    return local ? (0, remote_1.attachLocalPackage)(local) : (0, catalog_1.getRemoteExpertTeam)(id);
}
async function saveExpert(input, beforeCommit) {
    return (0, profiles_1.createUserExpert)(input, beforeCommit);
}
async function saveExpertTeam(input, beforeCommit) {
    return (0, profiles_1.createUserExpertTeam)(input, beforeCommit);
}
async function updateExpertProfile(id, input, beforeCommit) {
    return (0, profiles_1.updateUserExpert)(id, input, beforeCommit);
}
async function updateExpertTeamProfile(id, input, beforeCommit) {
    return (0, profiles_1.updateUserExpertTeam)(id, input, beforeCommit);
}
async function removeExpert(id, beforeCommit) {
    return (0, profiles_1.deleteUserExpert)(id, beforeCommit);
}
async function removeExpertTeam(id, beforeCommit) {
    return (0, profiles_1.deleteUserExpertTeam)(id, beforeCommit);
}
async function duplicateExpert(id, language, beforeCommit) {
    const source = await getExpert(id);
    if (!source) {
        throw new Error(`专家 "${id}" 不存在`);
    }
    return (0, profiles_1.copyUserExpert)({
        ...source,
        id: undefined,
        name: (0, locales_1.expertText)(language)('copyName', { name: source.name }),
        source: 'user',
    }, beforeCommit);
}
async function duplicateExpertTeam(id, language, beforeCommit) {
    const source = await getExpertTeam(id);
    if (!source) {
        throw new Error(`专家团 "${id}" 不存在`);
    }
    return (0, profiles_1.copyUserExpertTeam)({
        ...source,
        id: undefined,
        name: (0, locales_1.expertText)(language)('copyName', { name: source.name }),
        source: 'user',
    }, beforeCommit);
}
//# sourceMappingURL=manager.js.map