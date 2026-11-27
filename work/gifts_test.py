"""升级礼物测试 —— 奖励必须是"确定性惊喜"

为什么单独测：
奖励系统的失败方式很隐蔽——不是报错，而是"打开是空的"。
模型挂了、内容没生成、字段丢了，用户看到的就是一片空白。
所以礼物必须是静态内容 + 每级都有 + 每份自足。
"""
import os, sys, time
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import gifts, urllib.request, json

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"gift-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

# ---- 静态层：不依赖服务 ----
chk("礼物总数够多", len(gifts.LEVEL_GIFTS) >= 10, f"{len(gifts.LEVEL_GIFTS)} 份")
levels = [g[0] for g in gifts.LEVEL_GIFTS]
chk("等级不重复", len(set(levels)) == len(levels), f"{len(set(levels))} 个不同等级")
chk("每份都有「怎么用」", all(len(g[4]) >= 8 for g in gifts.LEVEL_GIFTS),
    "全部有可执行动作")
chk("每份正文够长", all(len(g[3]) >= 30 for g in gifts.LEVEL_GIFTS),
    f"最短 {min(len(g[3]) for g in gifts.LEVEL_GIFTS)} 字")
types = {g[1] for g in gifts.LEVEL_GIFTS}
chk("类型多样", len(types) >= 3, f"{len(types)} 种: {sorted(types)}")

# ---- 递进性：低等级不能一次全给 ----
s3 = gifts.summary(3)
s20 = gifts.summary(20)
chk("低等级只解锁少数", s3["count"] < s20["count"], f"Lv3={s3['count']} < Lv20={s20['count']}")
chk("满级全部解锁", s20["count"] == len(gifts.LEVEL_GIFTS),
    f"{s20['count']}/{len(gifts.LEVEL_GIFTS)}")

# ---- 下一份提示（期待感） ----
chk("有下一份提示", bool(s3.get("next")), f"Lv3 下一份 {s3['next'].get('title','')}")
chk("满级无下一份", not s20.get("next"), "Lv20 已收完")

# ---- 服务层：端点真返内容 ----
def req(p, body=None):
    d = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=60))

try:
    req("/api/demo/seed", {})
    g = req("/api/gifts")
    chk("礼物端点有内容", len(g.get("unlocked") or []) > 0,
        f"Lv{g.get('level')} 解锁 {len(g.get('unlocked') or [])} 份")
    one = (g.get("unlocked") or [{}])[0]
    chk("带类型标签", bool(one.get("type_label")), one.get("type_label",""))
    chk("带颜色（前端画色条）", bool(one.get("color")), one.get("color",""))
    chk("带 now 标记", "is_new" in one, f"is_new={one.get('is_new')}")
except Exception as e:
    chk("礼物端点", False, str(e)[:70])

print("=" * 60)
ok = sum(res)
print(f"升级礼物：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
