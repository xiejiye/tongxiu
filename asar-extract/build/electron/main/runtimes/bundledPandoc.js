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
exports.augmentEnvWithBundledPandoc = augmentEnvWithBundledPandoc;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
/** Pandoc is unpacked at build time so document tasks never need a runtime download. */
function augmentEnvWithBundledPandoc(env) {
    const directory = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'pandoc')
        : path.join(electron_1.app.getAppPath(), 'build-resources', 'pandoc', `${process.platform}-${process.arch}`);
    const binary = path.join(directory, process.platform === 'win32' ? 'pandoc.exe' : 'pandoc');
    try {
        if (!fs.statSync(binary).isFile())
            return env;
        if (process.platform !== 'win32')
            fs.accessSync(binary, fs.constants.X_OK);
    }
    catch {
        return env;
    }
    const entries = [directory, ...(env.PATH || '').split(path.delimiter).filter(Boolean)];
    return { ...env, PATH: [...new Set(entries)].join(path.delimiter) };
}
//# sourceMappingURL=bundledPandoc.js.map