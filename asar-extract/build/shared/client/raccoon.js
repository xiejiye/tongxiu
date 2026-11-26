"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.raccoon = exports.raccoonLinks = void 0;
/** 企业交付仅开放这三类链接；默认地址与交付样例保持一致。 */
exports.raccoonLinks = {
    guide: 'https://sensetime.feishu.cn/wiki/Gcamwz52ki1WypkNbz2cFC4mnPh',
    terms: 'https://doc.xiaohuanxiong.com/zh-hans/info/legal/terms.html',
    privacy: 'https://doc.xiaohuanxiong.com/zh-hans/info/legal/privacy.html',
};
/** 桌面内置默认值；默认构建不读取 apps/enterprise/raccoon 交付样例。 */
exports.raccoon = {
    enterpriseId: 'raccoon',
    brand: {
        name: { zh: '商汤小浣熊', en: 'Raccoon Work', ja: 'Raccoon Work' },
        primaryColor: '#8E6BF2',
    },
    // 首页形象复用 Office 素材，由资源准备脚本复制到 cloud-assets。
    assets: {
        web: {},
        desktop: {
            logo: '/local-agent/tray-icon.png',
            loginHero: '/login/login-raccoon.webp',
            hero: '/cloud-assets/images/illustrations/hero-raccoon.png',
            welcome: '/local-agent/home/raccoon-heart.png',
            teamHero: '/team-pilot/raccoon-team-collaboration.webp',
        },
    },
};
//# sourceMappingURL=raccoon.js.map