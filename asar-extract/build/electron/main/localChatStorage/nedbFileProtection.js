"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.repairNedbBylineBreaks = exports.escapeNedbBylineBreaks = void 0;
const fs_1 = __importDefault(require("fs"));
const NEDB_BYLINE_BREAK_RE = /[\u0085\u2028\u2029]/g;
const NEDB_BYLINE_BREAK_TEST_RE = /[\u0085\u2028\u2029]/;
function resolveBackupPath(filePath) {
    const basePath = `${filePath}.corrupt-backup`;
    if (!fs_1.default.existsSync(basePath))
        return basePath;
    let suffix = 1;
    while (fs_1.default.existsSync(`${basePath}.${suffix}`))
        suffix += 1;
    return `${basePath}.${suffix}`;
}
const escapeNedbBylineBreaks = (line) => line.replace(NEDB_BYLINE_BREAK_RE, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
exports.escapeNedbBylineBreaks = escapeNedbBylineBreaks;
const repairNedbBylineBreaks = (filePath) => {
    const temporaryPath = `${filePath}.repairing-${process.pid}-${Date.now()}`;
    let backupPath = '';
    try {
        if (!fs_1.default.existsSync(filePath))
            return false;
        const raw = fs_1.default.readFileSync(filePath, 'utf8');
        if (!NEDB_BYLINE_BREAK_TEST_RE.test(raw))
            return false;
        const repaired = raw.split('\n').map(exports.escapeNedbBylineBreaks).join('\n');
        backupPath = resolveBackupPath(filePath);
        fs_1.default.writeFileSync(temporaryPath, repaired, 'utf8');
        fs_1.default.renameSync(filePath, backupPath);
        try {
            fs_1.default.renameSync(temporaryPath, filePath);
        }
        catch (error) {
            fs_1.default.renameSync(backupPath, filePath);
            throw error;
        }
        console.warn(`[nedb] Repaired embedded line separators in ${filePath}; original backed up to ${backupPath}`);
        return true;
    }
    catch (error) {
        try {
            if (fs_1.default.existsSync(temporaryPath))
                fs_1.default.unlinkSync(temporaryPath);
        }
        catch {
            // Keep the original repair error.
        }
        console.error(`[nedb] Failed to repair embedded line separators in ${filePath}`, error);
        return false;
    }
};
exports.repairNedbBylineBreaks = repairNedbBylineBreaks;
//# sourceMappingURL=nedbFileProtection.js.map