"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.browserZoomShortcut = browserZoomShortcut;
/** Accept browser zoom shortcuts without consuming text entry, IME or AltGr combinations. */
function browserZoomShortcut(input) {
    if ((!input.control && !input.meta) || input.alt || input.isComposing)
        return;
    if (['+', '=', 'Add'].includes(input.key))
        return 'zoomIn';
    if (['-', 'Subtract'].includes(input.key))
        return 'zoomOut';
    if (input.key === '0')
        return 'resetZoom';
}
//# sourceMappingURL=embeddedBrowser.js.map