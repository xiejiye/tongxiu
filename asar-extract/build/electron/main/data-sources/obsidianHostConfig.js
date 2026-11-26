"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getObsidianHostConfigPath = getObsidianHostConfigPath;
exports.readObsidianHostConfigSync = readObsidianHostConfigSync;
exports.restoreObsidianHostConfig = restoreObsidianHostConfig;
exports.enableObsidianHostConfig = enableObsidianHostConfig;
exports.disableObsidianHostConfig = disableObsidianHostConfig;
exports.buildObsidianEnvContextFromConfig = buildObsidianEnvContextFromConfig;
exports.augmentEnvWithObsidianCli = augmentEnvWithObsidianCli;
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const BOX_AGENT_CONFIG_DIR = process.env.BOX_AGENT_CONFIG_DIR || path_1.default.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(os_1.default.homedir()), 'config');
const OBSIDIAN_CONFIG_PATH = path_1.default.join(BOX_AGENT_CONFIG_DIR, 'obsidian.json');
function safeAbsolutePath(value) {
    const candidate = String(value || '').trim();
    if (!candidate || !path_1.default.isAbsolute(candidate) || /[\n\r\t`]/.test(candidate)) {
        return '';
    }
    return candidate;
}
function getObsidianHostConfigPath() {
    return OBSIDIAN_CONFIG_PATH;
}
function readObsidianHostConfigSync() {
    try {
        const parsed = JSON.parse(fs_1.default.readFileSync(OBSIDIAN_CONFIG_PATH, 'utf8'));
        if (!parsed || typeof parsed !== 'object')
            return null;
        return {
            enabled: parsed.enabled === true,
            source_id: String(parsed.source_id || ''),
            vault_name: String(parsed.vault_name || ''),
            vault_path: safeAbsolutePath(parsed.vault_path),
            cli_path: safeAbsolutePath(parsed.cli_path),
            cli_available: parsed.cli_available === true,
            app_running: typeof parsed.app_running === 'boolean' ? parsed.app_running : null,
            updated_at: String(parsed.updated_at || ''),
        };
    }
    catch {
        return null;
    }
}
async function writeObsidianHostConfig(config) {
    const existing = readObsidianHostConfigSync();
    if (existing &&
        existing.enabled === config.enabled &&
        existing.source_id === config.source_id &&
        existing.vault_name === config.vault_name &&
        existing.vault_path === config.vault_path &&
        existing.cli_path === config.cli_path &&
        existing.cli_available === config.cli_available &&
        existing.app_running === config.app_running) {
        return existing;
    }
    await promises_1.default.mkdir(BOX_AGENT_CONFIG_DIR, { recursive: true });
    await promises_1.default.writeFile(OBSIDIAN_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    return config;
}
/** Restore the exact persisted state after a failed live-runtime transition. */
async function restoreObsidianHostConfig(config) {
    if (!config) {
        await promises_1.default.rm(OBSIDIAN_CONFIG_PATH, { force: true });
        return null;
    }
    return writeObsidianHostConfig(config);
}
async function enableObsidianHostConfig(source, cliStatus) {
    return writeObsidianHostConfig({
        enabled: true,
        source_id: source.id,
        vault_name: source.name,
        vault_path: safeAbsolutePath(source.rootPath),
        cli_path: cliStatus?.available ? safeAbsolutePath(cliStatus.executablePath) : '',
        cli_available: cliStatus?.available === true,
        app_running: typeof cliStatus?.appRunning === 'boolean' ? cliStatus.appRunning : null,
        updated_at: new Date().toISOString(),
    });
}
async function disableObsidianHostConfig() {
    return writeObsidianHostConfig({
        enabled: false,
        source_id: '',
        vault_name: '',
        vault_path: '',
        cli_path: '',
        cli_available: false,
        app_running: null,
        updated_at: new Date().toISOString(),
    });
}
function buildObsidianEnvContextFromConfig(config = readObsidianHostConfigSync()) {
    if (!config)
        return undefined;
    return {
        enabled: config.enabled,
        vault_path: config.vault_path || undefined,
        vault_name: config.vault_name || undefined,
        cli_path: config.cli_path || undefined,
        cli_available: config.cli_available,
        app_running: config.app_running,
    };
}
function augmentEnvWithObsidianCli(env) {
    const config = readObsidianHostConfigSync();
    if (!config?.enabled || !config.cli_path)
        return env;
    const next = { ...env };
    if (!next.BOX_AGENT_OBSIDIAN_CLI) {
        next.BOX_AGENT_OBSIDIAN_CLI = config.cli_path;
    }
    const cliDir = path_1.default.dirname(config.cli_path);
    const existingPath = next.PATH || '';
    next.PATH = Array.from(new Set([cliDir, ...existingPath.split(path_1.default.delimiter).filter(Boolean)])).join(path_1.default.delimiter);
    return next;
}
//# sourceMappingURL=obsidianHostConfig.js.map