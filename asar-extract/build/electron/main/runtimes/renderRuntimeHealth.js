"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.probeRenderBinary = probeRenderBinary;
exports.smokeCheckRenderBinary = smokeCheckRenderBinary;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_url_1 = require("node:url");
const node_util_1 = require("node:util");
const run = (0, node_util_1.promisify)(node_child_process_1.execFile);
// Every probe gets an isolated LibreOffice profile, including Windows. Never contact an open GUI instance.
async function probeRenderBinary(kind, binary, signal, timeout = 60_000) {
    const profile = kind === 'libreoffice' ? await fs.mkdtemp(path.join(os.tmpdir(), 'raccoon-lo-probe-')) : null;
    try {
        const { stdout, stderr } = await run(binary, kind === 'libreoffice'
            ? [`-env:UserInstallation=${(0, node_url_1.pathToFileURL)(profile).href}`, '--headless', '--version']
            : ['-v'], { timeout, windowsHide: true, signal, maxBuffer: 1024 * 1024 });
        const output = `${stdout}\n${stderr}`.trim();
        const expected = kind === 'libreoffice' ? /LibreOffice(?:Dev)?\s+\d+\./ : /pdftoppm version\s+\d+\./;
        if (!expected.test(output))
            throw new Error('RENDER_RUNTIME_INVALID_VERSION');
        return output.split('\n').find(line => expected.test(line));
    }
    finally {
        if (profile)
            await fs.rm(profile, { recursive: true, force: true });
    }
}
async function smokeCheckRenderBinary(kind, binary, signal) {
    await probeRenderBinary(kind, binary, signal, 60_000);
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'raccoon-render-smoke-'));
    try {
        if (kind === 'libreoffice') {
            await fs.writeFile(path.join(directory, 'smoke.txt'), 'Raccoon Work rendering check\n');
            await run(binary, [
                `-env:UserInstallation=${(0, node_url_1.pathToFileURL)(path.join(directory, 'profile')).href}`,
                '--headless',
                '--convert-to',
                'pdf',
                '--outdir',
                directory,
                path.join(directory, 'smoke.txt'),
            ], { timeout: 60_000, windowsHide: true, signal });
            const pdf = await fs.readFile(path.join(directory, 'smoke.pdf'));
            if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-')))
                throw new Error('RENDER_RUNTIME_SMOKE_FAILED');
        }
        else {
            // A tiny self-contained PDF avoids relying on either LibreOffice or the Node fallback for Poppler validation.
            const objects = [
                '<< /Type /Catalog /Pages 2 0 R >>',
                '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> /Contents 4 0 R >>',
                '<< /Length 0 >>\nstream\n\nendstream',
            ];
            let pdf = '%PDF-1.4\n';
            const offsets = [0];
            objects.forEach((object, index) => {
                offsets.push(Buffer.byteLength(pdf));
                pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
            });
            const xref = Buffer.byteLength(pdf);
            pdf += `xref\n0 5\n0000000000 65535 f \n${offsets
                .slice(1)
                .map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`)
                .join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
            await fs.writeFile(path.join(directory, 'smoke.pdf'), pdf);
            await run(binary, [
                '-f',
                '1',
                '-singlefile',
                '-scale-to',
                '72',
                '-png',
                path.join(directory, 'smoke.pdf'),
                path.join(directory, 'page'),
            ], { timeout: 30_000, windowsHide: true, signal });
            const png = await fs.readFile(path.join(directory, 'page.png'));
            if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
                throw new Error('RENDER_RUNTIME_SMOKE_FAILED');
        }
    }
    finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}
//# sourceMappingURL=renderRuntimeHealth.js.map