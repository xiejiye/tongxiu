"""下一篇读哪 —— 反「猜你喜欢」

为什么这个要单独测：
普通推荐算法优化点击率，会让你一直读同一类东西。
在这个产品里那是灾难：读 10 篇同领域浅层，技能树还是一根柱子。
所以推荐逻辑必须能被断言：
  · 不许全是"继续读同一领域"
  · 必须优先补空白领域
  · 收藏读空时不许返回空（那是死路）
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import nextread

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"nr-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

# ---- 场景 1：读过 5 篇同领域，收藏里有 2 篇别的领域 ----
learned1 = [
    {"topic": "费曼学习法", "layer": 4, "tags": ["学习策略"]},
    {"topic": "间隔重复", "layer": 3, "tags": ["学习策略"]},
    {"topic": "刻意练习", "layer": 2, "tags": ["学习策略"]},
    {"topic": "元认知", "layer": 2, "tags": ["学习策略"]},
]
favs1 = [
    {"title": "费曼学习法", "tags": ["学习策略"]},
    {"title": "商场一楼为什么卖化妆品", "tags": ["零售管理"]},
    {"title": "第一笔储蓄怎么配置", "tags": ["个人理财"]},
]
r1 = nextread.summary(learned1, favs1, [])
kinds1 = [x["kind"] for x in r1["recommendations"]]
chk("不是全推「继续读」", kinds1.count("continue") <= 2,
    f"continue={kinds1.count('continue')} / 共 {len(kinds1)}")
chk("有补空白领域", "new_domain" in kinds1, f"kinds={kinds1}")
chk("每条都有理由", all(len(x.get("reason") or "") >= 10 for x in r1["recommendations"]),
    "全部说清了为什么是这篇")
chk("理由说明了领域差异",
    any("别的领域" in (x.get("reason") or "") for x in r1["recommendations"]),
    "出现「能让你的结构在别的领域验证一次」")

# ---- 场景 2：收藏全读过（重度用户） ----
learned2 = [{"topic": f"文{i}", "layer": (i % 4) + 1, "tags": ["A"]} for i in range(5)]
favs2 = [{"title": f"文{i}", "tags": ["A"]} for i in range(5)]
r2 = nextread.summary(learned2, favs2, [])
chk("全读过也给得出推荐", len(r2["recommendations"]) >= 1,
    f"{len(r2['recommendations'])} 条（不能是死路）")
chk("全读过时建议回访或热榜",
    any(x["kind"] in ("revisit", "hot") for x in r2["recommendations"]),
    f"kinds={[x['kind'] for x in r2['recommendations']]}")

# ---- 场景 3：完全没有收藏 ----
r3 = nextread.summary(learned2, [], [])
chk("没收藏时指向热榜", any(x["kind"] == "hot" for x in r3["recommendations"]),
    f"kinds={[x['kind'] for x in r3['recommendations']]}")

# ---- 场景 4：有未解问题优先 ----
r4 = nextread.summary(learned1, favs1, [{"topic": "刻意练习"}])
chk("有未解问题时优先回访",
    r4["recommendations"] and r4["recommendations"][0]["kind"] == "unfinished",
    f"第一条={r4['recommendations'][0]['kind'] if r4['recommendations'] else 'none'}")

# ---- 场景 5：字段完整性 ----
for x in r1["recommendations"]:
    chk(f"字段完整: {x['kind']}",
        all(k in x for k in ("topic", "title", "reason", "kind")),
        x.get("title", "")[:20])

# ---- 场景 6：不许反复推同一篇 ----
# 实测踩过：回合 2 推 B、回合 4 又推 B。逻辑上没错（B 确实只读到 L2），
# 但用户视角是"你怎么又推同一篇" —— 推一次是提醒，推三次是骚扰。
learned6 = [{"topic": "A篇", "layer": 1, "tags": ["X"]}]
favs6 = [{"title": "B篇", "tags": ["X"]}, {"title": "C篇", "tags": ["Y"]},
         {"title": "D篇", "tags": ["Z"]}]
r6a = nextread.summary(learned6, favs6, [])
first_pick = [x["topic"] for x in r6a["recommendations"]][:1]
r6b = nextread.summary(learned6, favs6, [], exclude=first_pick)
second_pick = [x["topic"] for x in r6b["recommendations"]]
chk("排除已推过的就不再出现",
    not (set(first_pick) & set(second_pick)),
    f"第一次 {first_pick} / 第二次 {second_pick}")
chk("排除后仍有别的可推", len(second_pick) >= 1,
    f"{len(second_pick)} 条")

# ---- 服务层 ----
def req(p, body=None):
    d = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=60))

try:
    req("/api/demo/seed", {})
    d = req("/api/next-read")
    chk("端点返回推荐", len(d.get("recommendations") or []) >= 1,
        f"{len(d.get('recommendations') or [])} 条")
    chk("端点报告已涉领域", isinstance(d.get("read_domains"), list),
        f"{len(d.get('read_domains') or [])} 个领域")
except Exception as e:
    chk("next-read 端点", False, str(e)[:70])

print("=" * 60)
ok = sum(res)
print(f"下一篇推荐：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
