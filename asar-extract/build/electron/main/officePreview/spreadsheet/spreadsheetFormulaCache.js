"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSpreadsheetFormulaCache = createSpreadsheetFormulaCache;
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
function parseIsoDate(text) {
    // ISO dates do not use the workbook's 1900/1904 numeric epoch.
    if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(text))
        return undefined;
    const zoned = text.includes('T') && !/(Z|[+-]\d{2}:\d{2})$/.test(text) ? text + 'Z' : text;
    const date = new Date(zoned);
    const year = Number(text.slice(0, 4));
    const month = Number(text.slice(5, 7));
    const day = Number(text.slice(8, 10));
    const calendar = new Date(Date.UTC(year, month - 1, day));
    return Number.isFinite(date.getTime()) &&
        calendar.getUTCFullYear() === year &&
        calendar.getUTCMonth() === month - 1 &&
        calendar.getUTCDate() === day
        ? date
        : undefined;
}
function cachedResult(cache, cell, date1904, isDateFormat) {
    if (cache.value === undefined)
        return undefined;
    const text = cache.value;
    if (cache.type === 'str' || cache.type === 'inlineStr')
        return text;
    if (cache.type === 'e')
        return { error: text };
    if (cache.type === 'b')
        return text.trim() === '1';
    if (cache.type === 'd')
        return parseIsoDate(text.trim());
    if (!text.trim())
        return undefined;
    const number = Number(text);
    if (!Number.isFinite(number))
        return undefined;
    if (!isDateFormat(cell.numFmt || ''))
        return number;
    const date = new Date(Math.round((number - 25569 + (date1904 ? 1462 : 0)) * 86400000));
    return Number.isFinite(date.getTime()) ? date : undefined;
}
// Streaming retains only read-ahead rows; eager retains only cells ExcelJS loses.
// Shared masters are bounded separately and all state is cleared when parsing ends.
function createSpreadsheetFormulaCache(slideFormula, mode = 'streaming') {
    const pending = new Map();
    const shared = new Map();
    let sharedBytes = 0;
    let address;
    let type;
    let hasFormula = false;
    let formulaKind;
    let inValue = false;
    let hasValue = false;
    let value = '';
    let sharedId;
    let inFormula = false;
    let formulaText = '';
    let inInlineText = false;
    let phoneticDepth = 0;
    return {
        observe(token) {
            const open = token.kind === 'open';
            const close = token.kind === 'close';
            const name = token.kind === 'text' ? '' : token.name;
            const attributes = token.kind === 'open' ? token.attributes : undefined;
            if (open && name === 'c') {
                address = attributes.r;
                type = attributes.t;
                hasFormula = false;
                formulaKind = undefined;
                inValue = false;
                hasValue = false;
                value = '';
                sharedId = undefined;
                formulaText = '';
                inFormula = false;
                inInlineText = false;
                phoneticDepth = 0;
            }
            else if (open && name === 'f') {
                hasFormula = true;
                formulaKind = attributes.t;
                sharedId = formulaKind === 'shared' ? attributes.si : undefined;
                inFormula = token.kind === 'open' && !token.selfClosing;
            }
            else if (close && name === 'f') {
                inFormula = false;
                if (mode === 'streaming' && sharedId !== undefined && address && formulaText) {
                    const text = (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)(formulaText);
                    sharedBytes +=
                        Buffer.byteLength(text) - Buffer.byteLength(shared.get(sharedId)?.formula || '');
                    if (sharedBytes > 16 * 1024 * 1024 || shared.size >= 100000)
                        throw new Error('Shared formula metadata exceeds preview limit');
                    shared.set(sharedId, { address, formula: text });
                }
            }
            else if (open && name === 'v') {
                hasValue = true;
                inValue = (hasFormula || type === 'd') && token.kind === 'open' && !token.selfClosing;
            }
            else if (close && name === 'v') {
                inValue = false;
            }
            else if (open && name === 'rPh') {
                if (token.kind === 'open' && !token.selfClosing)
                    phoneticDepth++;
            }
            else if (close && name === 'rPh') {
                phoneticDepth = Math.max(0, phoneticDepth - 1);
            }
            else if (open && name === 't' && type === 'inlineStr') {
                if (!phoneticDepth)
                    hasValue = true;
                inInlineText = !phoneticDepth && token.kind === 'open' && !token.selfClosing;
            }
            else if (close && name === 't') {
                inInlineText = false;
            }
            else if (close && name === 'c') {
                const master = sharedId !== undefined ? shared.get(sharedId) : undefined;
                const translated = master && address ? slideFormula(master.formula, master.address, address) : undefined;
                const needsRepair = mode === 'streaming'
                    ? hasFormula || type === 'inlineStr' || type === 'd'
                    : type === 'd' ||
                        type === 'inlineStr' ||
                        (hasFormula && (type === 'str' || formulaKind === 'dataTable'));
                if (address && needsRepair) {
                    const rowNumber = Number(address.match(/\d+$/)?.[0]);
                    const cells = pending.get(rowNumber) || new Map();
                    cells.set(address, {
                        type,
                        value: hasValue ? (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)(value) : undefined,
                        formula: translated || (0, spreadsheetXmlNamespaceNormalizer_1.decodeXmlAttribute)(formulaText) || undefined,
                        hasFormula,
                        formulaKind,
                    });
                    pending.set(rowNumber, cells);
                }
                address = undefined;
                inValue = false;
                inInlineText = false;
            }
            else if (inFormula && token.kind === 'text') {
                formulaText += token.text;
                if (formulaText.length > 1024 * 1024)
                    throw new Error('Formula exceeds preview limit');
            }
            else if ((inValue || inInlineText) && token.kind === 'text') {
                value += token.text;
                if (value.length > 1024 * 1024)
                    throw new Error('Cell cache exceeds preview limit');
            }
        },
        restore(row, date1904, isDateFormat) {
            const cells = pending.get(row.number);
            pending.delete(row.number);
            for (const [address, cache] of cells || []) {
                const cell = row.getCell(address.replace(/\d+$/, ''));
                const result = cachedResult(cache, cell, date1904, isDateFormat);
                const expression = mode === 'eager' ? cell.formula || cache.formula : cache.formula;
                if (cache.hasFormula && expression && cache.formulaKind !== 'dataTable') {
                    cell.value = { formula: expression, result };
                }
                else {
                    // Data-table/self-closing formulas have no scalar expression to recalculate.
                    // Preserve the typed cached value instead of manufacturing an empty formula.
                    cell.value = result ?? null;
                }
            }
        },
        rowNumbers() {
            return [...pending.keys()];
        },
        clear() {
            pending.clear();
            shared.clear();
            sharedBytes = 0;
        },
    };
}
//# sourceMappingURL=spreadsheetFormulaCache.js.map