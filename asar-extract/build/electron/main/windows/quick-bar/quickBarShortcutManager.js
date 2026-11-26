"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickBarShortcutManager = exports.DEFAULT_QUICK_BAR_ACCELERATOR = exports.QUICK_BAR_SHORTCUT_SETTINGS_KEY = void 0;
exports.normalizeQuickBarAccelerator = normalizeQuickBarAccelerator;
exports.normalizeQuickBarShortcutSettings = normalizeQuickBarShortcutSettings;
exports.QUICK_BAR_SHORTCUT_SETTINGS_KEY = 'quick-bar.shortcut-settings';
exports.DEFAULT_QUICK_BAR_ACCELERATOR = 'CommandOrControl+K';
const MODIFIER_ALIASES = new Map([
    ['commandorcontrol', 'CommandOrControl'],
    ['cmdorctrl', 'CommandOrControl'],
    ['command', 'Command'],
    ['cmd', 'Command'],
    ['control', 'Control'],
    ['ctrl', 'Control'],
    ['alt', 'Alt'],
    ['option', 'Alt'],
    ['shift', 'Shift'],
    ['super', 'Super'],
]);
const KEY_ALIASES = new Map([
    ['space', 'Space'],
    ['tab', 'Tab'],
    ['enter', 'Enter'],
    ['return', 'Enter'],
    ['backspace', 'Backspace'],
    ['delete', 'Delete'],
    ['insert', 'Insert'],
    ['home', 'Home'],
    ['end', 'End'],
    ['pageup', 'PageUp'],
    ['pagedown', 'PageDown'],
    ['up', 'Up'],
    ['down', 'Down'],
    ['left', 'Left'],
    ['right', 'Right'],
    ['plus', 'Plus'],
    ['minus', 'Minus'],
]);
const MODIFIER_ORDER = ['CommandOrControl', 'Command', 'Control', 'Super', 'Alt', 'Shift'];
function normalizeAcceleratorKey(value) {
    const key = value.trim();
    if (/^[a-z]$/i.test(key))
        return key.toUpperCase();
    if (/^[0-9]$/.test(key))
        return key;
    if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(key))
        return key.toUpperCase();
    return KEY_ALIASES.get(key.toLowerCase()) ?? null;
}
function normalizeQuickBarAccelerator(value) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error('请输入快捷键组合');
    }
    const modifiers = new Set();
    let key = null;
    for (const rawPart of value.split('+')) {
        const part = rawPart.trim();
        if (!part) {
            throw new Error('快捷键格式无效');
        }
        const modifier = MODIFIER_ALIASES.get(part.toLowerCase());
        if (modifier) {
            modifiers.add(modifier);
            continue;
        }
        if (key) {
            throw new Error('快捷键只能包含一个普通按键');
        }
        key = normalizeAcceleratorKey(part);
        if (!key) {
            throw new Error(`暂不支持按键 ${part}`);
        }
    }
    if (!key) {
        throw new Error('快捷键需要包含一个普通按键');
    }
    if (!modifiers.has('CommandOrControl') &&
        !modifiers.has('Command') &&
        !modifiers.has('Control') &&
        !modifiers.has('Super') &&
        !modifiers.has('Alt')) {
        throw new Error('快捷键至少需要包含 Command、Ctrl 或 Alt');
    }
    if ((key === 'Q' || key === 'W') &&
        (modifiers.has('CommandOrControl') || modifiers.has('Command'))) {
        throw new Error('该组合可能关闭应用或窗口，请换一个快捷键');
    }
    return [...MODIFIER_ORDER.filter(modifier => modifiers.has(modifier)), key].join('+');
}
function normalizeQuickBarShortcutSettings(value) {
    const settings = value && typeof value === 'object' ? value : {};
    let accelerator = exports.DEFAULT_QUICK_BAR_ACCELERATOR;
    try {
        accelerator = normalizeQuickBarAccelerator(settings.accelerator);
    }
    catch {
        // 旧配置损坏时恢复默认值，避免导致应用启动失败。
    }
    return {
        enabled: typeof settings.enabled === 'boolean' ? settings.enabled : true,
        accelerator,
    };
}
function describeRegistrationFailure(accelerator) {
    return `快捷键 ${accelerator} 已被其他应用占用或不受当前系统支持`;
}
class QuickBarShortcutManager {
    dependencies;
    settings = null;
    available = false;
    activeAccelerator = null;
    registrationError;
    triggerCallback = null;
    constructor(dependencies) {
        this.dependencies = dependencies;
    }
    async initialize(options) {
        this.available = options.available;
        this.settings = normalizeQuickBarShortcutSettings(await this.dependencies.loadSettings());
        this.registrationError = undefined;
        this.triggerCallback = () => {
            void Promise.resolve(options.onTrigger()).catch(error => {
                this.dependencies.onTriggerError?.(error);
            });
        };
        if (this.available && this.settings.enabled) {
            if (this.tryRegister(this.settings.accelerator)) {
                this.activeAccelerator = this.settings.accelerator;
            }
            else {
                this.registrationError = describeRegistrationFailure(this.settings.accelerator);
            }
        }
        return this.getStatus();
    }
    async getStatus() {
        if (!this.settings) {
            this.settings = normalizeQuickBarShortcutSettings(await this.dependencies.loadSettings());
        }
        return {
            ...this.settings,
            available: this.available,
            registered: this.activeAccelerator === this.settings.accelerator,
            ...(this.registrationError ? { error: this.registrationError } : {}),
        };
    }
    async update(patch) {
        if (!patch || typeof patch !== 'object') {
            throw new Error('快捷键配置无效');
        }
        const current = this.settings ?? normalizeQuickBarShortcutSettings(await this.dependencies.loadSettings());
        const rawPatch = patch;
        if ('enabled' in rawPatch && typeof rawPatch.enabled !== 'boolean') {
            throw new Error('快捷键开关配置无效');
        }
        const next = {
            enabled: typeof rawPatch.enabled === 'boolean' ? rawPatch.enabled : current.enabled,
            accelerator: 'accelerator' in rawPatch
                ? normalizeQuickBarAccelerator(rawPatch.accelerator)
                : current.accelerator,
        };
        if (next.enabled && !this.available) {
            throw new Error('当前客户端模式不支持 Quick Bar 全局快捷键');
        }
        if (!next.enabled) {
            await this.dependencies.saveSettings(next);
            if (this.activeAccelerator) {
                this.dependencies.unregister(this.activeAccelerator);
            }
            this.activeAccelerator = null;
            this.registrationError = undefined;
            this.settings = next;
            return this.getStatus();
        }
        if (this.activeAccelerator === next.accelerator) {
            await this.dependencies.saveSettings(next);
            this.settings = next;
            this.registrationError = undefined;
            return this.getStatus();
        }
        if (!this.tryRegister(next.accelerator)) {
            throw new Error(describeRegistrationFailure(next.accelerator));
        }
        try {
            await this.dependencies.saveSettings(next);
        }
        catch (error) {
            this.dependencies.unregister(next.accelerator);
            throw error;
        }
        if (this.activeAccelerator) {
            this.dependencies.unregister(this.activeAccelerator);
        }
        this.activeAccelerator = next.accelerator;
        this.registrationError = undefined;
        this.settings = next;
        return this.getStatus();
    }
    tryRegister(accelerator) {
        if (!this.triggerCallback)
            return false;
        try {
            return this.dependencies.register(accelerator, this.triggerCallback);
        }
        catch {
            return false;
        }
    }
}
exports.QuickBarShortcutManager = QuickBarShortcutManager;
//# sourceMappingURL=quickBarShortcutManager.js.map