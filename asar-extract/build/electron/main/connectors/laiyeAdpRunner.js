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
const promises_1 = require("node:fs/promises");
const node_module_1 = require("node:module");
const path = __importStar(require("node:path"));
const node_url_1 = require("node:url");
const localCredentialEncryption_1 = require("./localCredentialEncryption");
// Preserve native ESM loading in the CommonJS runtime build. No vendor code is bundled.
const importModule = new Function('specifier', 'return import(specifier)');
async function main() {
    const file = process.env.RACCOON_ADP_CREDENTIAL_PATH;
    if (!file)
        throw new Error('credential path unavailable');
    if (process.argv.includes('--write-credential')) {
        let value = '';
        process.stdin.setEncoding('utf8');
        for await (const chunk of process.stdin) {
            value += chunk;
            if (value.length > 64 * 1024)
                throw new Error('credential too large');
        }
        if (!value.trim())
            throw new Error('credential unavailable');
        (0, localCredentialEncryption_1.writeLocalCredential)(file, value.trim());
        return;
    }
    if (process.argv.includes('--read-credential')) {
        process.stdout.write((0, localCredentialEncryption_1.readLocalCredential)(file) || '');
        return;
    }
    const root = process.env.RACCOON_ADP_PACKAGE_ROOT;
    if (!root || !path.isAbsolute(root))
        throw new Error('package path unavailable');
    const vendor = path.join(root, 'node_modules/@laiye-adp/mcp');
    const manifestPath = path.join(vendor, 'package.json');
    const manifest = JSON.parse(await (0, promises_1.readFile)(manifestPath, 'utf8'));
    if (manifest.name !== '@laiye-adp/mcp' || manifest.version !== process.env.RACCOON_ADP_VERSION)
        throw new Error('unsupported vendor version');
    const load = (relative) => importModule((0, node_url_1.pathToFileURL)(path.join(vendor, relative)).href);
    if (process.argv.includes('--check-install')) {
        // Import dependencies without starting a server or making a cloud request.
        const resolve = (0, node_module_1.createRequire)(manifestPath).resolve;
        await Promise.all([
            load('dist/adp-client.js'),
            load('dist/operations.js'),
            ...['server/index.js', 'server/stdio.js', 'types.js'].map(entry => importModule((0, node_url_1.pathToFileURL)(resolve(`@modelcontextprotocol/sdk/${entry}`)).href)),
        ]);
        await (0, promises_1.readFile)(path.join(vendor, 'dist/index.js'));
        return;
    }
    const key = (0, localCredentialEncryption_1.readLocalCredential)(file);
    if (!key)
        throw new Error('credential unavailable');
    process.env.ADP_API_KEY = key;
    process.env.API_SOURCE = 'shangtang-connector';
    process.env.ADP_ACCEPT_LANGUAGE = 'zh';
    if (process.argv.includes('--check-auth')) {
        const { operations } = await load('dist/operations.js');
        const { callAdpOperation } = await load('dist/adp-client.js');
        const operation = operations.find((item) => item.name === 'list_custom_extract_apps');
        if (!operation)
            throw new Error('unsupported vendor version');
        const result = await callAdpOperation(operation, { timeout_seconds: 20 });
        if (!result || typeof result !== 'object' || result.code !== 'success')
            throw new Error('authentication rejected');
        return;
    }
    await load('dist/index.js');
}
void main().catch(() => {
    // Upstream errors may include response data or credentials. Never forward them.
    process.stderr.write('Laiye ADP connector could not start or authenticate.\n');
    process.exitCode = 1;
});
//# sourceMappingURL=laiyeAdpRunner.js.map