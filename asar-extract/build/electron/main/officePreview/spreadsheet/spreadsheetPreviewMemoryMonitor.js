"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpreadsheetPreviewMemoryMonitor = void 0;
const MEBIBYTE = 1024 * 1024;
const RENDERER_WORKING_SET_WARNING_KIB = 1.5 * 1024 * 1024;
const SAMPLE_INTERVAL_MS = 2_000;
const SHEET_PAYLOAD_WARNING_BYTES = {
    low: 12 * MEBIBYTE,
    standard: 24 * MEBIBYTE,
    high: 48 * MEBIBYTE,
};
const FORMULA_CONTEXT_WARNING_BYTES = {
    low: 24 * MEBIBYTE,
    standard: 48 * MEBIBYTE,
    high: 96 * MEBIBYTE,
};
class SpreadsheetPreviewMemoryMonitor {
    options;
    previews = new Map();
    sampleTimer = null;
    constructor(options) {
        this.options = options;
    }
    start(params) {
        const state = {
            ...params,
            sheetBytes: new Map(),
            formulaContextSheetIds: new Set(),
            peakRendererWorkingSetKib: 0,
            payloadWarningEmitted: false,
            formulaContextWarningEmitted: false,
            rendererWarningEmitted: false,
        };
        this.previews.set(params.previewId, state);
        if (params.initialSheetBytes !== undefined) {
            this.recordSheetPayload({
                previewId: params.previewId,
                ownerWebContentsId: params.ownerWebContentsId,
                sheetId: params.activeSheetId,
                payloadBytes: params.initialSheetBytes,
                purpose: 'active-sheet',
            });
        }
        this.ensureSampling();
    }
    recordSheetPayload(params) {
        const state = this.previews.get(params.previewId);
        if (!state || state.ownerWebContentsId !== params.ownerWebContentsId)
            return;
        const payloadBytes = Math.max(0, params.payloadBytes);
        state.sheetBytes.set(params.sheetId, payloadBytes);
        if (params.purpose === 'formula-context') {
            state.formulaContextSheetIds.add(params.sheetId);
        }
        else {
            state.activeSheetId = params.sheetId;
        }
        if (!state.payloadWarningEmitted && payloadBytes > SHEET_PAYLOAD_WARNING_BYTES[state.tier]) {
            state.payloadWarningEmitted = true;
            this.options.logger.warn('[spreadsheet-memory] Sheet payload threshold exceeded', {
                previewId: state.previewId,
                tier: state.tier,
                loadingMode: state.loadingMode,
                sheetId: params.sheetId,
                payloadBytes,
                thresholdBytes: SHEET_PAYLOAD_WARNING_BYTES[state.tier],
            });
        }
        const formulaContextSheetIds = this.getFormulaContextSheetIds(state);
        const formulaContextBytes = [...formulaContextSheetIds].reduce((total, sheetId) => total + (state.sheetBytes.get(sheetId) || 0), 0);
        if (state.formulaContextSheetIds.size > 0 &&
            !state.formulaContextWarningEmitted &&
            formulaContextBytes > FORMULA_CONTEXT_WARNING_BYTES[state.tier]) {
            state.formulaContextWarningEmitted = true;
            this.options.logger.warn('[spreadsheet-memory] formula context threshold exceeded', {
                previewId: state.previewId,
                tier: state.tier,
                loadingMode: state.loadingMode,
                sheetCount: formulaContextSheetIds.size,
                formulaContextBytes,
                thresholdBytes: FORMULA_CONTEXT_WARNING_BYTES[state.tier],
            });
        }
    }
    sampleNow() {
        for (const state of this.previews.values()) {
            const workingSetKib = this.options.getRendererWorkingSetKib(state.rendererProcessId);
            if (workingSetKib === undefined)
                continue;
            state.peakRendererWorkingSetKib = Math.max(state.peakRendererWorkingSetKib, workingSetKib);
            if (!state.rendererWarningEmitted && workingSetKib > RENDERER_WORKING_SET_WARNING_KIB) {
                state.rendererWarningEmitted = true;
                this.options.logger.warn('[spreadsheet-memory] Renderer working set threshold exceeded', {
                    previewId: state.previewId,
                    tier: state.tier,
                    loadingMode: state.loadingMode,
                    rendererProcessId: state.rendererProcessId,
                    workingSetKib,
                    peakWorkingSetKib: state.peakRendererWorkingSetKib,
                    thresholdKib: RENDERER_WORKING_SET_WARNING_KIB,
                });
            }
        }
    }
    release(previewId, ownerWebContentsId) {
        const state = this.previews.get(previewId);
        if (!state || state.ownerWebContentsId !== ownerWebContentsId)
            return;
        this.previews.delete(previewId);
        this.stopSamplingIfIdle();
    }
    releaseOwner(ownerWebContentsId) {
        for (const [previewId, state] of this.previews) {
            if (state.ownerWebContentsId === ownerWebContentsId)
                this.previews.delete(previewId);
        }
        this.stopSamplingIfIdle();
    }
    dispose() {
        this.previews.clear();
        if (this.sampleTimer)
            clearInterval(this.sampleTimer);
        this.sampleTimer = null;
    }
    getFormulaContextSheetIds(state) {
        const sheetIds = new Set(state.formulaContextSheetIds);
        sheetIds.add(state.activeSheetId);
        return sheetIds;
    }
    ensureSampling() {
        if (this.sampleTimer || !this.previews.size)
            return;
        this.sampleTimer = setInterval(() => this.sampleNow(), this.options.sampleIntervalMs || SAMPLE_INTERVAL_MS);
        this.sampleTimer.unref?.();
    }
    stopSamplingIfIdle() {
        if (this.previews.size || !this.sampleTimer)
            return;
        clearInterval(this.sampleTimer);
        this.sampleTimer = null;
    }
}
exports.SpreadsheetPreviewMemoryMonitor = SpreadsheetPreviewMemoryMonitor;
//# sourceMappingURL=spreadsheetPreviewMemoryMonitor.js.map