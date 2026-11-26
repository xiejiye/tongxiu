"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_THEME_DEFINITION = exports.BRAND_COLOR_MAX_BYTES = exports.THEME_SELECTION_MAX_BYTES = exports.THEME_MAX_BYTES = exports.THEME_HEX_PATTERN = exports.THEME_ID_PATTERN = exports.DEFAULT_BRAND_COLOR = exports.DEFAULT_THEME_ID = exports.ThemeValidationError = void 0;
exports.validateThemeSelection = validateThemeSelection;
exports.validateBrandColorPreference = validateBrandColorPreference;
exports.themeContrastRatio = themeContrastRatio;
exports.chooseBrandForeground = chooseBrandForeground;
exports.validateThemeContrast = validateThemeContrast;
exports.validateThemeDefinition = validateThemeDefinition;
exports.themePaletteToCssVars = themePaletteToCssVars;
exports.brandColorTokens = brandColorTokens;
/** Versioned desktop theme data. This module is safe to import in main, preload and renderer. */
const enterprise_1 = require("./enterprise");
class ThemeValidationError extends Error {
    conflicts;
    constructor(conflicts) {
        super(`Theme contrast below 2.5:1: ${conflicts.map(issue => `${issue.mode}.${issue.pair} (${issue.ratio}:1)`).join(', ')}`);
        this.conflicts = conflicts;
        this.name = 'ThemeValidationError';
    }
}
exports.ThemeValidationError = ThemeValidationError;
exports.DEFAULT_THEME_ID = 'default';
exports.DEFAULT_BRAND_COLOR = '#8E6BF2';
exports.THEME_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
exports.THEME_HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;
exports.THEME_MAX_BYTES = 16 * 1024;
exports.THEME_SELECTION_MAX_BYTES = 1024;
exports.BRAND_COLOR_MAX_BYTES = 128;
// 企业主色只作为内置主题初值；已保存的颜色和自定义主题仍由 themeStore 优先读取。
const defaultPrimaryColor = (enterprise_1.enterprise.brand.primaryColor || exports.DEFAULT_BRAND_COLOR).toUpperCase();
/** Read-only built-in palettes; only the initial primary follows enterprise configuration. */
exports.DEFAULT_THEME_DEFINITION = {
    version: 1,
    id: exports.DEFAULT_THEME_ID,
    name: { zh: '默认主题', en: 'Default theme', ja: 'デフォルトテーマ' },
    light: {
        background: {
            app: '#FFFFFF',
            surface: '#FFFFFF',
            subtle: '#F7F7F7',
            muted: '#F2F2F2',
            soft: '#E6E6E6',
        },
        text: {
            primary: '#080807',
            secondary: '#35352C',
            tertiary: '#575547',
            muted: '#8B8B84',
            subtle: '#9E9E9E',
        },
        border: { default: '#E6E6E6', medium: '#D9D9D9', strong: '#CCCCCC' },
        sidebar: {
            background: '#F8F8F8',
            foreground: '#4A4A4A',
            selectedBackground: '#F4F4F5',
            selectedForeground: '#18181B',
            border: '#E5E7EB',
        },
        primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
        link: { base: '#6A8CFB', foreground: '#063CEF' },
        status: { success: '#57DBB4', warning: '#F2984A', error: '#EB4C4F' },
    },
    dark: {
        background: {
            app: '#121212',
            surface: '#121212',
            subtle: '#121212',
            muted: '#222225',
            soft: '#2C2C30',
        },
        text: {
            primary: '#F5F5F5',
            secondary: '#DBDBDB',
            tertiary: '#B8B8B8',
            muted: '#949494',
            subtle: '#737373',
        },
        border: { default: '#3A3A40', medium: '#44444B', strong: '#4E4E56' },
        sidebar: {
            background: '#202020',
            foreground: '#F4F4F5',
            selectedBackground: '#3B3B3A',
            selectedForeground: '#F0F0F0',
            border: '#27272A',
        },
        primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
        link: { base: '#7E9BFC', foreground: '#A5BAFD' },
        status: { success: '#47D7AC', warning: '#F8B059', error: '#F26969' },
    },
};
for (const palette of [exports.DEFAULT_THEME_DEFINITION.light, exports.DEFAULT_THEME_DEFINITION.dark]) {
    for (const group of Object.values(palette))
        Object.freeze(group);
    Object.freeze(palette);
}
Object.freeze(exports.DEFAULT_THEME_DEFINITION.name);
Object.freeze(exports.DEFAULT_THEME_DEFINITION);
const PALETTE_KEYS = {
    background: ['app', 'surface', 'subtle', 'muted', 'soft'],
    text: ['primary', 'secondary', 'tertiary', 'muted', 'subtle'],
    border: ['default', 'medium', 'strong'],
    sidebar: ['background', 'foreground', 'selectedBackground', 'selectedForeground', 'border'],
    primary: ['base', 'foreground'],
    link: ['base', 'foreground'],
    status: ['success', 'warning', 'error'],
};
function exactObject(value, expected, path) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        throw new Error(`${path}: expected object`);
    const entries = Object.keys(value);
    if (entries.length !== expected.length || entries.some(key => !expected.includes(key)))
        throw new Error(`${path}: unexpected or missing field`);
    return value;
}
function parsePalette(value, path) {
    const record = exactObject(value, Object.keys(PALETTE_KEYS), path);
    const groups = {};
    for (const group of Object.keys(PALETTE_KEYS)) {
        const expected = PALETTE_KEYS[group];
        const input = exactObject(record[group], expected, `${path}.${group}`);
        const colors = {};
        for (const key of expected) {
            const color = input[key];
            if (typeof color !== 'string' || !exports.THEME_HEX_PATTERN.test(color))
                throw new Error(`${path}.${group}.${key}: expected #RRGGBB`);
            colors[key] = color.toUpperCase();
        }
        groups[group] = colors;
    }
    return groups;
}
function validateThemeSelection(value) {
    const record = exactObject(value, ['version', 'themeId', 'mode'], 'selection');
    if (record.version !== 1 ||
        typeof record.themeId !== 'string' ||
        !exports.THEME_ID_PATTERN.test(record.themeId))
        throw new Error('selection: invalid version or theme ID');
    if (record.mode !== 'system' && record.mode !== 'light' && record.mode !== 'dark')
        throw new Error('selection.mode: invalid theme mode');
    return { version: 1, themeId: record.themeId, mode: record.mode };
}
function validateBrandColorPreference(value) {
    const record = exactObject(value, ['version', 'color'], 'brandColor');
    if (record.version !== 1 ||
        typeof record.color !== 'string' ||
        !exports.THEME_HEX_PATTERN.test(record.color))
        throw new Error('brandColor: expected version 1 and #RRGGBB color');
    return { version: 1, color: record.color.toUpperCase() };
}
function colorLuminance(hex) {
    const channels = [1, 3, 5].map(index => {
        const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function themeContrastRatio(first, second) {
    if (!exports.THEME_HEX_PATTERN.test(first) || !exports.THEME_HEX_PATTERN.test(second))
        throw new Error('contrast: expected #RRGGBB');
    const a = colorLuminance(first);
    const b = colorLuminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
/** Preserve the historical white default while keeping every brand button readable. */
function chooseBrandForeground(color) {
    if (!exports.THEME_HEX_PATTERN.test(color))
        throw new Error('brandColor: expected #RRGGBB');
    const preferred = color.toUpperCase() === exports.DEFAULT_BRAND_COLOR || colorLuminance(color) < 0.4
        ? '#FFFFFF'
        : '#191919';
    if (themeContrastRatio(color, preferred) >= 2.5)
        return preferred;
    return preferred === '#FFFFFF' ? '#191919' : '#FFFFFF';
}
/** These pairs represent essential reading and action surfaces, not a WCAG AA certification. */
function validateThemeContrast(theme) {
    const warnings = [];
    const conflicts = [];
    for (const mode of ['light', 'dark']) {
        const p = theme[mode];
        const pairs = [
            ['text.primary/background.app', p.text.primary, p.background.app],
            ['text.primary/background.surface', p.text.primary, p.background.surface],
            ['text.primary/background.muted', p.text.primary, p.background.muted],
            ['text.secondary/background.app', p.text.secondary, p.background.app],
            ['text.secondary/background.surface', p.text.secondary, p.background.surface],
            ['text.secondary/background.muted', p.text.secondary, p.background.muted],
            ['text.tertiary/background.surface', p.text.tertiary, p.background.surface],
            ['sidebar.foreground/sidebar.background', p.sidebar.foreground, p.sidebar.background],
            [
                'sidebar.selectedForeground/sidebar.selectedBackground',
                p.sidebar.selectedForeground,
                p.sidebar.selectedBackground,
            ],
            ['primary.foreground/primary.base', p.primary.foreground, p.primary.base],
            ['link.foreground/background.app', p.link.foreground, p.background.app],
            ['link.foreground/background.surface', p.link.foreground, p.background.surface],
        ];
        for (const [pair, foreground, background] of pairs) {
            const actualRatio = themeContrastRatio(foreground, background);
            const ratio = Math.floor(actualRatio * 1000) / 1000;
            if (actualRatio < 2.5)
                conflicts.push({ mode, pair, ratio });
            else if (actualRatio < 4.5)
                warnings.push({ mode, pair, ratio });
        }
    }
    if (conflicts.length)
        throw new ThemeValidationError(conflicts);
    return warnings;
}
function validateThemeDefinition(value) {
    const record = exactObject(value, ['version', 'id', 'name', 'light', 'dark'], 'theme');
    if (record.version !== 1 || typeof record.id !== 'string' || !exports.THEME_ID_PATTERN.test(record.id))
        throw new Error('theme: invalid version or theme ID');
    const name = exactObject(record.name, ['zh', 'en', 'ja'], 'theme.name');
    for (const language of ['zh', 'en', 'ja']) {
        const text = name[language];
        if (typeof text !== 'string' ||
            text.trim() !== text ||
            text.length < 1 ||
            text.length > 64 ||
            [...text].some(character => {
                const code = character.charCodeAt(0);
                return code < 32 || code === 127;
            }))
            throw new Error(`theme.name.${language}: invalid name`);
    }
    const theme = {
        version: 1,
        id: record.id,
        name: { zh: name.zh, en: name.en, ja: name.ja },
        light: parsePalette(record.light, 'theme.light'),
        dark: parsePalette(record.dark, 'theme.dark'),
    };
    if (BufferLikeByteLength(JSON.stringify(theme)) > exports.THEME_MAX_BYTES)
        throw new Error('theme: file exceeds size limit');
    return { theme, warnings: validateThemeContrast(theme) };
}
/** TextEncoder is available in Electron main, preload and Chromium without Node imports. */
function BufferLikeByteLength(text) {
    return new TextEncoder().encode(text).byteLength;
}
function hslFromHex(hex) {
    const values = [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
    const [red, green, blue] = values.map(channel => channel / 255);
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const difference = maximum - minimum;
    const lightness = (maximum + minimum) / 2;
    const saturation = difference === 0 ? 0 : difference / (1 - Math.abs(2 * lightness - 1));
    const hue = difference === 0
        ? 0
        : ((maximum === red
            ? (green - blue) / difference
            : maximum === green
                ? (blue - red) / difference + 2
                : (red - green) / difference + 4) *
            60 +
            360) %
            360;
    return { h: hue, s: saturation * 100, l: lightness * 100, rgb: values.join(',') };
}
function hslTriplet(color) {
    const { h, s, l } = hslFromHex(color);
    const precise = (value) => Math.round(value * 1000) / 1000;
    return `${precise(h)} ${precise(s)}% ${precise(l)}%`;
}
function primaryVariation(color, delta) {
    const { h, s, l } = hslFromHex(color);
    const precise = (value) => Math.round(value * 1000) / 1000;
    return `${precise(h)} ${precise(s)}% ${precise(Math.max(0, Math.min(100, l + delta)))}%`;
}
/** Inline only for editable themes; built-in default must retain the existing stylesheet values. */
function themePaletteToCssVars(palette) {
    for (const [group, keys] of Object.entries(PALETTE_KEYS)) {
        for (const key of keys) {
            const color = palette[group]?.[key];
            if (typeof color !== 'string' || !exports.THEME_HEX_PATTERN.test(color))
                throw new Error(`theme.${group}.${key}: expected #RRGGBB`);
        }
    }
    const { background, text, border, sidebar, primary, link, status } = palette;
    const accent = hslTriplet(primary.base);
    return {
        '--theme-background': hslTriplet(background.app),
        '--background': hslTriplet(background.app),
        '--foreground': hslTriplet(text.primary),
        '--paper-background': hslTriplet(background.surface),
        '--paper-foreground': hslTriplet(text.primary),
        '--paper-border': hslTriplet(border.default),
        '--bg-app-card': hslTriplet(background.muted),
        '--border-app-card': hslTriplet(border.medium),
        '--bg-subtle': hslTriplet(background.subtle),
        '--bg-muted': hslTriplet(background.muted),
        '--bg-soft': hslTriplet(background.soft),
        '--bg-gray': `${hslTriplet(text.primary)} / 0.04`,
        '--text-primary': hslTriplet(text.primary),
        '--text-secondary': hslTriplet(text.secondary),
        '--text-tertiary': hslTriplet(text.tertiary),
        '--text-muted': hslTriplet(text.muted),
        '--text-subtle': hslTriplet(text.subtle),
        '--text-dark': hslTriplet(text.primary),
        '--text-gray': hslTriplet(text.muted),
        '--text-black': hslTriplet(text.primary),
        '--border-default': hslTriplet(border.default),
        '--border-medium': hslTriplet(border.medium),
        '--border-strong': hslTriplet(border.strong),
        '--input': hslTriplet(border.default),
        '--sidebar-background': hslTriplet(sidebar.background),
        '--sidebar-foreground': hslTriplet(sidebar.foreground),
        '--sidebar-accent': hslTriplet(sidebar.selectedBackground),
        '--sidebar-accent-foreground': hslTriplet(sidebar.selectedForeground),
        '--sidebar-border': hslTriplet(sidebar.border),
        '--sidebar-primary': accent,
        '--sidebar-primary-foreground': hslTriplet(primary.foreground),
        '--sidebar-ring': accent,
        '--purple': accent,
        '--purple-light': primaryVariation(primary.base, 10),
        '--purple-dark': primaryVariation(primary.base, -10),
        '--purple-foreground': hslTriplet(primary.foreground),
        '--purple-30': `${accent} / 0.3`,
        '--purple-bg': `${accent} / 0.04`,
        '--purple-active': `${accent} / 0.1`,
        '--ring': accent,
        '--brand-hsl': accent,
        '--brand-color': primary.base,
        '--brand-rgb': hslFromHex(primary.base).rgb,
        '--brand-foreground': primary.foreground,
        '--brand-hover': 'hsl(var(--purple-dark))',
        '--brand-border': `hsl(${accent} / 0.3)`,
        '--brand-tint': `color-mix(in srgb, ${primary.base} 10%, transparent)`,
        '--brand-secondary': `hsl(${accent} / 0.1)`,
        '--brand-secondary-hover': `hsl(${accent} / 0.2)`,
        '--brand-tab-bg': `hsl(${accent} / 0.1)`,
        '--brand-tab-bg-dark': `hsl(${accent} / 0.1)`,
        '--gradient-primary': `linear-gradient(304deg, #ffd1a8 3.56%, ${primary.base} 86.25%)`,
        '--link': hslTriplet(link.base),
        '--link-foreground': hslTriplet(link.foreground),
        '--destructive': hslTriplet(status.error),
        '--destructive-bg': `${hslTriplet(status.error)} / 0.1`,
        '--warning': hslTriplet(status.warning),
        '--success': hslTriplet(status.success),
    };
}
/** Derive the shared brand variables for committed and local preview colors. */
function brandColorTokens(color, foreground) {
    if (!/^#[\da-f]{6}$/i.test(color))
        throw new Error('请输入六位十六进制颜色，例如 #8E6BF2');
    const selectedForeground = foreground ?? chooseBrandForeground(color);
    if (!exports.THEME_HEX_PATTERN.test(selectedForeground) ||
        themeContrastRatio(color, selectedForeground) < 2.5)
        throw new Error('brandColor.foreground: contrast below 2.5:1');
    const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    const l = (max + min) / 2;
    const s = delta ? delta / (1 - Math.abs(2 * l - 1)) : 0;
    const h = !delta
        ? 0
        : ((max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60 +
            360) %
            360;
    const value = (sat, light) => `${Math.round(h)} ${Math.round(sat)}% ${Math.round(light)}%`;
    const primary = value(s * 100, l * 100);
    const linear = [r, g, b].map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    const isDefault = color.toUpperCase() === exports.DEFAULT_BRAND_COLOR;
    return {
        '--purple': primary,
        '--purple-foreground': hslTriplet(selectedForeground),
        '--brand-hsl': primary,
        '--brand-color': color,
        '--brand-membership-label': isDefault ? 'var(--brand-membership-default-label)' : color,
        '--brand-membership-border-start': isDefault
            ? 'var(--brand-membership-default-border-start)'
            : color,
        '--brand-membership-bg-start': isDefault
            ? 'var(--brand-membership-default-bg-start)'
            : `hsl(${primary} / 0.1)`,
        '--brand-membership-bg-end': isDefault
            ? 'var(--brand-membership-default-bg-end)'
            : `hsl(${primary} / 0.1)`,
        '--brand-tab-bg': `hsl(${primary} / 0.1)`,
        '--brand-tab-bg-dark': `hsl(${primary} / 0.1)`,
        '--brand-tab-label': `hsl(${luminance > 0.4 ? value(s * 100, 30) : primary})`,
        '--brand-tab-label-dark': `hsl(${value(s * 100, Math.max(l * 100, 72))})`,
        '--brand-hover': 'hsl(var(--purple-dark))',
        '--brand-border-light': value(s * 100, 92),
        '--brand-border-dark': value(s * 100, 30),
        '--brand-border': `hsl(${primary} / 0.3)`,
        '--brand-rgb': [r, g, b].map(channel => Math.round(channel * 255)).join(','),
        '--brand-foreground': selectedForeground,
        '--brand-ink-dark': value(s * 100, Math.max(l * 100, 72)),
        '--brand-ink': luminance > 0.4 ? value(s * 100, 30) : primary,
        '--brand-tint': `color-mix(in srgb, ${color} 10%, transparent)`,
        '--brand-secondary': `hsl(${primary} / 0.1)`,
        '--brand-secondary-hover': `hsl(${primary} / 0.2)`,
        '--purple-bg': `${primary} / 0.04`,
        '--purple-active': `${primary} / 0.1`,
        '--ring': primary,
        '--sidebar-primary': primary,
        '--sidebar-primary-foreground': hslTriplet(selectedForeground),
        '--sidebar-ring': primary,
        '--gradient-primary': `linear-gradient(304deg, #ffd1a8 3.56%, ${color} 86.25%)`,
        '--purple-light': value(s * 100, Math.min(l * 100 + 10, 98)),
        '--purple-dark': color.toUpperCase() === exports.DEFAULT_BRAND_COLOR
            ? '255 68% 62%'
            : value(Math.max(s * 100 - 16, 0), Math.max(l * 100 - 6, 0)),
        '--purple-30': `${primary} / 0.3`,
    };
}
//# sourceMappingURL=theme.js.map