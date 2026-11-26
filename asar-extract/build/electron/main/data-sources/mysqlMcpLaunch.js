"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveMysqlMcpLaunch = resolveMysqlMcpLaunch;
/** Ordinary Node cannot read app.asar. Windows packaged MCPs use Electron's
 * Node mode, already used by the bundled browser and CLI launchers. */
function resolveMysqlMcpLaunch(entry, platform = process.platform, executable = process.execPath) {
    if (platform === 'win32' && /[\\/]app\.asar[\\/]/i.test(entry)) {
        return { command: executable, args: [entry], env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
    return { command: 'node', args: [entry] };
}
//# sourceMappingURL=mysqlMcpLaunch.js.map