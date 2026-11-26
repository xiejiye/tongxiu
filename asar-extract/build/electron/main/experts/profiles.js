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
exports.normalizeStoredExpert = normalizeStoredExpert;
exports.normalizeStoredExpertTeam = normalizeStoredExpertTeam;
exports.listUserExperts = listUserExperts;
exports.listUserExpertTeams = listUserExpertTeams;
exports.createUserExpert = createUserExpert;
exports.copyUserExpert = copyUserExpert;
exports.updateUserExpert = updateUserExpert;
exports.deleteUserExpert = deleteUserExpert;
exports.createUserExpertTeam = createUserExpertTeam;
exports.copyUserExpertTeam = copyUserExpertTeam;
exports.updateUserExpertTeam = updateUserExpertTeam;
exports.deleteUserExpertTeam = deleteUserExpertTeam;
/** 专家/团队配置持久化：保留包正文、首次备份并串行读改写，损坏配置不按空库覆盖。 */
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const safetyReview_1 = require("../security/safetyReview");
const PROFILE_CONFIG_VERSION = 1;
const PROFILE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ITEMS = 24;
const DEFAULT_EXPERT_INTERNAL_RULES = [
    '不要把专家人设当作需要向用户复述的内容；直接按专家定位完成任务。',
    '所选技能不可用或关键工具失败时，必须明确说明阻塞原因和下一步，不要伪造工具结果。',
    '输出要符合专家的默认交付物，不要退化成普通闲聊或只描述计划。',
];
const DEFAULT_TEAM_INTERNAL_RULES = [
    '非极小任务必须按团长拆题、成员产出、复核、最终交付的方式执行。',
    '最终回复需要展示“专家动作”或等价团队执行段落，让用户看到成员分别产出了什么。',
    '所需技能或工具不可用时，必须标记阻塞或降级边界，不要静默变成普通问答。',
];
function getProfileConfigPath() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config', 'expert-profiles.json');
}
function cleanText(value, maxLen = 2000) {
    if (typeof value !== 'string')
        return '';
    return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().slice(0, maxLen);
}
function cleanLine(value, maxLen = 320) {
    return cleanText(value, maxLen).replace(/\s+/g, ' ');
}
function cleanList(value, maxItems = MAX_ITEMS, maxLen = 320) {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : [];
    const items = [];
    const seen = new Set();
    for (const item of raw) {
        const text = cleanLine(item, maxLen);
        if (!text || seen.has(text))
            continue;
        items.push(text);
        seen.add(text);
        if (items.length >= maxItems)
            break;
    }
    return items;
}
function uniqueList(...groups) {
    return cleanList(groups.flatMap(group => (Array.isArray(group) ? group : [])));
}
function cleanDependencies(value) {
    if (!Array.isArray(value))
        return [];
    const dependencies = [];
    for (const item of value) {
        if (!item)
            continue;
        const raw = item;
        const skillId = cleanLine(raw.skillId, 80);
        if (raw.kind !== 'skillhub' || !UUID_RE.test(skillId)) {
            continue;
        }
        dependencies.push({
            kind: 'skillhub',
            required: raw.required !== false,
            skillId,
        });
        if (dependencies.length >= MAX_ITEMS)
            break;
    }
    return dependencies;
}
function slugify(value, fallback) {
    const slug = String(value || '')
        .toLowerCase()
        .trim()
        .replace(/['"]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/-{2,}/g, '-');
    return slug || fallback;
}
function makeId(prefix, name) {
    const slug = slugify(name, `custom-${prefix}`);
    return `${slug}-${(0, crypto_1.randomUUID)().slice(0, 8)}`;
}
function assertProfileId(id) {
    if (!PROFILE_ID_RE.test(id)) {
        throw new Error(`非法的专家配置 ID: "${id}"`);
    }
}
function revisionFor(value) {
    const json = JSON.stringify(value);
    return (0, crypto_1.createHash)('sha256').update(json).digest('hex').slice(0, 16);
}
async function reviewProfileContent(profile) {
    // 人设、规则和团队流程是后续执行的指令配置。
    await (0, safetyReview_1.reviewText)(JSON.stringify(profile), 'command');
}
async function readProfilesFile() {
    try {
        const raw = await fs.readFile(getProfileConfigPath(), 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.experts) || !Array.isArray(parsed.teams)) {
            throw new Error('专家或专家团列表格式错误');
        }
        return {
            schemaVersion: PROFILE_CONFIG_VERSION,
            experts: Array.isArray(parsed.experts)
                ? parsed.experts.map(item => normalizeStoredExpert(item)).filter(Boolean)
                : [],
            teams: Array.isArray(parsed.teams)
                ? parsed.teams.map(item => normalizeStoredExpertTeam(item)).filter(Boolean)
                : [],
        };
    }
    catch (error) {
        // 只有首次使用、文件不存在才能视为空库；损坏条目不能导致下次保存清空原件。
        if (error.code !== 'ENOENT') {
            throw new Error(`专家配置读取失败，原文件已保留：${error instanceof Error ? error.message : String(error)}`);
        }
        return {
            schemaVersion: PROFILE_CONFIG_VERSION,
            experts: [],
            teams: [],
        };
    }
}
const allowProfileCommit = () => { };
async function writeProfilesFile(file, beforeCommit = allowProfileCommit) {
    beforeCommit();
    const configPath = getProfileConfigPath();
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    // 第一次写入前保留原始字节，后续更新不覆盖备份。
    try {
        await fs.copyFile(configPath, `${configPath}.bak`, fs.constants.COPYFILE_EXCL);
    }
    catch (error) {
        if (!['ENOENT', 'EEXIST'].includes(error.code ?? ''))
            throw error;
    }
    const temporary = `${configPath}.${(0, crypto_1.randomUUID)()}.tmp`;
    try {
        await fs.writeFile(temporary, `${JSON.stringify({
            schemaVersion: PROFILE_CONFIG_VERSION,
            experts: file.experts,
            teams: file.teams,
        }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        // 安全审核、排队和临时文件写入期间，发起窗口或账号可能已经失效。
        // 原子替换是业务数据真正生效的边界，必须在此处做最后一次归属检查。
        beforeCommit();
        await fs.rename(temporary, configPath);
    }
    finally {
        await fs.rm(temporary, { force: true });
    }
}
/** 复制官方配置时保留安装身份；新增本地名字不凭空生成绑定。 */
function cleanSkillBindings(input, names) {
    if (!Array.isArray(input))
        return undefined;
    return input
        .filter((item) => !!item &&
        typeof item === 'object' &&
        names.includes(item.slug) &&
        (typeof item.skillId === 'string' ||
            item.skillId === null ||
            (item.source === 'BUILTIN' && item.skillId === undefined)) &&
        (item.source === 'BUILTIN' ||
            item.source === 'MARKET' ||
            item.source === 'TOOL' ||
            item.source === 'BUNDLED' ||
            item.source === null))
        .map(({ skillId, slug, source, key }) => ({
        skillId: skillId ?? null,
        slug,
        source,
        ...(key ? { key } : {}),
    }));
}
/** 新包正文和技能声明按实际内容保留，不套用旧表单的长度与数量裁剪。 */
function packageStringList(value) {
    return Array.isArray(value)
        ? value.filter((item) => typeof item === 'string')
        : [];
}
function normalizeExpertMember(input, preservePackageText = false) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        return null;
    const raw = input;
    const id = cleanLine(raw.id, 80);
    const name = cleanLine(raw.name, 120);
    if (!id || !name)
        return null;
    const defaultSkills = preservePackageText || raw.packageReference
        ? packageStringList(raw.defaultSkills)
        : cleanList(raw.defaultSkills, 12);
    return {
        id,
        name,
        role: cleanLine(raw.role, 420),
        ...(raw.packageReference
            ? {
                packageReference: {
                    serviceUrl: raw.packageReference.serviceUrl,
                    digest: raw.packageReference.digest,
                },
            }
            : {}),
        ...(cleanLine(raw.sourceExpertId, 80)
            ? { sourceExpertId: cleanLine(raw.sourceExpertId, 80) }
            : {}),
        instructions: preservePackageText || raw.packageReference
            ? (raw.instructions || []).filter(item => typeof item === 'string')
            : cleanList(raw.instructions, 8),
        defaultSkills,
        skillBindings: cleanSkillBindings(raw.skillBindings, defaultSkills),
    };
}
function normalizeTeamMembers(input, preservePackageText = false) {
    if (!Array.isArray(input))
        return [];
    return input
        .map(item => normalizeExpertMember(item, preservePackageText))
        .filter((member) => member !== null)
        .slice(0, preservePackageText ? undefined : MAX_ITEMS);
}
function normalizeStoredExpert(input) {
    const now = new Date().toISOString();
    const id = cleanLine(input.id, 80) || makeId('expert', input.name);
    assertProfileId(id);
    const name = cleanLine(input.name, 120);
    if (!name)
        throw new Error('专家名称不能为空');
    const visibleRules = input.packageReference
        ? (input.visibleRules?.length ? input.visibleRules : input.instructions || []).filter(item => typeof item === 'string')
        : cleanList(input.visibleRules?.length ? input.visibleRules : input.instructions, 16);
    const internalRules = uniqueList(input.internalRules || [], DEFAULT_EXPERT_INTERNAL_RULES);
    const defaultSkills = input.packageReference
        ? packageStringList(input.defaultSkills)
        : cleanList(input.defaultSkills, 16);
    const requiredSkills = input.packageReference
        ? packageStringList(input.requiredSkills)
        : cleanList(input.requiredSkills, 16);
    const expert = {
        id,
        name,
        role: cleanLine(input.role, 640),
        description: cleanLine(input.description, 1000),
        source: 'user',
        ...(input.packageReference
            ? {
                packageReference: {
                    serviceUrl: input.packageReference.serviceUrl,
                    digest: input.packageReference.digest,
                },
            }
            : {}),
        createdAt: cleanLine(input.createdAt, 80) || now,
        updatedAt: cleanLine(input.updatedAt, 80) || now,
        starterPrompt: cleanText(input.starterPrompt, 1000),
        instructions: visibleRules,
        visibleRules,
        internalRules,
        defaultSkills,
        skillBindings: cleanSkillBindings(input.skillBindings, defaultSkills),
        requiredSkills,
        optionalSkills: input.packageReference
            ? packageStringList(input.optionalSkills)
            : cleanList(input.optionalSkills, 16),
        dependencies: cleanDependencies(input.dependencies),
        outputFormat: cleanText(input.outputFormat, 1400),
        constraints: uniqueList(input.constraints || [], internalRules),
    };
    return {
        ...expert,
        revision: revisionFor({ ...expert, revision: undefined }),
    };
}
function normalizeStoredExpertTeam(input) {
    const now = new Date().toISOString();
    const id = cleanLine(input.id, 80) || makeId('team', input.name);
    assertProfileId(id);
    const name = cleanLine(input.name, 120);
    if (!name)
        throw new Error('专家团名称不能为空');
    const leader = normalizeExpertMember(input.leader, !!input.packageReference);
    if (!leader)
        throw new Error('专家团必须选择团长');
    const members = normalizeTeamMembers(input.members, !!input.packageReference ||
        !!input.leader?.packageReference ||
        !!input.members?.some(member => member.packageReference)).filter(member => member.id !== leader.id);
    const visibleRules = input.packageReference
        ? packageStringList(input.visibleRules?.length ? input.visibleRules : input.workflow)
        : cleanList(input.visibleRules?.length ? input.visibleRules : input.workflow, 16, 520);
    const internalRules = uniqueList(input.internalRules || [], DEFAULT_TEAM_INTERNAL_RULES);
    const reviewRules = input.packageReference
        ? [...new Set([...packageStringList(input.reviewRules), ...visibleRules, ...internalRules])]
        : uniqueList(input.reviewRules || [], visibleRules, internalRules);
    const team = {
        id,
        name,
        author: cleanLine(input.author, 120) || undefined,
        description: cleanLine(input.description, 1000),
        source: 'user',
        ...(input.packageReference
            ? {
                packageReference: {
                    serviceUrl: input.packageReference.serviceUrl,
                    digest: input.packageReference.digest,
                },
            }
            : {}),
        createdAt: cleanLine(input.createdAt, 80) || now,
        updatedAt: cleanLine(input.updatedAt, 80) || now,
        teamPersona: cleanText(input.teamPersona || input.description, 1200),
        starterPrompt: cleanText(input.starterPrompt, 1000),
        executionMode: input.executionMode || 'orchestrated',
        leader,
        members,
        workflow: input.packageReference
            ? (input.workflow || []).filter(item => typeof item === 'string')
            : cleanList(input.workflow?.length ? input.workflow : visibleRules, 16, 520),
        orchestration: input.orchestration,
        visibleRules,
        internalRules,
        qualityGates: cleanList(input.qualityGates, 16, 420),
        blockedConditions: cleanList(input.blockedConditions, 12, 420),
        reviewRules,
        outputFormat: cleanText(input.outputFormat, 1400),
        dependencies: cleanDependencies(input.dependencies),
    };
    return {
        ...team,
        revision: revisionFor({ ...team, revision: undefined }),
    };
}
function prepareNewExpert(input) {
    return normalizeStoredExpert({
        ...input,
        id: undefined,
        createdAt: undefined,
        updatedAt: new Date().toISOString(),
    });
}
function prepareNewTeam(input) {
    return normalizeStoredExpertTeam({
        ...input,
        id: undefined,
        createdAt: undefined,
        updatedAt: new Date().toISOString(),
    });
}
// 专家与专家团共用一个文件，必须串行整个读改写过程，不能只串行落盘。
let profileWriteTail = Promise.resolve();
function mutateProfiles(mutate, beforeCommit = allowProfileCommit) {
    const operation = profileWriteTail.then(async () => {
        beforeCommit();
        const file = await readProfilesFile();
        const result = await mutate(file);
        await writeProfilesFile(file, beforeCommit);
        return result;
    });
    profileWriteTail = operation.then(() => undefined, () => undefined);
    return operation;
}
async function appendExpert(expert, beforeCommit = allowProfileCommit) {
    return mutateProfiles(async (file) => {
        file.experts.push(expert);
        return expert;
    }, beforeCommit);
}
async function appendTeam(team, beforeCommit = allowProfileCommit) {
    return mutateProfiles(async (file) => {
        file.teams.push(team);
        return team;
    }, beforeCommit);
}
async function listUserExperts() {
    return (await readProfilesFile()).experts;
}
async function listUserExpertTeams() {
    return (await readProfilesFile()).teams;
}
async function createUserExpert(input, beforeCommit = allowProfileCommit) {
    const expert = prepareNewExpert(input);
    await reviewProfileContent(expert);
    beforeCommit();
    return appendExpert(expert, beforeCommit);
}
/** 复制、分享导入：内容已存在，不走安全检测。 */
async function copyUserExpert(input, beforeCommit = allowProfileCommit) {
    return appendExpert(prepareNewExpert(input), beforeCommit);
}
async function updateUserExpert(id, input, beforeCommit = allowProfileCommit) {
    assertProfileId(id);
    return mutateProfiles(async (file) => {
        const index = file.experts.findIndex(item => item.id === id);
        if (index < 0)
            throw new Error(`用户专家 "${id}" 不存在`);
        const expert = normalizeStoredExpert({
            ...file.experts[index],
            ...input,
            id,
            source: 'user',
            createdAt: file.experts[index].createdAt,
            updatedAt: new Date().toISOString(),
        });
        await reviewProfileContent(expert);
        beforeCommit();
        file.experts[index] = expert;
        return expert;
    }, beforeCommit);
}
async function deleteUserExpert(id, beforeCommit = allowProfileCommit) {
    assertProfileId(id);
    return mutateProfiles(async (file) => {
        const next = file.experts.filter(item => item.id !== id);
        if (next.length === file.experts.length)
            throw new Error(`用户专家 "${id}" 不存在`);
        file.experts = next;
        return { success: true };
    }, beforeCommit);
}
async function createUserExpertTeam(input, beforeCommit = allowProfileCommit) {
    const team = prepareNewTeam(input);
    await reviewProfileContent(team);
    beforeCommit();
    return appendTeam(team, beforeCommit);
}
/** 复制、分享导入：内容已存在，不走安全检测。 */
async function copyUserExpertTeam(input, beforeCommit = allowProfileCommit) {
    return appendTeam(prepareNewTeam(input), beforeCommit);
}
async function updateUserExpertTeam(id, input, beforeCommit = allowProfileCommit) {
    assertProfileId(id);
    return mutateProfiles(async (file) => {
        const index = file.teams.findIndex(item => item.id === id);
        if (index < 0)
            throw new Error(`用户专家团 "${id}" 不存在`);
        const team = normalizeStoredExpertTeam({
            ...file.teams[index],
            ...input,
            id,
            source: 'user',
            createdAt: file.teams[index].createdAt,
            updatedAt: new Date().toISOString(),
        });
        await reviewProfileContent(team);
        beforeCommit();
        file.teams[index] = team;
        return team;
    }, beforeCommit);
}
async function deleteUserExpertTeam(id, beforeCommit = allowProfileCommit) {
    assertProfileId(id);
    return mutateProfiles(async (file) => {
        const next = file.teams.filter(item => item.id !== id);
        if (next.length === file.teams.length)
            throw new Error(`用户专家团 "${id}" 不存在`);
        file.teams = next;
        return { success: true };
    }, beforeCommit);
}
//# sourceMappingURL=profiles.js.map