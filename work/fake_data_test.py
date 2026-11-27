# -*- coding: utf-8 -*-
"""假数据常驻扫描 —— 用户可见文案里不许有写死的假数字

为什么需要：
这个产品反复被"写死 47 篇 / 187 天 / 30天会员"坑过——
评委对着真实收藏夹一看就穿帮。之前是发现一个修一个，
这个测试把所有已知假数字模式一次性锁住，改代码时再写死就会被抓。

只扫用户可见文件（web/index.html、server/*.py），排除注释/文档/测试本身。
"""
import os, re, sys
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
res = []

# 已知的假数字模式：这些数字和产品真实数据无关，写死就是自相矛盾
FAKE_PATTERNS = {
    "47 篇": r"47\s*篇",
    "187 天": r"187\s*天",
    "305 天": r"305\s*天",
    "30 天会员": r"30\s*天.{0,4}会员",
}

FILES = ["web/index.html", "server/main.py", "server/immersion.py",
         "server/ladder.py", "server/engine.py"]

def chk(name, ok, detail):
    res.append(ok)
    print(f"{'[PASS]' if ok else '[FAIL]'} {name} | {detail}")

print("=" * 62)
print("假数据常驻扫描 —— 用户可见文案里的写死数字")
print("=" * 62)

for rel in FILES:
    path = os.path.join(BASE, rel)
    if not os.path.exists(path):
        continue
    lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    for label, pat in FAKE_PATTERNS.items():
        hits = []
        for i, line in enumerate(lines, 1):
            s = line.strip()
            # 排除注释、文档字符串内容、本测试自己的模式定义
            if s.startswith(("#", "//", "*", "<!--", "--")):
                continue
            if re.search(pat, line):
                hits.append(f"L{i}:{s[:50]}")
        chk(f"{rel} 无「{label}」", not hits,
            "干净" if not hits else f"{len(hits)} 处 {hits[:2]}")

# 反例自检：确认这个扫描器真的能抓到假数据（不是永远通过的假判据）
probe = "你收藏了 47 篇，读懂了几层？"
chk("扫描器可失败性", bool(re.search(r"47\s*篇", probe)),
    "注入假数据能被抓到")

print("=" * 62)
ok = sum(res)
print(f"假数据扫描：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
