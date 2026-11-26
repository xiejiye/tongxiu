"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLinuxProtocolClient = createLinuxProtocolClient;
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
/** Keep host-provided desktop identities, including AppImage and KARE launchers. */
function createLinuxProtocolClient(options) {
    const confirmed = new Map();
    let tail = Promise.resolve();
    const run = options.run || execFileAsync;
    return {
        available: (scheme) => options.app.isDefaultProtocolClient(scheme) ||
            (Boolean(options.desktopFile()) && confirmed.get(scheme) === options.desktopFile()),
        register(scheme) {
            // xdg-mime updates a shared mimeapps.list; serialize both callback protocols.
            const operation = tail.then(async () => {
                const desktopFile = options.desktopFile();
                if (!desktopFile || !/^[\w][\w.+-]*\.desktop$/.test(desktopFile))
                    return false;
                try {
                    options.app.setAsDefaultProtocolClient(scheme);
                    if (options.app.isDefaultProtocolClient(scheme))
                        return true;
                    const mime = `x-scheme-handler/${scheme}`;
                    const limits = { timeout: 5000, maxBuffer: 16 * 1024 };
                    const query = () => run('xdg-mime', ['query', 'default', mime], limits);
                    let result = await query();
                    if (result.stdout.trim() !== desktopFile) {
                        await run('xdg-mime', ['default', desktopFile, mime], limits);
                        result = await query();
                    }
                    if (result.stdout.trim() !== desktopFile) {
                        confirmed.delete(scheme);
                        return false;
                    }
                    confirmed.set(scheme, desktopFile);
                    return true;
                }
                catch (reason) {
                    confirmed.delete(scheme);
                    options.warn?.(reason.code || 'registration_failed');
                    return false;
                }
            });
            tail = operation.then(() => undefined, () => undefined);
            return operation;
        },
    };
}
//# sourceMappingURL=linuxProtocolClient.js.map