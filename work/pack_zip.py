# -*- coding: utf-8 -*-
"""打 AI Works 部署用的源码包（官方 4.3：上传打包好的 ZIP 源码包）。

必须排除的东西（每一项都有理由，不是随手写的）：
  · server/data/    —— 15.9MB 的本地 sqlite，官方明确"不支持独立数据库托管"，
                       而且这是我自己调试用的数据，绝不能带给评委
  · server/secret_local.py —— 我的 Access Secret，绝不能进包
  · tmp/ work/ .git/ — 调试产物、测试脚本、历史，都不是运行需要的
  · __pycache__     —— 编译缓存，跨机器无用还可能带路径

用法：
  python work/pack_zip.py            # 生成 dist/tongxiu-deploy.zip
  python work/pack_zip.py --verify   # 生成后检查包里没有违禁文件
"""
import os
import sys
import zipfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "dist")
OUT = os.path.join(OUT_DIR, "tongxiu-deploy.zip")

# 只打这些（白名单比黑名单安全：不会因为忘记排除而泄露）
INCLUDE_DIRS = ["server", "web"]
# ★ 2026-12-01：docs/ 是「可吸收架构」的证据（ARCHITECTURE.md 分层图+端口映射表），
#   评委要看的「若知乎接入只换 adapters 层」就写在这里，必须随包一起交付。
INCLUDE_FILES = ["requirements.txt", "README.md", "Procfile",
                 "docs/ARCHITECTURE.md"]

# 目录内仍需排除
EXCLUDE_DIR_NAMES = {"__pycache__", "data", ".pytest_cache", "node_modules"}
EXCLUDE_FILE_NAMES = {"secret_local.py", "tongxiu.db"}
EXCLUDE_SUFFIX = (".db", ".db-wal", ".db-shm", ".pyc", ".log", ".zip")


def _ok(path: str, name: str) -> bool:
    if name in EXCLUDE_FILE_NAMES:
        return False
    if name.endswith(EXCLUDE_SUFFIX):
        return False
    return True


def build() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    n = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for f in INCLUDE_FILES:
            p = os.path.join(ROOT, f)
            if os.path.exists(p):
                z.write(p, f)
                n += 1
        for d in INCLUDE_DIRS:
            base = os.path.join(ROOT, d)
            if not os.path.isdir(base):
                continue
            for cur, dirs, files in os.walk(base):
                dirs[:] = [x for x in dirs if x not in EXCLUDE_DIR_NAMES]
                for f in files:
                    if not _ok(os.path.join(cur, f), f):
                        continue
                    full = os.path.join(cur, f)
                    rel = os.path.relpath(full, ROOT).replace("\\", "/")
                    z.write(full, rel)
                    n += 1
    size = os.path.getsize(OUT) / 1024 / 1024
    print(f"已生成 {OUT}")
    print(f"文件数 {n} · 体积 {size:.2f} MB")
    return n


def verify() -> bool:
    bad = []
    with zipfile.ZipFile(OUT) as z:
        names = z.namelist()
        for n in names:
            low = n.lower()
            if ("secret" in low and low.endswith(".py") and "example" not in low) \
                    or low.endswith((".db", ".pyc", ".log")) or "/data/" in low \
                    or low.startswith(("tmp/", "work/", ".git/")):
                bad.append(n)
        print(f"包内文件 {len(names)} 个")
        for b in bad[:10]:
            print("  ✗ 不该在包里:", b)
        req = "requirements.txt" in names
        main = "server/main.py" in names
        index = "web/index.html" in names
        print(f"  requirements.txt {'✓' if req else '✗'}")
        print(f"  server/main.py {'✓' if main else '✗'}")
        print(f"  web/index.html {'✓' if index else '✗'}")
        return not bad and req and main and index


if __name__ == "__main__":
    build()
    if "--verify" in sys.argv:
        ok = verify()
        print("PACK_RESULT", "PASS" if ok else "FAIL")
        sys.exit(0 if ok else 1)