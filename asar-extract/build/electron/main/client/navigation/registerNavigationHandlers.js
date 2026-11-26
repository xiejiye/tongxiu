"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerNavigationHandlers = registerNavigationHandlers;
const electron_1 = require("electron");
const cloudEntry_1 = require("./cloudEntry");
const externalLinks_1 = require("./externalLinks");
function registerNavigationHandlers(dependencies) {
    const { handle } = dependencies;
    handle('desktop-client:copy-text', payload => {
        if (typeof payload.text !== 'string' || payload.text.length > 2_000_000)
            throw new Error('复制内容无效或过大');
        electron_1.clipboard.writeText(payload.text);
    });
    handle('desktop-client:open-external-link', payload => electron_1.shell.openExternal((0, externalLinks_1.clientExternalLink)(payload.url)));
    handle('desktop-client:open-cloud', async () => {
        const url = (0, cloudEntry_1.resolveClientCloudEntry)(process.env);
        await electron_1.shell.openExternal(url);
        return { url };
    });
}
//# sourceMappingURL=registerNavigationHandlers.js.map