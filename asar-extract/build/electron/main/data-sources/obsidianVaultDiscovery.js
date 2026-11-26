"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDefaultObsidianConfigPaths = getDefaultObsidianConfigPaths;
exports.discoverObsidianVaults = discoverObsidianVaults;
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const DEFAULT_MAX_RESULTS = 20;
function uniquePaths(paths) {
    const seen = new Set();
    const result = [];
    for (const candidate of paths) {
        const resolved = path_1.default.resolve(candidate);
        if (seen.has(resolved))
            continue;
        seen.add(resolved);
        result.push(resolved);
    }
    return result;
}
function getDefaultObsidianConfigPaths({ homeDir = os_1.default.homedir(), platform = process.platform, appData = process.env.APPDATA, xdgConfigHome = process.env.XDG_CONFIG_HOME, } = {}) {
    if (platform === 'darwin') {
        return [path_1.default.join(homeDir, 'Library', 'Application Support', 'obsidian', 'obsidian.json')];
    }
    if (platform === 'win32') {
        return [
            path_1.default.join(appData || path_1.default.join(homeDir, 'AppData', 'Roaming'), 'obsidian', 'obsidian.json'),
        ];
    }
    return [
        path_1.default.join(xdgConfigHome || path_1.default.join(homeDir, '.config'), 'obsidian', 'obsidian.json'),
    ];
}
async function isDirectory(targetPath) {
    try {
        const stat = await promises_1.default.stat(targetPath);
        return stat.isDirectory();
    }
    catch {
        return false;
    }
}
async function isObsidianVaultRoot(candidatePath) {
    return isDirectory(path_1.default.join(candidatePath, '.obsidian'));
}
function getConfiguredVaultPathsFromObject(value) {
    if (!value || typeof value !== 'object')
        return [];
    const vaults = value.vaults;
    if (!vaults || typeof vaults !== 'object')
        return [];
    return Object.values(vaults)
        .map(vault => {
        if (!vault || typeof vault !== 'object')
            return '';
        return String(vault.path || '').trim();
    })
        .filter(Boolean);
}
async function readConfiguredVaultPaths(configPath) {
    try {
        const content = await promises_1.default.readFile(configPath, 'utf8');
        return getConfiguredVaultPathsFromObject(JSON.parse(content));
    }
    catch {
        return [];
    }
}
function sortVaults(vaults) {
    return vaults.sort((a, b) => {
        const nameCompare = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        if (nameCompare !== 0)
            return nameCompare;
        return a.path.localeCompare(b.path, undefined, { sensitivity: 'base' });
    });
}
async function discoverObsidianVaults(options = {}) {
    const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;
    const vaults = [];
    const addVault = (vaultPath) => {
        const resolved = path_1.default.resolve(vaultPath);
        if (vaults.some(vault => vault.path === resolved))
            return;
        vaults.push({
            name: path_1.default.basename(resolved) || 'Obsidian Vault',
            path: resolved,
        });
    };
    const configuredVaultPaths = [];
    for (const configPath of options.configPaths || getDefaultObsidianConfigPaths()) {
        configuredVaultPaths.push(...(await readConfiguredVaultPaths(configPath)));
    }
    for (const configuredPath of uniquePaths(configuredVaultPaths)) {
        if (vaults.length >= maxResults)
            break;
        if (await isObsidianVaultRoot(configuredPath)) {
            addVault(configuredPath);
        }
    }
    if (vaults.length > 0) {
        return sortVaults(vaults);
    }
    return [];
}
//# sourceMappingURL=obsidianVaultDiscovery.js.map