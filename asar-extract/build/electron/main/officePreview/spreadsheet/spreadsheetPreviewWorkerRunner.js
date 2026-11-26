"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runSpreadsheetPreviewWorker = runSpreadsheetPreviewWorker;
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const worker_threads_1 = require("worker_threads");
const officePreviewTaskQueue_1 = require("../shared/officePreviewTaskQueue");
const types_1 = require("../shared/types");
const processLimits = (0, types_1.resolveSpreadsheetPreviewLimits)({
    logicalCores: os_1.default.cpus().length,
    totalMemoryBytes: os_1.default.totalmem(),
});
const spreadsheetWorkerQueue = new officePreviewTaskQueue_1.OfficePreviewTaskQueue(processLimits.maxConcurrentTasks, 8);
function getWorkerPath() {
    const colocatedWorkerPath = path_1.default.join(__dirname, 'spreadsheetPreviewWorker.js');
    return fs_1.default.existsSync(colocatedWorkerPath)
        ? colocatedWorkerPath
        : path_1.default.resolve(__dirname, '../../../../build/electron/main/officePreview/spreadsheet/spreadsheetPreviewWorker.js');
}
function runSpreadsheetPreviewWorker(params, signal, options = {}) {
    const queue = options.queue || spreadsheetWorkerQueue;
    const limits = params.limits || processLimits;
    return queue.run(() => new Promise((resolve, reject) => {
        let settled = false;
        let terminating = false;
        const worker = options.createWorker
            ? options.createWorker(getWorkerPath(), { ...params, limits })
            : new worker_threads_1.Worker(getWorkerPath(), {
                workerData: { ...params, limits },
                resourceLimits: {
                    maxOldGenerationSizeMb: limits.workerMemoryMb,
                    stackSizeMb: 8,
                },
            });
        const cleanup = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', handleAbort);
        };
        const settleAfterTermination = (callback) => {
            if (settled || terminating)
                return;
            terminating = true;
            cleanup();
            void worker.terminate().then(() => {
                settled = true;
                callback();
            }, error => {
                settled = true;
                reject(error);
            });
        };
        const handleAbort = () => {
            settleAfterTermination(() => reject(new officePreviewTaskQueue_1.OfficePreviewTaskError('Spreadsheet preview request was cancelled', 'cancelled')));
        };
        const timer = setTimeout(() => {
            const error = new Error('Spreadsheet parsing timed out');
            error.code = 'timeout';
            settleAfterTermination(() => reject(error));
        }, limits.parseTimeoutMs);
        signal.addEventListener('abort', handleAbort, { once: true });
        if (signal.aborted) {
            handleAbort();
            return;
        }
        worker.once('message', (result) => {
            settleAfterTermination(() => {
                if (result.ok)
                    resolve(result.data);
                else {
                    const error = new Error(result.messageKey);
                    error.code = result.reason;
                    reject(error);
                }
            });
        });
        worker.once('error', error => settleAfterTermination(() => reject(error)));
        worker.once('exit', code => {
            if (terminating)
                return;
            settled = true;
            cleanup();
            if (code !== 0) {
                reject(new Error(`Spreadsheet preview worker exited with code ${code}`));
            }
            else {
                reject(new Error('Spreadsheet preview worker exited before returning a result'));
            }
        });
    }), signal);
}
//# sourceMappingURL=spreadsheetPreviewWorkerRunner.js.map