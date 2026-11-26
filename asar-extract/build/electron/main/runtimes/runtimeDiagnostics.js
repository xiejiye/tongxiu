"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactRuntimeDiagnostic = redactRuntimeDiagnostic;
/** Keep credentials and signed download URLs out of model-facing diagnostics. */
function redactRuntimeDiagnostic(value) {
    return value
        .replace(/https?:\/\/[^\s"'<>]+/gi, '[download URL]')
        .replace(/\b(?:authorization|proxy-authorization)\s*:\s*[^\r\n]+/gi, 'authorization: [redacted]')
        .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
        .replace(/((?:token|password|secret|api[_-]?key|authorization)\s*[=:]\s*)\S+/gi, '$1[redacted]');
}
//# sourceMappingURL=runtimeDiagnostics.js.map