"""下一站测试 —— 四层读完不能是死路

核心问题（实测）：
L4 的 hook 写着「下一层要动的是这个主语」，但根本没有下一层。
用户读完最爽的一层，被一个空头支票送走 —— 比没有钩子更伤。

这个测试锁两件事：
1. L4 的钩子不许承诺「下一层」
2. L4 之后必须给三个具体、可执行、不需要等模型的去处
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import nextstop, ladder

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"ns-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

# ---- 1. 钩子诚实性 ----
p4 = ladder.build_depth_prompt("测试话题", 4, None)
chk("L4 prompt 明令不许承诺下一层", "不要再写" in p4 and "最后一层" in p4,
    "L4 的钩子规则已改成「指延伸方向」")
p3 = ladder.build_depth_prompt("测试话题", 3, None)
chk("L3 仍然要求暗示下一层", "暗示下一层" in p3, "L3 保留悬念（还有 L4）")
chk("L4 层定义里没有「下一层」字样",
    "下一层" not in ladder.DEPTH_LAYERS[4]["hook"],
    f"L4 hook = {ladder.DEPTH_LAYERS[4]['hook'][:30]}")

# ---- 2. 三组分类都正确 ----
cases = [
    ("它把理解外化，并用反馈驱动修正", "feedback"),
    ("它会让解释权、标准制定权重新分配", "power"),
    ("你要推翻「输入先于理解」这个旧前提", "premise"),
    ("一句没有任何结构词的话", "default"),
]
for ins, want in cases:
    got = nextstop.summary(ins, 4)["kind"]
    chk(f"分类正确: {want}", got == want, f"「{ins[:16]}…」→ {got}")

# ---- 3. 每条下一站都自足 ----
for kind in ("feedback", "power", "premise", "default"):
    stops = nextstop.NEXT_STOPS[kind]
    chk(f"{kind} 有 3 条", len(stops) == 3, f"{len(stops)} 条")
    chk(f"{kind} 每条都有具体动作",
        all(len(a) >= 15 for _t, _w, a in stops),
        f"最短动作 {min(len(a) for _t, _w, a in stops)} 字")

# ---- 4. finished 标记 ----
chk("L4 标记为 finished", nextstop.summary("", 4)["finished"], "读完到底")
chk("L3 不算 finished", not nextstop.summary("", 3)["finished"], "还有一层")

# ---- 5. 服务层 ----
def req(p, body=None):
    d = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=60))

try:
    req("/api/demo/seed", {})
    d = req("/api/next-stops")
    chk("端点返回三条", len(d.get("stops") or []) == 3,
        f"{len(d.get('stops') or [])} 条")
    one = (d.get("stops") or [{}])[0]
    chk("每条带 why + action", bool(one.get("why")) and bool(one.get("action")),
        f"{one.get('title','')[:20]}")
except Exception as e:
    chk("下一站端点", False, str(e)[:70])

print("=" * 60)
ok = sum(res)
print(f"下一站：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
