"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPackageSkillBinding = isPackageSkillBinding;
/** 只有真正随包的技能使用私有目录；HUB/MARKET 仍须通过安装检查。 */
function isPackageSkillBinding(binding, snapshot) {
    return Boolean(snapshot && binding.key && binding.source === 'BUNDLED');
}
//# sourceMappingURL=bindings.js.map