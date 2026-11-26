"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMPTY_LOCAL_PROFILE = void 0;
exports.createClientLocalProfile = createClientLocalProfile;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
exports.EMPTY_LOCAL_PROFILE = Object.freeze({
    displayName: '',
    username: '',
    avatarColor: '#8E6BF2',
});
function patchProfile(current, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new Error('本地资料格式无效');
    const values = input;
    const next = { ...current };
    for (const key of ['displayName', 'username', 'avatarColor']) {
        if (!Object.hasOwn(values, key))
            continue;
        const value = values[key];
        if (typeof value !== 'string' || value.length > 1024 || /[\x00-\x1f\x7f]/.test(value))
            throw new Error('本地资料格式无效');
        if (key === 'avatarColor' && !/^#[a-f0-9]{6}$/i.test(value))
            throw new Error('头像颜色无效');
        next[key] = value.trim();
    }
    return next;
}
/** userData must come from the already verified client profile, never a renderer argument. */
function createClientLocalProfile(userData) {
    const file = node_path_1.default.join(userData, 'local-profile.json');
    function checkRoot() {
        if (!node_path_1.default.isAbsolute(userData) ||
            node_fs_1.default.realpathSync(userData) !== userData ||
            !node_fs_1.default.lstatSync(userData).isDirectory())
            throw new Error('本地资料目录无效');
    }
    function read() {
        checkRoot();
        let fd;
        try {
            fd = node_fs_1.default.openSync(file, node_fs_1.default.constants.O_RDONLY | (node_fs_1.default.constants.O_NOFOLLOW ?? 0));
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return { ...exports.EMPTY_LOCAL_PROFILE };
            throw new Error('本地资料无法读取');
        }
        try {
            const stat = node_fs_1.default.fstatSync(fd);
            if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384 || node_fs_1.default.realpathSync(file) !== file)
                throw new Error('本地资料文件无效');
            const bytes = Buffer.alloc(16385);
            const length = node_fs_1.default.readSync(fd, bytes, 0, bytes.length, 0);
            if (length > 16384)
                throw new Error('本地资料文件无效');
            const stored = JSON.parse(bytes.subarray(0, length).toString('utf8'));
            if (!stored ||
                typeof stored !== 'object' ||
                stored.schemaVersion !== 1)
                throw new Error('本地资料版本无效');
            return patchProfile({ ...exports.EMPTY_LOCAL_PROFILE }, stored.profile);
        }
        finally {
            node_fs_1.default.closeSync(fd);
        }
    }
    return {
        read,
        update(input) {
            const next = patchProfile(read(), input);
            const temporary = node_path_1.default.join(userData, `.local-profile-${(0, node_crypto_1.randomUUID)()}.tmp`);
            let created = false;
            try {
                const fd = node_fs_1.default.openSync(temporary, 'wx', 0o600);
                created = true;
                try {
                    node_fs_1.default.writeFileSync(fd, JSON.stringify({ schemaVersion: 1, profile: next }) + '\n');
                }
                finally {
                    node_fs_1.default.closeSync(fd);
                }
                checkRoot();
                node_fs_1.default.renameSync(temporary, file);
            }
            finally {
                if (created)
                    node_fs_1.default.rmSync(temporary, { force: true });
            }
            return { ...next };
        },
    };
}
//# sourceMappingURL=localProfile.js.map