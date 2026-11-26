"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pickExecutableFromWhichOutput = pickExecutableFromWhichOutput;
/**
 * 解析 `which` / `where` 命令的 stdout,挑出最适合 spawn 的可执行路径。
 *
 * Windows where 通常返回多行候选,例如:
 *   C:\Users\xxx\AppData\Roaming\npm\npx        ← 无扩展名 shell shim,Python subprocess 无法直接 spawn
 *   C:\Users\xxx\AppData\Roaming\npm\npx.cmd    ← .cmd 包装器,可被 spawn
 *
 * 所以 Win 下优先挑 `.cmd|.exe|.bat|.ps1`,降级到首行;非 Win 直接取首行。
 *
 * 抽出为纯函数避免 cliRuntime / browserToolsManager 重复实现导致的不一致。
 */
function pickExecutableFromWhichOutput(stdout, platform = process.platform) {
    const lines = stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length === 0)
        return null;
    if (platform === 'win32') {
        return lines.find(p => /\.(cmd|exe|bat|ps1)$/i.test(p)) ?? lines[0];
    }
    return lines[0];
}
//# sourceMappingURL=whichOutput.js.map