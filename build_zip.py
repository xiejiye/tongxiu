# -*- coding: utf-8 -*-
"""
腾讯云 SCF 代码包构建脚本

为什么不用 PowerShell 的 Compress-Archive：
  它会把 scf_bootstrap 的 Unix 权限位丢成 644，SCF 拉起时直接 502
  （「找不到可执行的 scf_bootstrap」）。这里用 zipfile 手动写 external_attr。

为什么必须用相对路径：
  zip 里的条目名就是解压后的路径。写成 E:/xxx/scf_bootstrap 的话，
  SCF 在 /var/user 下找不到 scf_bootstrap，同样 502。

用法：
  python build_zip.py
输出：
  cog-scf.zip（必须 < 50MB）
"""
import os
import sys
import zipfile
from pathlib import Path

INCLUDE = ["server", "web", "docs", "vendor", "scf_bootstrap"]
SKIP_DIRS = {"__pycache__", ".git", "data", ".pytest_cache", ".mypy_cache", "tests"}
SKIP_SUFFIX = (".pyc", ".pyo", ".log", ".db", ".db-wal", ".db-shm")
OUT = "cog-scf.zip"
MODE_EXEC = 0o755
MODE_FILE = 0o644
# ★ 2026-12-05：zhihu-cli 是随包分发的 Linux 二进制（A 路读本人收藏），
#   必须带执行位，否则 SCF 上 subprocess 直接 PermissionError。
EXEC_NAMES = {"scf_bootstrap", "zhihu-cli"}


def add_file(z: zipfile.ZipFile, path: Path, root: Path) -> None:
    """按相对 root 的 POSIX 路径写入，并设置 Unix 权限位"""
    rel = path.relative_to(root).as_posix()
    info = zipfile.ZipInfo(rel)
    # external_attr 高 16 位才是 Unix mode；低 16 位是 MS-DOS 属性
    info.external_attr = (MODE_EXEC if path.name in EXEC_NAMES else MODE_FILE) << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    z.writestr(info, path.read_bytes())


def main() -> int:
    root = Path(__file__).resolve().parent
    out_path = root / OUT
    if out_path.exists():
        out_path.unlink()

    count = 0
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for item in INCLUDE:
            p = root / item
            if not p.exists():
                print(f"  skip (missing): {item}")
                continue
            if p.is_file():
                add_file(z, p, root)
                count += 1
                continue
            for dirpath, dirnames, filenames in os.walk(p):
                dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
                for fn in filenames:
                    if fn.endswith(SKIP_SUFFIX):
                        continue
                    add_file(z, Path(dirpath) / fn, root)
                    count += 1

    size_mb = out_path.stat().st_size / 1048576
    print(f"[OK] {OUT}  {size_mb:.1f} MB  {count} files")
    if size_mb >= 50:
        print("  [WARN] over SCF 50MB limit -> drop uvloop/httptools/watchfiles/tests in vendor")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
