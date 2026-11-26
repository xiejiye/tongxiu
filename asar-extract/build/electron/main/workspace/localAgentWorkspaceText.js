"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeLocalAgentWorkspaceText = decodeLocalAgentWorkspaceText;
const node_util_1 = require("node:util");
function decodeText(buffer, encoding, truncated, fatal) {
    const decoder = new node_util_1.TextDecoder(encoding, { fatal });
    return decoder.decode(buffer, { stream: truncated });
}
function decodeLocalAgentWorkspaceText(buffer, options = {}) {
    const truncated = options.truncated === true;
    try {
        return {
            content: decodeText(buffer, 'utf-8', truncated, true),
            encoding: 'utf8',
        };
    }
    catch {
        return {
            content: decodeText(buffer, 'gb18030', truncated, false),
            encoding: 'gb18030',
        };
    }
}
//# sourceMappingURL=localAgentWorkspaceText.js.map