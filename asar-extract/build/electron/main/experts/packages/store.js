"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.executionPackageJson = executionPackageJson;
exports.storeExpertPackage = storeExpertPackage;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const boxAgentProfilePath_1 = require("../../agent/boxAgentProfilePath");
const digest = (value) => (0, crypto_1.createHash)('sha256').update(value).digest('hex');
/** 签名头像地址只用于展示，过期刷新不应重装执行配置。 */
function executionPackageJson(value) {
    return JSON.stringify(value, (key, item) => (key === 'avatarUrl' ? undefined : item));
}
async function storeExpertPackage(profileType, profile, serviceUrl, root = path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os.homedir()), 'experts', 'packages')) {
    const profileJson = executionPackageJson(profile);
    const payload = JSON.stringify({
        formatVersion: 1,
        profileType,
        profile: JSON.parse(profileJson),
    });
    const directory = path.join(root, digest(serviceUrl), profileType, digest(profile.id));
    const target = path.join(directory, `${digest(payload)}.json`);
    let reused = false;
    try {
        reused = (await fs.readFile(target, 'utf8')) === payload;
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    if (!reused) {
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = path.join(directory, `${(0, crypto_1.randomUUID)()}.tmp`);
        try {
            await fs.writeFile(temporary, payload, { mode: 0o600, flag: 'wx' });
            await fs.rename(temporary, target);
        }
        finally {
            await fs.rm(temporary, { force: true });
        }
    }
    // 会话实际使用落盘后读取的配置，而非把包当作无用的旁路副本。
    const stored = await fs.readFile(target, 'utf8');
    if (stored !== payload)
        throw new Error('专家配置包校验失败，请重试');
    return { profile: JSON.parse(stored).profile, path: target, reused };
}
//# sourceMappingURL=store.js.map