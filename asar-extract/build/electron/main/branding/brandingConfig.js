"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.readBrandConfig = readBrandConfig;
exports.writeBrandConfig = writeBrandConfig;
exports.resetBrandConfig = resetBrandConfig;
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const electron_1 = require("electron");
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const DEFAULT_BRAND_CONFIG = {
    primaryColor: '#8E6BF2',
    productName: '商汤小浣熊',
    ipImage: null,
};
// 用户修改后的配置目录：优先支持环境变量，默认写入 ~/.box-agent/config。
// 该目录跟随当前系统用户，重启应用或关机后仍然保留。
const USER_CONFIG_DIR = process.env.BOX_AGENT_CONFIG_DIR
    ? path_1.default.resolve(process.env.BOX_AGENT_CONFIG_DIR)
    : path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os_1.default.homedir()), 'config');
// 用户点击“应用”后保存的配置文件。
const USER_CONFIG_PATH = path_1.default.join(USER_CONFIG_DIR, 'branding.json');
// 客户交付配置：开发环境读取 electron/config/branding.json，
// 打包后读取 resources/config/branding.json。该文件只读，不会被用户配置覆盖。
function getBundledConfigPath() {
    const configRoot = electron_1.app.isPackaged ? process.resourcesPath : electron_1.app.getAppPath();
    const configDirectory = electron_1.app.isPackaged ? 'config' : path_1.default.join('electron', 'config');
    return path_1.default.join(configRoot, configDirectory, 'branding.json');
}
// 品牌色只接受完整的 #RRGGBB，统一转为大写，便于 CSS 和配置比较。
const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
// data URL 会包含 Base64 编码后的图片内容；此处限制的是整个 URL 的长度。
const MAX_IP_IMAGE_URL_LENGTH = 7 * 1024 * 1024;
function normalizeIpImage(value) {
    if (!value || typeof value.url !== 'string' || typeof value.name !== 'string')
        return null;
    const url = value.url.trim();
    const isDataImage = url.startsWith('data:image/');
    const isHttpImage = url.startsWith('http://') || url.startsWith('https://');
    // 只允许内嵌图片或 HTTP(S) 图片，避免将任意本地路径交给渲染层加载。
    if (!url || url.length > MAX_IP_IMAGE_URL_LENGTH || (!isDataImage && !isHttpImage)) {
        return null;
    }
    return {
        url,
        name: value.name.trim(),
    };
}
// 读取和保存前统一补齐缺失字段，保证后续使用的是完整配置。
function normalizeBrandConfig(config = {}) {
    const primaryColor = normalizePrimaryColor(config.primaryColor);
    const productName = config.productName?.trim();
    return {
        primaryColor: primaryColor || DEFAULT_BRAND_CONFIG.primaryColor,
        productName: productName || DEFAULT_BRAND_CONFIG.productName,
        ipImage: normalizeIpImage(config.ipImage),
    };
}
function normalizePrimaryColor(value) {
    const primaryColor = typeof value === 'string' ? value.trim().toUpperCase() : '';
    return HEX_COLOR_PATTERN.test(primaryColor) ? primaryColor : null;
}
async function readConfigFile(filePath) {
    try {
        const fileContent = await promises_1.default.readFile(filePath, 'utf8');
        return JSON.parse(fileContent);
    }
    catch {
        return null;
    }
}
async function readBrandConfig() {
    const bundledConfig = await readConfigFile(getBundledConfigPath());
    const userConfig = await readConfigFile(USER_CONFIG_PATH);
    const userPrimaryColor = normalizePrimaryColor(userConfig?.primaryColor);
    // 用户仅能覆盖主题色；产品名称和 IP 形象始终来自客户交付配置。
    return normalizeBrandConfig({
        ...DEFAULT_BRAND_CONFIG,
        ...bundledConfig,
        ...(userPrimaryColor ? { primaryColor: userPrimaryColor } : {}),
    });
}
async function writeBrandConfig(value) {
    const primaryColor = normalizePrimaryColor(value.primaryColor);
    if (!primaryColor)
        throw new Error('品牌主色格式无效');
    await promises_1.default.mkdir(USER_CONFIG_DIR, { recursive: true });
    const temporaryPath = `${USER_CONFIG_PATH}.${process.pid}.tmp`;
    await promises_1.default.writeFile(temporaryPath, `${JSON.stringify({ primaryColor }, null, 2)}\n`, 'utf8');
    await promises_1.default.rename(temporaryPath, USER_CONFIG_PATH);
    return readBrandConfig();
}
async function resetBrandConfig() {
    await promises_1.default.rm(USER_CONFIG_PATH, { force: true });
    return readBrandConfig();
}
//# sourceMappingURL=brandingConfig.js.map