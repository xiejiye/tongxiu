"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isBuiltinSkill = isBuiltinSkill;
const enterprise_1 = require("./enterprise");
/** 默认技能按市场 ID 归入内置；保留真实 source 和路径，继续复用本地安装与读取。 */
function isBuiltinSkill(skill) {
    return skill.source === 'builtin' || skill.desktopBundled === true || (skill.source === 'user' &&
        Boolean(enterprise_1.enterprise.desktop?.defaultSkills?.some(id => skill.ref === `hub:${id}`)));
}
//# sourceMappingURL=skills.js.map