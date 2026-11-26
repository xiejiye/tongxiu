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
exports.getSofficeRelativeCandidates = getSofficeRelativeCandidates;
exports.getSystemSofficeCandidates = getSystemSofficeCandidates;
const path = __importStar(require("path"));
function getSofficeRelativeCandidates(platform) {
    if (platform === 'win32') {
        return [
            path.join('bin', 'soffice.com'),
            path.join('program', 'soffice.com'),
            path.join('LibreOffice', 'program', 'soffice.com'),
            path.join('bin', 'soffice.exe'),
            path.join('program', 'soffice.exe'),
            path.join('LibreOffice', 'program', 'soffice.exe'),
        ];
    }
    if (platform === 'darwin') {
        return [
            path.join('bin', 'soffice'),
            path.join('LibreOffice.app', 'Contents', 'MacOS', 'soffice'),
        ];
    }
    return [path.join('bin', 'soffice'), path.join('program', 'soffice')];
}
function getSystemSofficeCandidates(platform, env = process.env) {
    if (platform === 'darwin') {
        return ['/Applications/LibreOffice.app/Contents/MacOS/soffice', 'soffice', 'libreoffice'];
    }
    if (platform !== 'win32') {
        return ['soffice', 'libreoffice'];
    }
    const installRoots = [
        env.ProgramFiles,
        env['ProgramFiles(x86)'],
        env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs') : null,
    ].filter((root) => Boolean(root));
    const commonInstallDirectories = installRoots.map(root => path.join(root, 'LibreOffice', 'program'));
    for (const drive of ['D', 'E', 'F', 'G']) {
        commonInstallDirectories.push(`${drive}:\\LibreOffice\\program`);
        commonInstallDirectories.push(`${drive}:\\Program Files\\LibreOffice\\program`);
        commonInstallDirectories.push(`${drive}:\\Program Files (x86)\\LibreOffice\\program`);
    }
    return [
        'soffice.com',
        ...commonInstallDirectories.map(directory => path.join(directory, 'soffice.com')),
        'soffice.exe',
        'soffice',
        'libreoffice',
        ...commonInstallDirectories.map(directory => path.join(directory, 'soffice.exe')),
    ];
}
//# sourceMappingURL=renderRuntimeSoffice.js.map