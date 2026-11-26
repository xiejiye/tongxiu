"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadDocumentWritingCatalog = loadDocumentWritingCatalog;
exports.loadDocumentOfficeWritingGuide = loadDocumentOfficeWritingGuide;
exports.loadDocumentWritingSkill = loadDocumentWritingSkill;
exports.loadTeamProjectPlannerSkill = loadTeamProjectPlannerSkill;
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
function skillRoot() {
    return electron_1.app.isPackaged
        ? node_path_1.default.join(process.resourcesPath, 'team-document-skills')
        : node_path_1.default.join(electron_1.app.getAppPath(), 'resources/team-document-skills');
}
// 按写作请求读取，团队账户等其他入口导入模块时不依赖写作资源初始化。
function loadDocumentWritingCatalog() {
    return JSON.parse((0, node_fs_1.readFileSync)(node_path_1.default.join(skillRoot(), 'catalog.json'), 'utf8'));
}
function loadDocumentOfficeWritingGuide() {
    return (0, node_fs_1.readFileSync)(node_path_1.default.join(skillRoot(), 'office-writing-guide.md'), 'utf8');
}
function loadDocumentWritingSkill(selected, guides = []) {
    const root = skillRoot();
    const expert = loadDocumentWritingCatalog()[selected];
    const { name } = expert;
    // 模型仅能选择清单中的专题，不能把输出当作任意本地文件路径。
    if (!Array.isArray(guides) || guides.some(guide => !expert.guides.includes(guide)))
        throw new Error('TEAM_DOCUMENT_SKILL_GUIDE_INVALID');
    const read = (relative) => (0, node_fs_1.readFileSync)(node_path_1.default.join(root, relative), 'utf8');
    // 办公事实与交付要求共用一份桌面自有规范，写作和独立审稿每次读取同一版本。
    const officeGuide = loadDocumentOfficeWritingGuide();
    const references = [...new Set([...expert.references, ...guides])];
    return {
        name,
        instructions: [
            read(`${name}/SKILL.md`),
            ...references.map(relative => read(`${name}/${relative}`)),
            officeGuide,
        ].join('\n\n'),
        // 审稿同样接收上面的完整写作规范；尺规只保留评价维度，不再次重复办公规则。
        reviewRubric: read('general-writer/references/quality-framework.md'),
    };
}
// AI 创建页的产品依赖：隐藏并不代表无用，不得按“未被用户安装”清理。
// 固定应用路径读取，不能被同名用户技能覆盖，也不写用户技能/下载目录。
function loadTeamProjectPlannerSkill() {
    return (0, node_fs_1.readFileSync)(node_path_1.default.join(skillRoot(), 'team-project-planner/SKILL.md'), 'utf8');
}
//# sourceMappingURL=index.js.map