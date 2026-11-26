"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeSpreadsheetCell = normalizeSpreadsheetCell;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const UNIVER_DATE_EPOCH_MS = Date.UTC(1899, 11, 30);
function colorToCss(color) {
    if (!color)
        return undefined;
    if (color.argb) {
        const normalized = color.argb.replace(/^#/, '');
        return `#${normalized.length === 8 ? normalized.slice(2) : normalized}`;
    }
    return undefined;
}
function normalizeStyle(cell, warnings) {
    const font = cell.font || {};
    const fill = cell.fill;
    const alignment = cell.alignment || {};
    const background = fill?.type === 'pattern' ? colorToCss(fill.fgColor) : undefined;
    const borders = Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap(side => {
        const border = cell.border?.[side];
        return border?.style
            ? [[side, { style: border.style, color: colorToCss(border.color) }]]
            : [];
    }));
    if (fill && fill.type !== 'pattern')
        warnings.add('advancedStyles');
    if (alignment.horizontal && !['left', 'center', 'right'].includes(alignment.horizontal)) {
        warnings.add('alignment');
    }
    if (cell.border?.diagonal)
        warnings.add('diagonalBorders');
    const style = {
        fontFamily: font.name,
        fontSize: font.size,
        bold: font.bold || undefined,
        italic: font.italic || undefined,
        underline: Boolean(font.underline) || undefined,
        color: colorToCss(font.color),
        background,
        numberFormat: cell.numFmt && cell.numFmt !== 'General' ? cell.numFmt : undefined,
        horizontalAlignment: alignment.horizontal === 'left' ||
            alignment.horizontal === 'center' ||
            alignment.horizontal === 'right'
            ? alignment.horizontal
            : undefined,
        verticalAlignment: alignment.vertical === 'top' ||
            alignment.vertical === 'middle' ||
            alignment.vertical === 'bottom'
            ? alignment.vertical
            : undefined,
        wrapText: alignment.wrapText || undefined,
        borders: Object.keys(borders || {}).length ? borders : undefined,
    };
    return Object.values(style).some(value => value !== undefined) ? style : undefined;
}
function normalizeSpreadsheetCell(cell, warnings) {
    const value = cell.value;
    const style = normalizeStyle(cell, warnings);
    const note = cell.note;
    const comment = typeof note === 'string' ? note : note?.texts?.map(part => part.text).join('') || undefined;
    const finalize = (previewCell) => comment ? { ...previewCell, comment } : previewCell;
    if (value instanceof Date) {
        return finalize({
            value: (value.getTime() - UNIVER_DATE_EPOCH_MS) / MILLISECONDS_PER_DAY,
            valueType: 'date',
            style,
        });
    }
    if (value == null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean') {
        return finalize({ value: value ?? null, style });
    }
    if ('formula' in value || 'sharedFormula' in value) {
        const formula = cell.formula;
        const displayFormula = formula
            ? formula.startsWith('=')
                ? formula
                : `=${formula}`
            : undefined;
        // ExcelJS's value getter drops falsy formula results when copying its model.
        // The result accessor preserves cached 0, false and empty strings.
        const result = cell.result;
        if (result === undefined ||
            result === null ||
            (typeof result === 'number' && !Number.isFinite(result))) {
            warnings.add('formulaDifference');
            return finalize({
                value: null,
                formula,
                displayValue: displayFormula,
                calculationStatus: 'uncached',
                style,
            });
        }
        if (result instanceof Date) {
            return finalize({
                value: (result.getTime() - UNIVER_DATE_EPOCH_MS) / MILLISECONDS_PER_DAY,
                valueType: 'date',
                formula,
                calculationStatus: 'calculated',
                style,
            });
        }
        if (typeof result === 'object') {
            warnings.add('formulaDifference');
            const errorValue = 'error' in result ? String(result.error || '') : '';
            return finalize({
                value: null,
                formula,
                displayValue: errorValue || displayFormula,
                calculationStatus: errorValue ? 'error' : 'unsupported',
                style,
            });
        }
        return finalize({ value: result, formula, calculationStatus: 'calculated', style });
    }
    if ('richText' in value) {
        return finalize({ value: value.richText.map(part => part.text).join(''), style });
    }
    if ('text' in value)
        return finalize({ value: String(value.text), style });
    if ('error' in value) {
        return finalize({ value: String(value.error), valueType: 'error', style });
    }
    return finalize({ value: String(cell.text || ''), style });
}
//# sourceMappingURL=spreadsheetCellNormalizer.js.map