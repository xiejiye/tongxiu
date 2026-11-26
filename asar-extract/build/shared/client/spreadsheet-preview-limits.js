"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.STANDARD_SPREADSHEET_PREVIEW_LIMITS = void 0;
exports.resolveSpreadsheetPreviewLimits = resolveSpreadsheetPreviewLimits;
const MEBIBYTE = 1024 * 1024;
const GIBIBYTE = 1024 * MEBIBYTE;
const FIXED_TIMEOUTS = {
    parseTimeoutMs: 60_000,
    formulaTimeoutMs: 10_000,
    chartRenderTimeoutMs: 5_000,
};
const LIMITS_BY_TIER = {
    low: {
        workerMemoryMb: 256,
        maxFullParseWorksheetXmlBytes: 32 * MEBIBYTE,
        maxFullParseCoreXmlBytes: 48 * MEBIBYTE,
        maxFormulaContextBytes: 32 * MEBIBYTE,
        maxCells: 500_000,
        maxStreamingCells: 300_000,
        maxSheetPayloadBytes: 16 * MEBIBYTE,
        maxWorkbookPayloadBytes: 128 * MEBIBYTE,
        maxDrawingPackageBytes: 16 * MEBIBYTE,
        maxDrawingRelationships: 100,
        maxUncachedFormulas: 10_000,
        maxChartDataPoints: 50_000,
        maxConcurrentTasks: 1,
    },
    standard: {
        workerMemoryMb: 512,
        maxFullParseWorksheetXmlBytes: 64 * MEBIBYTE,
        maxFullParseCoreXmlBytes: 96 * MEBIBYTE,
        maxFormulaContextBytes: 64 * MEBIBYTE,
        maxCells: 2_000_000,
        maxStreamingCells: 1_000_000,
        maxSheetPayloadBytes: 32 * MEBIBYTE,
        maxWorkbookPayloadBytes: 256 * MEBIBYTE,
        maxDrawingPackageBytes: 32 * MEBIBYTE,
        maxDrawingRelationships: 250,
        maxUncachedFormulas: 40_000,
        maxChartDataPoints: 250_000,
        maxConcurrentTasks: 2,
    },
    high: {
        workerMemoryMb: 768,
        maxFullParseWorksheetXmlBytes: 96 * MEBIBYTE,
        maxFullParseCoreXmlBytes: 112 * MEBIBYTE,
        maxFormulaContextBytes: 128 * MEBIBYTE,
        maxCells: 5_000_000,
        maxStreamingCells: 2_000_000,
        maxSheetPayloadBytes: 64 * MEBIBYTE,
        maxWorkbookPayloadBytes: 512 * MEBIBYTE,
        maxDrawingPackageBytes: 64 * MEBIBYTE,
        maxDrawingRelationships: 500,
        maxUncachedFormulas: 100_000,
        maxChartDataPoints: 1_000_000,
        maxConcurrentTasks: 3,
    },
};
function resolveSpreadsheetPreviewLimits(params) {
    const cores = Number.isFinite(params.logicalCores) ? Math.max(1, params.logicalCores) : 1;
    const totalMemoryBytes = Number.isFinite(params.totalMemoryBytes)
        ? Math.max(0, params.totalMemoryBytes)
        : 0;
    const tier = cores <= 4 || totalMemoryBytes < 8 * GIBIBYTE
        ? 'low'
        : cores >= 9 && totalMemoryBytes >= 16 * GIBIBYTE
            ? 'high'
            : 'standard';
    return { tier, ...LIMITS_BY_TIER[tier], ...FIXED_TIMEOUTS };
}
exports.STANDARD_SPREADSHEET_PREVIEW_LIMITS = resolveSpreadsheetPreviewLimits({
    logicalCores: 8,
    totalMemoryBytes: 8 * GIBIBYTE,
});
//# sourceMappingURL=spreadsheet-preview-limits.js.map