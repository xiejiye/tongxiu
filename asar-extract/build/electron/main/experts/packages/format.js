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
exports.optionalSkillWarning = optionalSkillWarning;
exports.packageWarnings = packageWarnings;
exports.packagePath = packagePath;
exports.agentBody = agentBody;
exports.profileFromPackage = profileFromPackage;
exports.restorePackageMarketBindings = restorePackageMarketBindings;
const path = __importStar(require("path"));
const locales_1 = require("../locales");
function optionalSkillWarning(agentId, binding, language) {
    const t = (0, locales_1.expertText)(language);
    return t('optionalSkillWarning', {
        name: agentId,
        skill: binding.key,
        reason: binding.onMissing || t('optionalSkillFallback'),
    });
}
function packageWarnings(snapshot, agentId) {
    const available = new Set(snapshot.skills.map(skill => skill.key));
    return snapshot.manifest.agents
        .filter(agent => !agentId || agent.id === agentId)
        .flatMap(agent => (agent.skillBindings ?? []).flatMap(binding => {
        // HUB 的可用性由市场安装计划判断，私有下载缓存不能替代安装。
        if (snapshot.manifest.skills.some(skill => skill.key === binding.key && skill.source === 'HUB'))
            return [];
        if (available.has(binding.key))
            return [];
        if (binding.required !== false)
            throw new Error(`专家 ${agent.id} 缺少必需 Skill：${binding.key}`);
        return [optionalSkillWarning(agent.id, binding)];
    }));
}
/** 包中的引用只能落在本包目录内，兼容 Windows 路径分隔符。 */
function packagePath(root, relative) {
    if (!relative ||
        relative.includes('\\') ||
        path.posix.isAbsolute(relative) ||
        /^[a-z]:/i.test(relative)) {
        throw new Error('专家包文件路径无效');
    }
    const target = path.resolve(root, relative);
    const delta = path.relative(root, target);
    if (delta === '..' || delta.startsWith(`..${path.sep}`) || path.isAbsolute(delta)) {
        throw new Error('专家包文件路径超出包目录');
    }
    return target;
}
function agentBody(markdown) {
    return markdown
        .replace(/^\uFEFF/, '')
        .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
        .trim();
}
async function profileFromPackage(metadata, snapshot, readText) {
    const { manifest } = snapshot;
    const skills = new Map(snapshot.skills.map(skill => [skill.key, skill]));
    const definitions = new Map(manifest.skills.map(skill => [skill.key, skill]));
    const lock = manifest.skills.some(skill => skill.source === 'HUB')
        ? JSON.parse(await readText(packagePath(snapshot.directory, 'dependencies.lock.json')))
        : { skills: [] };
    const agents = new Map();
    for (const agent of manifest.agents) {
        const body = agentBody(await readText(packagePath(snapshot.directory, agent.file)));
        const bindings = (agent.skillBindings ?? []).flatMap(binding => {
            const skill = skills.get(binding.key);
            const definition = definitions.get(binding.key);
            if (!definition || (!skill && definition.source !== 'HUB')) {
                if (binding.required !== false)
                    throw new Error(`专家缺少 Skill：${binding.key}`);
                if (!definition)
                    return [];
            }
            // 保存声明而非本次下载结果，恢复后的可选能力不会从副本永久消失。
            const slug = skill?.slug ??
                (definition.source === 'BUNDLED'
                    ? path.posix.basename(definition.path ?? '')
                    : lock.skills.find(item => item.key === binding.key)?.slug);
            if (!slug)
                return [];
            return [
                {
                    skillId: definition.skillId ?? null,
                    slug,
                    source: definition.source === 'HUB' ? 'MARKET' : 'BUNDLED',
                    key: binding.key,
                },
            ];
        });
        agents.set(agent.id, {
            id: agent.id,
            name: agent.id,
            role: '',
            instructions: [body],
            defaultSkills: [...bindings.map(binding => binding.slug), ...(agent.toolRequests ?? [])],
            skillBindings: [
                ...bindings,
                ...(agent.toolRequests ?? []).map(slug => ({
                    slug,
                    skillId: null,
                    source: 'TOOL',
                })),
            ],
        });
    }
    const common = {
        ...metadata,
        packageSnapshot: snapshot,
        preparationWarnings: packageWarnings(snapshot),
        revision: `package:${snapshot.digest}`,
    };
    if (manifest.expertType === 'agent') {
        const entry = agents.get(manifest.entryAgent);
        if (!entry)
            throw new Error('专家包缺少入口 Agent');
        return {
            ...common,
            ...entry,
            id: metadata.id,
            name: metadata.name,
            source: metadata.source,
            description: metadata.description,
            role: metadata.description || metadata.name,
            instructions: entry.instructions ?? [],
            defaultSkills: entry.defaultSkills ?? [],
            visibleRules: entry.instructions ?? [],
            constraints: [],
        };
    }
    const team = manifest.team;
    const leader = team && agents.get(team.leadAgent);
    if (!team || !leader)
        throw new Error('专家团包缺少团长');
    const members = team.memberAgents
        .filter(id => id !== team.leadAgent)
        .map(id => {
        const member = agents.get(id);
        if (!member)
            throw new Error(`专家团包缺少成员：${id}`);
        return member;
    });
    const workflow = agentBody(await readText(packagePath(snapshot.directory, team.workflow)));
    return {
        ...common,
        leader,
        members,
        workflow: [workflow],
        reviewRules: [],
        visibleRules: [workflow],
        executionMode: team.executionMode,
        teamPersona: metadata.description,
    };
}
/** 旧副本曾把 HUB 写成 BUNDLED；按原包身份恢复，不添加用户已删除的绑定。 */
function restorePackageMarketBindings(profile, snapshot) {
    return {
        ...profile,
        skillBindings: profile.skillBindings?.map(binding => {
            const definition = snapshot.manifest.skills.find(skill => skill.key === binding.key);
            return binding.source === 'BUNDLED' &&
                definition?.source === 'HUB' &&
                Boolean(definition.skillId) &&
                definition.skillId === binding.skillId
                ? { ...binding, source: 'MARKET', skillId: definition.skillId ?? null }
                : binding;
        }),
    };
}
//# sourceMappingURL=format.js.map