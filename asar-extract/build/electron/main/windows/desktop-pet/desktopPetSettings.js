"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DESKTOP_PET_MAX_SCALE_VALUE = exports.DESKTOP_PET_MIN_SCALE_VALUE = exports.DESKTOP_PET_SCALE_VALUE = exports.DEFAULT_DESKTOP_PET_SETTINGS = void 0;
exports.clampDesktopPetScaleValue = clampDesktopPetScaleValue;
exports.normalizeDesktopPetSettings = normalizeDesktopPetSettings;
exports.resolveDesktopPetSelection = resolveDesktopPetSelection;
exports.DEFAULT_DESKTOP_PET_SETTINGS = {
    enabled: false,
    selectedPetId: '',
    scale: 'medium',
    scaleValue: 0.82,
};
exports.DESKTOP_PET_SCALE_VALUE = {
    small: 0.68,
    medium: 0.82,
    large: 1,
};
exports.DESKTOP_PET_MIN_SCALE_VALUE = 0.5;
exports.DESKTOP_PET_MAX_SCALE_VALUE = 1;
function clampDesktopPetScaleValue(value, fallback) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return fallback;
    }
    return Math.min(Math.max(Math.round(value * 100) / 100, exports.DESKTOP_PET_MIN_SCALE_VALUE), exports.DESKTOP_PET_MAX_SCALE_VALUE);
}
function normalizeDesktopPetSettings(value) {
    if (!value || typeof value !== 'object') {
        return { ...exports.DEFAULT_DESKTOP_PET_SETTINGS };
    }
    const input = value;
    const scale = input.scale === 'small' || input.scale === 'medium' || input.scale === 'large'
        ? input.scale
        : exports.DEFAULT_DESKTOP_PET_SETTINGS.scale;
    return {
        enabled: typeof input.enabled === 'boolean' ? input.enabled : exports.DEFAULT_DESKTOP_PET_SETTINGS.enabled,
        selectedPetId: typeof input.selectedPetId === 'string'
            ? input.selectedPetId
            : exports.DEFAULT_DESKTOP_PET_SETTINGS.selectedPetId,
        scale,
        scaleValue: clampDesktopPetScaleValue(input.scaleValue, exports.DESKTOP_PET_SCALE_VALUE[scale]),
    };
}
function resolveDesktopPetSelection(pets, selectedPetId) {
    if (selectedPetId && pets.some(pet => pet.id === selectedPetId)) {
        return selectedPetId;
    }
    return pets[0]?.id || '';
}
//# sourceMappingURL=desktopPetSettings.js.map