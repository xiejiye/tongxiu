"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX = void 0;
exports.describeProcessExitCode = describeProcessExitCode;
exports.buildElectronProcessDiagnosticFileName = buildElectronProcessDiagnosticFileName;
exports.serializeElectronProcessDiagnostic = serializeElectronProcessDiagnostic;
exports.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX = 'electron-process-';
function safeDiagnosticToken(value) {
    return value.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80) || 'unknown';
}
function describeProcessExitCode(code) {
    if (code === null || !Number.isFinite(code)) {
        return {
            decimal: null,
            unsignedDecimal: null,
            hex: null,
        };
    }
    const decimal = Math.trunc(code);
    const unsignedDecimal = decimal >>> 0;
    return {
        decimal,
        unsignedDecimal,
        hex: `0x${unsignedDecimal.toString(16).toUpperCase().padStart(8, '0')}`,
    };
}
function buildElectronProcessDiagnosticFileName(eventName, timestamp, sequence) {
    return `${exports.ELECTRON_PROCESS_DIAGNOSTIC_PREFIX}${safeDiagnosticToken(eventName)}-${timestamp.replace(/[:.]/g, '-')}-${sequence}.json`;
}
function serializeElectronProcessDiagnostic(eventName, timestamp, payload) {
    return `${JSON.stringify({
        schemaVersion: 1,
        event: eventName,
        recordedAt: timestamp,
        payload,
    }, null, 2)}\n`;
}
//# sourceMappingURL=crashDiagnosticFormat.js.map