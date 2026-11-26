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
exports.normalizeInstalledAppNames = normalizeInstalledAppNames;
exports.parseDesktopAppName = parseDesktopAppName;
exports.resolveInstalledAppRoots = resolveInstalledAppRoots;
exports.collectInstalledAppNames = collectInstalledAppNames;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
function normalizeInstalledAppNames(values) {
    return [
        ...new Set(values
            .filter((value) => typeof value === 'string')
            .map(value => value
            .replace(/\.(app|lnk)$/i, '')
            .split('')
            .map(char => (char.charCodeAt(0) < 32 ? ' ' : char))
            .join('')
            .trim())
            .filter(value => value.length > 0 && value.length <= 120)),
    ]
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 200);
}
function parseDesktopAppName(content) {
    const section = content.split('[Desktop Entry]')[1]?.split(/^\[/m)[0];
    if (!section || /^(?:Hidden|NoDisplay)=true\s*$/m.test(section))
        return;
    return /^Name=(.+)$/m.exec(section)?.[1]?.trim();
}
function resolveInstalledAppRoots(platform, home, env = {}) {
    if (platform === 'darwin')
        return ['/Applications', path.join(home, 'Applications')];
    if (platform !== 'linux')
        return [];
    const dataHome = env.XDG_DATA_HOME && path.posix.isAbsolute(env.XDG_DATA_HOME)
        ? env.XDG_DATA_HOME
        : path.join(home, '.local', 'share');
    const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share')
        .split(':')
        .filter(root => path.posix.isAbsolute(root));
    return [...new Set([dataHome, ...dataDirs].map(root => path.join(root, 'applications')))];
}
async function collectInstalledAppNames(options = {}) {
    const platform = options.platform ?? process.platform;
    const home = options.homeDir ?? os.homedir();
    const values = [];
    if (platform === 'win32') {
        // Read display names only, never registry credentials or per-app user data.
        const script = "$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*') | ForEach-Object { Get-ItemProperty $_ } | Select-Object -ExpandProperty DisplayName -Unique | ConvertTo-Json -Compress";
        return new Promise(resolve => {
            (0, node_child_process_1.execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 5000, maxBuffer: 256_000, windowsHide: true, encoding: 'utf8' }, (_error, stdout) => {
                try {
                    const parsed = JSON.parse(stdout.replace(/^\uFEFF/, ''));
                    resolve(normalizeInstalledAppNames(Array.isArray(parsed) ? parsed : [parsed]));
                }
                catch {
                    resolve([]);
                }
            });
        });
    }
    const roots = options.roots ?? resolveInstalledAppRoots(platform, home, options.env ?? process.env);
    async function scan(root, depth) {
        try {
            const entries = (await fs.readdir(root, { withFileTypes: true }))
                .sort((a, b) => a.name.localeCompare(b.name))
                .slice(0, 500);
            for (const entry of entries) {
                try {
                    if (platform === 'darwin' && entry.isDirectory()) {
                        if (entry.name.endsWith('.app'))
                            values.push(entry.name);
                        else if (depth < 1)
                            await scan(path.join(root, entry.name), depth + 1);
                    }
                    else if (platform === 'linux' &&
                        (entry.isFile() || entry.isSymbolicLink()) &&
                        entry.name.endsWith('.desktop')) {
                        const file = path.join(root, entry.name);
                        const stat = await fs.stat(file);
                        if (!stat.isFile() || stat.size > 32_000)
                            continue;
                        const name = parseDesktopAppName(await fs.readFile(file, 'utf8'));
                        if (name)
                            values.push(name);
                    }
                }
                catch {
                    /* Skip one unreadable entry and keep the remaining applications. */
                }
            }
        }
        catch {
            /* A missing or unreadable app directory must not block onboarding. */
        }
    }
    await Promise.all(roots.map(root => scan(root, 0)));
    return normalizeInstalledAppNames(values);
}
//# sourceMappingURL=onboardingInstalledApps.js.map