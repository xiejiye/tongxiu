"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ThemeNotFoundError = void 0;
exports.createThemeStore = createThemeStore;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const theme_1 = require("../../../../shared/client/theme");
class ThemeNotFoundError extends Error {
    code = 'THEME_NOT_FOUND';
    constructor() {
        super('THEME_NOT_FOUND: 主题不存在或文件无效');
        this.name = 'ThemeNotFoundError';
    }
}
exports.ThemeNotFoundError = ThemeNotFoundError;
const DEFAULT_SELECTION = {
    version: 1,
    themeId: theme_1.DEFAULT_THEME_ID,
    mode: 'system',
};
const SELECTION_FILE = 'theme-selection.json';
const BRAND_COLOR_FILE = 'brand-color.json';
const THEMES_DIRECTORY = 'themes';
const THEME_FILE = 'theme.json';
/** Serialize writes across store instances that share one profile. */
const writeQueues = new Map();
function enqueue(root, operation) {
    const preceding = writeQueues.get(root) ?? Promise.resolve();
    const result = preceding.catch(() => undefined).then(operation);
    const settled = result.then(() => undefined, () => undefined);
    writeQueues.set(root, settled);
    void settled.then(() => {
        if (writeQueues.get(root) === settled)
            writeQueues.delete(root);
    });
    return result;
}
function assertDirectory(directory) {
    const stat = node_fs_1.default.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || node_fs_1.default.realpathSync(directory) !== directory)
        throw new Error('主题目录无效');
}
function ensureChildDirectory(parent, name) {
    assertDirectory(parent);
    const child = node_path_1.default.join(parent, name);
    try {
        node_fs_1.default.mkdirSync(child, { mode: 0o700 });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
    }
    assertDirectory(parent);
    assertDirectory(child);
    return child;
}
function readBoundedJson(parent, name, maximum) {
    assertDirectory(parent);
    const file = node_path_1.default.join(parent, name);
    let fd;
    try {
        fd = node_fs_1.default.openSync(file, node_fs_1.default.constants.O_RDONLY | (node_fs_1.default.constants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        throw error;
    }
    try {
        const before = node_fs_1.default.lstatSync(file);
        const stat = node_fs_1.default.fstatSync(fd);
        if (!before.isFile() ||
            before.isSymbolicLink() ||
            !stat.isFile() ||
            stat.nlink !== 1 ||
            before.dev !== stat.dev ||
            before.ino !== stat.ino ||
            stat.size > maximum)
            throw new Error('主题文件无效或过大');
        const bytes = Buffer.alloc(maximum + 1);
        const length = node_fs_1.default.readSync(fd, bytes, 0, bytes.byteLength, 0);
        if (length > maximum)
            throw new Error('主题文件过大');
        assertDirectory(parent);
        return JSON.parse(bytes.subarray(0, length).toString('utf8'));
    }
    finally {
        node_fs_1.default.closeSync(fd);
    }
}
function atomicWriteJson(parent, name, value, maximum) {
    assertDirectory(parent);
    const content = `${JSON.stringify(value, null, 2)}\n`;
    if (Buffer.byteLength(content, 'utf8') > maximum)
        throw new Error('主题文件过大');
    const destination = node_path_1.default.join(parent, name);
    try {
        const existing = node_fs_1.default.lstatSync(destination);
        if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1)
            throw new Error('主题目标文件无效');
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    const temporary = node_path_1.default.join(parent, `.${name}.${(0, node_crypto_1.randomUUID)()}.tmp`);
    let created = false;
    try {
        const fd = node_fs_1.default.openSync(temporary, 'wx', 0o600);
        created = true;
        try {
            node_fs_1.default.writeFileSync(fd, content, 'utf8');
            node_fs_1.default.fsyncSync(fd);
        }
        finally {
            node_fs_1.default.closeSync(fd);
        }
        assertDirectory(parent);
        // Recheck the target before replacement; never follow a link or overwrite
        // a file that another owner has hard-linked into this directory.
        try {
            const existing = node_fs_1.default.lstatSync(destination);
            if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1)
                throw new Error('主题目标文件无效');
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        node_fs_1.default.renameSync(temporary, destination);
    }
    finally {
        if (created)
            node_fs_1.default.rmSync(temporary, { force: true });
    }
}
function editableCopy(id = 'custom') {
    return {
        ...theme_1.DEFAULT_THEME_DEFINITION,
        id,
        name: { zh: '我的主题', en: 'My theme', ja: 'マイテーマ' },
        light: JSON.parse(JSON.stringify(theme_1.DEFAULT_THEME_DEFINITION.light)),
        dark: JSON.parse(JSON.stringify(theme_1.DEFAULT_THEME_DEFINITION.dark)),
    };
}
/** The root is a verified profile.userData path supplied only by the main process. */
function createThemeStore(userData) {
    if (!node_path_1.default.isAbsolute(userData))
        throw new Error('主题配置目录必须是绝对路径');
    assertDirectory(userData);
    const selectionFile = node_path_1.default.join(userData, SELECTION_FILE);
    function readSelection() {
        try {
            const stored = readBoundedJson(userData, SELECTION_FILE, theme_1.THEME_SELECTION_MAX_BYTES);
            return stored === undefined ? { ...DEFAULT_SELECTION } : (0, theme_1.validateThemeSelection)(stored);
        }
        catch {
            // An invalid selection cannot authorize a file path or CSS. Preserve the
            // file for diagnosis and present the built-in theme until the user saves.
            return { ...DEFAULT_SELECTION };
        }
    }
    function readDefinition(id) {
        if (id === theme_1.DEFAULT_THEME_ID)
            return theme_1.DEFAULT_THEME_DEFINITION;
        // V1 stores a single app-created editable theme. Future package IDs remain
        // data-format-compatible but do not become loadable merely by adding files.
        if (id !== 'custom')
            throw new ThemeNotFoundError();
        // Validate the ID before it can become a path segment.
        (0, theme_1.validateThemeSelection)({ version: 1, themeId: id, mode: 'system' });
        const directory = node_path_1.default.join(userData, THEMES_DIRECTORY, id);
        try {
            const stored = readBoundedJson(directory, THEME_FILE, theme_1.THEME_MAX_BYTES);
            const result = (0, theme_1.validateThemeDefinition)(stored);
            if (result.theme.id !== id)
                throw new Error('主题文件 ID 与目录不一致');
            return result.theme;
        }
        catch {
            throw new ThemeNotFoundError();
        }
    }
    function readBrandColor() {
        try {
            const stored = readBoundedJson(userData, BRAND_COLOR_FILE, theme_1.BRAND_COLOR_MAX_BYTES);
            return stored === undefined ? undefined : (0, theme_1.validateBrandColorPreference)(stored).color;
        }
        catch {
            // Keep malformed, oversized or linked preferences for diagnosis. They
            // cannot affect CSS; the underlying selected theme remains usable.
            return undefined;
        }
    }
    function effectiveTheme(theme) {
        const color = readBrandColor();
        if (!color)
            return theme;
        const foreground = (0, theme_1.chooseBrandForeground)(color);
        return {
            ...theme,
            light: { ...theme.light, primary: { base: color, foreground } },
            dark: { ...theme.dark, primary: { base: color, foreground } },
        };
    }
    function readSnapshotSync() {
        assertDirectory(userData);
        const selection = readSelection();
        let theme;
        let selected = selection;
        try {
            theme = readDefinition(selection.themeId);
        }
        catch {
            selected = { ...selection, themeId: theme_1.DEFAULT_THEME_ID };
            theme = theme_1.DEFAULT_THEME_DEFINITION;
        }
        const effective = effectiveTheme(theme);
        return { selection: selected, theme: effective, warnings: (0, theme_1.validateThemeContrast)(effective) };
    }
    function setBrandColorSync(value) {
        if (typeof value !== 'string' || !theme_1.THEME_HEX_PATTERN.test(value))
            throw new Error('brandColor: expected #RRGGBB');
        const preference = (0, theme_1.validateBrandColorPreference)({ version: 1, color: value });
        // A separate preference overlays the selected theme at read time; saving
        // it never rewrites a hidden palette or changes the selected theme ID.
        atomicWriteJson(userData, BRAND_COLOR_FILE, preference, theme_1.BRAND_COLOR_MAX_BYTES);
        return readSnapshotSync();
    }
    function saveThemeSync(value) {
        const { theme } = (0, theme_1.validateThemeDefinition)(value);
        if (theme.id === theme_1.DEFAULT_THEME_ID)
            throw new Error('内置默认主题只读');
        if (theme.id !== 'custom')
            throw new Error('当前仅支持编辑应用内自定义主题');
        const current = readSnapshotSync();
        const themes = ensureChildDirectory(userData, THEMES_DIRECTORY);
        const directory = ensureChildDirectory(themes, theme.id);
        atomicWriteJson(directory, THEME_FILE, theme, theme_1.THEME_MAX_BYTES);
        // Editing the active theme is a single-file commit. When activating a new
        // theme, selection commits last; a failed selection write keeps default active.
        if (current.selection.themeId !== theme.id)
            atomicWriteJson(userData, SELECTION_FILE, { version: 1, themeId: theme.id, mode: current.selection.mode }, theme_1.THEME_SELECTION_MAX_BYTES);
        return readSnapshotSync();
    }
    function selectThemeSync(value) {
        const selection = (0, theme_1.validateThemeSelection)(value);
        readDefinition(selection.themeId);
        atomicWriteJson(userData, SELECTION_FILE, selection, theme_1.THEME_SELECTION_MAX_BYTES);
        return readSnapshotSync();
    }
    function migrateLegacySync(value = {}) {
        assertDirectory(userData);
        // Existence, including an invalid/symlinked file, makes this migration
        // one-shot. Never let stale renderer localStorage overwrite a new choice.
        try {
            node_fs_1.default.lstatSync(selectionFile);
            return readSnapshotSync();
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        const mode = value.mode === 'light' || value.mode === 'dark' || value.mode === 'system'
            ? value.mode
            : 'system';
        const color = typeof value.brandColor === 'string' && theme_1.THEME_HEX_PATTERN.test(value.brandColor)
            ? value.brandColor.toUpperCase()
            : undefined;
        // Existing selection is authoritative, even if the old renderer still has
        // localStorage. On a fresh profile, persist the old brand independently.
        if (color) {
            try {
                node_fs_1.default.lstatSync(node_path_1.default.join(userData, BRAND_COLOR_FILE));
            }
            catch (error) {
                if (error.code !== 'ENOENT')
                    throw error;
                atomicWriteJson(userData, BRAND_COLOR_FILE, { version: 1, color }, theme_1.BRAND_COLOR_MAX_BYTES);
            }
        }
        atomicWriteJson(userData, SELECTION_FILE, { version: 1, themeId: theme_1.DEFAULT_THEME_ID, mode }, theme_1.THEME_SELECTION_MAX_BYTES);
        return readSnapshotSync();
    }
    return {
        readSnapshotSync,
        migrateLegacySync,
        listThemes() {
            const themes = [
                { id: theme_1.DEFAULT_THEME_ID, name: { ...theme_1.DEFAULT_THEME_DEFINITION.name }, builtin: true },
            ];
            try {
                const custom = readDefinition('custom');
                themes.push({ id: custom.id, name: { ...custom.name }, builtin: false });
            }
            catch {
                // A missing, corrupt, or linked file is never offered for selection.
            }
            return Promise.resolve(themes);
        },
        readTheme(id) {
            if (id !== theme_1.DEFAULT_THEME_ID && id !== 'custom')
                return Promise.reject(new ThemeNotFoundError());
            try {
                return Promise.resolve(readDefinition(id));
            }
            catch {
                return Promise.reject(new ThemeNotFoundError());
            }
        },
        readSnapshot() {
            return Promise.resolve(readSnapshotSync());
        },
        saveTheme(value) {
            return enqueue(userData, () => saveThemeSync(value));
        },
        selectTheme(value) {
            return enqueue(userData, () => selectThemeSync(value));
        },
        setBrandColor(value) {
            return enqueue(userData, () => setBrandColorSync(value));
        },
        migrateLegacy(value = {}) {
            return enqueue(userData, () => migrateLegacySync(value));
        },
        restoreTheme() {
            return enqueue(userData, () => {
                const current = readSnapshotSync();
                if (current.selection.themeId === theme_1.DEFAULT_THEME_ID)
                    return current;
                const copy = editableCopy(current.selection.themeId);
                copy.name = { ...current.theme.name };
                return saveThemeSync(copy);
            });
        },
    };
}
//# sourceMappingURL=themeStore.js.map