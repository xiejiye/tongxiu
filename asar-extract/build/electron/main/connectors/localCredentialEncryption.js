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
exports.readLocalCredential = readLocalCredential;
exports.writeLocalCredential = writeLocalCredential;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const localCredentialKeys_1 = require("./localCredentialKeys");
function decodeBase64(value) {
    if (typeof value !== 'string')
        throw new Error('凭证密文格式无效');
    const decoded = Buffer.from(value, 'base64');
    if (decoded.toString('base64') !== value)
        throw new Error('凭证密文格式无效');
    return decoded;
}
/** 旧 safeStorage 格式直接视为未配置，不读取钥匙串，也不迁移或修改旧文件。 */
function readLocalCredential(filePath) {
    try {
        const stored = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (stored?.version !== 2 || stored.algorithm !== 'aes-256-gcm')
            return null;
        const iv = decodeBase64(stored.iv);
        const tag = decodeBase64(stored.tag);
        const ciphertext = decodeBase64(stored.ciphertext);
        if (iv.length !== 12 || tag.length !== 16)
            return null;
        const key = (0, localCredentialKeys_1.readCredentialKey)(filePath);
        if (!key)
            return null;
        const decipher = (0, crypto_1.createDecipheriv)('aes-256-gcm', key, iv);
        decipher.setAAD(Buffer.from(path.basename(filePath), 'utf8'));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    }
    catch {
        return null;
    }
}
/** 密钥由本机文件权限保护，不依赖 Electron safeStorage 或系统钥匙串。 */
function writeLocalCredential(filePath, plaintext) {
    const key = (0, localCredentialKeys_1.getOrCreateCredentialKey)(filePath);
    const iv = (0, crypto_1.randomBytes)(12);
    const cipher = (0, crypto_1.createCipheriv)('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(path.basename(filePath), 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const stored = {
        version: 2,
        algorithm: 'aes-256-gcm',
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
    };
    const tempPath = `${filePath}.${(0, crypto_1.randomUUID)()}.tmp`;
    try {
        fs.writeFileSync(tempPath, `${JSON.stringify(stored, null, 2)}\n`, {
            encoding: 'utf8',
            mode: 0o600,
            flag: 'wx',
        });
        fs.renameSync(tempPath, filePath);
    }
    finally {
        fs.rmSync(tempPath, { force: true });
    }
}
//# sourceMappingURL=localCredentialEncryption.js.map