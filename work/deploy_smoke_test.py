# -*- coding: utf-8 -*-
"""部署包烟雾测试：把 dist 里的 zip 当成评委拿到的东西，验证它能跑。

为什么要这个：AI Works 上传后如果构建失败，48 小时窗口里没有返工时间。
所以在本地先把「解压→起服务→打接口→重启→看数据」跑一遍。

判定：
  1. 包里不含 .db / secret / __pycache__
  2. 解压后能独立启动（隔离 venv，不继承项目路径）
  3. /api/health 返回 200 且 ok
  4. 首页能被服务（>=100KB）
  5. 写入后重启，数据仍在（restored=True）

用法：python work/deploy_smoke_test.py
产物：tmp/deploytest/（中间件，跑完可删）
"""
import os
import shutil
import subprocess
import sys
import time
import zipfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import httpx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP = os.path.join(ROOT, "dist", "tongxiu-deploy.zip")
WORK = os.path.join(ROOT, "tmp", "deploytest")
PORT = 8013
BASE = f"http://127.0.0.1:{PORT}"
ROWS = []


def check(name, ok, detail=""):
    ROWS.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def venv_py():
    p = os.path.join(WORK, ".venv", "Scripts", "python.exe")
    return p if os.path.exists(p) else os.path.join(WORK, ".venv", "bin", "python")


def start():
    env = dict(os.environ)
    env.pop("ZHIHU_ACCESS_SECRET", None)   # 模拟平台：没有本地秘钥
    p = subprocess.Popen([venv_py(), "-m", "uvicorn", "main:app",
                          "--host", "127.0.0.1", "--port", str(PORT)],
                         cwd=os.path.join(WORK, "server"),
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         env=env)
    for _ in range(40):
        time.sleep(1)
        try:
            if httpx.get(f"{BASE}/api/health", timeout=3).status_code == 200:
                return p
        except Exception:
            pass
    return p


def kill(p):
    try:
        p.terminate()
        p.wait(timeout=10)
    except Exception:
        try:
            p.kill()
        except Exception:
            pass


def main():
    if not os.path.exists(ZIP):
        print("先跑 python work/pack_zip.py 生成包")
        return 1

    # 1. 包内容
    with zipfile.ZipFile(ZIP) as z:
        names = z.namelist()
    bad = [n for n in names
           if n.lower().endswith((".db", ".pyc"))
           or "/data/" in n or n.endswith("secret_local.py")]
    check("包里无 db/secret/pyc", not bad, f"{len(names)} 个文件，违规 {len(bad)}")

    # 2. 解压 + 隔离 venv
    shutil.rmtree(WORK, ignore_errors=True)
    os.makedirs(WORK, exist_ok=True)
    with zipfile.ZipFile(ZIP) as z:
        z.extractall(WORK)
    subprocess.run([sys.executable, "-m", "venv", "--system-site-packages",
                    os.path.join(WORK, ".venv")],
                   check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    check("解压 + 建隔离环境", os.path.exists(venv_py()))

    # 3. 启动
    p = start()
    try:
        h = httpx.get(f"{BASE}/api/health", timeout=10).json()
        check("包内服务能启动", bool(h.get("ok")), f"level={h.get('level')}")
        r = httpx.get(f"{BASE}/", timeout=20)
        check("首页可访问", r.status_code == 200 and len(r.content) > 100_000,
              f"{r.status_code} · {len(r.content)//1024}KB")

        # 4. 写入 → 重启 → 仍在
        hd = {"X-Client-Id": "smoke_persist"}
        d = httpx.post(f"{BASE}/api/demo/seed", headers=hd, timeout=60, json={}).json()
        lv0 = d.get("level")
        kill(p)
        p = start()
        h2 = httpx.get(f"{BASE}/api/health", headers=hd, timeout=10).json()
        check("重启后数据仍在", h2.get("level") == lv0 and h2.get("restored") is True,
              f"重启前 Lv{lv0} → 重启后 Lv{h2.get('level')} · restored={h2.get('restored')}")
    finally:
        kill(p)

    ok = sum(1 for _, o, _ in ROWS if o)
    print("=" * 60)
    print(f"部署包烟雾测试：{ok}/{len(ROWS)}")
    print(f"DEPLOY_SMOKE {ok}/{len(ROWS)}")
    return 0 if ok == len(ROWS) else 1


if __name__ == "__main__":
    sys.exit(main())