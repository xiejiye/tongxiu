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
exports.getCredentialKeyPaths = getCredentialKeyPaths;
exports.readCredentialKey = readCredentialKey;
exports.getOrCreateCredentialKey = getOrCreateCredentialKey;
const child_process_1 = require("child_process");
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
function getCredentialKeyPaths(filePath) {
    const credentialPath = path.resolve(filePath);
    const identity = process.platform === 'win32' ? credentialPath.toLowerCase() : credentialPath;
    const backupDirectory = path.resolve(process.env.BOX_CREDENTIAL_KEY_BACKUP_DIR?.trim() ||
        path.join(os.homedir(), '.raccoon-credential-key-backup'));
    const relative = path.relative(path.dirname(credentialPath), backupDirectory);
    if (!relative ||
        (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
        throw new Error('凭证密钥备份必须位于配置目录之外');
    }
    return {
        primary: path.join(path.dirname(credentialPath), '.credential-keys', `${path.basename(filePath)}.key`),
        backup: path.join(backupDirectory, `${(0, crypto_1.createHash)('sha256').update(identity).digest('hex')}.key`),
    };
}
function prepareKeyDirectory(directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(directory).isDirectory())
        throw new Error('凭证密钥目录无效');
    if (process.platform !== 'win32') {
        fs.chmodSync(directory, 0o700);
        return;
    }
    // 写入密钥前禁用权限继承，只允许当前用户和 SYSTEM；路径不拼入脚本。
    const script = `
$ErrorActionPreference = 'Stop'
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$system = New-Object System.Security.Principal.SecurityIdentifier 'S-1-5-18'
$acl.SetOwner($user)
foreach ($sid in @($user, $system)) {
  $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow')
  $acl.AddAccessRule($rule)
}
[System.IO.Directory]::SetAccessControl($env:BOX_CREDENTIAL_KEY_DIRECTORY, $acl)
`;
    (0, child_process_1.execFileSync)(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
    ], {
        env: { ...process.env, BOX_CREDENTIAL_KEY_DIRECTORY: directory },
        windowsHide: true,
        stdio: 'pipe',
        timeout: 10_000,
    });
}
function readKey(keyPath) {
    try {
        const directory = path.dirname(keyPath);
        if (!fs.lstatSync(directory).isDirectory())
            throw new Error('凭证密钥目录无效');
        const stat = fs.lstatSync(keyPath);
        if (!stat.isFile())
            throw new Error('凭证密钥文件无效');
        if (process.platform !== 'win32') {
            if (stat.uid !== process.getuid?.())
                throw new Error('凭证密钥不属于当前用户');
            fs.chmodSync(directory, 0o700);
            fs.chmodSync(keyPath, 0o600);
        }
        const key = fs.readFileSync(keyPath);
        return key.length === 32 ? key : null;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
}
function writeKey(keyPath, key, exclusive = false) {
    prepareKeyDirectory(path.dirname(keyPath));
    const tempPath = `${keyPath}.${(0, crypto_1.randomUUID)()}.tmp`;
    try {
        const fd = fs.openSync(tempPath, 'wx', 0o600);
        try {
            fs.writeFileSync(fd, key);
            fs.fsyncSync(fd);
        }
        finally {
            fs.closeSync(fd);
        }
        if (exclusive) {
            // 原子发布完整密钥；多个进程首次保存时只允许一个获胜。
            try {
                fs.linkSync(tempPath, keyPath);
            }
            catch (error) {
                if (error.code !== 'EEXIST')
                    throw error;
                const existing = readKey(keyPath);
                if (!existing)
                    throw new Error('凭证密钥损坏，请重新配置');
                return existing;
            }
        }
        else {
            fs.renameSync(tempPath, keyPath);
        }
        return key;
    }
    finally {
        fs.rmSync(tempPath, { force: true });
    }
}
/** 读取仅恢复已有密钥；两份都丢失时不会生成随机密钥。 */
function readCredentialKey(filePath) {
    const paths = getCredentialKeyPaths(filePath);
    const primary = readKey(paths.primary);
    const backup = readKey(paths.backup);
    const key = primary ?? backup;
    if (!key)
        return null;
    // 与 WorkBuddy 一致：两份有效密钥不一致时，以主副本为准。
    for (const [keyPath, existing] of [
        [paths.primary, primary],
        [paths.backup, backup],
    ]) {
        if (existing?.equals(key))
            continue;
        try {
            writeKey(keyPath, key);
        }
        catch {
            // 修复失败不妨碍使用仍然有效的另一份；下次读写会重试。
            console.warn('[local-credential-keys] 密钥副本恢复失败');
        }
    }
    return key;
}
/** 新凭证必须成功保存两份密钥后才能写入密文。 */
function getOrCreateCredentialKey(filePath) {
    const paths = getCredentialKeyPaths(filePath);
    let primary = readKey(paths.primary);
    const backup = readKey(paths.backup);
    if (!primary && !backup) {
        primary = writeKey(paths.primary, (0, crypto_1.randomBytes)(32), !fs.existsSync(paths.primary));
    }
    const key = (primary ?? backup);
    if (!primary?.equals(key))
        writeKey(paths.primary, key);
    if (!backup?.equals(key))
        writeKey(paths.backup, key);
    return key;
}
//# sourceMappingURL=localCredentialKeys.js.map