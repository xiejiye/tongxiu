"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMobileRelayLogger = createMobileRelayLogger;
const electron_log_1 = __importDefault(require("electron-log"));
const security_1 = require("../../../security");
function createMobileRelayLogger(stage, sink = electron_log_1.default) {
    const emit = (level, operation, fields = {}) => {
        sink[level]('[mobile-remote]', sanitizeFields(stage, operation, fields));
    };
    return {
        info: (operation, fields) => emit('info', operation, fields),
        warn: (operation, fields) => emit('warn', operation, fields),
        error: (operation, fields) => emit('error', operation, fields),
    };
}
function sanitizeFields(stage, operation, fields) {
    const result = { stage, operation };
    copyString(result, fields, 'status');
    copyString(result, fields, 'source');
    copyNumber(result, fields, 'attempt');
    copyNumber(result, fields, 'durationMs');
    copyString(result, fields, 'errorCode');
    copyString(result, fields, 'phase');
    copyString(result, fields, 'causeCode');
    copyRedactedIdentifier(result, fields, 'commandId');
    copyRedactedIdentifier(result, fields, 'conversationId');
    copyRedactedIdentifier(result, fields, 'localConversationId');
    copyRedactedIdentifier(result, fields, 'executionId');
    copyString(result, fields, 'commandType');
    copyNumber(result, fields, 'count');
    copyString(result, fields, 'mode');
    return result;
}
function copyString(target, source, key) {
    const value = source[key];
    if (typeof value === 'string' && value)
        target[key] = value;
}
function copyNumber(target, source, key) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value))
        target[key] = value;
}
function copyRedactedIdentifier(target, source, key) {
    const value = source[key];
    if (typeof value === 'string' && value)
        target[key] = (0, security_1.redactIdentifier)(value);
}
//# sourceMappingURL=mobileRelayLog.js.map