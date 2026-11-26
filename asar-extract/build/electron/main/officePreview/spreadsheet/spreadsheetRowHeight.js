"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.spreadsheetPointsToPixels = spreadsheetPointsToPixels;
exports.getSpreadsheetDefaultRowHeight = getSpreadsheetDefaultRowHeight;
exports.estimateSpreadsheetCellHeight = estimateSpreadsheetCellHeight;
exports.resolveSpreadsheetRowHeight = resolveSpreadsheetRowHeight;
const POINTS_TO_PIXELS = 96 / 72;
const DEFAULT_EXCEL_ROW_HEIGHT_POINTS = 15;
const DEFAULT_FONT_SIZE_POINTS = 11;
const MIN_PREVIEW_ROW_HEIGHT_PIXELS = 20;
const ROW_VERTICAL_PADDING_PIXELS = 3;
const TEXT_LINE_HEIGHT = 1.15;
const MAX_AUTO_ROW_HEIGHT_PIXELS = 120;
const MAX_AUTO_WRAP_LINES = 6;
const MAX_MEASURED_TEXT_CHARACTERS = 10_000;
function spreadsheetPointsToPixels(points) {
    return typeof points === 'number' && Number.isFinite(points) && points > 0
        ? (points * 96) / 72
        : undefined;
}
function getSpreadsheetDefaultRowHeight(defaultHeightPoints) {
    return Math.max(MIN_PREVIEW_ROW_HEIGHT_PIXELS, spreadsheetPointsToPixels(defaultHeightPoints || DEFAULT_EXCEL_ROW_HEIGHT_POINTS) ||
        MIN_PREVIEW_ROW_HEIGHT_PIXELS);
}
function estimateTextWidth(text, fontSizePixels) {
    return Array.from(text.slice(0, MAX_MEASURED_TEXT_CHARACTERS)).reduce((width, character) => width + fontSizePixels * (character.charCodeAt(0) > 0xff ? 1 : 0.55), 0);
}
function estimateSpreadsheetCellHeight(params) {
    const fontSizePixels = spreadsheetPointsToPixels(params.fontSizePoints || DEFAULT_FONT_SIZE_POINTS) ||
        DEFAULT_FONT_SIZE_POINTS * POINTS_TO_PIXELS;
    const lineHeight = fontSizePixels * TEXT_LINE_HEIGHT;
    let lines = 1;
    if (params.wrapText || params.text?.includes('\n')) {
        const availableWidth = Math.max(1, params.columnWidthPixels - 8);
        const explicitLines = String(params.text || '').split('\n');
        lines = explicitLines.reduce((total, line) => {
            if (!params.estimateWrappedText)
                return total + 1;
            return (total + Math.max(1, Math.ceil(estimateTextWidth(line, fontSizePixels) / availableWidth)));
        }, 0);
    }
    return Math.min(MAX_AUTO_ROW_HEIGHT_PIXELS, Math.ceil(Math.min(MAX_AUTO_WRAP_LINES, Math.max(1, lines)) * lineHeight + ROW_VERTICAL_PADDING_PIXELS));
}
function resolveSpreadsheetRowHeight(params) {
    const sourceHeightPixels = spreadsheetPointsToPixels(params.sourceHeightPoints);
    return Math.max(sourceHeightPixels || params.defaultHeightPixels, params.contentHeightPixels, MIN_PREVIEW_ROW_HEIGHT_PIXELS);
}
//# sourceMappingURL=spreadsheetRowHeight.js.map