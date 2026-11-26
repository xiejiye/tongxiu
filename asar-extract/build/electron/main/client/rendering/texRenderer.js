"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TEX_SVG_LIMIT = exports.TEX_SOURCE_LIMIT = void 0;
exports.validateTexRequest = validateTexRequest;
exports.createTexRenderer = createTexRenderer;
const node_path_1 = __importDefault(require("node:path"));
const node_worker_threads_1 = require("node:worker_threads");
exports.TEX_SOURCE_LIMIT = 32 * 1024;
exports.TEX_SVG_LIMIT = 1024 * 1024;
function validateTexRequest(input) {
    if (Object.keys(input).some(key => !['source', 'language'].includes(key)) ||
        typeof input.source !== 'string' ||
        !input.source.trim() ||
        Buffer.byteLength(input.source) > exports.TEX_SOURCE_LIMIT ||
        !['latex', 'tex', 'tikz', 'chemfig'].includes(String(input.language)))
        throw new Error('Invalid TeX rendering request');
    return { source: input.source, language: input.language };
}
/** Serial, disposable WASM jobs: TeX sees its bundled memory filesystem, never host files. */
function createTexRenderer(workerPath = node_path_1.default.join(__dirname, 'texWorker.js'), timeout = 10_000) {
    let tail = Promise.resolve();
    let queued = 0;
    let closed = false;
    let cancel;
    function compile(input) {
        if (closed)
            throw new Error('TeX renderer closed');
        return new Promise((resolve, reject) => {
            const worker = new node_worker_threads_1.Worker(workerPath, {
                workerData: input,
                resourceLimits: { maxOldGenerationSizeMb: 256 },
                stdout: true,
                stderr: true,
            });
            // Consume engine diagnostics without logging model-authored source.
            worker.stdout.resume();
            worker.stderr.resume();
            let settled = false;
            const finish = (svg) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timer);
                cancel = undefined;
                void worker.terminate().then(() => {
                    if (svg)
                        resolve(svg);
                    else
                        reject(new Error('TeX preview unavailable'));
                }, reject);
            };
            const timer = setTimeout(() => finish(), timeout);
            cancel = () => finish();
            worker.once('message', (value) => finish(typeof value === 'string' &&
                Buffer.byteLength(value) <= exports.TEX_SVG_LIMIT &&
                /^<svg\b/.test(value)
                ? value
                : undefined));
            worker.once('error', () => finish());
            worker.once('exit', () => finish());
        });
    }
    return {
        render(input) {
            const request = validateTexRequest(input);
            if (closed || queued >= 8)
                return Promise.reject(new Error('TeX renderer unavailable'));
            queued++;
            const result = tail.then(() => compile(request));
            tail = result.then(() => undefined, () => undefined);
            return result.finally(() => {
                queued--;
            });
        },
        async close() {
            closed = true;
            cancel?.();
            await tail;
        },
    };
}
//# sourceMappingURL=texRenderer.js.map