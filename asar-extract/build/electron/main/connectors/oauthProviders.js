"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OAUTH_PROVIDERS = exports.IFIND_OAUTH_PROVIDER = exports.KUAICHA_OAUTH_PROVIDER = exports.FAZHI_OAUTH_PROVIDER = exports.JINSHUJU_OAUTH_PROVIDER = exports.TUSHARE_OAUTH_PROVIDER = exports.XMIND_CN_OAUTH_PROVIDER = exports.XMIND_OAUTH_PROVIDER = exports.XMIND_MCP_SERVER_NAME = exports.XMIND_MCP_RESOURCE = exports.XMIND_CREDENTIAL_REF = exports.XMIND_OAUTH_SCOPE = exports.XMIND_OAUTH_CLIENT_NAME = exports.XMIND_OAUTH_REDIRECT_URI = exports.XMIND_PROTECTED_RESOURCE_METADATA_URL = exports.XMIND_OAUTH_METADATA_URL = exports.XMIND_OAUTH_ISSUER = exports.XMIND_CONNECTOR_ID = exports.GAODE_OAUTH_PROVIDER = exports.QICHACHA_OAUTH_PROVIDER = exports.QICHACHA_MCP_SERVER_NAMES = exports.QICHACHA_MCP_RESOURCES = exports.QICHACHA_CREDENTIAL_REF = exports.QICHACHA_OAUTH_SCOPE = exports.QICHACHA_OAUTH_CLIENT_NAME = exports.QICHACHA_OAUTH_REDIRECT_URI = exports.QICHACHA_PROTECTED_RESOURCE_METADATA_URL = exports.QICHACHA_OAUTH_METADATA_URL = exports.QICHACHA_OAUTH_ISSUER = exports.QICHACHA_CONNECTOR_ID = exports.QIXIN_OAUTH_PROVIDER = exports.QIXIN_OAUTH_SCOPE = exports.QIXIN_OAUTH_CLIENT_NAME = exports.QIXIN_OAUTH_PROTOCOL = exports.QIXIN_OAUTH_REDIRECT_URI = exports.QIXIN_OAUTH_METADATA_URL = exports.QIXIN_OAUTH_ISSUER = exports.QIXIN_CREDENTIAL_REF = exports.QIXIN_MCP_URL = exports.QIXIN_MCP_SERVER_NAME = void 0;
const defineOAuthProvider_1 = require("./defineOAuthProvider");
exports.QIXIN_MCP_SERVER_NAME = 'qixin-huiyan';
exports.QIXIN_MCP_URL = 'https://mcp.qixin.com/mcp';
exports.QIXIN_CREDENTIAL_REF = 'connector:qixin:default';
exports.QIXIN_OAUTH_ISSUER = 'https://ai.qixin.com';
exports.QIXIN_OAUTH_METADATA_URL = 'https://ai.qixin.com/.well-known/oauth-authorization-server';
exports.QIXIN_OAUTH_REDIRECT_URI = 'raccoon-work://oauth/qixin';
exports.QIXIN_OAUTH_PROTOCOL = 'raccoon-work';
exports.QIXIN_OAUTH_CLIENT_NAME = 'raccoon work';
exports.QIXIN_OAUTH_SCOPE = 'mcp:tools';
exports.QIXIN_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    validateStoredResources: false,
    id: 'qixin',
    name: '启信慧眼',
    oauthLabel: '启信',
    issuer: exports.QIXIN_OAUTH_ISSUER,
    metadataUrl: exports.QIXIN_OAUTH_METADATA_URL,
    redirectUri: exports.QIXIN_OAUTH_REDIRECT_URI,
    scope: exports.QIXIN_OAUTH_SCOPE,
    entryResource: exports.QIXIN_MCP_URL,
    mcpServers: {
        [exports.QIXIN_MCP_SERVER_NAME]: {
            type: 'streamable_http',
            url: exports.QIXIN_MCP_URL,
        },
    },
});
exports.QICHACHA_CONNECTOR_ID = 'qichacha';
exports.QICHACHA_OAUTH_ISSUER = 'https://agent.qcc.com';
exports.QICHACHA_OAUTH_METADATA_URL = 'https://agent.qcc.com/.well-known/oauth-authorization-server';
exports.QICHACHA_PROTECTED_RESOURCE_METADATA_URL = 'https://agent.qcc.com/mcp/.well-known/oauth-protected-resource/company/stream';
exports.QICHACHA_OAUTH_REDIRECT_URI = 'raccoon-work://oauth/mcp/qichacha/callback';
exports.QICHACHA_OAUTH_CLIENT_NAME = 'raccoon work';
exports.QICHACHA_OAUTH_SCOPE = 'mcp:tools';
exports.QICHACHA_CREDENTIAL_REF = 'connector:qichacha:default';
exports.QICHACHA_MCP_RESOURCES = {
    company: 'https://agent.qcc.com/mcp/company/stream',
    risk: 'https://agent.qcc.com/mcp/risk/stream',
    ipr: 'https://agent.qcc.com/mcp/ipr/stream',
    operation: 'https://agent.qcc.com/mcp/operation/stream',
    executive: 'https://agent.qcc.com/mcp/executive/stream',
};
exports.QICHACHA_MCP_SERVER_NAMES = [
    'qichacha-company',
    'qichacha-risk',
    'qichacha-ipr',
    'qichacha-operation',
    'qichacha-executive',
];
const qichachaMcpServers = Object.fromEntries(exports.QICHACHA_MCP_SERVER_NAMES.map((name, index) => [
    name,
    {
        type: 'streamable_http',
        url: Object.values(exports.QICHACHA_MCP_RESOURCES)[index],
    },
]));
exports.QICHACHA_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: exports.QICHACHA_CONNECTOR_ID,
    name: '企查查',
    issuer: exports.QICHACHA_OAUTH_ISSUER,
    metadataUrl: exports.QICHACHA_OAUTH_METADATA_URL,
    protectedResourceMetadataUrl: exports.QICHACHA_PROTECTED_RESOURCE_METADATA_URL,
    scope: exports.QICHACHA_OAUTH_SCOPE,
    entryResource: exports.QICHACHA_MCP_RESOURCES.company,
    authorizedResources: Object.values(exports.QICHACHA_MCP_RESOURCES),
    mcpServers: qichachaMcpServers,
});
exports.GAODE_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'gaode',
    name: '高德云图',
    issuer: 'https://yt-gateway.amap.com',
    metadataUrl: 'https://yt-gateway.amap.com/.well-known/oauth-authorization-server',
    protectedResourceMetadataUrl: 'https://yt-gateway.amap.com/.well-known/oauth-protected-resource',
    clientName: 'raccoonWork',
    scope: '',
    entryResource: 'https://yt-gateway.amap.com/mcp',
    mcpServers: {
        gaode: { type: 'streamable_http', url: 'https://yt-gateway.amap.com/mcp' },
    },
});
exports.XMIND_CONNECTOR_ID = 'xmind';
exports.XMIND_OAUTH_ISSUER = 'https://app.xmind.com';
exports.XMIND_OAUTH_METADATA_URL = 'https://app.xmind.com/.well-known/oauth-authorization-server';
exports.XMIND_PROTECTED_RESOURCE_METADATA_URL = 'https://app.xmind.com/.well-known/oauth-protected-resource';
exports.XMIND_OAUTH_REDIRECT_URI = 'raccoon-work://oauth/mcp/xmind/callback';
exports.XMIND_OAUTH_CLIENT_NAME = 'Raccoon Work';
exports.XMIND_OAUTH_SCOPE = 'mcp:connect';
exports.XMIND_CREDENTIAL_REF = 'connector:xmind:default';
exports.XMIND_MCP_RESOURCE = 'https://app.xmind.com/api/mcp';
exports.XMIND_MCP_SERVER_NAME = 'xmind';
exports.XMIND_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: exports.XMIND_CONNECTOR_ID,
    name: 'Xmind 国际版',
    issuer: exports.XMIND_OAUTH_ISSUER,
    metadataUrl: exports.XMIND_OAUTH_METADATA_URL,
    protectedResourceMetadataUrl: exports.XMIND_PROTECTED_RESOURCE_METADATA_URL,
    clientName: exports.XMIND_OAUTH_CLIENT_NAME,
    scope: exports.XMIND_OAUTH_SCOPE,
    entryResource: exports.XMIND_MCP_RESOURCE,
    mcpServers: {
        [exports.XMIND_MCP_SERVER_NAME]: {
            type: 'streamable_http',
            url: exports.XMIND_MCP_RESOURCE,
        },
    },
});
exports.XMIND_CN_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'xmind-cn',
    name: 'Xmind',
    issuer: 'https://app.xmind.cn',
    metadataUrl: 'https://app.xmind.cn/.well-known/oauth-authorization-server',
    protectedResourceMetadataUrl: 'https://app.xmind.cn/.well-known/oauth-protected-resource',
    clientName: exports.XMIND_OAUTH_CLIENT_NAME,
    scope: 'mcp:connect',
    entryResource: 'https://app.xmind.cn/api/mcp',
    mcpServers: {
        'xmind-cn': { type: 'streamable_http', url: 'https://app.xmind.cn/api/mcp' },
    },
});
exports.TUSHARE_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'tushare',
    name: 'Tushare 金融数据',
    issuer: 'https://tushare.pro',
    metadataUrl: 'https://tushare.pro/.well-known/oauth-authorization-server',
    protectedResourceMetadataUrl: 'https://api.tushare.pro/.well-known/oauth-protected-resource/mcp/',
    scope: 'mcp:tools',
    entryResource: 'https://api.tushare.pro/mcp/',
    mcpServers: {
        tushare: { type: 'streamable_http', url: 'https://api.tushare.pro/mcp/' },
    },
});
// https://open.jinshuju.net/mcp/oauth/
exports.JINSHUJU_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'jinshuju',
    name: '金数据',
    issuer: 'https://account.jinshuju.net',
    metadataUrl: 'https://account.jinshuju.net/.well-known/oauth-authorization-server',
    discoverResourceFromMcp: true,
    clientName: 'Raccoon Work',
    scope: 'public profile forms read_entries write_entries form_setting users',
    entryResource: 'https://jinshuju.net/mcp',
    mcpServers: {
        jinshuju: { type: 'streamable_http', url: 'https://jinshuju.net/mcp' },
    },
});
exports.FAZHI_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'fazhi',
    name: '同花顺法律AI助手',
    issuer: 'https://upass.10jqka.com.cn/oidc/fazhi',
    metadataUrl: 'https://upass.10jqka.com.cn/oidc/fazhi/.well-known/oauth-authorization-server',
    clientId: 'upoc_nyp8vuu_st_pub_prod',
    scope: 'openid base_userinfo offline_access fz:agent.data',
    entryResource: 'https://api.fazhi.law/mcp?source=shangtang',
    mcpServers: {
        fazhi: { type: 'streamable_http', url: 'https://api.fazhi.law/mcp?source=shangtang' },
    },
});
exports.KUAICHA_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'kuaicha',
    name: '同花顺快查企业数据',
    issuer: 'https://upass.10jqka.com.cn/oidc/kuaicha',
    metadataUrl: 'https://upass.10jqka.com.cn/oidc/kuaicha/.well-known/oauth-authorization-server',
    clientId: 'upoc_mwxq76q_st_pub_prod',
    scope: 'openid base_userinfo offline_access kc:agent.data',
    entryResource: 'https://bizveris.kuaicha365.com/open/mcp?source=shangtang',
    mcpServers: {
        kuaicha: {
            type: 'streamable_http',
            url: 'https://bizveris.kuaicha365.com/open/mcp?source=shangtang',
        },
    },
});
exports.IFIND_OAUTH_PROVIDER = (0, defineOAuthProvider_1.defineOAuthProvider)({
    id: 'ifind',
    name: '同花顺 iFinD 金融数据',
    issuer: 'https://upass.10jqka.com.cn/oidc/ifcwb',
    metadataUrl: 'https://upass.10jqka.com.cn/oidc/ifcwb/.well-known/oauth-authorization-server',
    clientId: 'upoc_yt1vz5u_ifst_pub_prod',
    redirectUri: 'raccoon-work://oauth/mcp/ifind/callback',
    scope: 'openid base_userinfo offline_access ca:goods.ver.r',
    entryResource: 'https://api-mcp.51ifind.com:8643/ds-mcp-servers/hexin-ifind-financial-mcp',
    mcpServers: {
        'ifind-financial': {
            type: 'streamable_http',
            url: 'https://api-mcp.51ifind.com:8643/ds-mcp-servers/hexin-ifind-financial-mcp',
        },
    },
});
exports.OAUTH_PROVIDERS = [
    exports.QIXIN_OAUTH_PROVIDER,
    exports.QICHACHA_OAUTH_PROVIDER,
    exports.GAODE_OAUTH_PROVIDER,
    exports.XMIND_OAUTH_PROVIDER,
    exports.XMIND_CN_OAUTH_PROVIDER,
    exports.TUSHARE_OAUTH_PROVIDER,
    exports.JINSHUJU_OAUTH_PROVIDER,
    exports.FAZHI_OAUTH_PROVIDER,
    exports.KUAICHA_OAUTH_PROVIDER,
    exports.IFIND_OAUTH_PROVIDER,
];
//# sourceMappingURL=oauthProviders.js.map