"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeDocumentPreviewSourceInWorker = normalizeDocumentPreviewSourceInWorker;
const worker_threads_1 = require("worker_threads");
const documentPreviewSourceNormalizer_1 = require("./documentPreviewSourceNormalizer");
async function normalizeDocumentPreviewSourceInWorker(input) {
    try {
        const result = await (0, documentPreviewSourceNormalizer_1.createNormalizedDocumentPreviewSource)({
            sourcePath: input.sourcePath,
            outputDirectory: input.outputDirectory,
            temporaryDirectory: input.temporaryDirectory,
            platform: input.platform,
            fontDirectory: input.fontDirectory,
        });
        return result.sourcePath === input.sourcePath
            ? { ok: true, status: 'skipped' }
            : { ok: true, status: 'normalized', sourcePath: result.sourcePath };
    }
    catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}
if (!worker_threads_1.isMainThread && worker_threads_1.parentPort) {
    const workerPort = worker_threads_1.parentPort;
    void normalizeDocumentPreviewSourceInWorker(worker_threads_1.workerData).then(result => workerPort.postMessage(result));
}
//# sourceMappingURL=documentPreviewSourceNormalizerWorker.js.map