"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.productPageLinks = exports.productLinks = exports.accountMenu = void 0;
const enterprise_1 = require("./enterprise");
const raccoon_1 = require("./raccoon");
// 企业仅替换指南、用户协议和隐私政策，其他产品地址保持固定。
const links = enterprise_1.enterprise.desktop?.links;
const capabilities = enterprise_1.enterprise.desktop?.capabilities;
// 菜单和链接只在这里转换一次；页面消费结果，客户数据组件只负责展示。
exports.accountMenu = {
    guideUrl: links?.guide,
    showUpgrade: capabilities?.upgrade,
    showResourceUsage: capabilities?.resourceUsage,
    showPoints: capabilities?.pointsBalance,
    showCommunity: capabilities?.community,
    showChangeLog: capabilities?.changeLog,
    showNotifications: capabilities?.notifications,
};
exports.productLinks = {
    website: 'https://xiaohuanxiong.com',
    office: 'https://xiaohuanxiong.com/work',
    guide: links?.guide ?? raccoon_1.raccoonLinks.guide,
    legal: 'https://doc.xiaohuanxiong.com/zh-hans/info/legal',
};
exports.productPageLinks = {
    // 企业客户端不展示默认产品的官网推广入口。
    website: enterprise_1.enterprise.enterpriseId === 'raccoon' ? exports.productLinks.website : null,
    account: `${exports.productLinks.website}/account`,
    changeLogs: `${exports.productLinks.office}/change-logs`,
    // 企业版只展示自己的协议和隐私政策，不使用默认产品的独立法律声明。
    laws: enterprise_1.enterprise.enterpriseId === 'raccoon' ? `${exports.productLinks.legal}/laws.html` : null,
    terms: links?.terms ?? raccoon_1.raccoonLinks.terms,
    privacy: links?.privacy ?? raccoon_1.raccoonLinks.privacy,
};
//# sourceMappingURL=productLinks.js.map