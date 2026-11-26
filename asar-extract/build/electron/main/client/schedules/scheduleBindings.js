"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isClientLocalBinding = isClientLocalBinding;
exports.clientLocalBindings = clientLocalBindings;
function isClientLocalBinding(binding) {
    return ((!binding.type || binding.type === 'local_file') &&
        /^local-directory-[0-9a-f-]{36}$/.test(binding.sourceId));
}
function clientLocalBindings(bindings) {
    return bindings
        .filter(isClientLocalBinding)
        .map(binding => ({ sourceId: binding.sourceId, relativePaths: [...binding.relativePaths] }));
}
//# sourceMappingURL=scheduleBindings.js.map