"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getExcelSelectionInfo = getExcelSelectionInfo;
exports.readExcelRange = readExcelRange;
exports.writeExcelRange = writeExcelRange;
/**
 * Excel Bridge — 通过 AppleScript 直接读写 Excel 数据
 * 仅 macOS 支持；不经过剪贴板，不需要激活窗口
 */
const child_process_1 = require("child_process");
const electron_log_1 = __importDefault(require("electron-log"));
const isMac = process.platform === 'darwin';
// ── 内部工具 ────────────────────────────────────────────────────
/** 大数据读写用更大 buffer 和更长超时 */
function runAppleScript(lines, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
        const args = lines.flatMap(line => ['-e', line]);
        (0, child_process_1.execFile)('osascript', args, { maxBuffer: 10 * 1024 * 1024, timeout: timeoutMs }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || error.message || 'AppleScript 执行失败').trim()));
                return;
            }
            resolve(String(stdout || '').trim());
        });
    });
}
function escapeAS(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
/** 用 | 做字段分隔符，解析 AppleScript 返回的元数据行 */
function parseMeta(line, count) {
    const parts = line.split('|');
    while (parts.length < count)
        parts.push('');
    return parts;
}
// ── 选区信息 ────────────────────────────────────────────────────
async function getExcelSelectionInfo() {
    if (!isMac)
        throw new Error('Excel Bridge 仅支持 macOS');
    const start = Date.now();
    const output = await runAppleScript([
        'tell application "Microsoft Excel"',
        '  set sel to selection',
        '  set addr to get address of sel',
        '  set rc to count of rows of sel',
        '  set cc to count of columns of sel',
        '  set sn to name of active sheet',
        '  set ur to used range of active sheet',
        '  set ura to get address of ur',
        '  set urc to count of rows of ur',
        '  set ucc to count of columns of ur',
        '  return sn & "|" & addr & "|" & rc & "|" & cc & "|" & ura & "|" & urc & "|" & ucc',
        'end tell',
    ]);
    const p = parseMeta(output, 7);
    const info = {
        sheetName: p[0],
        address: p[1],
        rowCount: parseInt(p[2]) || 0,
        colCount: parseInt(p[3]) || 0,
        usedRangeAddress: p[4],
        usedRangeRows: parseInt(p[5]) || 0,
        usedRangeCols: parseInt(p[6]) || 0,
    };
    electron_log_1.default.info('[ExcelBridge] getSelectionInfo', { ...info, elapsed: Date.now() - start });
    return info;
}
// ── 读取数据 ────────────────────────────────────────────────────
const MAX_CELLS = 10_000;
/**
 * 读取 Excel 指定区域的数据。
 * @param rangeAddress 如 "A1:D100"；省略则读整张表的 used range
 */
async function readExcelRange(rangeAddress) {
    if (!isMac)
        throw new Error('Excel Bridge 仅支持 macOS');
    const start = Date.now();
    const rangeExpr = rangeAddress
        ? `range "${escapeAS(rangeAddress)}" of active sheet`
        : 'used range of active sheet';
    electron_log_1.default.info('[ExcelBridge] readRange start', { rangeAddress: rangeAddress || '(used range)' });
    const output = await runAppleScript([
        'tell application "Microsoft Excel"',
        `  set rng to ${rangeExpr}`,
        '  set addr to get address of rng',
        '  set sn to name of active sheet',
        '  set rc to count of rows of rng',
        '  set cc to count of columns of rng',
        `  if rc * cc > ${MAX_CELLS} then`,
        '    return sn & "|" & addr & "|" & rc & "|" & cc & linefeed & "ERROR:RANGE_TOO_LARGE:" & rc & "x" & cc',
        '  end if',
        '  set output to ""',
        '  repeat with r from 1 to rc',
        '    set rowStr to ""',
        '    repeat with c from 1 to cc',
        '      set v to value of cell r of column c of rng',
        '      if v is missing value then set v to ""',
        '      if c = 1 then',
        '        set rowStr to (v as text)',
        '      else',
        '        set rowStr to rowStr & tab & (v as text)',
        '      end if',
        '    end repeat',
        '    if r = 1 then',
        '      set output to rowStr',
        '    else',
        '      set output to output & linefeed & rowStr',
        '    end if',
        '  end repeat',
        '  return sn & "|" & addr & "|" & rc & "|" & cc & linefeed & output',
        'end tell',
    ]);
    // 首行是元数据（| 分隔），后续行是表格数据（tab 分隔）
    const firstLF = output.indexOf('\n');
    const metaLine = firstLF >= 0 ? output.substring(0, firstLF) : output;
    const data = firstLF >= 0 ? output.substring(firstLF + 1) : '';
    const p = parseMeta(metaLine, 4);
    const result = {
        sheetName: p[0],
        address: p[1],
        rowCount: parseInt(p[2]) || 0,
        colCount: parseInt(p[3]) || 0,
        data,
    };
    electron_log_1.default.info('[ExcelBridge] readRange done', {
        rows: result.rowCount,
        cols: result.colCount,
        dataLen: data.length,
        elapsed: Date.now() - start,
    });
    return result;
}
// ── 写入数据 ────────────────────────────────────────────────────
/**
 * 写入数据到 Excel 指定区域。
 * @param rangeAddress 目标范围，如 "E1:E100" 或 "A1"
 * @param data 二维数组，每行一个子数组
 */
async function writeExcelRange(rangeAddress, data) {
    if (!isMac)
        throw new Error('Excel Bridge 仅支持 macOS');
    const start = Date.now();
    const dataPreview = data.slice(0, 5).map(row => row.join('\t'));
    electron_log_1.default.info('[ExcelBridge] writeRange start', {
        rangeAddress,
        rows: data.length,
        cols: data[0]?.length || 0,
        preview: dataPreview,
        truncated: data.length > 5,
    });
    // 构建 AppleScript list 字面量: {{"a","b"},{"c","d"}}
    const asRows = data.map(row => {
        const cells = row.map(v => `"${escapeAS(String(v ?? ''))}"`);
        return `{${cells.join(', ')}}`;
    });
    const listLiteral = `{${asRows.join(', ')}}`;
    try {
        await runAppleScript([
            'tell application "Microsoft Excel"',
            `  set value of range "${escapeAS(rangeAddress)}" of active sheet to ${listLiteral}`,
            '  calculate active sheet',
            '  activate',
            'end tell',
        ]);
        electron_log_1.default.info('[ExcelBridge] writeRange done', { elapsed: Date.now() - start });
        return { success: true };
    }
    catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        electron_log_1.default.warn('[ExcelBridge] writeRange failed', { error: msg, elapsed: Date.now() - start });
        return { success: false, error: msg };
    }
}
//# sourceMappingURL=excelBridge.js.map