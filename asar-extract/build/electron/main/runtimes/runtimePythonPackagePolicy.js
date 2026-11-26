"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pythonPackageInstallPolicyArgs = pythonPackageInstallPolicyArgs;
/** pip options for dependencies whose upstream platform support has changed. */
function pythonPackageInstallPolicyArgs(target) {
    // cryptography >=49 no longer publishes Intel macOS wheels. Let pip choose
    // a compatible wheel instead of requiring Rust/OpenSSL on a customer's Mac.
    return target.platform === 'darwin' && target.arch === 'x64'
        ? ['--only-binary=cryptography']
        : [];
}
//# sourceMappingURL=runtimePythonPackagePolicy.js.map