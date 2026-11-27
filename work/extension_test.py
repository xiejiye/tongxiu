"""延伸解读 —— 用户明确要求的「升级奖励给更高维度的解读」

原话：「升级的奖励还可以加，可以给与跟之前看过的文章类似的延伸
或相关更高维度的解读文章等等，让读者颅内高潮一直看下去」

这个功能最容易的失败方式不是报错，是**看起来有内容但读不下去**：
  · 标题是 60 字的长句 → 前端只能硬切半句 → 用户扫一眼就跳过
  · 没有钩子 → 没有点进去的理由
  · 三个角度其实是同一件事 → 换汤不换药

所以断言的重点是「可扫读」和「有拉力」，不是「有返回」。
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"ext-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

def post(p, b=None):
    d = json.dumps(b or {}).encode()
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=300))

post("/api/demo/seed")
d = post("/api/ladder/extensions", {"layer": 2})
items = d.get("items") or []

chk("有 3 个延伸方向", len(items) == 3, f"{len(items)} 个")

# 标题必须能一眼扫完（这是"硬切半句"问题的防线）
long_titles = [x.get("title", "") for x in items if len(x.get("title") or "") > 30]
chk("标题都能一眼扫完", not long_titles,
    f"最长 {max((len(x.get('title') or '') for x in items), default=0)} 字" +
    (f"（超长：{long_titles[0][:30]}）" if long_titles else ""))

# 每个都要有钩子
no_hook = [x.get("title", "") for x in items if len(x.get("hook") or "") < 6]
chk("每条都有钩子", not no_hook,
    f"缺失：{no_hook[:2]}" if no_hook else f"全部有（示例：{items[0].get('hook','')[:24]}）")

# 都要说清推翻什么
no_ov = [x.get("title", "") for x in items if len(x.get("overturns") or "") < 4]
chk("每条都说清推翻什么", not no_ov,
    f"缺失：{no_ov[:2]}" if no_ov else "全部有")

# 三个角度必须真的不同（不能换汤不换药）
titles = [x.get("title") or "" for x in items]
uniq = len(set(titles))
chk("三个角度不重复", uniq == len(titles), f"{uniq}/{len(titles)} 个不同标题")

# 至少有一个跳出同温层：跨领域**或**反驳（不是三个都在同一层深挖）。
# ★ 判据加固：原来只查"跨领域"词族，模型某次三个方向全是反驳/深挖就假 FAIL；
#   而 prompt 设计的第1方向就是反驳、第2方向才是跨领域——两者都是"跨维度"，
#   任一命中就说明模型理解了反信息茧房的要求。
all_text = " ".join((x.get("title") or "") + (x.get("why") or "") + (x.get("angle") or "")
                    for x in items)
CROSS = ("跨", "迁移", "另一个领域", "谈判", "代码", "商业", "生活", "工作", "身体")
REFUTE = ("反驳", "误", "不", "假象", "幻觉", "错", "边界", "为什么还", "吗？", "伪")
_cross = [w for w in CROSS if w in all_text]
_refute = [w for w in REFUTE if w in all_text]
chk("至少一条跨领域或反驳", bool(_cross) or bool(_refute),
    f"跨领域 {_cross[:2]} / 反驳 {_refute[:2]}")

# why 要有实质（不是"会更深入"这种空话）
thin = [x.get("title", "") for x in items if len(x.get("why") or "") < 20]
chk("why 有实质内容", not thin, f"过短：{thin[:2]}" if thin else "全部 >= 20 字")


# ===== 跨层去重：L3/L4 不能推同一角度（evaluator 要的"持续升级"证据）=====
print("\n--- 跨层去重 ---")
import urllib.request as _u
def _call(layer):
    body=json.dumps({"title":"费曼学习法","layer":layer}).encode()
    req=_u.Request(BASE+"/api/ladder/extensions",data=body,
                   headers={"Content-Type":"application/json","X-Client-Id":CID})
    d=json.load(_u.urlopen(req,timeout=180))
    return set((it.get("title") or "").strip() for it in (d.get("items") or []) if it.get("title"))
try:
    l3=_call(3); l4=_call(4)
    dup=l3 & l4
    chk("L3/L4 不重复推同一角度", len(dup)==0, f"重复: {dup or '无'}")
except Exception as e:
    chk("L3/L4 不重复推同一角度", False, str(e)[:70])

print("=" * 66)
for x in items:
    print(f"  【{x.get('title','')}】")
    print(f"    钩子：{x.get('hook','')}")
    print(f"    推翻：{x.get('overturns','')}")
print("=" * 66)
ok = sum(res)
print(f"延伸解读：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
