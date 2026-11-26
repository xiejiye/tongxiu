"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readSkillAllowOverride = exports.readSkillUserVisibility = void 0;
const yaml_1 = require("yaml");
/** Discovery and override policy do not change whether a Skill is enabled. */
function readSkillBooleanMetadata(content, field) {
    const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!frontmatter)
        return true;
    try {
        const document = (0, yaml_1.parseDocument)(frontmatter[1]);
        return document.errors.length ? true : document.getIn(['metadata', field]) !== false;
    }
    catch {
        return true;
    }
}
const readSkillUserVisibility = (content) => readSkillBooleanMetadata(content, 'user_visible');
exports.readSkillUserVisibility = readSkillUserVisibility;
const readSkillAllowOverride = (content) => readSkillBooleanMetadata(content, 'allow_override');
exports.readSkillAllowOverride = readSkillAllowOverride;
//# sourceMappingURL=skillVisibility.js.map