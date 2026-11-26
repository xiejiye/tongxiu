"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applySpreadsheetFormulaBudget = applySpreadsheetFormulaBudget;
const MAX_EXPLICIT_FORMULA_DEPENDENCIES = 1_000;
const SAFE_FUNCTIONS = new Set([
    'ABS',
    'AND',
    'AVERAGE',
    'COLUMN',
    'COUNT',
    'COUNTIF',
    'COUNTIFS',
    'COUNTA',
    'DATE',
    'IF',
    'IFERROR',
    'LOG',
    'LOG10',
    'MAX',
    'MIN',
    'MOD',
    'NOT',
    'OR',
    'ROUND',
    'ROUNDDOWN',
    'ROUNDUP',
    'ROW',
    'SUM',
    'SUMIF',
    'SUMIFS',
]);
function cellKey(location) {
    return `${location.rowIndex}:${location.columnIndex}`;
}
function columnIndex(columnName) {
    return [...columnName.toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}
function parseCellAddress(address) {
    const match = /^([A-Z]{1,3})(\d+)$/i.exec(address.replace(/\$/g, ''));
    if (!match)
        return null;
    return { rowIndex: Number(match[2]) - 1, columnIndex: columnIndex(match[1]) - 1 };
}
function analyzeTruncatedFormula(formula, rowCount, columnCount) {
    const expression = formula
        .replace(/"(?:[^"]|"")*"/g, '')
        .replace(/\b(?:\d+(?:\.\d*)?|\.\d+)E[+-]?\d+\b/gi, '')
        .replace(/\$/g, '');
    if (/[!{}#@]/.test(expression) || expression.includes('[') || expression.includes(']')) {
        return null;
    }
    const references = new Map();
    const addReference = (location) => {
        if (location.rowIndex < 0 ||
            location.columnIndex < 0 ||
            location.rowIndex >= rowCount ||
            location.columnIndex >= columnCount) {
            return false;
        }
        references.set(cellKey(location), location);
        return references.size <= MAX_EXPLICIT_FORMULA_DEPENDENCIES;
    };
    for (const match of expression.matchAll(/([A-Z]{1,3}\d+)\s*:\s*([A-Z]{1,3}\d+)/gi)) {
        const start = parseCellAddress(match[1]);
        const end = parseCellAddress(match[2]);
        if (!start || !end)
            return null;
        const startRow = Math.min(start.rowIndex, end.rowIndex);
        const endRow = Math.max(start.rowIndex, end.rowIndex);
        const startColumn = Math.min(start.columnIndex, end.columnIndex);
        const endColumn = Math.max(start.columnIndex, end.columnIndex);
        if ((endRow - startRow + 1) * (endColumn - startColumn + 1) >
            MAX_EXPLICIT_FORMULA_DEPENDENCIES) {
            return null;
        }
        for (let rowIndex = startRow; rowIndex <= endRow; rowIndex += 1) {
            for (let columnIndex = startColumn; columnIndex <= endColumn; columnIndex += 1) {
                if (!addReference({ rowIndex, columnIndex }))
                    return null;
            }
        }
    }
    for (const match of expression.matchAll(/[A-Z_][A-Z0-9_.]*/gi)) {
        const token = match[0];
        const index = match.index || 0;
        const previous = expression[index - 1] || '';
        const next = expression.slice(index + token.length).match(/^\s*(.)/)?.[1] || '';
        if (/\d/.test(previous) && /^E\d+$/i.test(token))
            continue;
        if (next === '(') {
            if (!SAFE_FUNCTIONS.has(token.toUpperCase()))
                return null;
            continue;
        }
        if (/^(TRUE|FALSE)$/i.test(token))
            continue;
        const location = parseCellAddress(token);
        if (!location || /[A-Z0-9_.]/i.test(previous) || !addReference(location))
            return null;
    }
    return [...references.values()];
}
function setFormulaUnavailable(cell, reason) {
    cell.calculationStatus = 'unsupported';
    cell.calculationReason = reason;
}
function extractFormulaDependencyRanges(params) {
    if (/[{}#@]/.test(params.formula) ||
        params.formula.includes('[') ||
        params.formula.includes(']') ||
        /\b(?:INDIRECT|OFFSET)\s*\(/i.test(params.formula)) {
        return null;
    }
    const expression = params.formula.replace(/"(?:[^"]|"")*"/g, match => ' '.repeat(match.length));
    const masked = [...expression];
    const dependencies = [];
    const addRange = (sheetIndex, startAddress, endAddress) => {
        const start = parseCellAddress(startAddress);
        const end = parseCellAddress(endAddress || startAddress);
        if (!start || !end)
            return false;
        dependencies.push({
            sheetIndex,
            startRow: Math.min(start.rowIndex, end.rowIndex),
            endRow: Math.max(start.rowIndex, end.rowIndex),
            startColumn: Math.min(start.columnIndex, end.columnIndex),
            endColumn: Math.max(start.columnIndex, end.columnIndex),
        });
        return true;
    };
    const qualifiedReference = /(?:'((?:[^']|'')+)'|([\p{L}\p{N}_. ]+))!\s*(\$?[A-Z]{1,3}\$?\d+)(?:\s*:\s*(\$?[A-Z]{1,3}\$?\d+))?/giu;
    for (const match of expression.matchAll(qualifiedReference)) {
        const sheetName = (match[1] || match[2] || '').trim().replace(/''/g, "'");
        const sheetIndex = params.sheetIndexByName.get(sheetName);
        if (sheetIndex === undefined || !addRange(sheetIndex, match[3], match[4]))
            return null;
        const start = match.index || 0;
        for (let index = start; index < start + match[0].length; index += 1)
            masked[index] = ' ';
    }
    const unqualifiedExpression = masked.join('');
    for (const match of unqualifiedExpression.matchAll(/\$?([A-Z]{1,3})\$?(\d+)(?:\s*:\s*\$?([A-Z]{1,3})\$?(\d+))?/gi)) {
        const index = match.index || 0;
        const previous = unqualifiedExpression[index - 1] || '';
        const next = unqualifiedExpression[index + match[0].length] || '';
        if (/[A-Z0-9_.]/i.test(previous) || /[A-Z0-9_.]/i.test(next))
            continue;
        const startAddress = `${match[1]}${match[2]}`;
        const endAddress = match[3] && match[4] ? `${match[3]}${match[4]}` : undefined;
        if (!addRange(params.currentSheetIndex, startAddress, endAddress))
            return null;
    }
    return dependencies;
}
function hasRowInRange(rows, startRow, endRow) {
    let lower = 0;
    let upper = rows.length;
    while (lower < upper) {
        const middle = Math.floor((lower + upper) / 2);
        if (rows[middle] < startRow)
            lower = middle + 1;
        else
            upper = middle;
    }
    return lower < rows.length && rows[lower] <= endRow;
}
function propagateUnavailableFormulaDependencies(params) {
    const sheetIndexByName = new Map(params.sheets.map((sheet, sheetIndex) => [sheet.metadata.name, sheetIndex]));
    const dependenciesByCell = new Map();
    for (const [key, formula] of params.formulaCells) {
        dependenciesByCell.set(key, formula.cell.formula
            ? extractFormulaDependencyRanges({
                formula: formula.cell.formula,
                currentSheetIndex: formula.sheetIndex,
                sheetIndexByName,
            })
            : null);
    }
    let changed = true;
    while (changed) {
        changed = false;
        const unavailableRowsBySheetColumn = new Map();
        for (const [key, formula] of params.formulaCells) {
            if (formula.cell.calculationStatus !== 'unsupported')
                continue;
            const [, rowIndex, columnIndex] = key.split(':').map(Number);
            const byColumn = unavailableRowsBySheetColumn.get(formula.sheetIndex) || new Map();
            unavailableRowsBySheetColumn.set(formula.sheetIndex, byColumn);
            const rows = byColumn.get(columnIndex) || [];
            byColumn.set(columnIndex, rows);
            rows.push(rowIndex);
        }
        for (const byColumn of unavailableRowsBySheetColumn.values()) {
            for (const rows of byColumn.values())
                rows.sort((left, right) => left - right);
        }
        for (const [key, formula] of params.formulaCells) {
            if (formula.cell.calculationStatus !== 'uncached')
                continue;
            const dependencies = dependenciesByCell.get(key);
            const unavailable = !dependencies ||
                dependencies.some(dependency => {
                    const byColumn = unavailableRowsBySheetColumn.get(dependency.sheetIndex);
                    if (!byColumn)
                        return false;
                    for (const [columnIndex, rows] of byColumn) {
                        if (columnIndex >= dependency.startColumn &&
                            columnIndex <= dependency.endColumn &&
                            hasRowInRange(rows, dependency.startRow, dependency.endRow)) {
                            return true;
                        }
                    }
                    return false;
                });
            if (!unavailable)
                continue;
            setFormulaUnavailable(formula.cell, 'dependency_unavailable');
            changed = true;
        }
    }
}
function applySpreadsheetFormulaBudget(params) {
    let retainedFormulaCount = 0;
    const dependenciesByCell = new Map();
    const formulaCells = new Map();
    const sheetIndexByName = new Map(params.sheets.map((sheet, sheetIndex) => [sheet.metadata.name, sheetIndex]));
    const incomingRangesBySheet = new Map();
    params.sheets.forEach((sheet, sheetIndex) => {
        for (const [rowIndex, row] of Object.entries(sheet.payload.cells)) {
            for (const [columnIndex, cell] of Object.entries(row)) {
                if (cell.calculationStatus !== 'uncached')
                    continue;
                const key = `${sheetIndex}:${rowIndex}:${columnIndex}`;
                formulaCells.set(key, {
                    cell,
                    sheetIndex,
                    location: { rowIndex: Number(rowIndex), columnIndex: Number(columnIndex) },
                });
                if (!cell.formula)
                    continue;
                for (const dependency of extractFormulaDependencyRanges({
                    formula: cell.formula,
                    currentSheetIndex: sheetIndex,
                    sheetIndexByName,
                }) || []) {
                    if (dependency.sheetIndex === sheetIndex)
                        continue;
                    const ranges = incomingRangesBySheet.get(dependency.sheetIndex) || new Map();
                    incomingRangesBySheet.set(dependency.sheetIndex, ranges);
                    ranges.set(`${dependency.startRow}:${dependency.endRow}:${dependency.startColumn}:${dependency.endColumn}`, dependency);
                }
            }
        }
    });
    params.sheets.forEach((sheet, sheetIndex) => {
        let retainedSheetFormulaCount = 0;
        const priorityRanges = [...(incomingRangesBySheet.get(sheetIndex)?.values() || [])];
        const formulas = [...formulaCells.entries()]
            .filter(([, formula]) => formula.sheetIndex === sheetIndex)
            .sort(([, left], [, right]) => {
            const isPriority = (formula) => priorityRanges.some(range => formula.location.rowIndex >= range.startRow &&
                formula.location.rowIndex <= range.endRow &&
                formula.location.columnIndex >= range.startColumn &&
                formula.location.columnIndex <= range.endColumn);
            return Number(isPriority(right)) - Number(isPriority(left));
        });
        for (const [key, formula] of formulas) {
            const cell = formula.cell;
            const shouldAnalyze = params.workbookTruncated || params.restrictToCurrentSheet;
            const dependencies = shouldAnalyze
                ? cell.formula
                    ? analyzeTruncatedFormula(cell.formula, sheet.metadata.rowCount, sheet.metadata.columnCount)
                    : null
                : [];
            if (!dependencies) {
                setFormulaUnavailable(cell, 'dependency_unavailable');
                continue;
            }
            if (retainedSheetFormulaCount >= params.maxUncachedFormulas) {
                setFormulaUnavailable(cell, 'formula_count_exceeded');
                continue;
            }
            retainedSheetFormulaCount += 1;
            retainedFormulaCount += 1;
            dependenciesByCell.set(key, dependencies);
        }
    });
    const visitState = new Map();
    const dependencyUnavailable = (key) => {
        const state = visitState.get(key);
        if (state === 'unavailable')
            return true;
        if (state === 'available' || state === 'visiting')
            return false;
        const formula = formulaCells.get(key);
        if (!formula || formula.cell.calculationStatus === 'unsupported')
            return true;
        visitState.set(key, 'visiting');
        const unavailable = (dependenciesByCell.get(key) || []).some(location => {
            const dependencyKey = `${formula.sheetIndex}:${cellKey(location)}`;
            const dependency = formulaCells.get(dependencyKey);
            return dependency ? dependencyUnavailable(dependencyKey) : false;
        });
        visitState.set(key, unavailable ? 'unavailable' : 'available');
        if (unavailable)
            setFormulaUnavailable(formula.cell, 'dependency_unavailable');
        return unavailable;
    };
    for (const key of dependenciesByCell.keys())
        dependencyUnavailable(key);
    propagateUnavailableFormulaDependencies({ sheets: params.sheets, formulaCells });
    retainedFormulaCount = 0;
    params.sheets.forEach((sheet, sheetIndex) => {
        let sheetFormulaCount = 0;
        for (const formula of formulaCells.values()) {
            if (formula.sheetIndex !== sheetIndex || formula.cell.calculationStatus !== 'uncached')
                continue;
            retainedFormulaCount += 1;
            sheetFormulaCount += 1;
        }
        sheet.payload.uncachedFormulaCount = sheetFormulaCount;
    });
    return retainedFormulaCount;
}
//# sourceMappingURL=spreadsheetFormulaBudget.js.map