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
exports.getConnectorSkillsRuntimeRoot = getConnectorSkillsRuntimeRoot;
exports.setConnectorSkillDisabled = setConnectorSkillDisabled;
exports.installSkills = installSkills;
exports.disableSkills = disableSkills;
exports.syncConnectorSkillsFromMcpStatus = syncConnectorSkillsFromMcpStatus;
const fs = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const connectorRegistry_1 = require("./connectorRegistry");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const cliBundleInstaller_1 = require("../data-sources/cliBundleInstaller");
const CONNECTOR_SKILL_DIR_PREFIX = 'connector-';
const TMEET_SKILL_NAME = 'tmeet-skill';
const OWNER_MARKER = 'office-connector-owner.json';
function getConnectorSkillsRuntimeRoot() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'connectors', 'skills');
}
function getUserSkillsRuntimeRoot() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'skills');
}
async function isOwnedCliSkill(targetDir, connectorId, skillName) {
    try {
        const marker = JSON.parse(await fs.readFile(path.join(targetDir, OWNER_MARKER), 'utf8'));
        return marker.connectorId === connectorId && marker.skillName === skillName;
    }
    catch {
        return false;
    }
}
async function installCliSkill(bundledRoot, connectorId, skillName) {
    const sourceDir = path.join(bundledRoot, connectorId, 'skills', skillName);
    const userSkillsRoot = getUserSkillsRuntimeRoot();
    const targetDir = path.join(userSkillsRoot, skillName);
    await fs.access(path.join(sourceDir, 'SKILL.md'));
    let targetStat = null;
    try {
        targetStat = await fs.lstat(targetDir);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    if (targetStat) {
        if (!targetStat.isDirectory() || !(await isOwnedCliSkill(targetDir, connectorId, skillName))) {
            throw new Error(`已有同名用户 Skill，无法安装 ${connectorId} Skill`);
        }
        await fs.access(path.join(targetDir, 'SKILL.md'));
        return [path.join(targetDir, 'SKILL.md')];
    }
    await fs.mkdir(userSkillsRoot, { recursive: true });
    const stagingRoot = await fs.mkdtemp(path.join(userSkillsRoot, `.${skillName}-`));
    const stagedDir = path.join(stagingRoot, skillName);
    try {
        await fs.cp(sourceDir, stagedDir, { recursive: true });
        if (!(await isOwnedCliSkill(stagedDir, connectorId, skillName))) {
            throw new Error(`${connectorId} Skill 缺少安装归属标记`);
        }
        try {
            await fs.rename(stagedDir, targetDir);
        }
        catch (error) {
            const racedTarget = await fs.lstat(targetDir).catch(() => null);
            if (!racedTarget?.isDirectory() ||
                !(await isOwnedCliSkill(targetDir, connectorId, skillName)))
                throw error;
        }
    }
    finally {
        await fs.rm(stagingRoot, { recursive: true, force: true });
    }
    return [path.join(targetDir, 'SKILL.md')];
}
function setConnectorSkillDisabled(content, disabled) {
    const normalized = content.replace(/\r\n/g, '\n');
    const match = normalized.match(/^(---\n)([\s\S]*?)(\n---\n?)/);
    if (!match)
        throw new Error('Connector Skill 缺少有效的 YAML frontmatter');
    const frontmatterLines = match[2].split('\n').filter(line => !/^disable\s*:/.test(line));
    if (disabled)
        frontmatterLines.push('disable: true');
    const frontmatter = frontmatterLines.join('\n');
    return `${match[1]}${frontmatter}${match[3]}${normalized.slice(match[0].length)}`;
}
async function findSkillFiles(root) {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const nested = await Promise.all(entries.map(async (entry) => {
        const entryPath = path.join(root, entry.name);
        if (entry.isDirectory())
            return findSkillFiles(entryPath);
        return entry.isFile() && entry.name === 'SKILL.md' ? [entryPath] : [];
    }));
    return nested.flat();
}
async function writeDisabledState(skillFile, disabled) {
    const content = await fs.readFile(skillFile, 'utf8');
    const nextContent = setConnectorSkillDisabled(content, disabled);
    if (nextContent !== content.replace(/\r\n/g, '\n')) {
        await fs.writeFile(skillFile, nextContent, 'utf8');
    }
}
async function readFileOrNull(filePath) {
    try {
        return await fs.readFile(filePath);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
}
async function syncSkillDirectory(sourceDir, targetDir) {
    await fs.mkdir(targetDir, { recursive: true });
    const sourceEntries = await fs.readdir(sourceDir, { withFileTypes: true });
    const sourceNames = new Set(sourceEntries.map(entry => entry.name));
    await Promise.all(sourceEntries.map(async (entry) => {
        const sourcePath = path.join(sourceDir, entry.name);
        const targetPath = path.join(targetDir, entry.name);
        if (entry.isDirectory()) {
            await syncSkillDirectory(sourcePath, targetPath);
            return;
        }
        if (!entry.isFile())
            return;
        const source = await fs.readFile(sourcePath);
        const expected = entry.name === 'SKILL.md'
            ? Buffer.from(setConnectorSkillDisabled(source.toString('utf8'), false), 'utf8')
            : source;
        const current = await readFileOrNull(targetPath);
        if (!current?.equals(expected))
            await fs.writeFile(targetPath, expected);
    }));
    const targetEntries = await fs.readdir(targetDir, { withFileTypes: true });
    await Promise.all(targetEntries
        .filter(entry => !sourceNames.has(entry.name))
        .map(entry => fs.rm(path.join(targetDir, entry.name), { recursive: true, force: true })));
}
function resolvePaths(connectorId, options) {
    return {
        sourceDir: path.join(options.bundledRoot ?? (0, connectorRegistry_1.getBundledConnectorsRoot)(), connectorId, 'skills'),
        targetDir: path.join(options.runtimeRoot ?? getConnectorSkillsRuntimeRoot(), `${CONNECTOR_SKILL_DIR_PREFIX}${connectorId}`),
    };
}
async function installSkills(connectorId, options = {}) {
    const definition = (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
    if (connectorId === 'tmeet' || connectorId === 'kdocs') {
        const skillName = connectorId === 'tmeet' ? TMEET_SKILL_NAME : 'kdocs';
        const managed = options.bundledRoot ? null : (0, cliBundleInstaller_1.getInstalledCliBundleDir)(connectorId);
        return installCliSkill(options.bundledRoot ??
            (managed ? path.join(managed, 'connectors') : (0, connectorRegistry_1.getBundledConnectorsRoot)()), connectorId, skillName);
    }
    const { sourceDir, targetDir } = resolvePaths(connectorId, options);
    await fs.access(sourceDir);
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    await syncSkillDirectory(sourceDir, targetDir);
    const skillFiles = await findSkillFiles(targetDir);
    const installedNames = new Set(await Promise.all(skillFiles.map(async (skillFile) => {
        const content = await fs.readFile(skillFile, 'utf8');
        return content.match(/^---\n[\s\S]*?^name\s*:\s*["']?([^\n"']+)/m)?.[1]?.trim();
    })));
    const missing = definition.skills.filter(skill => !installedNames.has(skill.name));
    if (missing.length) {
        throw new Error(`连接器 ${connectorId} 缺少 Skill：${missing.map(item => item.name).join('、')}`);
    }
    return skillFiles;
}
async function disableSkills(connectorId, options = {}) {
    (0, connectorRegistry_1.getConnectorDefinition)(connectorId);
    // CLI user Skills remain installed when the account is disconnected.
    if (connectorId === 'tmeet' || connectorId === 'kdocs')
        return [];
    const { targetDir } = resolvePaths(connectorId, options);
    try {
        const skillFiles = await findSkillFiles(targetDir);
        await Promise.all(skillFiles.map(skillFile => writeDisabledState(skillFile, true)));
        return skillFiles;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return [];
        throw error;
    }
}
async function syncConnectorSkillsFromMcpStatus(statuses, options = {}) {
    const byName = new Map(statuses.map(status => [status.name, status.state]));
    await Promise.all(connectorRegistry_1.CONNECTOR_REGISTRY.map(async (connector) => {
        if (connector.type !== 'mcp')
            return;
        if (!connector.skills.length)
            return;
        const connected = connector.mcpServerNames.every(name => byName.get(name) === 'connected');
        if (connected) {
            await installSkills(connector.id, options);
        }
        else {
            await disableSkills(connector.id, options);
        }
    }));
}
//# sourceMappingURL=connectorSkillManager.js.map