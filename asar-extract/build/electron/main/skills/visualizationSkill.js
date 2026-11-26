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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.visualizationSkillDigest = visualizationSkillDigest;
exports.assertVisualizationSkillUnchanged = assertVisualizationSkillUnchanged;
exports.ensureVisualizationSkill = ensureVisualizationSkill;
exports.isBundledVisualizationSkill = isBundledVisualizationSkill;
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
/** Hash the whole managed package; unknown files and links must prevent an automatic update. */
async function visualizationSkillDigest(directory) {
    const files = [];
    const walk = async (relative) => {
        const absolute = node_path_1.default.join(directory, relative);
        const stat = await fs.lstat(absolute);
        if (stat.isSymbolicLink())
            return false;
        if (stat.isDirectory()) {
            for (const entry of await fs.readdir(absolute)) {
                if (!(await walk(node_path_1.default.join(relative, entry))))
                    return false;
            }
        }
        else if (stat.isFile()) {
            files.push([
                relative.split(node_path_1.default.sep).join('/'),
                (0, node_crypto_1.createHash)('sha256')
                    .update(await fs.readFile(absolute))
                    .digest('hex'),
            ]);
        }
        else
            return false;
        return true;
    };
    try {
        if (!(await walk('')))
            return null;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
    files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(files)).digest('hex');
}
async function assertVisualizationSkillUnchanged(directory, expected) {
    if ((await visualizationSkillDigest(directory)) !== expected)
        throw new Error('Skill content changed before update; current files were preserved');
}
/** Update only a recognized, untouched bundled copy. Never undo edits, disable or uninstall. */
async function ensureVisualizationSkill(options) {
    const marker = node_path_1.default.join(options.profile, '.raccoon-visualize-provisioned');
    const exists = async (file) => {
        try {
            await fs.lstat(file);
            return true;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return false;
            throw error;
        }
    };
    const target = node_path_1.default.join(options.profile, 'skills', 'raccoon-visualize');
    const receipt = node_path_1.default.join(options.profile, '.raccoon-visualize-managed.json');
    const sourceDigest = await visualizationSkillDigest(options.source);
    if (!sourceDigest)
        throw new Error('Bundled visualization skill is not a regular directory');
    if (await exists(marker)) {
        if ((await fs.readFile(marker, 'utf8')) !== 'installed\n' || !(await exists(target)))
            return;
        const installedDigest = await visualizationSkillDigest(target);
        if (!installedDigest)
            return;
        if (installedDigest !== sourceDigest) {
            if (options.isEnabled && !(await options.isEnabled()))
                return;
            const readJSON = async (file) => {
                try {
                    return JSON.parse(await fs.readFile(file, 'utf8'));
                }
                catch (error) {
                    if (error.code === 'ENOENT' || error instanceof SyntaxError)
                        return null;
                    throw error;
                }
            };
            const previous = await readJSON(receipt);
            const known = await readJSON(node_path_1.default.join(options.source, 'managed-revisions.json'));
            const recognized = previous?.version === 1
                ? previous.digest === installedDigest
                : known?.version === 1 &&
                    Array.isArray(known.digests) &&
                    known.digests.includes(installedDigest);
            if (!recognized)
                return;
            await options.install(options.source, {
                overwrite: true,
                expectedName: 'raccoon-visualize',
                expectedContentHash: installedDigest,
            });
        }
        if ((await visualizationSkillDigest(target)) === sourceDigest)
            await fs.writeFile(receipt, JSON.stringify({ version: 1, digest: sourceDigest }) + '\n');
        return;
    }
    const installed = !(await exists(target));
    if (installed) {
        await options.install(options.source, { overwrite: false, expectedName: 'raccoon-visualize' });
    }
    await fs.writeFile(marker, installed ? 'installed\n' : 'existing\n', { flag: 'wx' });
    if (installed && (await visualizationSkillDigest(target)) === sourceDigest)
        await fs.writeFile(receipt, JSON.stringify({ version: 1, digest: sourceDigest }) + '\n');
}
async function isBundledVisualizationSkill(profile) {
    try {
        return ((await fs.readFile(node_path_1.default.join(profile, '.raccoon-visualize-provisioned'), 'utf8')) ===
            'installed\n');
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return false;
        throw error;
    }
}
//# sourceMappingURL=visualizationSkill.js.map