"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesktopDeviceIdentityStore = void 0;
exports.resolveDesktopClientPlatform = resolveDesktopClientPlatform;
exports.buildDesktopDeviceMetadata = buildDesktopDeviceMetadata;
exports.resolveDesktopDeviceIdentityDataPath = resolveDesktopDeviceIdentityDataPath;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const IDENTITY_FILE_NAME = 'desktop-device-identity.json';
const IDENTITY_SCHEMA_VERSION = 1;
const INTERNAL_APP_DATA_DIR_NAME = 'office-raccoon';
function resolveDesktopClientPlatform(platform) {
    switch (platform) {
        case 'darwin':
            return 'desktop-macos';
        case 'win32':
            return 'desktop-windows';
        case 'linux':
            return 'desktop-linux';
        default:
            throw new Error(`unsupported desktop platform: ${platform}`);
    }
}
function resolveDesktopOs(platform) {
    switch (platform) {
        case 'darwin':
            return 'macos';
        case 'win32':
            return 'windows';
        case 'linux':
            return 'linux';
        default:
            throw new Error(`unsupported desktop platform: ${platform}`);
    }
}
function sanitizeDeviceName(hostname) {
    const sanitized = hostname
        // eslint-disable-next-line no-control-regex -- Remove ASCII control characters and DEL from the device name.
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return sanitized.slice(0, 120) || 'Desktop';
}
function buildDesktopDeviceMetadata(input) {
    return {
        clientDeviceId: input.clientDeviceId,
        clientPlatform: resolveDesktopClientPlatform(input.platform),
        clientVersion: input.appVersion,
        deviceName: sanitizeDeviceName(input.hostname),
        os: resolveDesktopOs(input.platform),
        osVersion: input.osRelease,
    };
}
function resolveDesktopDeviceIdentityDataPath(options) {
    // 默认产品沿用原安装 ID；企业使用自己的稳定目录，不复制默认产品的 UUID。
    const directory = options.enterpriseId && options.enterpriseId !== 'raccoon'
        ? `raccoon-enterprise-${options.enterpriseId}`
        : INTERNAL_APP_DATA_DIR_NAME;
    return node_path_1.default.join(options.appDataPath, directory);
}
class DesktopDeviceIdentityStore {
    options;
    identityPath;
    randomUUID;
    now;
    identityPromise;
    constructor(options) {
        this.options = options;
        this.identityPath = node_path_1.default.join(options.userDataPath, IDENTITY_FILE_NAME);
        this.randomUUID = options.randomUUID || node_crypto_1.randomUUID;
        this.now = options.now || (() => new Date());
    }
    getIdentity() {
        this.identityPromise ||= this.loadOrCreateIdentity();
        return this.identityPromise;
    }
    async loadOrCreateIdentity() {
        await (0, promises_1.mkdir)(this.options.userDataPath, { recursive: true });
        let persisted;
        try {
            const parsed = JSON.parse(await (0, promises_1.readFile)(this.identityPath, 'utf8'));
            if (!this.isValidPersistedIdentity(parsed)) {
                throw new Error('invalid desktop device identity');
            }
            persisted = parsed;
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                const backupPath = `${this.identityPath}.corrupt-${this.now().getTime()}`;
                await (0, promises_1.rename)(this.identityPath, backupPath).catch(renameError => {
                    if (renameError.code !== 'ENOENT')
                        throw renameError;
                });
            }
        }
        if (!persisted) {
            persisted = {
                schemaVersion: IDENTITY_SCHEMA_VERSION,
                clientDeviceId: this.randomUUID(),
                createdAt: this.now().toISOString(),
            };
            const temporaryPath = `${this.identityPath}.tmp-${process.pid}-${this.randomUUID()}`;
            await (0, promises_1.writeFile)(temporaryPath, `${JSON.stringify(persisted, null, 2)}\n`, {
                encoding: 'utf8',
                mode: 0o600,
            });
            await (0, promises_1.rename)(temporaryPath, this.identityPath);
        }
        return buildDesktopDeviceMetadata({
            clientDeviceId: persisted.clientDeviceId,
            appVersion: this.options.appVersion,
            platform: this.options.platform,
            hostname: this.options.hostname,
            osRelease: this.options.osRelease,
        });
    }
    isValidPersistedIdentity(value) {
        if (!value || typeof value !== 'object')
            return false;
        const candidate = value;
        return (candidate.schemaVersion === IDENTITY_SCHEMA_VERSION &&
            typeof candidate.clientDeviceId === 'string' &&
            candidate.clientDeviceId.trim().length > 0 &&
            typeof candidate.createdAt === 'string');
    }
}
exports.DesktopDeviceIdentityStore = DesktopDeviceIdentityStore;
//# sourceMappingURL=desktopDeviceIdentity.js.map