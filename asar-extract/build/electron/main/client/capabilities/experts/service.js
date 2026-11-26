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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.expertDefaults = void 0;
exports.createExpertService = createExpertService;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const plan_1 = require("../../../experts/dependencies/plan");
const draft_1 = require("../../../experts/draft");
const locales_1 = require("../../../experts/locales");
const profiles = __importStar(require("../../../experts/manager"));
const prepare_1 = require("../../../experts/packages/prepare");
const share_1 = require("../../../experts/share");
const skillManager_1 = require("../../../skills/skillManager");
exports.expertDefaults = { ...profiles, getDependencyPlan: plan_1.getDependencyPlan, installDependencies: plan_1.installDependencies, listSkills: skillManager_1.listSkills };
const invalidFileNameCharacters = new Set('\\/:*?"<>|');
function exportFileName(value) {
    return (Array.from(value, character => invalidFileNameCharacters.has(character) || character.charCodeAt(0) < 32 ? '-' : character)
        .join('')
        .slice(0, 100) || 'expert');
}
function kind(value) {
    if (value !== 'expert' && value !== 'team')
        throw new Error('EXPERT_INVALID_KIND');
    return value;
}
function identifier(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(value))
        throw new Error('EXPERT_INVALID_ID');
    return value;
}
/**
 * 专家/专家团的桌面编排入口：接公共写队列、窗口和模型 runner。
 * 配置、依赖与 ZIP 规则由 main/experts 持有；此层只组合这些领域操作。
 */
function createExpertService(options, services = exports.expertDefaults) {
    const mutate = options.runMutation;
    function owner() {
        const window = options.ownerId === undefined ? null : electron_1.BrowserWindow.fromId(options.ownerId);
        if (!window || window.isDestroyed())
            throw new Error('EXPERT_WINDOW_UNAVAILABLE');
        return window;
    }
    async function profile(type, id, userOnly = false) {
        const name = identifier(id);
        const list = type === 'expert' ? await services.listExperts() : await services.listExpertTeams();
        const found = list.find(item => item.id === name);
        if (!found || (userOnly && found.source !== 'user'))
            throw new Error(userOnly ? 'EXPERT_USER_ONLY' : 'EXPERT_NOT_FOUND');
        return found;
    }
    async function list() {
        const [experts, teams] = await Promise.all([
            services.listExperts(),
            services.listExpertTeams(),
        ]);
        return { experts, teams };
    }
    async function resolveSelection(selection) {
        if (selection === null || selection === undefined)
            return { expert: undefined, expertTeam: undefined };
        if (typeof selection !== 'object' || Array.isArray(selection))
            throw new Error('EXPERT_INVALID_SELECTION');
        const value = selection;
        if (value.expertId && value.expertTeamId)
            throw new Error('EXPERT_INVALID_SELECTION');
        if (value.expertId)
            return {
                expert: (await profile('expert', value.expertId)),
                expertTeam: undefined,
            };
        if (value.expertTeamId)
            return {
                expert: undefined,
                expertTeam: (await profile('team', value.expertTeamId)),
            };
        throw new Error('EXPERT_INVALID_SELECTION');
    }
    return {
        list,
        resolveSelection,
        save: (payload, check) => mutate(check, async () => {
            const type = kind(payload.kind);
            if (!payload.profile ||
                typeof payload.profile !== 'object' ||
                Array.isArray(payload.profile) ||
                JSON.stringify(payload.profile).length > 200_000)
                throw new Error('EXPERT_INVALID_PROFILE');
            // Persisted field selection and content validation belong to profiles.ts.
            const input = payload.profile;
            if (payload.id !== undefined) {
                const current = await profile(type, payload.id, true);
                check();
                return type === 'expert'
                    ? services.updateExpertProfile(current.id, input, check)
                    : services.updateExpertTeamProfile(current.id, input, check);
            }
            return type === 'expert'
                ? services.saveExpert(input, check)
                : services.saveExpertTeam(input, check);
        }),
        duplicate: (payload, check) => mutate(check, async () => {
            const type = kind(payload.kind), current = await profile(type, payload.id);
            check();
            return type === 'expert'
                ? services.duplicateExpert(current.id, options.language?.(), check)
                : services.duplicateExpertTeam(current.id, options.language?.(), check);
        }),
        remove: (payload, check) => mutate(check, async () => {
            const type = kind(payload.kind), current = await profile(type, payload.id, true);
            check();
            options.releaseExpert(type, current.id);
            return type === 'expert'
                ? services.removeExpert(current.id, check)
                : services.removeExpertTeam(current.id, check);
        }),
        prepare: (payload, check) => mutate(check, () => (0, prepare_1.prepareExpertDefinition)(kind(payload.kind), identifier(payload.id))),
        begin: async (payload, check) => {
            const type = kind(payload.kind), id = identifier(payload.id);
            check();
            const result = await (0, prepare_1.beginExpertSession)(type, id);
            check();
            return result;
        },
        dependencies: async (payload, check) => {
            const type = kind(payload.kind), id = identifier(payload.id);
            check();
            return services.getDependencyPlan(type, id);
        },
        installDependencies: (payload, check, onProgress) => 
        // 保留原有串行写队列和安装返回值，只把可选进度回调透传给依赖安装器。
        mutate(check, () => services.installDependencies(kind(payload.kind), identifier(payload.id), undefined, onProgress)),
        draft: (payload, check) => mutate(check, async () => {
            const type = kind(payload.kind);
            if (typeof payload.prompt !== 'string' ||
                !payload.prompt.trim() ||
                payload.prompt.length > 10000)
                throw new Error('EXPERT_INVALID_PROMPT');
            if (!options.runner)
                throw new Error('EXPERT_RUNNER_UNAVAILABLE');
            const [experts, skills] = await Promise.all([
                services.listExperts(),
                services.listSkills({ includeDisabled: true }),
            ]);
            check();
            const draft = await (0, draft_1.draftExpertProfileWithAI)(options.runner, {
                kind: type,
                language: (0, locales_1.expertLanguage)(options.language?.()),
                prompt: payload.prompt.trim(),
                experts,
                skills,
            });
            check();
            return (0, draft_1.prepareExpertDraftMembers)(draft, services.getExpert);
        }),
        exportShare: (payload, check) => mutate(check, async () => {
            const type = kind(payload.kind), id = identifier(payload.id);
            const [{ experts, teams }, skills] = await Promise.all([
                list(),
                services.listSkills({ includeDisabled: true, includeInternal: true }),
            ]);
            const expert = experts.find(item => item.id === id), team = teams.find(item => item.id === id);
            const selected = type === 'expert' ? expert : team;
            if (!selected)
                throw new Error('EXPERT_NOT_FOUND');
            // V2 官方列表只有展示元数据，不能把它导出成缺少正文和私有资源的旧分享包。
            if (selected.source === 'builtin')
                throw new Error('EXPERT_PACKAGE_EXPORT_UNSUPPORTED');
            const manifest = (0, share_1.buildExpertShareManifest)({
                packageType: type === 'expert' ? 'expert' : 'expert_team',
                expert: type === 'expert' ? expert : undefined,
                team: type === 'team' ? team : undefined,
                experts,
                skills,
            });
            const required = new Set(manifest.dependencies.skills.map(skill => skill.name));
            const bundles = skills.flatMap(skill => skill.source === 'user' && skill.path && required.has(skill.name)
                ? [{ name: skill.name, skillMdPath: skill.path }]
                : []);
            check();
            const name = exportFileName(selected.name);
            const selectedFile = await electron_1.dialog.showSaveDialog(owner(), {
                title: (0, locales_1.expertText)(options.language?.())('exportDialog'),
                defaultPath: `${name}.zip`,
                filters: [{ name: (0, locales_1.expertText)(options.language?.())('zip'), extensions: ['zip'] }],
            });
            check();
            if (selectedFile.canceled || !selectedFile.filePath)
                return { success: false, canceled: true };
            const temporary = await promises_1.default.mkdtemp(node_path_1.default.join(node_os_1.default.tmpdir(), 'expert-export-'));
            try {
                const archive = node_path_1.default.join(temporary, 'package.zip');
                const stats = await (0, share_1.writeExpertSharePackage)(manifest, archive, bundles, options.language?.());
                check();
                await promises_1.default.copyFile(archive, selectedFile.filePath);
                return {
                    success: true,
                    canceled: false,
                    packageType: manifest.packageType,
                    name: manifest.name,
                    ...stats,
                };
            }
            finally {
                await promises_1.default.rm(temporary, { recursive: true, force: true });
            }
        }),
        importShare: (_payload, check) => mutate(check, async () => {
            const selectedFile = await electron_1.dialog.showOpenDialog(owner(), {
                title: (0, locales_1.expertText)(options.language?.())('importDialog'),
                properties: ['openFile'],
                filters: [{ name: (0, locales_1.expertText)(options.language?.())('zip'), extensions: ['zip'] }],
            });
            check();
            if (selectedFile.canceled || !selectedFile.filePaths[0])
                return { success: false, canceled: true };
            const archive = selectedFile.filePaths[0];
            const manifest = await (0, share_1.readExpertSharePackage)(archive, options.language?.(), check);
            check();
            const extracted = await (0, share_1.extractBundledSkillsFromExpertSharePackage)(archive, manifest);
            const result = {
                success: false,
                canceled: false,
                packageType: manifest.packageType,
                name: manifest.name,
                importedExperts: [],
                importedTeams: [],
                installedSkills: [],
                skippedSkillNames: [],
            };
            try {
                const [{ experts, teams }, skills] = await Promise.all([
                    list(),
                    services.listSkills({ includeDisabled: true, includeInternal: true }),
                ]);
                check();
                const plan = await (0, share_1.prepareExpertShareImportPlan)(manifest, experts, teams, options.language?.());
                const names = new Set(skills.map(skill => skill.name));
                for (const bundle of extracted.bundles) {
                    check();
                    if (names.has(bundle.name)) {
                        result.skippedSkillNames.push(bundle.name);
                        continue;
                    }
                    const skill = await (0, skillManager_1.installSkillFromDirectory)(bundle.directory, { overwrite: false });
                    result.installedSkills.push({
                        name: skill.name,
                        source: skill.source,
                        enabled: skill.enabled,
                        description: skill.description,
                    });
                    names.add(skill.name);
                }
                const ids = new Map();
                // 导入可能生成新 ID；先建立旧成员到新专家的映射，再保存团队引用。
                const snapshots = (manifest.payload.experts || []).filter(item => item.source !== 'builtin');
                for (const [index, input] of plan.experts.entries()) {
                    check();
                    const imported = await profiles.copyUserExpert(input, check);
                    result.importedExperts.push(imported);
                    const oldId = plan.packageType === 'expert' ? manifest.payload.expert?.id : snapshots[index]?.id;
                    if (oldId)
                        ids.set(oldId, imported);
                }
                if (plan.team) {
                    check();
                    result.importedTeams.push(await profiles.copyUserExpertTeam((0, share_1.remapTeamMembersToImportedExperts)(plan.team, ids), check));
                }
                result.success = true;
                return result;
            }
            catch (error) {
                // 导入包含多次独立写入，不能当作事务回滚；回执保留已成功项目供 UI 展示。
                check(); // Account/window retirement never returns a stale import receipt.
                console.error('[experts] Import incomplete', error);
                return { ...result, partial: true };
            }
            finally {
                // 这里只回收解包临时目录，不能顺带删除已导入配置或共享 Skill。
                if (extracted.tempDir)
                    await promises_1.default.rm(extracted.tempDir, { recursive: true, force: true });
            }
        }),
    };
}
//# sourceMappingURL=service.js.map