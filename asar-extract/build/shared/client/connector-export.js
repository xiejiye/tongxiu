"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectorExportTitle = connectorExportTitle;
const enterprise_1 = require("./enterprise");
/** 页面和主进程导出共用同一名称；文件名的非法字符仍由写入方过滤。 */
function connectorExportTitle(language = 'zh') {
    const locale = language.split('-')[0];
    const brand = (0, enterprise_1.enterpriseName)(locale);
    if (locale === 'en')
        return `${brand} conversation export`;
    if (locale === 'ja')
        return `${brand} 会話のエクスポート`;
    return `${brand}对话导出`;
}
//# sourceMappingURL=connector-export.js.map