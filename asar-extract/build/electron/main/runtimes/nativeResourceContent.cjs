"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */
// Shared by resource preparation and the native runtime installer; Skills ZIP rules stay separate.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
function nativePath(name) {
    return (typeof name === 'string' &&
        name.length > 0 &&
        name.length < 1024 &&
        !/[\\:]/.test(name) &&
        !Array.from(name).some(character => character.charCodeAt(0) < 32) &&
        !name.startsWith('/') &&
        name.split('/').every(part => part && part !== '.' && part !== '..'));
}
function inside(root, candidate) {
    const relative = path.relative(root, candidate);
    return (relative !== '' &&
        !relative.startsWith(`..${path.sep}`) &&
        relative !== '..' &&
        !path.isAbsolute(relative));
}
async function nativeTreeInfo(directory, signal, platform = process.platform) {
    const root = await fsp.realpath(directory);
    const records = [];
    async function walk(relative) {
        for (const entry of await fsp.readdir(path.join(root, relative), { withFileTypes: true })) {
            signal?.throwIfAborted();
            const name = relative ? `${relative}/${entry.name}` : entry.name;
            if (name === '.resource-receipt.json')
                continue;
            if (!nativePath(name))
                throw new Error('RENDER_RUNTIME_UNSAFE_PATH');
            const file = path.join(root, name);
            const stat = await fsp.lstat(file);
            if (entry.isDirectory())
                await walk(name);
            else if (entry.isSymbolicLink()) {
                const target = await fsp.readlink(file);
                if (path.isAbsolute(target) ||
                    !inside(root, path.resolve(path.dirname(file), target)) ||
                    !inside(root, await fsp.realpath(file)))
                    throw new Error(`RENDER_RUNTIME_UNSAFE_LINK: ${name} -> ${target}`);
                records.push({ path: name, type: 'symlink', target, size: Buffer.byteLength(target) });
            }
            else if (entry.isFile()) {
                const hash = createHash('sha256');
                for await (const chunk of fs.createReadStream(file)) {
                    signal?.throwIfAborted();
                    hash.update(chunk);
                }
                records.push({
                    path: name,
                    type: 'file',
                    size: stat.size,
                    // Windows 不保存 POSIX 执行位；制备机与安装端使用相同的内容摘要规则。
                    executable: platform !== 'win32' && Boolean(stat.mode & 0o111),
                    sha256: hash.digest('hex'),
                });
            }
            else
                throw new Error('RENDER_RUNTIME_SPECIAL_FILE');
        }
    }
    await walk('');
    records.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
    return {
        contentSha256: createHash('sha256').update(JSON.stringify(records)).digest('hex'),
        records,
    };
}
module.exports = { nativePath, inside, nativeTreeInfo };
//# sourceMappingURL=nativeResourceContent.cjs.map