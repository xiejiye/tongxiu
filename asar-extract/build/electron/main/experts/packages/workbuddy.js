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
exports.readWorkBuddyPackage = readWorkBuddyPackage;
/** WorkBuddy ZIP 只在导入边界转换，执行、资源恢复和编辑继续使用原有专家包。 */
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const yaml_1 = require("yaml");
const boxAgentProfilePath_1 = require("../../agent/boxAgentProfilePath");
const skillZip_1 = require("../../skills/skillZip");
const locales_1 = require("../locales");
const files_1 = require("./files");
const format_1 = require("./format");
const remote_1 = require("./remote");
// 新导入不复用旧版转换结果；已保存的包引用仍使用各自的原缓存。
const SERVICE = 'workbuddy:local-import:v2';
const CONFIG = '.codebuddy-plugin/plugin.json';
const slugPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const hash = (value) => (0, crypto_1.createHash)('sha256').update(value).digest('hex');
const invalid = () => new Error('EXPERT_SHARE_INVALID_MANIFEST');
function object(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw invalid();
    return value;
}
function strings(value) {
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string'))
        throw invalid();
    return value;
}
function localized(value, language) {
    if (typeof value === 'string')
        return value.trim();
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return '';
    const names = value;
    const selected = names[(0, locales_1.expertLanguage)(language)] ?? names.zh ?? names.en;
    return typeof selected === 'string' ? selected.trim() : '';
}
function frontmatter(markdown) {
    const match = markdown.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match)
        throw invalid();
    const document = (0, yaml_1.parseDocument)(match[1]);
    if (document.errors.length)
        throw invalid();
    return object(document.toJS({ maxAliasCount: 0 }));
}
function relative(value) {
    if (typeof value !== 'string')
        throw invalid();
    const name = value.startsWith('./') ? value.slice(2) : value;
    // 在任何读取之前校验，不允许 ZIP 内配置指向插件外部。
    (0, format_1.packagePath)('/workbuddy-package', name);
    if (!name || path.posix.normalize(name) !== name || name.split('/').includes('..'))
        throw invalid();
    return name;
}
/** 连接器不会在导入专家时顺带创建，也不能丢失必需依赖后报告完整可用。 */
async function checkDependencies(root, plugin) {
    const dependencies = plugin.dependencies === undefined ? {} : object(plugin.dependencies);
    if (dependencies.mcpServers ||
        (Array.isArray(dependencies.connectors) && dependencies.connectors.length))
        throw new Error('EXPERT_SHARE_WORKBUDDY_DEPENDENCIES');
    try {
        const config = object(JSON.parse(await fs.readFile(path.join(root, '.mcp.json'), 'utf8')));
        if (config.mcpServers && Object.keys(object(config.mcpServers)).length)
            throw new Error('EXPERT_SHARE_WORKBUDDY_DEPENDENCIES');
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
}
async function bindResources(directory, stableRoot) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const filename = path.join(directory, entry.name);
        if (entry.isDirectory())
            await bindResources(filename, stableRoot);
        else if (entry.name.endsWith('.md')) {
            const content = await fs.readFile(filename, 'utf8');
            if (content.includes('${CODEBUDDY_PLUGIN_ROOT}'))
                await fs.writeFile(filename, content.replaceAll('${CODEBUDDY_PLUGIN_ROOT}', stableRoot));
        }
    }
}
async function readWorkBuddyPackage(buffer, zip, language, check) {
    const configs = Object.keys(zip.files).filter(name => name === CONFIG || (name.endsWith(`/${CONFIG}`) && name.split('/').length === 3));
    if (configs.length !== 1)
        throw invalid();
    if (Object.keys(zip.files).some(name => name.endsWith('.box-agent-plugin/plugin.json')))
        throw invalid();
    const prefix = configs[0].slice(0, -CONFIG.length);
    const digest = hash(Buffer.concat([Buffer.from(SERVICE), buffer]));
    const parent = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(), 'experts', 'packages', hash(SERVICE), 'archives');
    const target = path.join(parent, digest);
    const stableRoot = path.join(target, 'package', prefix);
    check();
    await fs.mkdir(parent, { recursive: true, mode: 0o700 });
    const staging = path.join(parent, `.staging-${(0, crypto_1.randomUUID)()}`);
    await fs.mkdir(staging, { mode: 0o700 });
    try {
        // 解压器复用现有的路径、链接、CRC 与解压体积检查；固定字节避免选中后换包。
        const archive = path.join(staging, 'archive.zip');
        await fs.writeFile(archive, buffer, { flag: 'wx', mode: 0o600 });
        await (0, skillZip_1.extractSkillZipFile)(archive, path.join(staging, 'package'), {
            requireRootSkillMd: false,
            maxCompressedBytes: 400 * 1024 * 1024,
            maxUncompressedBytes: 1024 * 1024 * 1024,
            maxEntryCount: 10_000,
        });
        await fs.rm(archive);
        const root = path.join(staging, 'package', prefix);
        const plugin = object(JSON.parse(await fs.readFile(path.join(root, CONFIG), 'utf8')));
        if (plugin.expertType !== 'agent' && plugin.expertType !== 'team')
            throw invalid();
        await checkDependencies(root, plugin);
        const name = localized(plugin.displayName, language) || localized(plugin.name, language);
        if (!name)
            throw invalid();
        const description = localized(plugin.displayDescription, language) || localized(plugin.description, language);
        const manifest = {
            schemaVersion: '1',
            packageId: String(plugin.name),
            expertType: plugin.expertType,
            displayName: name,
            entryAgent: String(plugin.agentName || ''),
            agents: [],
            skills: [],
        };
        const aliases = new Map();
        for (const declaration of plugin.skills === undefined ? [] : strings(plugin.skills)) {
            const directory = relative(declaration);
            const filename = (0, format_1.packagePath)(root, `${directory}/SKILL.md`);
            const markdown = await fs.readFile(filename, 'utf8');
            const fields = frontmatter(markdown);
            const folder = path.posix.basename(directory);
            const originalName = typeof fields.name === 'string' ? fields.name : '';
            const slug = slugPattern.test(originalName) ? originalName : folder;
            if (!slugPattern.test(slug) || manifest.skills.some(skill => skill.key === slug))
                throw invalid();
            // 部分 WorkBuddy 技能用展示名（含空格）作为 name；只改 frontmatter，正文原样保留。
            if (slug !== originalName) {
                const normalized = markdown.replace(/^(?:\uFEFF)?(---\r?\n)([\s\S]*?)(\r?\n---)/, (_all, start, fields, end) => start + fields.replace(/^name:.*$/m, `name: ${slug}`) + end);
                await fs.writeFile(filename, normalized);
            }
            aliases.set(folder, slug);
            aliases.set(originalName, slug);
            aliases.set(slug, slug);
            manifest.skills.push({ key: slug, source: 'BUNDLED', path: directory });
        }
        const displays = new Map();
        const members = plugin.members === undefined ? [] : memberMetadata(plugin.members);
        for (const declaration of strings(plugin.agents)) {
            const file = relative(declaration);
            const markdown = await fs.readFile((0, format_1.packagePath)(root, file), 'utf8');
            const fields = frontmatter(markdown);
            const id = typeof fields.name === 'string' ? fields.name : path.posix.basename(file, '.md');
            if (!slugPattern.test(id) ||
                manifest.agents.some(agent => agent.id === id) ||
                !(0, format_1.agentBody)(markdown))
                throw invalid();
            const listed = members.find(member => member.id === id);
            displays.set(id, {
                name: localized(listed?.name ?? fields.displayName, language) || id,
                role: localized(listed?.profession ?? fields.profession ?? fields.description, language),
            });
            const selected = fields.skills === undefined ? [...aliases.values()] : strings(fields.skills);
            const keys = [...new Set(selected.map(value => aliases.get(value) ?? value))];
            if (keys.some(key => !manifest.skills.some(skill => skill.key === key)))
                throw invalid();
            manifest.agents.push({ id, file, skillBindings: keys.map(key => ({ key, required: true })) });
        }
        if (!manifest.agents.some(agent => agent.id === manifest.entryAgent))
            throw invalid();
        if (plugin.expertType === 'team') {
            const team = object(plugin.teamInfo);
            if (team.leadAgent !== manifest.entryAgent)
                throw invalid();
            const memberAgents = strings(team.memberAgents);
            if (new Set(memberAgents).size !== memberAgents.length ||
                memberAgents.some(id => id === manifest.entryAgent || !manifest.agents.some(agent => agent.id === id)))
                throw invalid();
            manifest.team = {
                leadAgent: manifest.entryAgent,
                memberAgents,
                workflow: manifest.agents.find(agent => agent.id === manifest.entryAgent).file,
                executionMode: 'orchestrated',
            };
        }
        // 整棵资源树保留；Markdown 中的插件根目录指向提交后的稳定缓存，不指向临时目录。
        await bindResources(root, stableRoot);
        await fs.mkdir(path.join(root, '.box-agent-plugin'), { recursive: true });
        await fs.writeFile(path.join(root, '.box-agent-plugin', 'plugin.json'), JSON.stringify(manifest));
        const skillIndex = manifest.skills.map(skill => ({
            key: skill.key,
            slug: skill.key,
            relative: path.posix.join('package', prefix, skill.path),
        }));
        await fs.writeFile(path.join(staging, 'skills.json'), JSON.stringify(skillIndex));
        await (0, files_1.recordPackageFiles)(staging, skillIndex);
        await (0, remote_1.snapshotAt)(staging, digest);
        check();
        try {
            await fs.rename(staging, target);
        }
        catch (error) {
            if (!['EEXIST', 'ENOTEMPTY'].includes(error.code ?? ''))
                throw error;
            // 同包重导入只补缺失资源，不覆盖已有文件和使用中的内容。
            await fs.cp(staging, target, { recursive: true, force: false });
        }
        const snapshot = await (0, remote_1.snapshotAt)(target, digest);
        const metadata = {
            id: 'workbuddy-import',
            name,
            description,
            role: localized(plugin.profession, language),
            instructions: [],
            defaultSkills: [],
            starterPrompt: localized(plugin.defaultInitPrompt, language),
            packageReference: { serviceUrl: SERVICE, digest },
        };
        const profile = await (0, format_1.profileFromPackage)(metadata, snapshot, file => fs.readFile(file, 'utf8'));
        if ('leader' in profile) {
            const display = (member) => ({
                ...member,
                ...displays.get(member.id),
            });
            return { ...profile, leader: display(profile.leader), members: profile.members.map(display) };
        }
        return { ...profile, role: metadata.role || profile.role };
    }
    finally {
        await fs.rm(staging, { recursive: true, force: true });
    }
}
function memberMetadata(value) {
    if (!Array.isArray(value))
        throw invalid();
    return value.map(object);
}
//# sourceMappingURL=workbuddy.js.map