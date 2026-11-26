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
exports.SKILL_SHARE_MAX_ZIP_SIZE = void 0;
exports.packUserSkillForShare = packUserSkillForShare;
exports.uploadSkillShareZip = uploadSkillShareZip;
exports.downloadSkillShareZip = downloadSkillShareZip;
exports.stageRenamedSkillDir = stageRenamedSkillDir;
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const os = __importStar(require("os"));
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
const jszip_1 = __importDefault(require("jszip"));
const skillZip_1 = require("./skillZip");
const SKILL_MD = 'SKILL.md';
const MANIFEST_JSON = 'manifest.json';
// 与 skillManager.ts 保持一致：技能名只允许字母、数字、点、下划线、连字符
const SKILL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
/** 分享 zip 上限，必须与后端 desktopSkillShareMaxZipSize 一致（50MB） */
exports.SKILL_SHARE_MAX_ZIP_SIZE = 50 * 1024 * 1024;
/** ~/.box-agent/skills/ — user skills 根目录（与 skillManager.ts 一致） */
function getUserSkillsBasePath() {
    return path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'skills');
}
/**
 * 导出预检 / 敏感文件过滤：排除 .env、密钥、token、临时文件、VCS / 依赖目录等。
 * 命中任一规则的文件或目录在打包时被剔除，不会进入分享 zip。
 */
const SENSITIVE_DIR_NAMES = new Set([
    '.git',
    '.svn',
    '.hg',
    'node_modules',
    '__pycache__',
    '.venv',
    'venv',
    '.idea',
    '.vscode',
    '.DS_Store',
]);
const SENSITIVE_FILE_EXACT = new Set([
    '.env',
    '.DS_Store',
    '.npmrc',
    '.netrc',
    'id_rsa',
    'id_dsa',
    'id_ecdsa',
    'id_ed25519',
]);
const SENSITIVE_FILE_PATTERNS = [
    /^\.env(\..+)?$/i, // .env / .env.local / .env.production
    /\.pem$/i,
    /\.key$/i,
    /\.pfx$/i,
    /\.p12$/i,
    /\.keystore$/i,
    /\.token$/i,
    /\.secret$/i,
    /(^|[._-])secret/i,
    /(^|[._-])credentials?($|[._-])/i,
    /\.log$/i,
    /\.tmp$/i,
    /~$/, // 编辑器临时文件
];
function isSensitiveDir(name) {
    return SENSITIVE_DIR_NAMES.has(name) || name.startsWith('.');
}
function isSensitiveFile(name) {
    if (SENSITIVE_FILE_EXACT.has(name))
        return true;
    return SENSITIVE_FILE_PATTERNS.some(re => re.test(name));
}
/** 解析 SKILL.md frontmatter，提取 name / description / version（version 缺省 1.0.0） */
function parseFrontmatterMeta(content) {
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match)
        return null;
    const kvMap = {};
    for (const line of match[1].split(/\r?\n/)) {
        const m = line.match(/^([\w][\w-]*):\s*(.+)$/);
        if (m)
            kvMap[m[1].trim()] = m[2].trim().replace(/^['"]|['"]$/g, '');
    }
    if (!kvMap['name'])
        return null;
    return {
        name: kvMap['name'],
        description: kvMap['description'] || '',
        version: kvMap['version'] || '1.0.0',
    };
}
/** 收集目录下所有需要打包的文件（过滤敏感项），返回相对路径列表 */
async function collectShareableFiles(rootDir) {
    const results = [];
    async function walk(dir, rel) {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            const relPath = rel ? `${rel}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
                if (isSensitiveDir(entry.name))
                    continue;
                await walk(path.join(dir, entry.name), relPath);
            }
            else if (entry.isFile()) {
                if (isSensitiveFile(entry.name))
                    continue;
                results.push(relPath);
            }
            // 跳过符号链接等其它类型
        }
    }
    await walk(rootDir, '');
    return results;
}
/**
 * 打包本地 user skill 为分享 zip：
 * 1. 过滤敏感文件
 * 2. 确保 zip 内含 manifest.json（缺失则按 frontmatter 现生成）
 * 3. 计算 sha256 / size / file_count
 * 返回的字段直接用于后端 create 请求与本地校验。
 */
async function packUserSkillForShare(name) {
    const safeName = String(name || '').trim();
    if (!safeName || !SKILL_NAME_RE.test(safeName)) {
        throw new Error('非法的技能名称');
    }
    const basePath = getUserSkillsBasePath();
    const skillDir = path.join(basePath, safeName);
    // 防目录穿越
    if (!path.resolve(skillDir).startsWith(path.resolve(basePath) + path.sep)) {
        throw new Error('非法的技能路径');
    }
    const mdPath = path.join(skillDir, SKILL_MD);
    let mdContent;
    try {
        mdContent = await fs.readFile(mdPath, 'utf-8');
    }
    catch {
        throw new Error('未找到该技能或缺少 SKILL.md');
    }
    const meta = parseFrontmatterMeta(mdContent);
    if (!meta) {
        throw new Error('SKILL.md 缺少有效的 frontmatter（需要 name 字段）');
    }
    const relFiles = await collectShareableFiles(skillDir);
    if (!relFiles.some(f => path.basename(f) === SKILL_MD)) {
        throw new Error('技能包内缺少 SKILL.md');
    }
    const zip = new jszip_1.default();
    let fileCount = 0;
    let hasManifest = false;
    for (const rel of relFiles) {
        const buf = await fs.readFile(path.join(skillDir, rel));
        zip.file(rel, buf);
        fileCount += 1;
        if (rel === MANIFEST_JSON)
            hasManifest = true;
    }
    // 后端强制要求 zip 内存在 manifest.json：缺失时按 frontmatter 现生成
    if (!hasManifest) {
        const manifest = {
            name: meta.name,
            description: meta.description,
            version: meta.version,
            source_type: 'local',
        };
        zip.file(MANIFEST_JSON, JSON.stringify(manifest, null, 2));
        fileCount += 1;
    }
    const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
    });
    if (buffer.length > exports.SKILL_SHARE_MAX_ZIP_SIZE) {
        throw new Error(`技能包过大（${(buffer.length / 1024 / 1024).toFixed(1)}MB），上限 50MB`);
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const md5 = crypto.createHash('md5').update(buffer).digest('hex');
    const tempDir = path.join(os.tmpdir(), `skill-share-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const zipPath = path.join(tempDir, `${meta.name}.zip`);
    await fs.writeFile(zipPath, buffer);
    return {
        zipPath,
        sha256,
        md5,
        size: buffer.length,
        fileCount,
        name: meta.name,
        description: meta.description,
        version: meta.version,
        sourceType: 'local',
    };
}
/** 流式 PUT 直传到 OSS 预签名地址（签名仅含 host，无需额外头） */
async function uploadSkillShareZip(zipPath, uploadUrl) {
    const buf = await fs.readFile(zipPath);
    const res = await fetch(uploadUrl, {
        method: 'PUT',
        body: buf,
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`上传失败 HTTP ${res.status} ${text.slice(0, 200)}`);
    }
}
/** 下载分享 zip 到临时目录并校验 sha256，返回本地 zip 路径 */
async function downloadSkillShareZip(downloadUrl, expectedSha256) {
    const res = await fetch(downloadUrl);
    if (!res.ok) {
        throw new Error(`下载失败 HTTP ${res.status}`);
    }
    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length > exports.SKILL_SHARE_MAX_ZIP_SIZE) {
        throw new Error('下载内容超过大小上限');
    }
    const actual = crypto.createHash('sha256').update(buffer).digest('hex');
    if (expectedSha256 && actual.toLowerCase() !== expectedSha256.toLowerCase()) {
        throw new Error('SHA256 校验失败，文件可能已损坏或被篡改');
    }
    const tempDir = path.join(os.tmpdir(), `skill-download-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });
    const zipPath = path.join(tempDir, 'skill.zip');
    await fs.writeFile(zipPath, buffer);
    return { zipPath };
}
/**
 * 重命名安装准备：解压 zip，定位 SKILL.md 所在目录，改写 frontmatter 的 name，
 * 返回可交给 installSkillFromDirectory 的目录路径。仅在用户选择"重命名安装"时使用。
 */
async function stageRenamedSkillDir(zipPath, overrideName) {
    const safeName = String(overrideName || '').trim();
    if (!safeName || !SKILL_NAME_RE.test(safeName)) {
        throw new Error(`技能名称 "${overrideName}" 包含非法字符`);
    }
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-rename-'));
    try {
        await (0, skillZip_1.extractSkillZipFile)(zipPath, tempDir);
    }
    catch (error) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
        throw error;
    }
    const skillRoot = await (0, skillZip_1.findExtractedSkillRoot)(tempDir);
    const mdPath = path.join(skillRoot, SKILL_MD);
    const mdContent = await fs.readFile(mdPath, 'utf-8');
    // 只替换 frontmatter 区块内的 name 行；改目录名不够，必须同步 frontmatter
    const fmMatch = mdContent.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
    if (!fmMatch)
        throw new Error('SKILL.md 缺少 frontmatter');
    const newBlock = fmMatch[2].replace(/^(\s*name:\s*).*$/m, `$1${safeName}`);
    const rewritten = mdContent.replace(fmMatch[0], `${fmMatch[1]}${newBlock}${fmMatch[3]}`);
    await fs.writeFile(mdPath, rewritten, 'utf-8');
    // 同步更新 manifest.json 的 name（若存在）
    const manifestPath = path.join(skillRoot, MANIFEST_JSON);
    try {
        const raw = await fs.readFile(manifestPath, 'utf-8');
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object') {
            obj.name = safeName;
            await fs.writeFile(manifestPath, JSON.stringify(obj, null, 2), 'utf-8');
        }
    }
    catch {
        // manifest 不存在或非法 JSON，忽略
    }
    return { dirPath: skillRoot };
}
//# sourceMappingURL=skillShareManager.js.map