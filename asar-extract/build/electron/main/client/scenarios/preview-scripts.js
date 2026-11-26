"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCENARIO_SCRIPT_HASHES = void 0;
exports.adaptScenarioScripts = adaptScenarioScripts;
exports.readScenarioScript = readScenarioScript;
/** HTML 预览允许注入的固定脚本清单及摘要，防止案例引用任意本地脚本。 */
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
exports.SCENARIO_SCRIPT_HASHES = {
    'echarts-5.5.0.min.js': '42f8329d989b6f6539dd2b15bbdf0d82025762ac112fbb60dc57b27d7bcf3946',
    'echarts-5.5.1.min.js': 'e84270bd0cd5bdf60fefc26d00c2a391cb2e81f4d26a7a9ee16185a54773a3cf',
    'echarts-5.6.0.min.js': 'bf4a223524e40b77c304bec67e1222cf551f14880cf42c69dc046558e11c07b1',
};
const sources = new Map([
    ['https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js', 'echarts-5.6.0.min.js'],
    ['https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js', 'echarts-5.5.0.min.js'],
    ['https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js', 'echarts-5.5.1.min.js'],
]);
/** Resource adaptation only, NOT sanitization. The response CSP/sandbox remains authoritative. */
function adaptScenarioScripts(html, origin) {
    const scripts = new Set();
    const content = html.replace(/(<script\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (original, prefix, quote, source) => {
        const name = sources.get(source);
        if (!name)
            return original;
        scripts.add(name);
        return `${prefix}${quote}${origin}/${name}${quote}`;
    });
    return { content, scripts: [...scripts] };
}
/** The application supplies its packaged vendor directory, never a renderer path. */
async function readScenarioScript(root, name) {
    if (!Object.hasOwn(exports.SCENARIO_SCRIPT_HASHES, name))
        throw new Error('场景脚本标识无效');
    const bytes = await promises_1.default.readFile(node_path_1.default.join(root, name));
    // Git may check text files out with CRLF on Windows. Hash the canonical LF
    // representation so the pinned upstream script stays verifiable on every host.
    const canonical = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    if ((0, node_crypto_1.createHash)('sha256').update(canonical).digest('hex') !== exports.SCENARIO_SCRIPT_HASHES[name])
        throw new Error('场景脚本完整性校验失败');
    return new Uint8Array(bytes).buffer;
}
//# sourceMappingURL=preview-scripts.js.map