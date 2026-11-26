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
exports.createClientSkillLibrary = createClientSkillLibrary;
const promises_1 = __importDefault(require("node:fs/promises"));
const skillClientAuth_1 = require("../../skills/skillClientAuth");
const market = __importStar(require("../../skills/skillHubManager"));
const submissions = __importStar(require("../../skills/skillHubSubmissionManager"));
const skills = __importStar(require("../../skills/skillManager"));
const shares = __importStar(require("../../skills/skillShareManager"));
const defaults = { ...skills, ...market, ...submissions, ...shares, fetchWithMainSiteSkillAuth: skillClientAuth_1.fetchWithMainSiteSkillAuth };
/** The client owns grants and lifecycle; migrated services own the actual Skill behavior. */
function createClientSkillLibrary(options, services = defaults) {
    const grants = new Map();
    const packages = new Map();
    const uploads = new Map();
    const downloads = new Map();
    const mutate = options.capabilities.runMutation;
    const configure = options.capabilities.runConfigurationMutation;
    let revision = 0;
    let accountKey;
    function clearGrants() {
        revision++;
        grants.clear();
        packages.clear();
        uploads.clear();
        downloads.clear();
    }
    function text(value, label) {
        if (typeof value !== 'string' || !value.trim() || value.length > 32768)
            throw new Error(label);
        return value;
    }
    async function grant(candidate, check) {
        const original = await promises_1.default.lstat(candidate);
        if (original.isSymbolicLink() || (!original.isDirectory() && !original.isFile()))
            throw new Error('技能文件来源无效');
        const canonical = await promises_1.default.realpath(candidate);
        check();
        grants.set(canonical, {
            dev: original.dev,
            ino: original.ino,
            directory: original.isDirectory(),
        });
        return canonical;
    }
    async function source(candidate, directory) {
        const selected = text(candidate, '技能文件来源无效');
        const expected = grants.get(selected);
        if (!expected)
            throw new Error('技能文件来源未获授权，请重新选择');
        const stat = await promises_1.default.lstat(selected);
        if (stat.isSymbolicLink() ||
            stat.dev !== expected.dev ||
            stat.ino !== expected.ino ||
            (directory !== undefined && stat.isDirectory() !== directory) ||
            (await promises_1.default.realpath(selected)) !== selected)
            throw new Error('技能文件来源已变化，请重新选择');
        return selected;
    }
    async function submissionSource(input) {
        if (!input || !['directory', 'zip', 'file'].includes(input.sourceType))
            throw new Error('技能文件来源无效');
        return {
            ...input,
            sourcePath: await source(input.sourcePath, input.sourceType === 'directory'),
        };
    }
    async function userSkill(name) {
        const id = text(name, '缺少技能名称');
        const skill = (await services.listSkills({ includeDisabled: true })).find(item => item.name === id && item.source === 'user');
        if (!skill)
            throw new Error('只能操作用户安装的技能');
        return skill;
    }
    function site() {
        const url = new URL(process.env.NEXT_PUBLIC_MAIN_SITE_URL ||
            process.env.NEXT_PUBLIC_API_URL ||
            'https://xiaohuanxiong.com');
        if (url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.port ||
            !(url.hostname === 'xiaohuanxiong.com' || url.hostname.endsWith('.xiaohuanxiong.com')))
            throw new Error('Skill 分享服务未配置');
        return url.origin;
    }
    async function request(suffix, check, body) {
        check();
        const response = await services.fetchWithMainSiteSkillAuth(`${site()}/api/web/desktop/v1/skills/shares${suffix}`, {
            method: body === undefined ? 'GET' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(60000),
        });
        check();
        if (!response.ok)
            throw new Error(`Skill 分享请求失败 HTTP ${response.status}`);
        const result = (await response.json());
        check();
        if (result?.code !== 0 || !result.data)
            throw new Error(result?.message || 'Skill 分享响应无效');
        return result.data;
    }
    const api = {
        takeNavigation: () => options.takeNavigation?.() || null,
        async list(params = {}) {
            await options.prepareSkills?.();
            return services.listSkills({ includeDisabled: params.includeDisabled === true });
        },
        detail: (params) => options.capabilities.detail(params),
        update: (params, check) => options.capabilities.updateSkill(params, check),
        setEnabled: (params, check) => configure(check, () => {
            if (typeof params.enabled !== 'boolean')
                throw new Error('技能开关无效');
            return services.setSkillEnabled(params.name, params.enabled);
        }),
        uninstall: (params, check) => options.capabilities.removeSkill(params, check),
        async registerFile(params, check) {
            check();
            // 此路径只能由 preload 的 webUtils 从用户选择/拖入的真实 File 取得。
            const result = await grant(text(params.path, '技能文件来源无效'), check);
            check();
            return result;
        },
        async selectDirectory(_params, check) {
            const selected = await options.chooseDirectory();
            check();
            return selected
                ? { cancelled: false, dirPath: await grant(selected, check) }
                : { cancelled: true };
        },
        install: (params, check) => configure(check, async () => {
            const file = await source(params.zipPath, false);
            check();
            return { skill: await services.installSkillFromZip(file) };
        }),
        scanDirectory: async (params) => services.scanSkillsDirectory(await source(params.dirPath, true)),
        installDirectoryBatch: (params, check) => configure(check, async () => {
            const directory = await source(params.dirPath, true);
            check();
            return services.installSkillsFromDirectory(directory, {
                conflictPolicy: params.conflictPolicy,
            });
        }),
        draftQuick: (params, check) => mutate(check, () => services.draftQuickSkill(params)),
        createQuick: (params, check) => configure(check, async () => ({ skill: await services.createQuickSkill(params) })),
        createFromBlueprint: (params, check) => configure(check, async () => ({ skill: await services.createSkillFromBlueprint(params) })),
        runQuick: (params, check) => mutate(check, () => services.runQuickSkill(params)),
        marketList: (params) => services.listSkillHubSkills(params),
        marketCatalog: (params) => services.listSkillHubCatalog(params),
        marketCategories: () => services.listSkillHubCategories(),
        marketDetail: (params) => services.getSkillHubSkillDetail(params.skillId),
        installMarket: (params, check) => configure(check, async () => {
            const detail = await services.getSkillHubSkillDetail(params.skillId);
            check();
            return {
                skill: await services.installSkillHubSkill({
                    ...(params.versionId ? { versionId: params.versionId } : {}),
                    ...(params.packageSha256 ? { packageSha256: params.packageSha256 } : {}),
                    skillId: detail.id,
                    slug: detail.slug,
                    publisherDisplayName: detail.publisherDisplayName,
                    displayName: detail.name,
                }),
            };
        }),
        preflightSubmission: async (params) => services.preflightSkillHubSubmission(await submissionSource(params)),
        submitToMarket: (params, check) => mutate(check, async () => {
            const selected = await submissionSource(params.source);
            check();
            return services.submitSkillHubSkill({ ...params, source: selected });
        }),
        marketMyList: (params) => services.listMySkillHubSkills(params),
        marketMyDetail: (params) => services.getMySkillHubSkillDetail(params.skillId),
        marketMyVersions: (params) => services.listMySkillHubVersions(params),
        marketMySuspend: (params, check) => mutate(check, () => services.suspendMySkillHubSkill(params)),
        marketMyActivate: (params, check) => mutate(check, () => services.activateMySkillHubSkill(params)),
        packShare: (params, check) => mutate(check, async () => {
            await userSkill(params.name);
            check();
            const pack = await services.packUserSkillForShare(params.name);
            check();
            packages.set(pack.zipPath, pack);
            return pack;
        }),
        async requestShareUpload(params, check) {
            const pack = [...packages.values()].find(item => item.md5 === params.file_md5 && item.size === params.file_size);
            if (!pack)
                throw new Error('分享安装包已失效，请重新打包');
            const upload = await request(`/upload_url?${new URLSearchParams({ file_md5: pack.md5, file_size: String(pack.size) })}`, check);
            if (new URL(upload.upload_url).protocol !== 'https:')
                throw new Error('分享上传地址无效');
            uploads.set(upload.object_key, { pack, upload, uploaded: false });
            return upload;
        },
        async uploadShare(params, check) {
            const record = [...uploads.values()].find(item => item.pack.zipPath === params.zipPath && item.upload.upload_url === params.uploadUrl);
            if (!record)
                throw new Error('分享上传请求无效');
            check();
            await services.uploadSkillShareZip(record.pack.zipPath, record.upload.upload_url);
            check();
            record.uploaded = true;
            return { success: true };
        },
        async createShare(params, check) {
            const record = uploads.get(params.object_key);
            if (!record?.uploaded)
                throw new Error('分享安装包尚未上传');
            const pack = record.pack;
            const result = await request('', check, {
                object_key: record.upload.object_key,
                sha256: pack.sha256,
                size: pack.size,
                file_count: pack.fileCount,
                skill: {
                    name: pack.name,
                    description: pack.description,
                    version: pack.version,
                    source_type: pack.sourceType,
                },
            });
            return { ...result, link: `${site()}/skills/s/${encodeURIComponent(result.share_code)}` };
        },
        async resolveShare(params, check) {
            const code = text(params.code, '分享口令无效');
            const result = await request(`/${encodeURIComponent(code)}`, check);
            // 重新解析后只保留服务端本次授权，撤回时即使已不返回 URL 也不能复用旧地址。
            for (const [url, previous] of downloads)
                if (previous.share_code === code || previous.share_code === result.share_code)
                    downloads.delete(url);
            if (result.download_url && result.status === 'active') {
                if (new URL(result.download_url).protocol !== 'https:')
                    throw new Error('分享下载地址无效');
                downloads.set(result.download_url, result);
            }
            return result;
        },
        installShared: (params, check) => configure(check, async () => {
            const record = downloads.get(params.downloadUrl);
            if (!record?.download_url || record.status !== 'active')
                throw new Error('分享请求已失效，请重新解析');
            const { zipPath } = await services.downloadSkillShareZip(record.download_url, record.sha256 || '');
            check();
            if (params.overrideName) {
                const { dirPath } = await services.stageRenamedSkillDir(zipPath, params.overrideName);
                check();
                return { skill: await services.installSkillFromDirectory(dirPath) };
            }
            return { skill: await services.installSkillFromZip(zipPath) };
        }),
    };
    return {
        api,
        register(handle) {
            // 固定命名方法表，不向页面暴露通用 IPC 或原生模块执行器。
            for (const [name, operation] of Object.entries(api))
                handle(`desktop-client:skills-${name}`, async (payload, check) => {
                    check();
                    const account = options.accountKey?.() || '';
                    // 即使账号切换没有经过可观察的登出态，旧授权及旧异步回执也不能跨账号使用。
                    if (accountKey !== account) {
                        clearGrants();
                        accountKey = account;
                    }
                    const owner = revision;
                    const guard = () => {
                        check();
                        if (owner !== revision || account !== (options.accountKey?.() || ''))
                            throw new Error('SKILL_REQUEST_RETIRED');
                    };
                    guard();
                    const result = await operation(payload, guard);
                    guard();
                    return result;
                });
        },
        close: clearGrants,
    };
}
//# sourceMappingURL=skillLibrary.js.map