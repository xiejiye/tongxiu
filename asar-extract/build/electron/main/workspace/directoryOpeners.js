"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getArtifactFileOpenerDefinitions = exports.getDirectoryOpenerDefinitions = void 0;
exports.listDirectoryOpeners = listDirectoryOpeners;
exports.listArtifactFileOpeners = listArtifactFileOpeners;
exports.getDirectoryOpenerArguments = getDirectoryOpenerArguments;
exports.getWorkspaceOpenerTargetPath = getWorkspaceOpenerTargetPath;
exports.openDirectoryWithOpener = openDirectoryWithOpener;
exports.openArtifactFileWithOpener = openArtifactFileWithOpener;
const node_child_process_1 = require("node:child_process");
const promises_1 = require("node:fs/promises");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const node_util_1 = require("node:util");
const electron_1 = require("electron");
const directoryOpenerCatalog_1 = require("./directoryOpenerCatalog");
Object.defineProperty(exports, "getDirectoryOpenerDefinitions", { enumerable: true, get: function () { return directoryOpenerCatalog_1.getDirectoryOpenerDefinitions; } });
Object.defineProperty(exports, "getArtifactFileOpenerDefinitions", { enumerable: true, get: function () { return directoryOpenerCatalog_1.getArtifactFileOpenerDefinitions; } });
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
async function exists(candidate) {
    return (0, promises_1.access)(candidate)
        .then(() => true)
        .catch(() => false);
}
function macAppCandidates(appName) {
    const home = process.env.HOME;
    return [
        `/Applications/${appName}.app`,
        `/System/Applications/${appName}.app`,
        `/System/Applications/Utilities/${appName}.app`,
        ...(home ? [(0, node_path_1.join)(home, 'Applications', `${appName}.app`)] : []),
    ];
}
async function checkMacApp(appName) {
    const candidates = macAppCandidates(appName);
    if ((await Promise.all(candidates.map(exists))).some(Boolean))
        return true;
    return execFileAsync('/usr/bin/open', ['-Ra', appName], { timeout: 3000 })
        .then(() => true)
        .catch(() => false);
}
async function artifactOpenerIconDataUrl(definition, platform) {
    const iconPath = platform === 'darwin' && definition.macAppName
        ? (await Promise.all(macAppCandidates(definition.macAppName).map(async (candidate) => (await exists(candidate)) ? candidate : null))).find(Boolean)
        : platform === 'win32'
            ? await resolveExecutable(definition, platform)
            : null;
    if (!iconPath)
        return null;
    try {
        if (platform === 'darwin') {
            const { stdout } = await execFileAsync('/usr/bin/plutil', [
                '-extract',
                'CFBundleIconFile',
                'raw',
                '-o',
                '-',
                (0, node_path_1.join)(iconPath, 'Contents', 'Info.plist'),
            ], { timeout: 3000 });
            const iconName = (0, node_path_1.basename)(stdout.toString().trim());
            if (!iconName || iconName === '.')
                return null;
            const iconFile = iconName.toLowerCase().endsWith('.icns') ? iconName : `${iconName}.icns`;
            const resourcePath = (0, node_path_1.join)(iconPath, 'Contents', 'Resources', iconFile);
            const temporaryDirectory = await (0, promises_1.mkdtemp)((0, node_path_1.join)((0, node_os_1.tmpdir)(), 'raccoon-opener-icon-'));
            try {
                const outputPath = (0, node_path_1.join)(temporaryDirectory, 'icon.png');
                await execFileAsync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '32', resourcePath, '--out', outputPath], { timeout: 3000 });
                const png = await (0, promises_1.readFile)(outputPath);
                if (png.length > 49_152 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
                    return null;
                return `data:image/png;base64,${png.toString('base64')}`;
            }
            finally {
                await (0, promises_1.rm)(temporaryDirectory, { recursive: true, force: true });
            }
        }
        const icon = await electron_1.app.getFileIcon(iconPath, { size: 'small' });
        if (icon.isEmpty())
            return null;
        const dataUrl = icon.toDataURL();
        return dataUrl.startsWith('data:image/png;base64,') && dataUrl.length <= 65_536
            ? dataUrl
            : null;
    }
    catch {
        return null;
    }
}
function normalizeExecutableKey(value) {
    return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}
async function resolveWindowsCommandShim(candidate) {
    if (!/\.(cmd|bat)$/i.test(candidate))
        return null;
    const content = await (0, promises_1.readFile)(candidate, 'utf8').catch(() => '');
    const tokens = content.split('"').map(value => value.trim());
    for (const token of tokens) {
        if (!/\.exe(?:\s|$)/i.test(token))
            continue;
        const executableToken = token.slice(0, token.toLowerCase().indexOf('.exe') + 4);
        const dp0Index = executableToken.toLowerCase().indexOf('%~dp0');
        const resolved = dp0Index >= 0
            ? executableToken
                .slice(dp0Index + 5)
                .replace(/[\\/]+/g, '\\')
                .split('\\')
                .filter(part => part && part !== '.')
                .reduce((current, part) => (part === '..' ? (0, node_path_1.dirname)(current) : (0, node_path_1.join)(current, part)), (0, node_path_1.dirname)(candidate))
            : executableToken;
        if (await exists(resolved))
            return resolved;
    }
    const key = normalizeExecutableKey((0, node_path_1.basename)(candidate).replace(/\.(cmd|bat)$/i, ''));
    const directories = [
        (0, node_path_1.dirname)(candidate),
        (0, node_path_1.dirname)((0, node_path_1.dirname)(candidate)),
        (0, node_path_1.dirname)((0, node_path_1.dirname)((0, node_path_1.dirname)(candidate))),
    ];
    for (const directory of directories) {
        const entries = await (0, promises_1.readdir)(directory).catch(() => []);
        const match = entries.find(entry => {
            if ((0, node_path_1.extname)(entry).toLowerCase() !== '.exe')
                return false;
            const name = normalizeExecutableKey(entry.replace(/\.exe$/i, ''));
            return name.includes(key) || key.includes(name);
        });
        if (match)
            return (0, node_path_1.join)(directory, match);
    }
    return null;
}
async function resolveWindowsExecutable(name) {
    const output = await execFileAsync('where.exe', [name], { timeout: 3000, windowsHide: true })
        .then(result => result.stdout.toString())
        .catch(() => '');
    const candidates = output
        .split(/\r?\n/)
        .map(value => value.trim())
        .filter(Boolean);
    const executable = candidates.find(candidate => (0, node_path_1.extname)(candidate).toLowerCase() === '.exe');
    if (executable)
        return executable;
    for (const candidate of candidates) {
        const resolved = await resolveWindowsCommandShim(candidate);
        if (resolved)
            return resolved;
    }
    return null;
}
async function resolveExecutable(definition, platform = process.platform) {
    if (platform === 'darwin')
        return definition.macAppName || null;
    for (const name of definition.executableNames || []) {
        if (platform === 'win32') {
            const resolved = await resolveWindowsExecutable(name);
            if (resolved)
                return resolved;
            continue;
        }
        const resolved = await execFileAsync('/usr/bin/which', [name], { timeout: 3000 })
            .then(result => result.stdout.toString().split(/\r?\n/)[0]?.trim() || null)
            .catch(() => null);
        if (resolved)
            return resolved;
    }
    if (platform === 'win32') {
        const installRoots = [
            process.env.ProgramFiles,
            process.env['ProgramFiles(x86)'],
            process.env.LOCALAPPDATA,
        ].filter((value) => Boolean(value));
        for (const root of installRoots) {
            for (const subpath of definition.windowsInstallSubpaths || []) {
                const candidate = (0, node_path_1.join)(root, ...subpath);
                if (await exists(candidate))
                    return candidate;
            }
        }
    }
    return null;
}
async function isDirectoryOpenerAvailable(definition, platform = process.platform) {
    if (definition.id === 'system')
        return true;
    if (platform === 'darwin') {
        return definition.macAppName ? checkMacApp(definition.macAppName) : false;
    }
    return Boolean(await resolveExecutable(definition, platform));
}
async function listDirectoryOpeners(platform = process.platform) {
    const definitions = (0, directoryOpenerCatalog_1.getDirectoryOpenerDefinitions)(platform);
    const availability = await Promise.all(definitions.map(definition => isDirectoryOpenerAvailable(definition, platform)));
    return {
        platform,
        openers: definitions
            .filter((_definition, index) => availability[index])
            .map(({ id, label, kind }) => ({ id, label, kind })),
    };
}
async function listArtifactFileOpeners(filePath, platform = process.platform) {
    const definitions = (0, directoryOpenerCatalog_1.getArtifactFileOpenerDefinitions)(filePath, platform);
    const availability = await Promise.all(definitions.map(definition => definition.kind === 'system' ? true : isDirectoryOpenerAvailable(definition, platform)));
    const openers = await Promise.all(definitions
        .filter((_definition, index) => availability[index])
        .map(async (definition) => {
        const { id, label, kind } = definition;
        const iconDataUrl = kind === 'system' ? null : await artifactOpenerIconDataUrl(definition, platform);
        return iconDataUrl ? { id, label, kind, iconDataUrl } : { id, label, kind };
    }));
    return { openers };
}
function getDirectoryOpenerArguments(openerId, directory, executable = '', platform = process.platform) {
    if (platform === 'darwin')
        return ['-a', executable, directory];
    if (openerId === 'windows-terminal')
        return ['-d', directory];
    if (openerId === 'powershell') {
        const literalPath = `'${directory.replace(/'/g, "''")}'`;
        return ['-NoExit', '-Command', `Set-Location -LiteralPath ${literalPath}`];
    }
    if (openerId === 'terminal') {
        const name = executable.toLowerCase();
        if (name.includes('konsole'))
            return ['--workdir', directory];
        return [`--working-directory=${directory}`];
    }
    return [directory];
}
function getWorkspaceOpenerTargetPath(targetPath, targetIsFile, openerKind) {
    return targetIsFile && openerKind === 'terminal' ? (0, node_path_1.dirname)(targetPath) : targetPath;
}
function launchDetached(command, args, showConsole) {
    return new Promise((resolve, reject) => {
        const child = (0, node_child_process_1.spawn)(command, args, {
            detached: true,
            stdio: 'ignore',
            windowsHide: !showConsole,
        });
        child.once('error', reject);
        child.once('spawn', () => {
            child.unref();
            resolve();
        });
    });
}
async function openDirectoryWithOpener(params, beforeOpen) {
    try {
        const requestedPath = typeof params?.path === 'string' ? params.path : '';
        if (!requestedPath.trim())
            return { success: false, error: 'Invalid workspace target path' };
        const info = await (0, promises_1.stat)(requestedPath).catch(() => null);
        if (!info)
            return { success: false, error: 'Workspace target does not exist' };
        const definition = (0, directoryOpenerCatalog_1.getDirectoryOpenerDefinitions)().find(item => item.id === params?.openerId);
        if (!definition)
            return { success: false, error: 'Unsupported directory opener' };
        if (definition.id === 'system') {
            await beforeOpen?.();
            if (info.isFile()) {
                electron_1.shell.showItemInFolder(requestedPath);
                return { success: true };
            }
            const error = await electron_1.shell.openPath(requestedPath);
            return error ? { success: false, error } : { success: true };
        }
        const executable = await resolveExecutable(definition);
        if (!executable)
            return { success: false, error: `${definition.label} is not installed` };
        const targetPath = getWorkspaceOpenerTargetPath(requestedPath, info.isFile(), definition.kind);
        const command = process.platform === 'darwin' ? '/usr/bin/open' : executable;
        const args = getDirectoryOpenerArguments(definition.id, targetPath, executable, process.platform);
        await beforeOpen?.();
        await launchDetached(command, args, definition.kind === 'terminal');
        return { success: true };
    }
    catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}
async function openArtifactFileWithOpener(params, beforeOpen) {
    try {
        const filePath = typeof params?.path === 'string' ? params.path : '';
        if (!filePath.trim())
            return { success: false, error: 'Invalid artifact file path' };
        const info = await (0, promises_1.stat)(filePath).catch(() => null);
        if (!info?.isFile())
            return { success: false, error: 'Artifact file does not exist' };
        const definition = (0, directoryOpenerCatalog_1.getArtifactFileOpenerDefinitions)(filePath).find(item => item.id === params?.openerId);
        if (!definition)
            return { success: false, error: 'Unsupported artifact file opener' };
        if (definition.kind === 'system') {
            await beforeOpen?.();
            const error = await electron_1.shell.openPath(filePath);
            return error ? { success: false, error } : { success: true };
        }
        if (definition.kind === 'editor') {
            return openDirectoryWithOpener({ path: filePath, openerId: definition.id }, beforeOpen);
        }
        if (!(await isDirectoryOpenerAvailable(definition))) {
            return { success: false, error: `${definition.label} is not installed` };
        }
        const executable = await resolveExecutable(definition);
        if (!executable)
            return { success: false, error: `${definition.label} is not installed` };
        const command = process.platform === 'darwin' ? '/usr/bin/open' : executable;
        const args = process.platform === 'darwin' ? ['-a', executable, filePath] : [filePath];
        await beforeOpen?.();
        await launchDetached(command, args, false);
        return { success: true };
    }
    catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}
//# sourceMappingURL=directoryOpeners.js.map