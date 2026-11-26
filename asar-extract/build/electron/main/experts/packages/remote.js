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
exports.snapshotAt = snapshotAt;
exports.loadRemotePackage = loadRemotePackage;
exports.attachLocalPackage = attachLocalPackage;
/** 官方专家包按需下载、校验与缓存；用户副本只挂载已准备的本地资源。 */
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const files_1 = require("./files");
const format_1 = require("./format");
const transport_1 = require("./transport");
const teamServiceBaseUrl_1 = require("../../../../src/lib/teamServiceBaseUrl");
const boxAgentProfilePath_1 = require("../../agent/boxAgentProfilePath");
const archiveDownload_1 = require("../../downloads/archiveDownload");
const skillZip_1 = require("../../skills/skillZip");
const sha256 = (data) => (0, crypto_1.createHash)('sha256').update(data).digest('hex');
// 标识仅用于缓存定位，不作为准入条件；保留已有摘要目录，其他标识转为安全目录名。
const cacheKey = (digest) => (/^[a-f0-9]{64}$/.test(digest) ? digest : sha256(digest));
const extractionOptions = {
    requireRootSkillMd: false,
    maxCompressedBytes: null,
    maxUncompressedBytes: null,
    maxFileBytes: null,
    maxEntryCount: null,
};
/** 包内路径可能只是 skill-0；执行和编辑均应使用 SKILL.md 声明的真实名称。 */
async function packageSkillName(directory) {
    const markdown = await fs.readFile(path.join(directory, 'SKILL.md'), 'utf8');
    const frontmatter = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
    const value = frontmatter
        ?.match(/^name:\s*(.+)$/m)?.[1]
        ?.trim()
        .replace(/^['"]|['"]$/g, '');
    return value && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value) ? value : undefined;
}
function defaultServices() {
    const serviceUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!serviceUrl)
        throw new Error('专家服务未配置');
    return {
        root: path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'experts', 'packages'),
        serviceUrl,
        get: transport_1.getCatalogItem,
        fetch: globalThis.fetch,
    };
}
async function manifestRoot(directory) {
    try {
        await fs.access(path.join(directory, '.box-agent-plugin', 'plugin.json'));
        return directory;
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        const entries = await fs.readdir(directory, { withFileTypes: true });
        for (const entry of entries.filter(item => item.isDirectory())) {
            const nested = path.join(directory, entry.name);
            try {
                await fs.access(path.join(nested, '.box-agent-plugin', 'plugin.json'));
                return nested;
            }
            catch (error) {
                if (error.code !== 'ENOENT')
                    throw error;
                /* 支持一层外包目录。 */
            }
        }
        throw Object.assign(new Error('ZIP 中缺少专家包 plugin.json'), { code: 'ENOENT' });
    }
}
async function snapshotAt(directory, digest) {
    await fs.access(path.join(directory, 'skills.json'));
    const root = await manifestRoot(path.join(directory, 'package'));
    const manifest = JSON.parse(await fs.readFile(path.join(root, '.box-agent-plugin', 'plugin.json'), 'utf8'));
    const skillIndex = JSON.parse(await fs.readFile(path.join(directory, 'skills.json'), 'utf8'));
    const snapshot = {
        digest,
        directory: root,
        manifest,
        // 旧缓存的 skills.json 可能把目录名 skill-0 写成 slug；读取时按 SKILL.md 修正。
        skills: await Promise.all(skillIndex.map(async (skill) => {
            const skillDirectory = (0, format_1.packagePath)(directory, skill.relative);
            const name = await packageSkillName(skillDirectory).catch(error => {
                if (error.code === 'ENOENT')
                    return undefined;
                throw error;
            });
            return { key: skill.key, slug: name || skill.slug, directory: skillDirectory };
        })),
    };
    const optionalKeys = new Set(manifest.skills
        .filter(skill => {
        const bindings = manifest.agents
            .flatMap(agent => agent.skillBindings ?? [])
            .filter(binding => binding.key === skill.key);
        return (skill.source === 'HUB' ||
            (bindings.length > 0 && bindings.every(binding => binding.required === false)));
    })
        .map(skill => skill.key));
    const missingSkills = await (0, files_1.checkPackageFiles)(directory, optionalKeys);
    // 索引存在不等于资源完整。缺失文件会触发远程包重新准备，本地副本明确报错。
    await Promise.all([
        ...manifest.agents.map(agent => fs.access((0, format_1.packagePath)(root, agent.file))),
        ...(manifest.team ? [fs.access((0, format_1.packagePath)(root, manifest.team.workflow))] : []),
    ]);
    const availableSkills = [];
    for (const skill of snapshot.skills) {
        if (manifest.skills.some(item => item.key === skill.key && item.source === 'HUB'))
            continue;
        if (missingSkills.has(skill.key))
            continue;
        try {
            await fs.access(path.join(skill.directory, 'SKILL.md'));
            availableSkills.push(skill);
        }
        catch (error) {
            const required = manifest.agents.some(agent => agent.skillBindings?.some(binding => binding.key === skill.key && binding.required !== false));
            if (error.code !== 'ENOENT' || required)
                throw error;
        }
    }
    snapshot.skills = availableSkills;
    (0, format_1.packageWarnings)(snapshot);
    return snapshot;
}
/** 全部必需文件准备完才原子提交；失败不动旧摘要目录，也不写用户全局 Skill。 */
async function loadRemotePackage(kind, metadata, services = defaultServices()) {
    const endpoint = `/client/v2/${kind === 'expert' ? 'experts' : 'expert-teams'}/${encodeURIComponent(metadata.id)}/package`;
    const requestDescription = async (pinnedDigest) => {
        let description;
        try {
            description = await services.get(`${endpoint}${pinnedDigest ? `?digest=${encodeURIComponent(pinnedDigest)}` : ''}`);
        }
        catch (error) {
            // 409 表示该版本已不可分发；转换为下载器可识别的稳定错误码以清理残留。
            if (error.status === 409)
                throw Object.assign(new Error('ARCHIVE_CHANGED'), { status: 409 });
            throw error;
        }
        if (!description ||
            description.id !== metadata.id ||
            typeof description.digest !== 'string' ||
            !/^[a-f0-9]{64}$/.test(description.digest)) {
            throw new Error('ARCHIVE_INVALID_RESPONSE');
        }
        return description;
    };
    const downloadCache = path.join(services.root, sha256(services.serviceUrl), 'downloads', kind, sha256(metadata.id));
    let ticket;
    let digest = metadata.packageDigest;
    if (!digest) {
        try {
            ticket = await requestDescription();
        }
        catch (error) {
            // 首次鉴权即 404/409：清掉下载残留，避免过期进度卡住后续重试。
            if ([404, 409].includes(error.status ?? 0)) {
                await fs.rm(downloadCache, { recursive: true, force: true }).catch(() => undefined);
            }
            throw error;
        }
        digest = ticket.digest;
    }
    const parent = path.join(services.root, sha256(services.serviceUrl), 'archives');
    let target = path.join(parent, cacheKey(digest));
    let snapshot;
    try {
        snapshot = await snapshotAt(target, digest);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        await fs.mkdir(parent, { recursive: true });
        const staging = path.join(parent, `.staging-${(0, crypto_1.randomUUID)()}`);
        try {
            await fs.mkdir(staging, { recursive: true });
            const archivePath = path.join(staging, 'package.zip');
            const archive = await (0, archiveDownload_1.downloadArchiveFile)({
                resourceId: metadata.id,
                resourceKind: kind === 'expert' ? 'expert' : 'expert-team',
                cacheDirectory: downloadCache,
                destination: archivePath,
                requestArchive: async (pinnedDigest) => {
                    // 残留文件及签名刷新都锁定原摘要；预取描述与锁定摘要一致时直接复用，省一次往返。
                    const description = pinnedDigest
                        ? ticket && ticket.digest === pinnedDigest
                            ? ticket
                            : await requestDescription(pinnedDigest)
                        : (ticket ?? (await requestDescription()));
                    ticket = undefined;
                    return {
                        resourceId: description.id,
                        versionId: description.digest,
                        sha256: description.digest,
                        sizeBytes: description.size,
                        downloadUrl: description.downloadUrl,
                        expiresAt: description.expiresAt,
                    };
                },
                fetchImpl: services.fetch,
            });
            digest = archive.sha256;
            target = path.join(parent, cacheKey(digest));
            await (0, skillZip_1.extractSkillZipFile)(archivePath, path.join(staging, 'package'), extractionOptions);
            await fs.rm(archivePath);
            const root = await manifestRoot(path.join(staging, 'package'));
            const manifest = JSON.parse(await fs.readFile(path.join(root, '.box-agent-plugin', 'plugin.json'), 'utf8'));
            if (manifest.expertType !== (kind === 'expert' ? 'agent' : 'team'))
                throw new Error('专家包类型不匹配');
            const skillIndex = [];
            for (const skill of manifest.skills) {
                const bindings = manifest.agents
                    .flatMap(agent => agent.skillBindings ?? [])
                    .filter(binding => binding.key === skill.key);
                // SkillHub 必须经过用户确认安装，包准备只解压真正随包的资源。
                if (!bindings.length || skill.source === 'HUB')
                    continue;
                try {
                    let skillRoot;
                    let slug;
                    if (skill.source === 'BUNDLED') {
                        skillRoot = (0, format_1.packagePath)(root, skill.path ?? '');
                        // 新包必须声明真实 Skill 名；路径 skill-0 只是包内资源索引，不能写入专家配置。
                        const name = await packageSkillName(skillRoot);
                        if (!name)
                            throw new Error(`专家包 Skill「${skill.key}」缺少有效 name`);
                        slug = name;
                    }
                    else {
                        throw new Error(`未知的 Skill 来源：${skill.key}`);
                    }
                    await fs.access(path.join(skillRoot, 'SKILL.md'));
                    skillIndex.push({
                        key: skill.key,
                        slug,
                        relative: path.relative(staging, skillRoot).split(path.sep).join('/'),
                    });
                }
                catch (error) {
                    // 任一成员要求必需则整包失败；其余缺失由快照生成逐成员降级说明。
                    if (bindings.some(binding => binding.required !== false))
                        throw error;
                }
            }
            await fs.writeFile(path.join(staging, 'skills.json'), JSON.stringify(skillIndex));
            await (0, files_1.recordPackageFiles)(staging, skillIndex);
            // 提交前读完 Agent 和 workflow，避免缺正文的包被当作安装成功。
            const pending = await snapshotAt(staging, digest);
            await (0, format_1.profileFromPackage)(metadata, pending, file => fs.readFile(file, 'utf8'));
            try {
                await fs.rename(staging, target);
            }
            catch (error) {
                if (!['EEXIST', 'ENOTEMPTY'].includes(error.code ?? ''))
                    throw error;
                // 并发请求已经提交同一摘要，只复用已完整提交的目录。
                // 缓存被清理过时只补回缺失文件，不改写已有文件和运行中的内容。
                await fs.cp(staging, target, { recursive: true, force: false });
            }
            snapshot = await snapshotAt(target, digest);
        }
        finally {
            await fs.rm(staging, { recursive: true, force: true });
        }
    }
    return (0, format_1.profileFromPackage)({ ...metadata, packageReference: { serviceUrl: services.serviceUrl, digest } }, snapshot, file => fs.readFile(file, 'utf8'));
}
/** 旧副本保留了 skill-0 目录名；专家和团成员都按包内 key 还原，不猜测其他绑定。 */
function restorePackageSkillNames(profile, snapshot) {
    const byKey = new Map(snapshot.skills.map(skill => [skill.key, skill.slug]));
    const renamed = new Map();
    const skillBindings = profile.skillBindings?.map(binding => {
        const name = binding.source === 'BUNDLED' && binding.key ? byKey.get(binding.key) : undefined;
        if (!name || name === binding.slug)
            return binding;
        renamed.set(binding.slug, name);
        return { ...binding, slug: name };
    });
    if (!renamed.size)
        return profile;
    const replace = (names) => names?.map(name => renamed.get(name) ?? name);
    return {
        ...profile,
        ...(profile.defaultSkills ? { defaultSkills: replace(profile.defaultSkills) } : {}),
        ...('requiredSkills' in profile ? { requiredSkills: replace(profile.requiredSkills) } : {}),
        ...('optionalSkills' in profile ? { optionalSkills: replace(profile.optionalSkills) } : {}),
        skillBindings,
    };
}
/** 自建副本只引用已经落盘的不可变资源，读取不联机，也不刷新用户正文。 */
async function attachLocalPackage(profile) {
    if ('leader' in profile) {
        const leader = await attachMemberPackage(profile.leader);
        const members = await Promise.all(profile.members.map(attachMemberPackage));
        profile = {
            ...profile,
            leader,
            members,
            preparationWarnings: [leader, ...members].flatMap(member => member.packageSnapshot ? (0, format_1.packageWarnings)(member.packageSnapshot) : []),
        };
    }
    const reference = profile.packageReference;
    if (!reference)
        return profile;
    const snapshot = await localPackageSnapshot(reference);
    const restored = await restoreLegacyWarnings(profile, snapshot);
    const named = ('leader' in restored
        ? {
            ...restored,
            leader: restorePackageSkillNames(restored.leader, restored.leader.packageSnapshot ?? snapshot),
            members: restored.members.map(member => restorePackageSkillNames(member, member.packageSnapshot ?? snapshot)),
        }
        : restorePackageSkillNames(restored, snapshot));
    return {
        ...named,
        ...('leader' in named
            ? {
                leader: (0, format_1.restorePackageMarketBindings)(named.leader, snapshot),
                members: named.members.map(member => (0, format_1.restorePackageMarketBindings)(member, snapshot)),
            }
            : {}),
        packageSnapshot: snapshot,
        preparationWarnings: [...(profile.preparationWarnings ?? []), ...(0, format_1.packageWarnings)(snapshot)],
    };
}
async function attachMemberPackage(member) {
    if (!member.packageReference)
        return member;
    const snapshot = await localPackageSnapshot(member.packageReference);
    const restored = await restoreLegacyWarnings({
        ...member,
        description: '',
        instructions: member.instructions ?? [],
        defaultSkills: member.defaultSkills ?? [],
    }, snapshot);
    const named = restorePackageSkillNames(restored, snapshot);
    return {
        ...member,
        instructions: named.instructions,
        defaultSkills: named.defaultSkills,
        skillBindings: (0, format_1.restorePackageMarketBindings)(named, snapshot).skillBindings,
        packageSnapshot: snapshot,
    };
}
async function localPackageSnapshot(reference) {
    const directory = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'experts', 'packages', sha256(reference.serviceUrl), 'archives', cacheKey(reference.digest));
    try {
        return await snapshotAt(directory, reference.digest);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        throw new Error('专家副本的本地资源不完整，请重新准备对应官方专家包后重试；原副本配置已保留');
    }
}
/** 修复早期副本保存的自动降级行；只匹配包中原样生成的整行，不猜测用户正文。 */
async function restoreLegacyWarnings(profile, snapshot) {
    const notes = snapshot.manifest.agents.flatMap(agent => (agent.skillBindings ?? [])
        .filter(binding => binding.required === false)
        .map(binding => ({
        agentId: agent.id,
        key: binding.key,
        text: (0, format_1.optionalSkillWarning)(agent.id, binding, 'zh'),
    })));
    const items = 'leader' in profile ? [profile.leader, ...profile.members] : [profile];
    if (!items.some(item => item.instructions?.some(line => notes.some(note => note.text === line))))
        return profile;
    const original = await (0, format_1.profileFromPackage)(profile, snapshot, file => fs.readFile(file, 'utf8'));
    function repair(item, source, agentId) {
        const affected = notes.filter(note => note.agentId === agentId && item.instructions?.includes(note.text));
        const added = (source.skillBindings ?? []).filter(binding => affected.some(note => note.key === binding.key) &&
            !(item.skillBindings ?? []).some(existing => existing.key === binding.key || existing.slug === binding.slug));
        return {
            ...item,
            instructions: item.instructions?.filter(line => !affected.some(note => note.text === line)),
            ...(item.visibleRules
                ? {
                    visibleRules: item.visibleRules.filter(line => !affected.some(note => note.text === line)),
                }
                : {}),
            defaultSkills: [
                ...new Set([...(item.defaultSkills ?? []), ...added.map(binding => binding.slug)]),
            ],
            skillBindings: [...(item.skillBindings ?? []), ...added],
        };
    }
    if ('leader' in profile && 'leader' in original) {
        const definitions = new Map([original.leader, ...original.members].map(member => [member.id, member]));
        return {
            ...profile,
            leader: repair(profile.leader, definitions.get(profile.leader.id) ?? profile.leader, profile.leader.id),
            members: profile.members.map(member => repair(member, definitions.get(member.id) ?? member, member.id)),
        };
    }
    if (!('leader' in profile) && !('leader' in original))
        return repair(profile, original, snapshot.manifest.entryAgent);
    return profile;
}
//# sourceMappingURL=remote.js.map