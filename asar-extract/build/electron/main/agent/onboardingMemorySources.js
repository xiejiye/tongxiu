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
exports.collectOnboardingMemorySources = collectOnboardingMemorySources;
const fs = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const onboardingMemoryPaths_1 = require("./onboardingMemoryPaths");
const MAX_FILE_BYTES = 64_000;
const MAX_FILES_PER_SOURCE = 32;
const MAX_PROJECTS = 24;
async function directories(root) {
    try {
        const stat = await fs.lstat(root);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            return [];
        return (await fs.readdir(root, { withFileTypes: true }))
            .filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
            .map(entry => entry.name)
            .sort();
    }
    catch {
        return [];
    }
}
async function markdownNames(root, pattern) {
    try {
        const stat = await fs.lstat(root);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            return [];
        return (await fs.readdir(root, { withFileTypes: true }))
            .filter(entry => entry.isFile() && pattern.test(entry.name))
            .map(entry => entry.name)
            .sort()
            .slice(0, MAX_FILES_PER_SOURCE);
    }
    catch {
        return [];
    }
}
// Only read regular files within the declared source; never follow an imported link.
async function readFile(root, name) {
    const filePath = path.join(root, name);
    try {
        let parent = root;
        for (const segment of name.split(path.sep).slice(0, -1)) {
            parent = path.join(parent, segment);
            const stat = await fs.lstat(parent);
            if (!stat.isDirectory() || stat.isSymbolicLink())
                return null;
        }
        const stat = await fs.lstat(filePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size === 0)
            return null;
        const relative = path.relative(await fs.realpath(root), await fs.realpath(filePath));
        if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
            return null;
        const handle = await fs.open(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
        try {
            const opened = await handle.stat();
            if (!opened.isFile() ||
                opened.dev !== stat.dev ||
                opened.ino !== stat.ino ||
                opened.nlink !== 1)
                return null;
            const buffer = Buffer.alloc(MAX_FILE_BYTES);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
            const content = buffer.subarray(0, bytesRead).toString('utf8').trim();
            if (!content)
                return null;
            return {
                name,
                path: filePath,
                content: content + (stat.size > bytesRead ? '\n[文件过长，仅读取前部]' : ''),
            };
        }
        finally {
            await handle.close();
        }
    }
    catch {
        return null;
    }
}
async function collectOnboardingMemorySources(options = {}) {
    const home = options.homeDir ?? os.homedir();
    const env = options.env ?? process.env;
    const roots = (0, onboardingMemoryPaths_1.resolveOnboardingMemoryPaths)({
        homeDir: home,
        env,
        platform: options.platform ?? process.platform,
    });
    const sources = [];
    const seen = new Set();
    async function add(root, label, origin, names) {
        try {
            if ((await fs.lstat(root)).isSymbolicLink())
                return [];
            const canonical = await fs.realpath(root);
            if (seen.has(canonical))
                return [];
            seen.add(canonical);
        }
        catch {
            return [];
        }
        const files = (await Promise.all(names.slice(0, MAX_FILES_PER_SOURCE).map(name => readFile(root, name)))).filter((file) => file !== null);
        if (files.length)
            sources.push({
                label,
                origin,
                files,
                content: files.map(file => `### ${file.name}\n${file.content}`).join('\n\n'),
            });
        return files;
    }
    const clawFiles = ['MEMORY.md', 'USER.md', 'IDENTITY.md', 'SOUL.md'];
    for (const root of roots.openClawWorkspaces)
        await add(root, 'OpenClaw', 'openclaw', clawFiles);
    for (const claw of roots.openClawStateRoots) {
        for (const dir of (await directories(claw))
            .filter(name => /^workspace(?:-|$)/.test(name))
            .slice(0, MAX_PROJECTS)) {
            await add(path.join(claw, dir), `OpenClaw / ${dir}`, 'openclaw', clawFiles);
        }
    }
    const hermesFiles = [
        path.join('memories', 'MEMORY.md'),
        path.join('memories', 'USER.md'),
        'SOUL.md',
    ];
    for (const root of roots.hermesRoots) {
        await add(root, 'Hermes', 'hermes', hermesFiles);
        const profiles = path.join(root, 'profiles');
        for (const profile of (await directories(profiles)).slice(0, MAX_PROJECTS)) {
            await add(path.join(profiles, profile), `Hermes / ${profile}`, 'hermes', hermesFiles);
        }
    }
    for (const buddy of roots.workBuddyRoots) {
        await add(buddy, 'WorkBuddy', 'workbuddy', ['USER.md', 'MEMORY.md']);
        const primary = path.join(buddy, 'memory');
        const loaded = await add(primary, 'WorkBuddy / 账户记忆', 'workbuddy', await markdownNames(primary, /_memory\.md$/i));
        const accounts = new Set(loaded.map(file => file.name.replace(/_memory\.md$/i, '')));
        const legacy = path.join(buddy, 'memery');
        const names = (await markdownNames(legacy, /_memery\.md$/i)).filter(name => !accounts.has(name.replace(/_memery\.md$/i, '')));
        await add(legacy, 'WorkBuddy / 账户记忆', 'workbuddy', names);
    }
    await add(roots.qwenWorkRoot, '千问办公', 'qwenwork', ['USER.md', 'MEMORY.md']);
    await add(roots.qoderWorkRoot, 'QoderWork', 'qoderwork', ['USER.md', 'MEMORY.md']);
    for (const projects of roots.zcodeProjectRoots) {
        for (const project of (await directories(projects)).slice(0, MAX_PROJECTS)) {
            const root = path.join(projects, project, 'memory');
            const names = await markdownNames(root, /\.md$/i);
            await add(root, `ZCode / ${project}`, 'zcode', [
                'MEMORY.md',
                ...names.filter(name => name !== 'MEMORY.md'),
            ]);
        }
    }
    // DoubaoWork has no verified local memory-file contract. Do not scrape its
    // IndexedDB, credentials, conversation caches or sandbox as a substitute.
    return sources;
}
//# sourceMappingURL=onboardingMemorySources.js.map