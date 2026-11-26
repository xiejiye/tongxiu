"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */
// 同一份校验用于发布工具和客户端，避免资源索引的生产、消费规则漂移。
const { createHash } = require('node:crypto');
const CLI_IDENTITIES = {
    lark: { npmPackage: '@larksuite/cli', binaryName: 'lark-cli' },
    wecom: { npmPackage: '@wecom/cli', binaryName: 'wecom-cli' },
    dingtalk: { npmPackage: 'dingtalk-workspace-cli', binaryName: 'dws' },
    tmeet: { npmPackage: '@tencentcloud/tmeet', binaryName: 'tmeet' },
    kdocs: { npmPackage: 'kdocs-cli', binaryName: 'kdocs-cli' },
};
function requireValue(ok) {
    if (!ok)
        throw new Error('RUNTIME_RESOURCE_INVALID_INDEX');
}
function safeSegment(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/.test(value);
}
function safePath(value) {
    return (typeof value === 'string' &&
        value.length < 1024 &&
        value
            .split('/')
            .every(part => /^[@a-zA-Z0-9_+.-]+$/.test(part) && part !== '.' && part !== '..'));
}
function validateResourceIndex(index, indexVersion) {
    requireValue(index?.schemaVersion === 2 && safeSegment(index.indexVersion));
    requireValue(index.indexVersion === indexVersion);
    requireValue(Array.isArray(index.artifacts) && index.artifacts.length > 0 && index.artifacts.length <= 2000);
    const paths = new Set();
    const cliKeys = new Set();
    const componentKeys = new Set();
    let cuaVersion;
    for (const item of index.artifacts) {
        requireValue(safePath(item.path) && item.path.startsWith('agent-resources/'));
        requireValue(!paths.has(item.path));
        paths.add(item.path);
        requireValue(typeof item.kind === 'string' && /^[a-z0-9-]+$/.test(item.kind));
        requireValue(item.version === null || safeSegment(item.version));
        requireValue(Array.isArray(item.platforms) && item.platforms.every(safeSegment));
        if ([
            'libreoffice',
            'poppler',
            'node',
            'python',
            'portable-git',
            'hyperframes-runtime',
            'python-offline-dependencies',
            'node-offline-dependencies',
            'cua-driver',
        ].includes(item.kind)) {
            requireValue(safeSegment(item.version) && item.platforms.length > 0);
            for (const target of item.platforms) {
                const key = `${item.kind}/${target}`;
                requireValue(!componentKeys.has(key));
                componentKeys.add(key);
            }
        }
        if ([
            'office-cli-runtime',
            'hyperframes-runtime',
            'python-offline-dependencies',
            'node-offline-dependencies',
        ].includes(item.kind))
            requireValue(item.format === 'zip');
        requireValue(/^[a-f0-9]{64}$/.test(item.sha256));
        if (item.contentSha256 !== undefined)
            requireValue(/^[a-f0-9]{64}$/.test(item.contentSha256));
        requireValue(Number.isSafeInteger(item.sizeBytes) && item.sizeBytes > 0 && item.sizeBytes <= 4 * 1024 ** 3);
        if (item.downloadPath !== undefined)
            requireValue(safePath(item.downloadPath));
        if (item.format === 'zip') {
            requireValue(Number.isSafeInteger(item.unpackedBytes) &&
                item.unpackedBytes > 0 &&
                item.unpackedBytes <= 8 * 1024 ** 3);
            requireValue(Number.isSafeInteger(item.maxFileBytes) &&
                item.maxFileBytes > 0 &&
                item.maxFileBytes <= item.unpackedBytes);
            requireValue(Number.isSafeInteger(item.entryCount) && item.entryCount > 0 && item.entryCount <= 100000);
        }
        if (['libreoffice', 'poppler'].includes(item.kind)) {
            requireValue(item.format === 'zip' && item.platforms.length === 1 && item.native);
            requireValue(safePath(item.native.entryPath) && /^[a-f0-9]{64}$/.test(item.native.contentSha256));
            requireValue(safeSegment(item.native.upstreamVersion) && typeof item.native.minimumSystem === 'string');
            requireValue(!item.assembly && !item.sourceUrl && !item.candidateSourceUrls);
        }
        if (item.kind === 'cua-driver') {
            requireValue(/^\d+\.\d+\.\d+$/.test(item.version));
            requireValue(cuaVersion === undefined || cuaVersion === item.version);
            cuaVersion = item.version;
            requireValue(item.sizeBytes <= 200 * 1024 ** 2);
            requireValue(item.platforms.every(target => [
                'darwin-arm64',
                'darwin-x64',
                'win32-arm64',
                'win32-x64',
                'linux-arm64',
                'linux-x64',
            ].includes(target)));
            const windows = item.platforms[0].startsWith('win32-');
            requireValue(item.platforms.every(target => target.startsWith('win32-') === windows));
            requireValue(item.format === (windows ? 'zip' : 'tar.gz'));
            requireValue(item.path.startsWith(`agent-resources/computer-use/cua-driver-rs-v${item.version}/`));
            requireValue(!item.assembly && !item.candidateSourceUrls);
            requireValue(typeof item.sourceUrl === 'string');
            const source = new URL(item.sourceUrl);
            requireValue(source.protocol === 'https:' &&
                !source.username &&
                !source.password &&
                !source.search &&
                !source.hash);
        }
        if (item.kind === 'office-cli-runtime') {
            const identity = Object.hasOwn(CLI_IDENTITIES, item.id) && CLI_IDENTITIES[item.id];
            requireValue(identity &&
                identity.npmPackage === item.npmPackage &&
                identity.binaryName === item.binaryName);
            requireValue(safeSegment(item.resourceVersion) &&
                item.platforms.length === 1 &&
                item.target === item.platforms[0]);
            const key = `${item.id}/${item.target}`;
            requireValue(!cliKeys.has(key));
            cliKeys.add(key);
            requireValue([item.entryPath, item.nativePath, item.skillsDir].every(safePath));
            requireValue(Array.isArray(item.requiredFiles) && item.requiredFiles.every(safePath));
            requireValue(item.requiredFiles.includes(item.entryPath) && item.requiredFiles.includes(item.nativePath));
            requireValue(item.requiredFiles.some(file => file.startsWith(`${item.skillsDir}/`)));
            if (item.contentFiles !== undefined) {
                requireValue(Array.isArray(item.contentFiles) &&
                    item.contentFiles.length > 0 &&
                    item.contentFiles.length <= 10000);
                const names = new Set();
                for (const file of item.contentFiles) {
                    requireValue(safePath(file.path) && !names.has(file.path));
                    names.add(file.path);
                    requireValue(/^[a-f0-9]{64}$/.test(file.sha256) &&
                        Number.isSafeInteger(file.sizeBytes) &&
                        file.sizeBytes >= 0 &&
                        file.sizeBytes <= item.maxFileBytes);
                    requireValue(Number.isInteger(file.mode) && file.mode >= 0 && file.mode <= 0o777);
                }
                requireValue(item.requiredFiles.every(name => names.has(name)));
                requireValue(createHash('sha256').update(JSON.stringify(item.contentFiles)).digest('hex') ===
                    item.contentSha256);
            }
        }
        if (item.assembly !== undefined)
            validateRuntimeAssembly(item);
    }
    if (index.cliUpstream !== undefined)
        validateCliUpstream(index);
    return index;
}
function validateRuntimeAssembly(resource) {
    const recipe = resource.assembly;
    requireValue(resource.format === 'zip' && ['python-wheels', 'npm-tree'].includes(recipe.kind));
    requireValue(/^[a-f0-9]{64}$/.test(recipe.contentSha256));
    requireValue(recipe.inlineFiles &&
        typeof recipe.inlineFiles === 'object' &&
        !Array.isArray(recipe.inlineFiles));
    const destination = name => safePath(name) && !['.resource-receipt.json', '.provision-complete'].includes(name);
    for (const [name, text] of Object.entries(recipe.inlineFiles))
        requireValue(destination(name) && typeof text === 'string' && Buffer.byteLength(text) <= 256 * 1024);
    requireValue(Array.isArray(recipe.downloads) && recipe.downloads.length <= 1000);
    for (const item of recipe.downloads) {
        requireValue(destination(item.path) &&
            /^[a-f0-9]{64}$/.test(item.sha256) &&
            Number.isSafeInteger(item.sizeBytes) &&
            item.sizeBytes > 0 &&
            item.sizeBytes <= resource.maxFileBytes);
        requireValue(Array.isArray(item.urls) && item.urls.length > 0);
        for (const value of item.urls) {
            const url = new URL(value);
            requireValue(url.protocol === 'https:' && !url.username && !url.password && !url.hash);
        }
    }
    requireValue(Array.isArray(recipe.archives) && recipe.archives.length <= 200);
    validateCliUpstream({
        artifacts: [],
        cliUpstream: {
            schemaVersion: 1,
            files: {},
            sources: Object.fromEntries(recipe.archives.map((item, index) => [index, item.source])),
        },
    });
    for (const item of recipe.archives) {
        requireValue(!item.source.parent);
        if (item.entries) {
            requireValue(Array.isArray(item.entries) && item.entries.length > 0 && item.entries.length <= 100);
            for (const entry of item.entries)
                requireValue(safePath(entry.from) && destination(entry.to) && typeof entry.executable === 'boolean');
        }
        else
            requireValue(typeof item.prefix === 'string' &&
                item.prefix.endsWith('/') &&
                // DefinitelyTyped 的 npm 归档根目录可能是 “node v22.20/”。前缀只用于读取。
                safePath(item.prefix.slice(0, -1).replace(/ /g, '_')) &&
                destination(item.destination));
    }
    requireValue(Array.isArray(recipe.copies) && recipe.copies.length <= 100);
    for (const item of recipe.copies)
        requireValue(safePath(item.from) && destination(item.to));
}
function validateCliUpstream(index) {
    const catalog = index.cliUpstream;
    requireValue(catalog?.schemaVersion === 1 && catalog.sources && catalog.files);
    const sources = Object.entries(catalog.sources);
    requireValue(sources.length <= 200);
    for (const [id, source] of sources) {
        requireValue(['zip', 'tar.gz'].includes(source.format) && /^[a-f0-9]{64}$/.test(source.sha256));
        requireValue(Number.isSafeInteger(source.sizeBytes) &&
            source.sizeBytes > 0 &&
            source.sizeBytes <= 1024 ** 3);
        requireValue(Number.isSafeInteger(source.unpackedBytes) &&
            source.unpackedBytes > 0 &&
            source.unpackedBytes <= 4 * 1024 ** 3);
        requireValue(Number.isSafeInteger(source.maxFileBytes) &&
            source.maxFileBytes > 0 &&
            source.maxFileBytes <= source.unpackedBytes);
        requireValue(Number.isSafeInteger(source.entryCount) &&
            source.entryCount > 0 &&
            source.entryCount <= 100000);
        requireValue(Array.isArray(source.urls));
        for (const value of source.urls) {
            const url = new URL(value);
            requireValue(url.protocol === 'https:' && !url.username && !url.password && !url.hash);
        }
        if (source.parent) {
            requireValue(Object.hasOwn(catalog.sources, source.parent) && safePath(source.member));
            const visited = new Set([id]);
            let parent = source.parent;
            while (parent) {
                requireValue(!visited.has(parent) && Object.hasOwn(catalog.sources, parent));
                visited.add(parent);
                parent = catalog.sources[parent].parent;
            }
        }
        else
            requireValue(source.urls.length > 0);
    }
    for (const [sha, recipe] of Object.entries(catalog.files)) {
        requireValue(/^[a-f0-9]{64}$/.test(sha));
        if (recipe.text !== undefined)
            requireValue(typeof recipe.text === 'string' &&
                Buffer.byteLength(recipe.text) <= 8192 &&
                recipe.source === undefined);
        else
            requireValue(Object.hasOwn(catalog.sources, recipe.source) &&
                typeof recipe.entry === 'string' &&
                safePath(recipe.entry.replace(/^\.\//, '')));
        if (recipe.patches) {
            requireValue(Array.isArray(recipe.patches) && recipe.patches.length <= 1000);
            let end = 0;
            for (const patch of recipe.patches) {
                requireValue(Number.isSafeInteger(patch.offset) &&
                    patch.offset >= end &&
                    Number.isSafeInteger(patch.remove) &&
                    patch.remove >= 0 &&
                    typeof patch.insert === 'string' &&
                    /^[A-Za-z0-9+/]*={0,2}$/.test(patch.insert));
                end = patch.offset + patch.remove;
            }
        }
    }
    for (const resource of index.artifacts.filter(item => item.kind === 'office-cli-runtime')) {
        requireValue(resource.contentFiles?.every(file => Object.hasOwn(catalog.files, file.sha256)));
    }
}
module.exports = { CLI_IDENTITIES, safeSegment, safePath, validateResourceIndex };
//# sourceMappingURL=runtimeResourceSchema.js.map