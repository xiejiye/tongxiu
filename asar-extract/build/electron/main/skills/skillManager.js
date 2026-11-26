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
exports.recordSkillHubInstallMetadata = recordSkillHubInstallMetadata;
exports.syncSkillHubPresentation = syncSkillHubPresentation;
exports.checkLarkAgentSkills = checkLarkAgentSkills;
exports.installLarkAgentSkills = installLarkAgentSkills;
exports.checkDingtalkAgentSkills = checkDingtalkAgentSkills;
exports.installDingtalkAgentSkills = installDingtalkAgentSkills;
exports.checkWecomAgentSkills = checkWecomAgentSkills;
exports.installWecomAgentSkills = installWecomAgentSkills;
exports.listSkills = listSkills;
exports.activateInstalledSkillHubSkill = activateInstalledSkillHubSkill;
exports.resolveInstalledSkillHubUsageIdentity = resolveInstalledSkillHubUsageIdentity;
exports.listRecommendedSkills = listRecommendedSkills;
exports.setSkillEnabled = setSkillEnabled;
exports.setSkillsEnabled = setSkillsEnabled;
exports.installRecommendedSkill = installRecommendedSkill;
exports.installSkillFromZip = installSkillFromZip;
exports.installSkillFromDirectory = installSkillFromDirectory;
exports.scanSkillsDirectory = scanSkillsDirectory;
exports.installSkillsFromDirectory = installSkillsFromDirectory;
exports.draftQuickSkill = draftQuickSkill;
exports.createQuickSkill = createQuickSkill;
exports.createSkillFromBlueprint = createSkillFromBlueprint;
exports.runQuickSkill = runQuickSkill;
exports.uninstallSkill = uninstallSkill;
exports.updateSkillDetail = updateSkillDetail;
exports.getSkillDetail = getSkillDetail;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const skillVisibility_1 = require("./skillVisibility");
const skillZip_1 = require("./skillZip");
const visualizationSkill_1 = require("./visualizationSkill");
const boxAgentManager_1 = require("../agent/boxAgentManager");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const cliBundleInstaller_1 = require("../data-sources/cliBundleInstaller");
const cliRuntime_1 = require("../data-sources/cliRuntime");
const runtimeLocation_1 = require("../runtimes/runtimeLocation");
const safetyReview_1 = require("../security/safetyReview");
const SKILL_MD = 'SKILL.md';
const SKILL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORBIDDEN_PATH_CHARS_RE = /[/\\:*?|]/;
// The lower bound is intentional: this accepts every ASCII byte and rejects non-ASCII input.
// eslint-disable-next-line no-control-regex
const NON_ASCII_RE = /[^\x00-\x7F]/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/* ------------------------------------------------------------------ */
/*  仅保留 runtime builtin 的兼容清单。市场 Skill 统一由 SkillHub 下载， */
/*  不再从 box-agent runtime 复制历史“精选推荐”目录。                    */
/* ------------------------------------------------------------------ */
const DEFAULT_RECOMMENDED = [
    {
        name: 'pptx',
        description: '做汇报、方案、路演和研究报告 PPT，支持生成、编辑、检查和导出。',
        sourcePath: path.join('document-skills', 'pptx'),
        category: 'office',
        installable: false,
    },
    {
        name: 'docx',
        description: '起草、改写、批注和整理 Word 文档，适合报告、公文和长文写作。',
        sourcePath: path.join('document-skills', 'docx'),
        category: 'office',
        installable: false,
    },
    {
        name: 'xlsx',
        description: '处理 Excel/CSV 表格，做数据清洗、公式、图表、分析和报表。',
        sourcePath: path.join('document-skills', 'xlsx'),
        category: 'data',
        installable: false,
    },
    {
        name: 'pdf',
        description: '读取、提取、合并、拆分和处理 PDF 文档、表单与表格内容。',
        sourcePath: path.join('document-skills', 'pdf'),
        category: 'office',
        installable: false,
    },
    {
        name: 'research-synthesis',
        description: '整理行业、市场、竞品、政策和公司资料，输出有证据的研究总结。',
        sourcePath: 'research-synthesis',
        category: 'research',
        installable: false,
    },
    {
        name: 'data-dashboard',
        description: '把数据和分析结果做成可浏览的数据看板、可视化报告或管理层 demo。',
        sourcePath: 'data-dashboard',
        category: 'data',
        installable: false,
    },
    {
        name: 'canvas-design',
        description: '制作海报、活动图、视觉稿和静态设计图，适合方案和品牌表达。',
        sourcePath: 'canvas-design',
        category: 'design',
        installable: false,
    },
    {
        name: 'theme-factory',
        description: '为 PPT、报告、网页和文档生成或套用统一的配色、字体和视觉主题。',
        sourcePath: 'theme-factory',
        category: 'design',
        installable: false,
    },
    {
        name: 'html-templates',
        description: '为 HTML 页面、报告、海报和演示文稿选择合适的视觉模板与风格。',
        sourcePath: 'html-templates',
        category: 'design',
        installable: false,
    },
    {
        name: 'internal-comms',
        description: '撰写周报、公告、领导汇报、FAQ、项目进展和事故复盘等内部沟通内容。',
        sourcePath: 'internal-comms',
        category: 'writing',
        installable: false,
    },
    {
        name: 'email-webmail-playwright',
        description: '通过网页邮箱起草、回复、转发、搜索、整理和总结邮件。',
        sourcePath: 'email-webmail-playwright',
        category: 'writing',
        installable: false,
    },
    {
        name: 'skill-creator',
        description: '创建和优化自定义技能，适合把固定工作流沉淀成可复用能力。',
        sourcePath: 'skill-creator',
        category: 'workflow',
        installable: false,
    },
    {
        name: 'skill-architect',
        description: '在创建前设计 Skill 架构，判断单体技能、技能套件、专家团或混合管道，并输出可创建方案。',
        sourcePath: 'skill-architect',
        category: 'workflow',
        installable: false,
    },
    {
        name: 'artifacts-builder',
        description: '构建复杂 HTML/React 交互产物，适合高级网页化交付和原型。',
        sourcePath: 'artifacts-builder',
        category: 'development',
        installable: false,
    },
    {
        name: 'webapp-testing',
        description: '用浏览器自动化检查网页应用、调试 UI 行为、截图和查看日志。',
        sourcePath: 'webapp-testing',
        category: 'development',
        installable: false,
    },
    {
        name: 'memory-guide',
        description: '管理长期记忆和上下文保存策略，适合维护个人偏好和项目背景。',
        sourcePath: 'memory-guide',
        category: 'research',
        installable: false,
    },
];
const LARK_SKILL_PREFIX = 'lark-';
const LARK_SKILLS_BUNDLE_DIR = 'lark-skills';
const DINGTALK_SKILL_PREFIX = 'dingtalk-';
const DINGTALK_SKILLS_BUNDLE_DIR = 'dingtalk-skills';
const REQUIRED_DINGTALK_SKILLS = ['dingtalk-doc', 'dingtalk-wiki', 'dingtalk-drive'];
const WECOM_SKILL_PREFIX = 'wecomcli-';
const WECOM_SKILLS_BUNDLE_DIR = 'wecom-skills';
const REQUIRED_WECOM_SKILLS = ['wecomcli-shared', 'wecomcli-doc', 'wecomcli-disk'];
const SKILL_CATEGORIES = new Set([
    'featured',
    'office',
    'writing',
    'research',
    'data',
    'design',
    'feishu',
    'development',
    'workflow',
    'other',
]);
const BLUEPRINT_MAX_FILES = 40;
const BLUEPRINT_MAX_FILE_BYTES = 256 * 1024;
const BLUEPRINT_MAX_TOTAL_BYTES = 1024 * 1024;
const BLUEPRINT_FILE_PATH_RE = /^[a-zA-Z0-9._/-]+$/;
/* ------------------------------------------------------------------ */
/*  Paths                                                             */
/* ------------------------------------------------------------------ */
/** ~/.box-agent/skills/ — user skills 安装根目录 */
function getUserSkillsBasePath() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'skills');
}
/** box-agent runtime 内置 skills 目录（在 acp 的 bin/_internal 里，随包，与 boxAgentManager 解析方式保持一致） */
function getBuiltinSkillsBasePath() {
    const runtimeDir = (0, runtimeLocation_1.getAcpRuntimeDir)();
    return path.join(runtimeDir, 'bin', '_internal', 'box_agent', 'skills');
}
/**
 * 只读取 runtime 内置清单，不将清单外的打包资源作为内置技能。
 * 只读运行时资源，不下载、不复制到用户目录；同名时以 manifest 指定的路径为准。
 * ACP `_list_skills` 不返回 builtin 时，UI 才能正常展示这一组。
 */
async function listBuiltinSkillsFromDirectory() {
    const basePath = getBuiltinSkillsBasePath();
    const manifestPath = path.join(basePath, '_manifest.json');
    const skills = [];
    const entries = new Map();
    try {
        const raw = await fs.readFile(manifestPath, 'utf-8');
        const parsed = JSON.parse(raw);
        for (const item of Array.isArray(parsed?.skills) ? parsed.skills : []) {
            if (item?.name && item?.path)
                entries.set(item.name, item);
        }
    }
    catch {
        return [];
    }
    for (const item of entries.values()) {
        const skillMdPath = path.join(basePath, item.path);
        let description = '';
        let explicitCategory;
        let author;
        let userVisible = true;
        let allowOverride = true;
        let displayName;
        try {
            const md = await fs.readFile(skillMdPath, 'utf-8');
            const meta = parseSkillFrontmatter(md);
            description = meta?.description || '';
            explicitCategory = meta?.category;
            author = meta?.author;
            userVisible = (0, skillVisibility_1.readSkillUserVisibility)(md);
            allowOverride = (0, skillVisibility_1.readSkillAllowOverride)(md);
            displayName = meta?.displayName;
        }
        catch {
            // 缺文件就略过 description
        }
        skills.push({
            name: item.name,
            description,
            source: 'builtin',
            path: skillMdPath,
            enabled: true,
            user_visible: userVisible,
            allow_override: allowOverride,
            displayName,
            category: resolveSkillCategory({
                name: item.name,
                description,
                explicitCategory,
            }),
            author,
        });
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name));
}
/** ~/.box-agent/config/recommended-skills.json */
function getRecommendedConfigPath() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config', 'recommended-skills.json');
}
/** ~/.box-agent/config/skill-settings.json */
function getSkillSettingsPath() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'config', 'skill-settings.json');
}
async function ensureUserSkillsDirectory() {
    await fs.mkdir(getUserSkillsBasePath(), { recursive: true });
}
async function ensureBoxAgentConfigDirectory() {
    await fs.mkdir(path.dirname(getSkillSettingsPath()), { recursive: true });
}
async function readSkillSettings() {
    try {
        const raw = await fs.readFile(getSkillSettingsPath(), 'utf-8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed
            : {};
    }
    catch {
        return {};
    }
}
function parseDisabledSkillNames(settings) {
    if (!Array.isArray(settings.disabledSkillNames))
        return new Set();
    return new Set(settings.disabledSkillNames.filter((name) => typeof name === 'string' && SKILL_NAME_RE.test(name)));
}
function parseSkillHubInstalls(settings) {
    const result = new Map();
    const raw = settings.skillHubInstalls;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return result;
    for (const [name, value] of Object.entries(raw)) {
        if (!SKILL_NAME_RE.test(name) || !value || typeof value !== 'object')
            continue;
        const skillId = String(value.skillId || '').trim();
        const publisherDisplayName = String(value.publisherDisplayName || '').trim();
        if (!UUID_RE.test(skillId) || !publisherDisplayName)
            continue;
        result.set(name, {
            skillId,
            publisherDisplayName,
            displayName: typeof value.displayName === 'string' && value.displayName.trim().length <= 200
                ? value.displayName.trim()
                : undefined,
            versionId: typeof value.versionId === 'string' ? value.versionId : undefined,
            sha256: typeof value.sha256 === 'string' ? value.sha256 : undefined,
            installationId: typeof value.installationId === 'string' && UUID_RE.test(value.installationId)
                ? value.installationId
                : undefined,
        });
    }
    return result;
}
async function readSkillHubInstallationMarker(skillDirectory) {
    try {
        const raw = await fs.readFile(path.join(skillDirectory, '.skill-installation.json'), 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed.schemaVersion !== 1 ||
            parsed.source !== 'hub' ||
            typeof parsed.installationId !== 'string' ||
            !UUID_RE.test(parsed.installationId) ||
            typeof parsed.skillId !== 'string' ||
            !UUID_RE.test(parsed.skillId)) {
            return null;
        }
        return parsed;
    }
    catch {
        return null;
    }
}
async function writeSkillSettings(settings) {
    await ensureBoxAgentConfigDirectory();
    const settingsPath = getSkillSettingsPath();
    const tempDir = await fs.mkdtemp(path.join(path.dirname(settingsPath), '.skill-settings-'));
    const tempPath = path.join(tempDir, path.basename(settingsPath));
    try {
        await fs.writeFile(tempPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
        await fs.rename(tempPath, settingsPath);
    }
    finally {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}
let skillSettingsWriteTail = Promise.resolve();
async function mutateSkillSettings(update) {
    const operation = skillSettingsWriteTail
        .catch(() => undefined)
        .then(async () => {
        await writeSkillSettings(update(await readSkillSettings()));
    });
    skillSettingsWriteTail = operation;
    await operation;
}
async function readDisabledSkillNames() {
    return parseDisabledSkillNames(await readSkillSettings());
}
async function writeDisabledSkillNames(disabledSkillNames) {
    await mutateSkillSettings(settings => ({
        ...settings,
        disabledSkillNames: Array.from(disabledSkillNames)
            .filter(name => SKILL_NAME_RE.test(name))
            .sort((a, b) => a.localeCompare(b)),
    }));
}
async function setSkillEnabledState(name, enabled) {
    await mutateSkillSettings(settings => {
        const disabled = parseDisabledSkillNames(settings);
        if (enabled) {
            disabled.delete(name);
        }
        else {
            disabled.add(name);
        }
        return {
            ...settings,
            disabledSkillNames: Array.from(disabled).sort((a, b) => a.localeCompare(b)),
        };
    });
}
async function recordSkillHubInstallMetadata(name, metadata) {
    if (!SKILL_NAME_RE.test(name))
        throw new Error('SkillHub 安装元数据中的技能名称无效');
    const skillId = String(metadata.skillId || '').trim();
    const publisherDisplayName = String(metadata.publisherDisplayName || '').trim();
    const displayName = String(metadata.displayName || '').trim();
    if (!UUID_RE.test(skillId))
        throw new Error('SkillHub 安装元数据中的技能 ID 无效');
    if (!publisherDisplayName || publisherDisplayName.length > 200) {
        throw new Error('SkillHub 安装元数据中的作者姓名无效');
    }
    if (!displayName || displayName.length > 200) {
        throw new Error('SkillHub 安装元数据中的展示名称无效');
    }
    const installationId = metadata.installationId && UUID_RE.test(metadata.installationId)
        ? metadata.installationId
        : (0, crypto_1.randomUUID)();
    const normalized = { ...metadata, skillId, publisherDisplayName, displayName, installationId };
    await mutateSkillSettings(settings => {
        const installs = parseSkillHubInstalls(settings);
        installs.set(name, normalized);
        return { ...settings, skillHubInstalls: Object.fromEntries(installs) };
    });
    const skillDirectory = path.join(getUserSkillsBasePath(), name);
    await fs.writeFile(path.join(skillDirectory, '.skill-installation.json'), JSON.stringify({
        schemaVersion: 1,
        source: 'hub',
        installationId,
        skillId,
        versionId: metadata.versionId,
        sha256: metadata.sha256,
        installedAt: Date.now(),
    }), { encoding: 'utf8', mode: 0o600 });
}
/** 用已鉴权的市场响应刷新展示信息，不改安装身份、版本和完整性字段。 */
async function syncSkillHubPresentation(entries) {
    const bySkillId = new Map();
    for (const entry of entries) {
        const skillId = String(entry.skillId || '').trim();
        const displayName = String(entry.displayName || '').trim();
        const publisherDisplayName = String(entry.publisherDisplayName || '').trim();
        if (UUID_RE.test(skillId) &&
            displayName &&
            displayName.length <= 200 &&
            publisherDisplayName &&
            publisherDisplayName.length <= 200) {
            bySkillId.set(skillId, { skillId, displayName, publisherDisplayName });
        }
    }
    if (bySkillId.size === 0)
        return;
    const installs = parseSkillHubInstalls(await readSkillSettings());
    const needsUpdate = Array.from(installs.values()).some(metadata => {
        const presentation = bySkillId.get(metadata.skillId);
        return (presentation &&
            (metadata.displayName !== presentation.displayName ||
                metadata.publisherDisplayName !== presentation.publisherDisplayName));
    });
    if (!needsUpdate)
        return;
    await mutateSkillSettings(settings => {
        const installs = parseSkillHubInstalls(settings);
        for (const [name, metadata] of installs) {
            const presentation = bySkillId.get(metadata.skillId);
            if (!presentation)
                continue;
            installs.set(name, {
                ...metadata,
                displayName: presentation.displayName,
                publisherDisplayName: presentation.publisherDisplayName,
            });
        }
        return { ...settings, skillHubInstalls: Object.fromEntries(installs) };
    });
}
async function withEnabledState(skills) {
    const disabled = await readDisabledSkillNames();
    return skills.map(skill => ({
        ...skill,
        enabled: !disabled.has(skill.name),
    }));
}
function normalizeExplicitSkillCategory(input) {
    const value = String(input || '')
        .trim()
        .toLowerCase();
    if (!value)
        return null;
    if (SKILL_CATEGORIES.has(value))
        return value;
    // Backward compatibility for the previous recommended-skill category names.
    if (value === 'collaboration')
        return 'writing';
    if (value === 'system')
        return 'workflow';
    return null;
}
function textIncludesAny(text, keywords) {
    return keywords.some(keyword => text.includes(keyword));
}
function resolveSkillCategory(params) {
    const name = params.name.trim().toLowerCase();
    const description = String(params.description || '')
        .trim()
        .toLowerCase();
    const combined = `${name} ${description}`;
    if (name.startsWith(LARK_SKILL_PREFIX) ||
        textIncludesAny(combined, ['lark', 'feishu', '飞书', '多维表格', '云文档'])) {
        return 'feishu';
    }
    const explicit = normalizeExplicitSkillCategory(params.explicitCategory);
    if (explicit)
        return explicit;
    if (textIncludesAny(combined, [
        'ppt',
        'pptx',
        'slide',
        'slides',
        'presentation',
        'powerpoint',
        'doc',
        'docx',
        'word',
        'pdf',
        'document',
        '文档',
        '演示',
        '幻灯片',
        '汇报',
        '报告',
        '方案',
        '合同',
        '简历',
    ])) {
        return 'office';
    }
    if (textIncludesAny(combined, [
        'write',
        'writing',
        'editor',
        'copy',
        'email',
        'mail',
        'message',
        'comms',
        'communication',
        'meeting',
        'newsletter',
        'translate',
        '写作',
        '撰写',
        '润色',
        '文案',
        '邮件',
        '公告',
        '周报',
        '会议',
        '翻译',
        '沟通',
    ])) {
        return 'writing';
    }
    if (textIncludesAny(combined, [
        'research',
        'synthesis',
        'search',
        'knowledge',
        'memory',
        'paper',
        'policy',
        'competitive',
        'market',
        '资料',
        '研究',
        '搜索',
        '知识',
        '记忆',
        '论文',
        '政策',
        '竞品',
        '行业',
    ])) {
        return 'research';
    }
    if (textIncludesAny(combined, [
        'data',
        'dashboard',
        'chart',
        'visualization',
        'visualisation',
        'csv',
        'excel',
        'xlsx',
        'spreadsheet',
        'table',
        'database',
        '数据',
        '看板',
        '图表',
        '可视化',
        '表格',
        '分析',
        '报表',
    ])) {
        return 'data';
    }
    if (textIncludesAny(combined, [
        'design',
        'canvas',
        'image',
        'poster',
        'theme',
        'template',
        'html',
        'figma',
        'brand',
        '设计',
        '海报',
        '图片',
        '图像',
        '视觉',
        '主题',
        '模板',
        '品牌',
    ])) {
        return 'design';
    }
    if (textIncludesAny(combined, [
        'code',
        'programming',
        'developer',
        'development',
        'automation',
        'browser',
        'webapp',
        'test',
        'api',
        'script',
        'debug',
        'react',
        'html/react',
        '代码',
        '开发',
        '自动化',
        '浏览器',
        '测试',
        '调试',
        '脚本',
        '接口',
    ])) {
        return 'development';
    }
    if (textIncludesAny(combined, [
        'skill',
        'workflow',
        'sop',
        'process',
        'productivity',
        'routine',
        'template workflow',
        '技能',
        '工作流',
        '流程',
        '效率',
        '步骤',
    ])) {
        return 'workflow';
    }
    return 'other';
}
function normalizeSkillSlug(input) {
    return input
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
}
function escapeFrontmatterValue(value) {
    if (value === '') {
        return '""';
    }
    if (/[\n\r]/.test(value) || /[:#[\]{}&*?!|>'"%@`]/.test(value)) {
        return JSON.stringify(value);
    }
    return value;
}
function serializeSkillFrontmatter(name, description) {
    return [
        '---',
        `name: ${escapeFrontmatterValue(name)}`,
        `description: ${escapeFrontmatterValue(description)}`,
        '---',
        '',
    ].join('\n');
}
function ensureSkillDisplayName(input) {
    const compact = input.trim().replace(/\s+/g, ' ');
    if (!compact) {
        throw new Error('名称不能为空');
    }
    if (FORBIDDEN_PATH_CHARS_RE.test(compact) || compact.includes('..')) {
        throw new Error('名称不合法');
    }
    if (NON_ASCII_RE.test(compact)) {
        throw new Error('Skill 名称必须使用英文 slug，不能使用中文；可用小写字母、数字和短横线');
    }
    return compact;
}
function buildSkillBody(displayName, instructions) {
    const lines = [`# ${displayName}`, ''];
    if (instructions && instructions.trim()) {
        lines.push(instructions.trim());
    }
    else {
        lines.push('Use this skill when the request matches the description above.');
    }
    lines.push('');
    return lines.join('\n');
}
function buildSkillMarkdown(name, displayName, description, instructions) {
    return serializeSkillFrontmatter(name, description) + buildSkillBody(displayName, instructions);
}
function validateQuickSkillInput(input) {
    const displayName = ensureSkillDisplayName(String(input.name || ''));
    const description = String(input.description || '').trim();
    const instructions = typeof input.instructions === 'string' ? input.instructions.trim() : '';
    const slug = normalizeSkillSlug(displayName);
    if (!description) {
        throw new Error('description 不能为空');
    }
    if (description.length < 10 || description.length > 160) {
        throw new Error('description 长度需为 10-160 字');
    }
    if (!slug || !SKILL_SLUG_RE.test(slug)) {
        throw new Error('名称不合法，请输入英文 slug（小写字母、数字和短横线）');
    }
    return {
        displayName,
        description,
        instructions,
        slug,
    };
}
function validateQuickSkillMarkdown(content, expectedSlug) {
    const meta = parseSkillFrontmatter(content);
    if (!meta?.name || !meta.description || meta.name !== expectedSlug) {
        throw new Error('验证失败：SKILL.md frontmatter 不合法');
    }
    return {
        description: meta.description,
        category: meta.category,
    };
}
function sanitizeBlueprintFilePath(rawPath) {
    const value = String(rawPath || '')
        .trim()
        .replace(/\\/g, '/');
    if (!value) {
        throw new Error('Blueprint 文件路径不能为空');
    }
    if (value.length > 180) {
        throw new Error(`Blueprint 文件路径过长：${value}`);
    }
    if (value.startsWith('/') || /^[a-zA-Z]:\//.test(value)) {
        throw new Error(`Blueprint 文件路径必须是相对路径：${value}`);
    }
    if (!BLUEPRINT_FILE_PATH_RE.test(value)) {
        throw new Error(`Blueprint 文件路径只能包含字母、数字、点、下划线、短横线和斜杠：${value}`);
    }
    const segments = value.split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))) {
        throw new Error(`Blueprint 文件路径不合法：${value}`);
    }
    return segments.join('/');
}
function normalizeBlueprintFileContent(rawContent, filePath) {
    if (typeof rawContent !== 'string') {
        throw new Error(`Blueprint 文件内容必须是字符串：${filePath}`);
    }
    const content = rawContent.trimEnd() + '\n';
    if (Buffer.byteLength(content, 'utf8') > BLUEPRINT_MAX_FILE_BYTES) {
        throw new Error(`Blueprint 文件过大：${filePath}`);
    }
    return content;
}
function validateSkillBlueprintInput(input) {
    const blueprint = input?.blueprint;
    if (!blueprint || typeof blueprint !== 'object') {
        throw new Error('缺少 Skill Blueprint');
    }
    const displayName = ensureSkillDisplayName(String(blueprint.name || ''));
    const description = String(blueprint.description || '').trim();
    const slug = normalizeSkillSlug(displayName);
    if (!description) {
        throw new Error('Blueprint description 不能为空');
    }
    if (description.length < 10 || description.length > 160) {
        throw new Error('Blueprint description 长度需为 10-160 字');
    }
    if (!slug || !SKILL_SLUG_RE.test(slug)) {
        throw new Error('Blueprint 名称不合法，请输入英文 slug（小写字母、数字和短横线）');
    }
    if (!Array.isArray(blueprint.files) || blueprint.files.length === 0) {
        throw new Error('Blueprint 至少要包含 SKILL.md');
    }
    if (blueprint.files.length > BLUEPRINT_MAX_FILES) {
        throw new Error(`Blueprint 文件数量不能超过 ${BLUEPRINT_MAX_FILES} 个`);
    }
    const seen = new Set();
    let totalBytes = 0;
    const files = blueprint.files.map(rawFile => {
        const filePath = sanitizeBlueprintFilePath(rawFile?.path);
        if (seen.has(filePath)) {
            throw new Error(`Blueprint 存在重复文件：${filePath}`);
        }
        seen.add(filePath);
        const content = normalizeBlueprintFileContent(rawFile?.content, filePath);
        totalBytes += Buffer.byteLength(content, 'utf8');
        if (totalBytes > BLUEPRINT_MAX_TOTAL_BYTES) {
            throw new Error('Blueprint 总文件大小不能超过 1MB');
        }
        return {
            path: filePath,
            content,
            executable: rawFile?.executable === true,
        };
    });
    const skillMd = files.find(file => file.path === SKILL_MD);
    if (!skillMd) {
        throw new Error('Blueprint 必须包含根目录 SKILL.md');
    }
    const meta = validateQuickSkillMarkdown(skillMd.content, slug);
    return {
        displayName,
        description,
        slug,
        files,
        meta,
    };
}
function parseJsonObjectFromText(text) {
    const trimmed = text.trim();
    try {
        return JSON.parse(trimmed);
    }
    catch {
        const match = trimmed.match(/\{[\s\S]*\}/);
        if (!match) {
            throw new Error('模型没有返回有效 JSON');
        }
        try {
            return JSON.parse(match[0]);
        }
        catch {
            throw new Error('模型返回的 JSON 解析失败');
        }
    }
}
async function assertSkillSlugAvailable(slug) {
    const existing = await listSkills({ includeDisabled: true, includeInternal: true });
    if (existing.some(skill => skill.name === slug)) {
        throw new Error('已存在同名 Skill');
    }
    const basePath = getUserSkillsBasePath();
    const targetDir = path.join(basePath, slug);
    try {
        await fs.access(targetDir);
        throw new Error('已存在同名 Skill');
    }
    catch (err) {
        if (err?.code === 'ENOENT') {
            return;
        }
        throw err;
    }
}
/* ------------------------------------------------------------------ */
/*  YAML frontmatter parser (仅用于安装时校验 name)                    */
/* ------------------------------------------------------------------ */
function parseSkillFrontmatter(content) {
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match)
        return null;
    const block = match[1];
    const kvMap = {};
    const lines = block.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const m = line.match(/^([\w][\w-]*):\s*(.+)$/);
        if (m) {
            let value = m[2].trim();
            if (/^[|>][+-]?$/.test(value)) {
                const folded = value.startsWith('>');
                const contentLines = [];
                while (index + 1 < lines.length &&
                    (lines[index + 1] === '' || /^\s/.test(lines[index + 1]))) {
                    index += 1;
                    contentLines.push(lines[index].replace(/^\s+/, ''));
                }
                value = folded ? contentLines.join(' ') : contentLines.join('\n');
            }
            kvMap[m[1].trim()] = value.replace(/^['"]|['"]$/g, '');
        }
    }
    if (!kvMap['name'])
        return null;
    return {
        name: kvMap['name'],
        displayName: kvMap['displayName'] || undefined,
        description: kvMap['description'] || '',
        category: kvMap['category'],
        author: kvMap['author'] || undefined,
    };
}
function getBundledLarkSkillsPath() {
    return path.join((0, cliRuntime_1.getCliBundleDir)('lark'), LARK_SKILLS_BUNDLE_DIR);
}
function getBundledDingtalkSkillsPath() {
    return path.join((0, cliRuntime_1.getCliBundleDir)('dingtalk'), DINGTALK_SKILLS_BUNDLE_DIR);
}
function getBundledWecomSkillsPath() {
    return path.join((0, cliRuntime_1.getCliBundleDir)('wecom'), WECOM_SKILLS_BUNDLE_DIR);
}
async function ensureCliSkillSource(id, directory) {
    const present = await fs
        .stat(directory)
        .then(stat => stat.isDirectory())
        .catch(() => false);
    if (!present)
        await (0, cliBundleInstaller_1.ensureCliBundle)(id);
}
async function findSkillDirectories(root) {
    const result = [];
    const stack = [root];
    while (stack.length > 0) {
        const dir = stack.pop();
        if (!dir)
            continue;
        let entries;
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory())
                continue;
            const full = path.join(dir, entry.name);
            try {
                await fs.access(path.join(full, SKILL_MD));
                result.push(full);
            }
            catch {
                stack.push(full);
            }
        }
    }
    return result.sort();
}
async function listInstalledLarkSkillsFromUserDir() {
    const basePath = getUserSkillsBasePath();
    try {
        const entries = await fs.readdir(basePath, { withFileTypes: true });
        return entries
            .filter(entry => entry.isDirectory() && entry.name.startsWith(LARK_SKILL_PREFIX))
            .map(entry => entry.name)
            .sort();
    }
    catch {
        return [];
    }
}
async function listInstalledDingtalkSkillsFromUserDir() {
    const basePath = getUserSkillsBasePath();
    try {
        const entries = await fs.readdir(basePath, { withFileTypes: true });
        return entries
            .filter(entry => entry.isDirectory() && entry.name.startsWith(DINGTALK_SKILL_PREFIX))
            .map(entry => entry.name)
            .sort();
    }
    catch {
        return [];
    }
}
async function listInstalledWecomSkillsFromUserDir() {
    const basePath = getUserSkillsBasePath();
    try {
        const entries = await fs.readdir(basePath, { withFileTypes: true });
        return entries
            .filter(entry => entry.isDirectory() && entry.name.startsWith(WECOM_SKILL_PREFIX))
            .map(entry => entry.name)
            .sort();
    }
    catch {
        return [];
    }
}
async function listUserSkillsFromDirectory() {
    const basePath = getUserSkillsBasePath();
    const hubInstalls = parseSkillHubInstalls(await readSkillSettings());
    let entries;
    try {
        entries = await fs.readdir(basePath, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const skills = [];
    for (const entry of entries) {
        if (!entry.isDirectory())
            continue;
        const skillDir = path.join(basePath, entry.name);
        const skillPath = path.join(skillDir, SKILL_MD);
        try {
            const mdContent = await fs.readFile(skillPath, 'utf-8');
            const meta = parseSkillFrontmatter(mdContent);
            const name = meta?.name || entry.name;
            const description = meta?.description || '';
            const savedHubInstall = hubInstalls.get(name);
            const installationMarker = savedHubInstall
                ? await readSkillHubInstallationMarker(skillDir)
                : null;
            const hubInstall = savedHubInstall &&
                installationMarker?.skillId === savedHubInstall.skillId &&
                installationMarker.installationId === savedHubInstall.installationId
                ? savedHubInstall
                : undefined;
            skills.push({
                name,
                description,
                source: 'user',
                path: skillPath,
                enabled: true,
                user_visible: (0, skillVisibility_1.readSkillUserVisibility)(mdContent),
                category: resolveSkillCategory({
                    name,
                    description,
                    explicitCategory: meta?.category,
                }),
                author: hubInstall?.publisherDisplayName || meta?.author,
                // 市场 Skill 的对外名称以 SkillHub 为准；本地 Skill 仍使用包内 frontmatter。
                displayName: hubInstall?.displayName || meta?.displayName,
                ref: hubInstall ? `hub:${hubInstall.skillId}` : undefined,
                installationId: hubInstall?.installationId,
                versionId: hubInstall?.versionId,
                packageSha256: hubInstall?.sha256,
            });
        }
        catch {
            // Ignore directories that are not valid skills.
        }
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name));
}
async function getBundledLarkSkillDirectories() {
    return findSkillDirectories(getBundledLarkSkillsPath());
}
async function getBundledDingtalkSkillDirectories() {
    return findSkillDirectories(getBundledDingtalkSkillsPath());
}
async function getBundledWecomSkillDirectories() {
    return findSkillDirectories(getBundledWecomSkillsPath());
}
async function checkLarkAgentSkills() {
    const skills = await listInstalledLarkSkillsFromUserDir();
    return {
        installed: skills.length > 0,
        skills,
        error: null,
    };
}
async function installLarkAgentSkills() {
    try {
        await ensureCliSkillSource('lark', getBundledLarkSkillsPath());
    }
    catch (error) {
        return { ...(await checkLarkAgentSkills()), success: false, error: String(error) };
    }
    const bundledSkillDirs = await getBundledLarkSkillDirectories();
    const larkSkillDirs = bundledSkillDirs.filter(dir => path.basename(dir).startsWith(LARK_SKILL_PREFIX));
    if (larkSkillDirs.length === 0) {
        return {
            success: false,
            installed: false,
            skills: [],
            error: `应用内置飞书 Skills 不存在，请重新安装应用或重跑 cli-bundle:install（${getBundledLarkSkillsPath()}）`,
        };
    }
    const installed = [];
    try {
        for (const dir of larkSkillDirs) {
            const skill = await copySkillToUserDir(dir);
            installed.push(skill);
        }
    }
    catch (err) {
        const status = await checkLarkAgentSkills();
        return {
            ...status,
            success: false,
            error: err instanceof Error ? err.message : String(err),
        };
    }
    const status = await checkLarkAgentSkills();
    const installedNames = new Set(installed.map(skill => skill.name));
    return {
        success: status.installed,
        installed: status.installed,
        skills: status.skills.filter(name => installedNames.has(name) || name.startsWith(LARK_SKILL_PREFIX)),
        error: status.installed
            ? null
            : '飞书 Skills 复制完成，但未能在用户 Skills 目录中检测到 lark-* Skills',
    };
}
async function checkDingtalkAgentSkills() {
    const skills = await listInstalledDingtalkSkillsFromUserDir();
    const missing = REQUIRED_DINGTALK_SKILLS.filter(name => !skills.includes(name));
    return {
        installed: missing.length === 0,
        skills,
        error: missing.length > 0 ? `缺少 ${missing.join('、')}` : null,
    };
}
async function installDingtalkAgentSkills() {
    try {
        await ensureCliSkillSource('dingtalk', getBundledDingtalkSkillsPath());
    }
    catch (error) {
        return { ...(await checkDingtalkAgentSkills()), success: false, error: String(error) };
    }
    const bundledSkillDirs = (await getBundledDingtalkSkillDirectories()).filter(dir => path.basename(dir).startsWith(DINGTALK_SKILL_PREFIX));
    if (!bundledSkillDirs.length) {
        return {
            success: false,
            installed: false,
            skills: [],
            error: `应用内置钉钉 Skills 不存在，请重新安装应用或重跑 cli-bundle:install（${getBundledDingtalkSkillsPath()}）`,
        };
    }
    const existing = new Set(await listInstalledDingtalkSkillsFromUserDir());
    try {
        for (const dir of bundledSkillDirs) {
            const name = path.basename(dir);
            if (existing.has(name))
                continue;
            await copySkillToUserDir(dir, { overwrite: false });
        }
        const status = await checkDingtalkAgentSkills();
        return { ...status, success: status.installed };
    }
    catch (err) {
        const status = await checkDingtalkAgentSkills();
        return { ...status, success: false, error: err instanceof Error ? err.message : String(err) };
    }
}
async function checkWecomAgentSkills() {
    const skills = await listInstalledWecomSkillsFromUserDir();
    const bundledSkills = (await getBundledWecomSkillDirectories())
        .map(dir => path.basename(dir))
        .filter(name => name.startsWith(WECOM_SKILL_PREFIX));
    const requiredSkills = bundledSkills.length > 0 ? bundledSkills : [...REQUIRED_WECOM_SKILLS];
    const missing = requiredSkills.filter(name => !skills.includes(name));
    return {
        installed: missing.length === 0,
        skills,
        error: missing.length > 0 ? `缺少 ${missing.join('、')}` : null,
    };
}
async function installWecomAgentSkills() {
    try {
        await ensureCliSkillSource('wecom', getBundledWecomSkillsPath());
    }
    catch (error) {
        return { ...(await checkWecomAgentSkills()), success: false, error: String(error) };
    }
    const bundledSkillDirs = (await getBundledWecomSkillDirectories()).filter(dir => path.basename(dir).startsWith(WECOM_SKILL_PREFIX));
    if (!bundledSkillDirs.length) {
        return {
            success: false,
            installed: false,
            skills: [],
            error: `应用内置企业微信 Skills 不存在，请重新安装应用或重跑 cli-bundle:install（${getBundledWecomSkillsPath()}）`,
        };
    }
    const existing = new Set(await listInstalledWecomSkillsFromUserDir());
    try {
        for (const dir of bundledSkillDirs) {
            const name = path.basename(dir);
            if (existing.has(name))
                continue;
            const skill = await copySkillToUserDir(dir, { overwrite: false });
            await setSkillEnabledState(skill.name, true);
        }
        const status = await checkWecomAgentSkills();
        return { ...status, success: status.installed };
    }
    catch (err) {
        const status = await checkWecomAgentSkills();
        return { ...status, success: false, error: err instanceof Error ? err.message : String(err) };
    }
}
/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */
/**
 * 通过 ACP `_list_skills` 拉取 skills，并合并磁盘目录兜底。
 * box-agent 会把禁用 skill 从运行时列表中过滤掉；管理页需要 includeDisabled 时仍能看到
 * 这些 skill，所以这里额外合并 runtime manifest 和用户目录，再统一套 enabled 状态。
 */
async function listAllSkillsFromSources() {
    // macOS：ACP 返回为主，runtime manifest / 用户目录补漏，避免禁用项被误判为未安装。
    if (process.platform !== 'win32') {
        const [userDirSkills, builtinDirSkills] = await Promise.all([
            listUserSkillsFromDirectory(),
            listBuiltinSkillsFromDirectory(),
        ]);
        let raw = [];
        try {
            raw = await boxAgentManager_1.boxAgentManager.listSkills();
        }
        catch {
            raw = [];
        }
        const merged = new Map();
        const canonicalBuiltinNames = new Set([
            ...builtinDirSkills.filter(skill => skill.allow_override === false).map(skill => skill.name),
            ...(Array.isArray(raw) ? raw : [])
                .filter(skill => skill.source === 'builtin' && skill.allow_override === false)
                .map(skill => skill.name),
        ]);
        const userDirSkillNames = new Set(userDirSkills.map(skill => skill.name));
        // author 仅存在于磁盘 frontmatter；ACP `_list_skills` 不回传，需从磁盘扫描结果兜底，
        // 否则 ACP 覆盖会丢掉已安装精选 skill 的作者署名。
        const diskSkillByName = new Map();
        for (const skill of [...builtinDirSkills, ...userDirSkills]) {
            if (skill.source === 'user' && canonicalBuiltinNames.has(skill.name))
                continue;
            diskSkillByName.set(skill.name, skill);
        }
        for (const skill of builtinDirSkills) {
            merged.set(skill.name, skill);
        }
        for (const item of Array.isArray(raw) ? raw : []) {
            if (!item ||
                typeof item.name !== 'string' ||
                item.source === 'connector' ||
                item.source === 'expert')
                continue;
            if (item.source !== 'builtin' && canonicalBuiltinNames.has(item.name))
                continue;
            if (item.source === 'user' && !userDirSkillNames.has(item.name))
                continue;
            const diskSkill = diskSkillByName.get(item.name);
            // Box-Agent 可能仍返回安装前缓存的 builtin；用户目录是 SkillLoader 的覆盖层，
            // 同名时必须优先使用磁盘 user Skill，确保市场包安装后能立即通过复检。
            if (diskSkill?.source === 'user') {
                merged.set(item.name, diskSkill);
                continue;
            }
            merged.set(item.name, {
                name: item.name,
                description: item.description || '',
                source: item.source === 'user' ? 'user' : 'builtin',
                path: item.path ?? null,
                enabled: true,
                user_visible: item.user_visible ?? diskSkill?.user_visible ?? true,
                allow_override: item.allow_override ?? diskSkill?.allow_override ?? true,
                category: resolveSkillCategory({
                    name: item.name,
                    description: item.description,
                }),
                author: diskSkill?.author,
                displayName: diskSkill?.displayName,
                ref: diskSkill?.ref,
                installationId: diskSkill?.installationId,
                versionId: diskSkill?.versionId,
                packageSha256: diskSkill?.packageSha256,
            });
        }
        for (const skill of userDirSkills) {
            if (!canonicalBuiltinNames.has(skill.name))
                merged.set(skill.name, skill);
        }
        return Array.from(merged.values());
    }
    // Win 专属：绕开 ACP `_list_skills`（命名约定 / 改名 bug / 启动时序均不可靠），
    // 直接扫两个磁盘源。user 同名覆盖 builtin，对齐 box_agent SkillLoader 语义。
    const [userDirSkills, builtinDirSkills] = await Promise.all([
        listUserSkillsFromDirectory(),
        listBuiltinSkillsFromDirectory(),
    ]);
    const merged = new Map();
    for (const skill of builtinDirSkills)
        merged.set(skill.name, skill);
    for (const skill of userDirSkills) {
        if (merged.get(skill.name)?.allow_override !== false)
            merged.set(skill.name, skill);
    }
    return Array.from(merged.values());
}
async function listSkills(options = {}) {
    // 依赖检查按来源分别读取，避免同名用户副本遮住 manifest 中的内置能力。
    // 不传 source 时保持管理页现有的合并展示规则。
    const discovered = options.source === 'builtin'
        ? await listBuiltinSkillsFromDirectory()
        : options.source === 'user'
            ? await listUserSkillsFromDirectory()
            : await listAllSkillsFromSources();
    const bundledVisualization = discovered.find(skill => skill.name === 'raccoon-visualize' && skill.source === 'user');
    if (bundledVisualization)
        bundledVisualization.desktopBundled = await (0, visualizationSkill_1.isBundledVisualizationSkill)((0, boxAgentProfilePath_1.resolveBoxAgentHome)());
    const skills = (await withEnabledState(discovered)).filter(skill => skill.source !== 'connector' && (options.includeInternal || skill.user_visible !== false));
    return options.includeDisabled ? skills : skills.filter(skill => skill.enabled !== false);
}
/**
 * Resolve one existing SkillHub installation from disk without calling back
 * into ACP. Reverse ACP requests use this path to avoid a re-entrant
 * `_list_skills` request while Box-Agent is waiting for the host response.
 * A confirmed install request also re-enables an existing disabled Skill so
 * the active Box-Agent SkillLoader can use it immediately.
 */
async function activateInstalledSkillHubSkill(skillId) {
    const normalizedSkillId = String(skillId || '').trim();
    if (!UUID_RE.test(normalizedSkillId)) {
        throw new Error('SkillHub 技能 ID 无效');
    }
    const installed = (await listUserSkillsFromDirectory()).find(skill => skill.ref === `hub:${normalizedSkillId}`);
    if (!installed)
        return null;
    await setSkillEnabledState(installed.name, true);
    return { ...installed, enabled: true };
}
async function resolveInstalledSkillHubUsageIdentity(skillName) {
    const normalizedName = String(skillName || '').trim();
    if (!SKILL_NAME_RE.test(normalizedName))
        return null;
    const installed = (await listUserSkillsFromDirectory()).find(skill => skill.name === normalizedName && skill.ref?.startsWith('hub:'));
    if (!installed?.ref)
        return null;
    const skillId = installed.ref.slice('hub:'.length);
    if (!UUID_RE.test(skillId))
        return null;
    const displayName = String(installed.displayName || '').trim();
    const reportedName = displayName.length >= 1 && displayName.length <= 64 ? displayName : normalizedName;
    if (reportedName.length < 1 || reportedName.length > 64)
        return null;
    return { skillId, skillName: reportedName };
}
/** 读取推荐列表：officev3 默认清单 + 用户 ~/.box-agent/config/recommended-skills.json 合并 */
async function listRecommendedSkills() {
    const configPath = getRecommendedConfigPath();
    // 1. 从默认清单起步
    const merged = new Map();
    for (const item of DEFAULT_RECOMMENDED) {
        merged.set(item.name, {
            ...item,
            sourcePath: path.join(getBuiltinSkillsBasePath(), item.sourcePath),
        });
    }
    // 2. 读用户自定义并合并：同名覆盖，新名追加
    try {
        const raw = await fs.readFile(configPath, 'utf-8');
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
            for (const item of items) {
                if (!item || typeof item.name !== 'string')
                    continue;
                merged.set(item.name, {
                    name: item.name,
                    description: typeof item.description === 'string' ? item.description : '',
                    sourcePath: typeof item.sourcePath === 'string' ? item.sourcePath : '',
                    category: resolveSkillCategory({
                        name: item.name,
                        description: typeof item.description === 'string' ? item.description : '',
                        explicitCategory: typeof item.category === 'string' ? item.category : null,
                    }),
                    installable: item.installable !== false,
                    author: typeof item.author === 'string' ? item.author : undefined,
                });
            }
        }
    }
    catch {
        // 文件不存在或解析失败时忽略
    }
    // 3. 拉 ACP 列表判定 installed + installedSource
    const acpMap = new Map();
    try {
        const acpSkills = await listSkills({ includeDisabled: true, includeInternal: true });
        for (const s of acpSkills) {
            if (s.source === 'connector' || s.source === 'expert')
                continue;
            acpMap.set(s.name, {
                source: s.source,
                enabled: s.enabled !== false,
                userVisible: s.user_visible !== false,
            });
        }
    }
    catch {
        // box-agent 未启动：降级只看用户目录
        try {
            const disabled = await readDisabledSkillNames();
            const basePath = getUserSkillsBasePath();
            const entries = await fs.readdir(basePath, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.isDirectory()) {
                    acpMap.set(entry.name, {
                        source: 'user',
                        enabled: !disabled.has(entry.name),
                        userVisible: true,
                    });
                }
            }
        }
        catch {
            // ignore
        }
    }
    return Array.from(merged.values())
        .filter(item => acpMap.get(item.name)?.userVisible !== false)
        .map(item => {
        const detected = acpMap.get(item.name) ?? null;
        // Legacy/user-configured installable recommendations are source packages, not builtins.
        const installed = item.installable && detected?.source === 'builtin' ? null : detected;
        return {
            name: item.name,
            description: item.description,
            sourcePath: item.sourcePath,
            category: item.category,
            installable: item.installable,
            installed: installed !== null,
            enabled: installed?.enabled ?? true,
            installedSource: installed?.source ?? null,
            author: item.author,
        };
    });
}
async function setSkillEnabled(name, enabled) {
    if (!SKILL_NAME_RE.test(name)) {
        throw new Error(`非法的技能名称: "${name}"`);
    }
    const skills = await listSkills({ includeDisabled: true, includeInternal: true });
    const current = skills.find(skill => skill.name === name);
    if (!current) {
        throw new Error(`技能 "${name}" 不存在`);
    }
    await setSkillEnabledState(name, enabled);
    return {
        success: true,
        skill: {
            ...current,
            enabled,
        },
    };
}
async function setSkillsEnabled(names, enabled) {
    const uniqueNames = Array.from(new Set(names.map(name => name.trim()).filter(Boolean)));
    if (uniqueNames.length === 0) {
        throw new Error('缺少技能名称');
    }
    const invalidName = uniqueNames.find(name => !SKILL_NAME_RE.test(name));
    if (invalidName) {
        throw new Error(`非法的技能名称: "${invalidName}"`);
    }
    const skills = await listSkills({ includeDisabled: true, includeInternal: true });
    const requested = uniqueNames.map(name => {
        const skill = skills.find(candidate => candidate.name === name);
        if (!skill)
            throw new Error(`技能 "${name}" 不存在`);
        return skill;
    });
    const disabled = await readDisabledSkillNames();
    for (const name of uniqueNames) {
        if (enabled)
            disabled.delete(name);
        else
            disabled.add(name);
    }
    await writeDisabledSkillNames(disabled);
    return {
        success: true,
        skills: requested.map(skill => ({ ...skill, enabled })),
    };
}
/* ------------------------------------------------------------------ */
/*  Install helpers                                                   */
/* ------------------------------------------------------------------ */
async function readSkillSourceMetadata(sourceDir) {
    const mdContent = await fs.readFile(path.join(sourceDir, SKILL_MD), 'utf-8');
    const meta = parseSkillFrontmatter(mdContent);
    if (!meta || !meta.name) {
        throw new Error('SKILL.md 缺少有效的 frontmatter（需要 name 字段）');
    }
    if (!SKILL_NAME_RE.test(meta.name)) {
        throw new Error(`技能名称 "${meta.name}" 包含非法字符，仅允许字母、数字、点、下划线和连字符`);
    }
    return meta;
}
const skillInstallTails = new Map();
async function pathExists(targetPath) {
    try {
        await fs.access(targetPath);
        return true;
    }
    catch (error) {
        if (error?.code === 'ENOENT')
            return false;
        throw error;
    }
}
function createSkillAlreadyExistsError(name) {
    const error = new Error(`技能 "${name}" 已存在，未覆盖`);
    error.code = 'SKILL_ALREADY_EXISTS';
    return error;
}
async function withSkillInstallLock(targetDir, operation) {
    const previous = skillInstallTails.get(targetDir) ?? Promise.resolve();
    let release;
    const current = new Promise(resolve => {
        release = resolve;
    });
    skillInstallTails.set(targetDir, current);
    await previous;
    try {
        return await operation();
    }
    finally {
        release?.();
        if (skillInstallTails.get(targetDir) === current) {
            skillInstallTails.delete(targetDir);
        }
    }
}
async function copySkillToUserDir(sourceDir, options = {}) {
    const meta = await readSkillSourceMetadata(sourceDir);
    await ensureUserSkillsDirectory();
    const basePath = getUserSkillsBasePath();
    const targetDir = path.join(basePath, meta.name);
    if (!path.resolve(targetDir).startsWith(path.resolve(basePath))) {
        throw new Error('非法的技能名称');
    }
    return withSkillInstallLock(targetDir, async () => {
        const skills = await listSkills({ includeDisabled: true, includeInternal: true });
        if (skills.some(skill => skill.name === meta.name && skill.source === 'builtin' && skill.allow_override === false)) {
            throw new Error(`技能 "${meta.name}" 是受保护的内置能力，不支持同名安装`);
        }
        if (options.overwrite === false && (await pathExists(targetDir))) {
            throw createSkillAlreadyExistsError(meta.name);
        }
        if (options.expectedContentHash) {
            if ((await readDisabledSkillNames()).has(meta.name))
                throw new Error('Skill was disabled before update; current installation was preserved');
            await (0, visualizationSkill_1.assertVisualizationSkillUnchanged)(targetDir, options.expectedContentHash);
        }
        const transactionDir = await fs.mkdtemp(path.join(basePath, `.${meta.name}.install-`));
        const stagedDir = path.join(transactionDir, 'staged');
        const previousDir = path.join(transactionDir, 'previous');
        let previousMoved = false;
        let stagedCommitted = false;
        let cleanupTransaction = true;
        try {
            // 仅市场下载的临时解压目录可被移走；用户选择的本地目录仍需复制。
            if (options.moveSource) {
                try {
                    await fs.rename(sourceDir, stagedDir);
                }
                catch (error) {
                    if (error.code !== 'EXDEV')
                        throw error;
                    await fs.cp(sourceDir, stagedDir, { recursive: true });
                }
            }
            else {
                await fs.cp(sourceDir, stagedDir, { recursive: true });
            }
            const stagedMeta = await readSkillSourceMetadata(stagedDir);
            if (stagedMeta.name !== meta.name) {
                throw new Error('Skill 复制后元数据校验失败');
            }
            if (options.expectedContentHash) {
                if ((await readDisabledSkillNames()).has(meta.name))
                    throw new Error('Skill was disabled before update; current installation was preserved');
                await (0, visualizationSkill_1.assertVisualizationSkillUnchanged)(targetDir, options.expectedContentHash);
            }
            if (await pathExists(targetDir)) {
                if (options.overwrite === false) {
                    throw createSkillAlreadyExistsError(meta.name);
                }
                await fs.rename(targetDir, previousDir);
                previousMoved = true;
            }
            await fs.rename(stagedDir, targetDir);
            stagedCommitted = true;
            if (!options.expectedContentHash)
                await setSkillEnabledState(meta.name, true);
            return {
                name: meta.name,
                description: stagedMeta.description,
                source: 'user',
                path: path.join(targetDir, SKILL_MD),
                enabled: options.expectedContentHash
                    ? !(await readDisabledSkillNames()).has(meta.name)
                    : true,
                category: resolveSkillCategory({
                    name: meta.name,
                    description: stagedMeta.description,
                    explicitCategory: stagedMeta.category,
                }),
                author: stagedMeta.author,
            };
        }
        catch (error) {
            try {
                if (stagedCommitted) {
                    await fs.rm(targetDir, { recursive: true, force: true });
                }
                if (previousMoved) {
                    await fs.rename(previousDir, targetDir);
                }
            }
            catch (rollbackError) {
                cleanupTransaction = false;
                throw new Error(`Skill 安装失败（${error instanceof Error ? error.message : String(error)}）且回滚失败，备份保留在 "${transactionDir}"：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
            }
            throw error;
        }
        finally {
            if (cleanupTransaction) {
                await fs.rm(transactionDir, { recursive: true, force: true }).catch(() => undefined);
            }
        }
    });
}
async function installRecommendedSkill(name) {
    const recommended = await listRecommendedSkills();
    const entry = recommended.find(r => r.name === name);
    if (!entry) {
        throw new Error(`推荐列表中未找到技能 "${name}"`);
    }
    if (!entry.installable) {
        throw new Error(`技能 "${name}" 是系统内置能力，无需安装`);
    }
    if (!entry.sourcePath) {
        throw new Error(`技能 "${name}" 未配置 sourcePath`);
    }
    const stat = await fs.stat(entry.sourcePath);
    if (!stat.isDirectory()) {
        throw new Error(`sourcePath "${entry.sourcePath}" 不是有效目录`);
    }
    try {
        await fs.access(path.join(entry.sourcePath, SKILL_MD));
    }
    catch {
        throw new Error(`sourcePath 中未找到 SKILL.md`);
    }
    const skill = await copySkillToUserDir(entry.sourcePath);
    return skill;
}
async function installSkillFromZip(zipPath) {
    await fs.access(zipPath);
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-install-'));
    try {
        await (0, skillZip_1.extractSkillZipFile)(zipPath, tempDir);
        const skillRoot = await (0, skillZip_1.findExtractedSkillRoot)(tempDir);
        const skill = await copySkillToUserDir(skillRoot);
        return skill;
    }
    finally {
        try {
            await fs.rm(tempDir, { recursive: true, force: true });
        }
        catch {
            // ignore
        }
    }
}
async function installSkillFromDirectory(dirPath, options = {}) {
    if (!path.isAbsolute(dirPath)) {
        throw new Error('Skill 目录路径必须是绝对路径');
    }
    const stat = await fs.stat(dirPath);
    if (!stat.isDirectory()) {
        throw new Error('指定路径不是一个目录');
    }
    try {
        await fs.access(path.join(dirPath, SKILL_MD));
    }
    catch {
        throw new Error('目录中未找到 SKILL.md 文件，不是有效的技能包');
    }
    if (options.expectedName) {
        const metadata = await readSkillSourceMetadata(dirPath);
        if (metadata.name !== options.expectedName) {
            throw new Error('SkillHub 技能包名称与市场 slug 不一致');
        }
    }
    const skill = await copySkillToUserDir(dirPath, options);
    return skill;
}
async function findSkillCandidateDirectories(dirPath) {
    if (!path.isAbsolute(dirPath)) {
        throw new Error('Skill 目录路径必须是绝对路径');
    }
    const stat = await fs.stat(dirPath);
    if (!stat.isDirectory()) {
        throw new Error('指定路径不是一个目录');
    }
    const candidateDirs = [];
    try {
        await fs.access(path.join(dirPath, SKILL_MD));
        candidateDirs.push(dirPath);
    }
    catch {
        // 目录自身不是 Skill 时，再检查一级子目录。
    }
    if (candidateDirs.length === 0) {
        const entries = await fs.readdir(dirPath, { withFileTypes: true });
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (!entry.isDirectory() || entry.name.startsWith('.'))
                continue;
            const candidate = path.join(dirPath, entry.name);
            try {
                await fs.access(path.join(candidate, SKILL_MD));
                candidateDirs.push(candidate);
            }
            catch {
                // 普通子目录不是安装失败，直接忽略。
            }
        }
    }
    if (candidateDirs.length === 0) {
        throw new Error('所选目录及其一级子目录中未找到 SKILL.md');
    }
    return candidateDirs;
}
async function scanSkillsDirectory(dirPath) {
    const candidateDirs = await findSkillCandidateDirectories(dirPath);
    const [existingSkills, userSkills] = await Promise.all([
        listSkills({ includeDisabled: true, includeInternal: true }),
        listUserSkillsFromDirectory(),
    ]);
    const builtinNames = new Set(existingSkills.filter(skill => skill.source === 'builtin').map(skill => skill.name));
    const userNames = new Set(userSkills.map(skill => skill.name));
    const batchNames = new Set();
    const items = [];
    for (const candidate of candidateDirs) {
        try {
            const meta = await readSkillSourceMetadata(candidate);
            if (batchNames.has(meta.name)) {
                items.push({
                    path: candidate,
                    name: meta.name,
                    description: meta.description,
                    status: 'duplicate-name',
                });
                continue;
            }
            batchNames.add(meta.name);
            const status = builtinNames.has(meta.name)
                ? 'builtin-conflict'
                : userNames.has(meta.name)
                    ? 'overwrite'
                    : 'new';
            items.push({
                path: candidate,
                name: meta.name,
                description: meta.description,
                status,
            });
        }
        catch (error) {
            items.push({
                path: candidate,
                status: 'invalid',
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return { items };
}
/**
 * 安装用户选择的 Skill 或 Skill 集合目录。集合模式不递归，避免安装
 * examples/assets 中的嵌套 Skill；用户 Skill 冲突根据显式策略跳过或覆盖。
 */
async function installSkillsFromDirectory(dirPath, options) {
    if (options.conflictPolicy !== 'skip' && options.conflictPolicy !== 'overwrite') {
        throw new Error('不支持的 Skill 冲突策略');
    }
    const { items } = await scanSkillsDirectory(dirPath);
    const installedSkills = [];
    const addedSkills = [];
    const overwrittenSkills = [];
    const skippedSkills = [];
    const failedSkills = [];
    for (const item of items) {
        const { path: candidate, name } = item;
        if (item.status === 'invalid') {
            failedSkills.push({ path: candidate, name, error: item.error || '无效的 Skill' });
            continue;
        }
        if (item.status === 'builtin-conflict' || item.status === 'duplicate-name') {
            skippedSkills.push({ path: candidate, name: name, reason: item.status });
            continue;
        }
        if (item.status === 'overwrite' && options.conflictPolicy === 'skip') {
            skippedSkills.push({ path: candidate, name: name, reason: 'already-installed' });
            continue;
        }
        try {
            const skill = await installSkillFromDirectory(candidate, {
                overwrite: item.status === 'overwrite',
            });
            installedSkills.push(skill);
            if (item.status === 'overwrite') {
                overwrittenSkills.push(skill);
            }
            else {
                addedSkills.push(skill);
            }
        }
        catch (error) {
            if (error?.code === 'SKILL_ALREADY_EXISTS' && name) {
                skippedSkills.push({ path: candidate, name, reason: 'already-installed' });
                continue;
            }
            failedSkills.push({
                path: candidate,
                name,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return { installedSkills, addedSkills, overwrittenSkills, skippedSkills, failedSkills };
}
async function draftQuickSkill(input) {
    const { displayName, description, instructions, slug } = validateQuickSkillInput(input);
    const fallbackContent = buildSkillMarkdown(slug, displayName, description, instructions);
    // 润色前先检测表单内容；最终创建仍会独立检测编辑后的 SKILL.md。
    await (0, safetyReview_1.reviewText)(fallbackContent, 'command');
    const result = await boxAgentManager_1.boxAgentManager.runOneShotPrompt({
        workspaceLabel: `skill-draft:${slug}`,
        timeoutMs: 60000,
        prompt: [
            '请使用已安装的 skill-creator Skill 来设计并改写一个轻量一句话 Skill 草稿。',
            '目标不是复述用户输入，而是把用户的粗糙需求改写成可触发、可维护、语义清晰的 Skill。',
            '只允许生成最小 SKILL.md，不要创建 scripts、references、assets、agents，也不要提 Node/Python 或运行时配置。',
            '必须返回严格 JSON，不要 Markdown 代码块，不要额外解释。',
            'JSON schema: {"description":"一句话 description，10-160 字","body":"SKILL.md 正文，不含 frontmatter"}',
            '',
            `固定 name/frontmatter name: ${slug}`,
            `展示标题: ${displayName}`,
            `用户填写的一句话描述: ${description}`,
            `用户填写的补充说明: ${instructions || '(无)'}`,
            '',
            '改写要求：',
            '- description 必须说明“什么时候触发”和“具体做什么”，不要只是重复用户原句。',
            '- body 必须把补充说明改写成明确可执行规则。',
            '- body 可以使用 2-5 条短规则，但仍保持轻量。',
            '- 如果用户输入含糊，补足合理的判断边界，但不要扩展到脚本、文件、模板或复杂工作流。',
            '- 如果没有补充说明，正文使用：Use this skill when the request matches the description above.',
            '',
            '输出质量示例：',
            '用户说“算命，名字，根据名字判断是不是很红，是否爱党；如果很红就输出666”时，不要原样复述；应改写为“Use when asked to make a playful red-themed loyalty/name reading; judge whether the supplied name strongly evokes red or patriotic cues, then respond with 666 when it does.”，正文再写清判断和输出边界。',
            '- 不要自动塞复杂规则。',
        ].join('\n'),
    });
    try {
        const parsed = parseJsonObjectFromText(result.text);
        const rewrittenDescription = typeof parsed?.description === 'string' ? parsed.description.trim() : description;
        const rewrittenBody = typeof parsed?.body === 'string' && parsed.body.trim()
            ? parsed.body.trim()
            : buildSkillBody(displayName, instructions).trim();
        const nextDescription = rewrittenDescription.length >= 10 && rewrittenDescription.length <= 160
            ? rewrittenDescription
            : description;
        const content = [
            serializeSkillFrontmatter(slug, nextDescription),
            `# ${displayName}`,
            '',
            rewrittenBody.replace(/^# .+?\r?\n+/, '').trim(),
            '',
        ].join('\n');
        validateQuickSkillMarkdown(content, slug);
        return {
            name: slug,
            description: nextDescription,
            content,
        };
    }
    catch {
        validateQuickSkillMarkdown(fallbackContent, slug);
        return {
            name: slug,
            description,
            content: fallbackContent,
        };
    }
}
async function createQuickSkill(input) {
    const { displayName, description, slug } = validateQuickSkillInput(input);
    await ensureUserSkillsDirectory();
    await assertSkillSlugAvailable(slug);
    const basePath = getUserSkillsBasePath();
    const targetDir = path.join(basePath, slug);
    const resolvedBase = path.resolve(basePath);
    const resolvedTarget = path.resolve(targetDir);
    if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
        throw new Error('名称不合法');
    }
    const skillMd = typeof input.content === 'string' && input.content.trim()
        ? input.content.trimEnd() + '\n'
        : buildSkillMarkdown(slug, displayName, description, input.instructions);
    const meta = validateQuickSkillMarkdown(skillMd, slug);
    await (0, safetyReview_1.reviewText)(skillMd, 'command');
    await fs.mkdir(targetDir, { recursive: false });
    await fs.writeFile(path.join(targetDir, SKILL_MD), skillMd, 'utf8');
    const mdContent = await fs.readFile(path.join(targetDir, SKILL_MD), 'utf8');
    const verified = validateQuickSkillMarkdown(mdContent, slug);
    await setSkillEnabledState(slug, true);
    return {
        name: slug,
        description: verified.description || meta.description,
        source: 'user',
        path: path.join(targetDir, SKILL_MD),
        enabled: true,
        category: resolveSkillCategory({
            name: slug,
            description: verified.description || meta.description,
            explicitCategory: verified.category || meta.category,
        }),
    };
}
async function createSkillFromBlueprint(input) {
    const { description, slug, files, meta } = validateSkillBlueprintInput(input);
    const skillMd = files.find(file => file.path === SKILL_MD);
    await (0, safetyReview_1.reviewText)(skillMd.content, 'command');
    await ensureUserSkillsDirectory();
    await assertSkillSlugAvailable(slug);
    const basePath = getUserSkillsBasePath();
    const targetDir = path.join(basePath, slug);
    const resolvedBase = path.resolve(basePath);
    const resolvedTarget = path.resolve(targetDir);
    if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
        throw new Error('Blueprint 名称不合法');
    }
    await fs.mkdir(targetDir, { recursive: false });
    try {
        for (const file of files) {
            const filePath = path.join(targetDir, ...file.path.split('/'));
            const resolvedFilePath = path.resolve(filePath);
            if (resolvedFilePath !== resolvedTarget &&
                !resolvedFilePath.startsWith(`${resolvedTarget}${path.sep}`)) {
                throw new Error(`Blueprint 文件路径越界：${file.path}`);
            }
            await fs.mkdir(path.dirname(filePath), { recursive: true });
            await fs.writeFile(filePath, file.content, 'utf8');
            if (file.executable) {
                await fs.chmod(filePath, 0o755);
            }
        }
        const mdContent = await fs.readFile(path.join(targetDir, SKILL_MD), 'utf8');
        const verified = validateQuickSkillMarkdown(mdContent, slug);
        await setSkillEnabledState(slug, true);
        return {
            name: slug,
            description: verified.description || meta.description || description,
            source: 'user',
            path: path.join(targetDir, SKILL_MD),
            enabled: true,
            category: resolveSkillCategory({
                name: slug,
                description: verified.description || meta.description || description,
                explicitCategory: verified.category || meta.category,
            }),
        };
    }
    catch (error) {
        await fs.rm(targetDir, { recursive: true, force: true });
        throw error;
    }
}
async function runQuickSkill(input) {
    const name = String(input.name || '').trim();
    const prompt = String(input.prompt || '').trim();
    const content = typeof input.content === 'string' ? input.content.trim() : '';
    if (!SKILL_NAME_RE.test(name)) {
        throw new Error(`非法的技能名称: "${name}"`);
    }
    if (!prompt) {
        throw new Error('测试内容不能为空');
    }
    if (content) {
        validateQuickSkillMarkdown(content, name);
    }
    const result = await boxAgentManager_1.boxAgentManager.runOneShotPrompt({
        workspaceLabel: `skill-test:${name}`,
        timeoutMs: 600000,
        prompt: [
            `用户正在试运行尚未写入磁盘的 Skill 草稿: ${name}`,
            '下面是这个 Skill 草稿的完整 SKILL.md 内容。请按这个 Skill 草稿处理用户请求。',
            '这只是试运行，不要创建文件，不要写入技能目录。',
            '',
            'SKILL.md 草稿：',
            content || '(未提供草稿内容)',
            '',
            '用户请求：',
            prompt,
        ].join('\n'),
    });
    return {
        text: result.text,
    };
}
/** 卸载 user skill：只能删除用户 Skills 根目录下的直接子目录 */
async function uninstallSkill(name) {
    if (!name ||
        name !== name.trim() ||
        name === '.' ||
        name === '..' ||
        /[<>:"/\\|?*]/.test(name) ||
        [...name].some(char => char.charCodeAt(0) < 32)) {
        throw new Error(`非法的技能名称: "${name}"`);
    }
    const basePath = getUserSkillsBasePath();
    const installed = (await listUserSkillsFromDirectory()).find(skill => skill.name === name);
    const dirPath = installed?.path ? path.dirname(installed.path) : path.join(basePath, name);
    if (path.dirname(path.resolve(dirPath)) !== path.resolve(basePath)) {
        throw new Error('非法的技能名称');
    }
    try {
        await fs.access(dirPath);
    }
    catch {
        await setSkillEnabledState(name, true);
        await mutateSkillSettings(settings => {
            const installs = parseSkillHubInstalls(settings);
            installs.delete(name);
            return { ...settings, skillHubInstalls: Object.fromEntries(installs) };
        });
        return { success: true };
    }
    await fs.rm(dirPath, { recursive: true, force: true });
    await setSkillEnabledState(name, true);
    await mutateSkillSettings(settings => {
        const installs = parseSkillHubInstalls(settings);
        installs.delete(name);
        return { ...settings, skillHubInstalls: Object.fromEntries(installs) };
    });
    return { success: true };
}
/** 覆盖写入 user skill 的 SKILL.md。仅 user skill 可编辑，builtin 只读 */
async function updateSkillDetail(name, content) {
    if (!SKILL_NAME_RE.test(name)) {
        throw new Error(`非法的技能名称: "${name}"`);
    }
    if (typeof content !== 'string' || !content.trim()) {
        throw new Error('技能内容不能为空');
    }
    const basePath = getUserSkillsBasePath();
    const dirPath = path.join(basePath, name);
    const resolvedBase = path.resolve(basePath);
    const resolvedDir = path.resolve(dirPath);
    if (!resolvedDir.startsWith(`${resolvedBase}${path.sep}`)) {
        throw new Error('非法的技能名称');
    }
    try {
        await fs.access(dirPath);
    }
    catch {
        throw new Error(`技能 "${name}" 不在用户安装目录中，无法编辑`);
    }
    const normalized = content.trimEnd() + '\n';
    // 校验 frontmatter：name 必须仍与目录一致，description 不能为空
    const meta = validateQuickSkillMarkdown(normalized, name);
    await (0, safetyReview_1.reviewText)(normalized, 'command');
    const disabled = await readDisabledSkillNames();
    const mdPath = path.join(dirPath, SKILL_MD);
    await fs.writeFile(mdPath, normalized, 'utf8');
    return {
        skill: {
            name,
            description: meta.description,
            source: 'user',
            path: mdPath,
            enabled: !disabled.has(name),
            category: resolveSkillCategory({
                name,
                description: meta.description,
                explicitCategory: meta.category,
            }),
        },
        content: normalized,
    };
}
/** 读取 SKILL.md 原文。path 由 ACP 返回，可精确定位（builtin 也能读） */
async function getSkillDetail(name, mdPath) {
    let resolvedPath = mdPath ?? null;
    let source = 'user';
    let description = '';
    let enabled = true;
    let category = 'other';
    // 从 ACP 列表里补齐元数据（path 可能没传）
    try {
        const all = await listSkills({ includeDisabled: true, includeInternal: true });
        const hit = all.find(s => s.name === name);
        if (hit && hit.source !== 'connector' && hit.source !== 'expert') {
            source = hit.source;
            description = hit.description;
            enabled = hit.enabled !== false;
            category = hit.category;
            if (!resolvedPath)
                resolvedPath = hit.path;
        }
    }
    catch {
        // box-agent 不可用时降级到本地路径
    }
    if (!resolvedPath) {
        // 兜底：user skill 默认路径
        resolvedPath = path.join(getUserSkillsBasePath(), name, SKILL_MD);
    }
    const stat = await fs.stat(resolvedPath);
    const limit = 1024 * 1024;
    let content;
    if (stat.size > limit) {
        const buf = Buffer.alloc(limit);
        const fh = await fs.open(resolvedPath, 'r');
        try {
            await fh.read(buf, 0, limit, 0);
            content = buf.toString('utf-8') + '\n\n… (内容过长，已截断)';
        }
        finally {
            await fh.close();
        }
    }
    else {
        content = await fs.readFile(resolvedPath, 'utf-8');
    }
    if (category === 'other') {
        const meta = parseSkillFrontmatter(content);
        category = resolveSkillCategory({
            name,
            description: meta?.description || description,
            explicitCategory: meta?.category,
        });
    }
    return {
        skill: { name, description, source, path: resolvedPath, enabled, category },
        content,
    };
}
//# sourceMappingURL=skillManager.js.map