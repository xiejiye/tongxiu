"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runDocumentPreviewSourceNormalizer = runDocumentPreviewSourceNormalizer;
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const worker_threads_1 = require("worker_threads");
const officePreviewTaskQueue_1 = require("../shared/officePreviewTaskQueue");
const NORMALIZATION_TIMEOUT_MS = 15_000;
const documentNormalizerQueue = new officePreviewTaskQueue_1.OfficePreviewTaskQueue(1, 4);
function getWorkerPath() {
    const colocatedWorkerPath = path_1.default.join(__dirname, 'documentPreviewSourceNormalizerWorker.js');
    return promises_1.default
        .access(colocatedWorkerPath)
        .then(() => colocatedWorkerPath)
        .catch(() => path_1.default.resolve(__dirname, '../../../../build/electron/main/officePreview/document/documentPreviewSourceNormalizerWorker.js'));
}
function errorWithCode(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}
async function runWorker(input, signal, options) {
    const workerPath = await getWorkerPath();
    return new Promise((resolve, reject) => {
        let settled = false;
        let terminating = false;
        const worker = options.createWorker
            ? options.createWorker(workerPath, input)
            : new worker_threads_1.Worker(workerPath, {
                workerData: input,
                resourceLimits: { maxOldGenerationSizeMb: 192, stackSizeMb: 8 },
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
            settleAfterTermination(() => reject(errorWithCode('Document normalization was cancelled', 'cancelled')));
        };
        const timer = setTimeout(() => settleAfterTermination(() => reject(errorWithCode('Document normalization timed out', 'timeout'))), options.timeoutMs ?? NORMALIZATION_TIMEOUT_MS);
        signal.addEventListener('abort', handleAbort, { once: true });
        if (signal.aborted) {
            handleAbort();
            return;
        }
        worker.once('message', result => settleAfterTermination(() => resolve(result)));
        worker.once('error', error => settleAfterTermination(() => reject(error)));
        worker.once('exit', code => {
            if (terminating)
                return;
            settled = true;
            cleanup();
            reject(new Error(`Document normalization worker exited with code ${code}`));
        });
    });
}
async function runDocumentPreviewSourceNormalizer(params, options = {}) {
    await promises_1.default.mkdir(params.outputDirectory, { recursive: true });
    const temporaryDirectory = await promises_1.default.mkdtemp(path_1.default.join(params.outputDirectory, '.docx-source-'));
    const cleanup = () => promises_1.default.rm(temporaryDirectory, { recursive: true, force: true });
    try {
        const result = await (options.queue || documentNormalizerQueue).run(() => runWorker({
            sourcePath: params.sourcePath,
            outputDirectory: params.outputDirectory,
            temporaryDirectory,
            platform: params.platform ?? process.platform,
            fontDirectory: params.fontDirectory,
        }, params.signal, options), params.signal);
        if (!result.ok)
            throw new Error(result.error);
        if (result.status === 'skipped') {
            await cleanup();
            return { sourcePath: params.sourcePath, cleanup: async () => { } };
        }
        const expectedPath = path_1.default.join(temporaryDirectory, 'preview-source.docx');
        if (path_1.default.resolve(result.sourcePath) !== path_1.default.resolve(expectedPath)) {
            throw new Error('Document normalization worker returned an unexpected path');
        }
        return { sourcePath: result.sourcePath, cleanup };
    }
    catch (error) {
        await cleanup().catch(() => undefined);
        if (error instanceof officePreviewTaskQueue_1.OfficePreviewTaskError)
            throw error;
        throw error;
    }
}
//# sourceMappingURL=documentPreviewSourceNormalizerWorkerRunner.js.map