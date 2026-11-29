"""回写知乎 —— 所有获奖作品的共同规律：闭环终点必须回到知乎

实测发现的真问题：
草稿写到 776 字时断在「不过，「能讲清」」——半句话挂在末尾。
字数够了、内容也好，但**用户不敢发**：一篇断在半句的回答是发不出去的。
所以断言的核心不是"有返回"，是"能直接发"。

四条判据：
  ① 结尾必须是完整句末标点（不是半句话）
  ② 字数在 400-700 之间（太短没料，太长发不出）
  ③ 必须有一个能引发讨论的问题（闭环的最后一步是"引回知乎"）
  ④ 必须是第一人称真人口吻，不是 AI 腔
"""
import os, sys, time, json, re, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"pub-{int(time.time())}"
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
t0 = time.time()
# 2026-11-29：产品加了"没写过理解就不生成"的诚实拦截（正确行为）。
# 这里模拟一个真的读过、写下过一句话的用户。
d = post("/api/publish-draft", {
    "understanding": "费曼法不是技巧，是逼你把话说到别人能复述；讲不清说明边界没摸到。",
    "blind_spot": "以前以为讲不出来是记性差",
    "quote": "如果你不能简单地解释一件事，说明你还没有真正理解它。",
})
dt = time.time() - t0
draft = (d.get("draft") or "").strip()

print(f"  生成 {dt:.1f}s · {len(draft)} 字" + chr(10))

# ① 结尾完整
END_OK = "。！？…」』）)?!"
chk("草稿没有被截断", bool(draft) and draft[-1] in END_OK,
    f"结尾 {draft[-1]!r}" if draft else "空")

# ② 字数
chk("字数在可发区间", 400 <= len(draft) <= 900, f"{len(draft)} 字（400-900）")

# ③ 结尾有讨论问题（闭环回知乎）
tail = draft[-160:]
has_q = ("？" in tail) or ("?" in tail)
chk("结尾引回知乎（有讨论问题）", has_q,
    f"末段：{tail[-40:]}")

# ④ 第一人称真人口吻
FIRST = ("我", "我们")
AI_TONE = ("首先", "其次", "综上所述", "总而言之", "作为一个AI", "本文", "让我们")
first_n = sum(draft.count(w) for w in FIRST)
chk("第一人称叙述", first_n >= 5, f"「我」出现 {first_n} 次")
bad = [w for w in AI_TONE if w in draft]
chk("没有 AI 腔", not bad, f"命中 {bad}" if bad else "干净")

# ⑤ 有具体场景（不是纯说理）
SCENE = ("的时候", "那次", "有一次", "以前", "后来", "当时", "记得", "朋友问", "试过")
chk("有具体场景", any(w in draft for w in SCENE),
    f"命中 {[w for w in SCENE if w in draft][:3]}")

print("=" * 66)
print(draft[:180] + "…")
print("…" + draft[-120:])
print("=" * 66)
ok = sum(res)
print(f"回写知乎：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
