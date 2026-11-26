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
exports.recordPackageFiles = recordPackageFiles;
exports.writePackageJson = writePackageJson;
exports.checkPackageFiles = checkPackageFiles;
/** 专家包文件清单、完整性检查与原子索引写入。 */
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const format_1 = require("./format");
/** 安装时记录实际解压的全部文件，后续连同脚本、参考资料一起检查。 */
async function recordPackageFiles(directory, skills, preserveRecordedFiles = false) {
    const files = new Map();
    if (preserveRecordedFiles) {
        const previous = JSON.parse(await fs.readFile(path.join(directory, 'resources.json'), 'utf8'));
        previous.forEach(file => files.set(file.relative, file));
    }
    async function visit(relative) {
        for (const entry of await fs.readdir(path.join(directory, relative), { withFileTypes: true })) {
            const filename = relative ? `${relative}/${entry.name}` : entry.name;
            if (filename === 'resources.json')
                continue;
            if (entry.isDirectory())
                await visit(filename);
            else {
                const skillKeys = skills
                    .filter(item => filename.startsWith(`${item.relative}/`))
                    .map(skill => skill.key);
                files.set(filename, { relative: filename, skillKeys });
            }
        }
    }
    await visit('');
    await writePackageJson(directory, 'resources.json', [...files.values()]);
}
/** 索引只在资源就绪后原子替换，读者不会读到半份 JSON。 */
async function writePackageJson(directory, name, value) {
    const temporary = path.join(directory, `${name}.${(0, crypto_1.randomUUID)()}.tmp`);
    try {
        await fs.writeFile(temporary, JSON.stringify(value), { flag: 'wx' });
        await fs.rename(temporary, path.join(directory, name));
    }
    finally {
        await fs.rm(temporary, { force: true });
    }
}
/** 可选技能缺任何资源时整体降级；必需技能和包正文缺失仍阻止使用。 */
async function checkPackageFiles(directory, optionalKeys) {
    const files = JSON.parse(await fs.readFile(path.join(directory, 'resources.json'), 'utf8'));
    const missingSkills = new Set();
    for (const file of files) {
        try {
            await fs.access((0, format_1.packagePath)(directory, file.relative));
        }
        catch (error) {
            if (error.code !== 'ENOENT' ||
                !file.skillKeys.length ||
                !file.skillKeys.every(key => optionalKeys.has(key)))
                throw error;
            file.skillKeys.forEach(key => missingSkills.add(key));
        }
    }
    return missingSkills;
}
//# sourceMappingURL=files.js.map