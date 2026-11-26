"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PendingCommandPoller = void 0;
const desktopRelayClient_1 = require("../transport/desktopRelayClient");
const SUCCESS_INTERVAL_MS = {
    active: 5_000,
    idle: 30_000,
};
const ERROR_BACKOFF_MS = [5_000, 10_000, 30_000, 60_000];
class PendingCommandPoller {
    options;
    mode = 'active';
    timer;
    inFlight;
    controller;
    generation = 0;
    failureCount = 0;
    lastPollFailed = false;
    started = false;
    constructor(options) {
        this.options = options;
    }
    start() {
        if (this.started)
            return;
        this.started = true;
        this.generation += 1;
        void this.pollNow();
    }
    setMode(mode) {
        if (this.mode === mode)
            return;
        this.mode = mode;
        if (!this.started || this.inFlight)
            return;
        this.clearTimer();
        this.scheduleNext(this.nextDelay());
    }
    pollNow() {
        if (!this.started)
            return Promise.resolve();
        if (this.inFlight)
            return this.inFlight;
        this.clearTimer();
        const generation = this.generation;
        const controller = new AbortController();
        this.controller = controller;
        const operation = this.runPoll(generation, controller);
        this.inFlight = operation;
        return operation;
    }
    stop() {
        if (!this.started && !this.inFlight && !this.timer)
            return;
        this.started = false;
        this.generation += 1;
        this.controller?.abort();
        this.controller = undefined;
        this.inFlight = undefined;
        this.failureCount = 0;
        this.lastPollFailed = false;
        this.clearTimer();
    }
    async runPoll(generation, controller) {
        let phase = 'list_pending_commands';
        try {
            const commands = await this.options.client.listPendingCommands({
                limit: 100,
                signal: controller.signal,
            });
            if (!this.isCurrent(generation, controller))
                return;
            for (const command of commands) {
                if (!this.isCurrent(generation, controller))
                    return;
                phase = 'handle_pending_command';
                await this.options.sink(command, { source: 'http_recovery' });
            }
            for (const step of this.options.recoverySteps || []) {
                phase = step.phase;
                await step.run(controller.signal);
            }
            if (this.options.afterPoll) {
                phase = 'after_poll';
                await this.options.afterPoll(controller.signal);
            }
            if (!this.isCurrent(generation, controller))
                return;
            this.failureCount = 0;
            this.lastPollFailed = false;
        }
        catch (error) {
            if (!this.isCurrent(generation, controller) || isAbortError(error))
                return;
            this.failureCount += 1;
            this.lastPollFailed = true;
            this.options.onDiagnostic?.({
                kind: 'pending_command_recovery_failed',
                message: 'pending relay command recovery failed',
                phase,
                causeCode: safeRecoveryCauseCode(error),
            });
            if ((0, desktopRelayClient_1.isDeviceLinkUnavailableError)(error)) {
                this.started = false;
                await this.options.onTerminalError?.(error);
            }
        }
        finally {
            if (generation !== this.generation)
                return;
            this.controller = undefined;
            this.inFlight = undefined;
            if (this.started)
                this.scheduleNext(this.nextDelay());
        }
    }
    nextDelay() {
        if (!this.lastPollFailed)
            return SUCCESS_INTERVAL_MS[this.mode];
        return ERROR_BACKOFF_MS[Math.min(this.failureCount - 1, ERROR_BACKOFF_MS.length - 1)];
    }
    scheduleNext(delayMs) {
        this.clearTimer();
        const generation = this.generation;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            if (this.started && generation === this.generation)
                void this.pollNow();
        }, delayMs);
    }
    clearTimer() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = undefined;
    }
    isCurrent(generation, controller) {
        return this.started && generation === this.generation && !controller.signal.aborted;
    }
}
exports.PendingCommandPoller = PendingCommandPoller;
function safeRecoveryCauseCode(error) {
    const record = error && typeof error === 'object' ? error : {};
    const data = record.data && typeof record.data === 'object' ? record.data : {};
    const status = diagnosticScalar(record.status);
    const businessCode = diagnosticScalar(data.code);
    const structured = [
        ...(status ? [`HTTP_${sanitizeDiagnosticToken(status)}`] : []),
        ...(businessCode ? [`CODE_${sanitizeDiagnosticToken(businessCode)}`] : []),
    ];
    if (structured.length)
        return structured.join('_');
    const message = error instanceof Error ? error.message : String(error || 'UNKNOWN');
    const httpStatus = message.match(/(?:HTTP[_ ]|relay request failed:\s*)(\d{3})/i)?.[1];
    if (httpStatus)
        return `HTTP_${httpStatus}`;
    if (/offline|network unavailable/i.test(message))
        return 'OFFLINE';
    if (/timeout|timed out/i.test(message))
        return 'TIMEOUT';
    if (/fetch failed/i.test(message))
        return 'FETCH_FAILED';
    if (/unauthorized|authentication required/i.test(message))
        return 'AUTHENTICATION_REQUIRED';
    if (/^[A-Z][A-Z0-9:_-]{0,119}$/.test(message))
        return message;
    return error instanceof Error
        ? sanitizeDiagnosticToken(error.name).toUpperCase() || 'ERROR'
        : 'UNKNOWN';
}
function diagnosticScalar(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function sanitizeDiagnosticToken(value) {
    return value
        .replace(/[^a-zA-Z0-9:_-]/g, '_')
        .replace(/_+/g, '_')
        .slice(0, 120);
}
function isAbortError(error) {
    return error instanceof Error && error.name === 'AbortError';
}
//# sourceMappingURL=pendingCommandPoller.js.map