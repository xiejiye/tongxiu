"""AI 场景价值 —— 评委权重 40% 的那一栏，拿什么证明

评委看 AI 产品最怕两件事：
  1. 套模板：换个话题，输出的还是同一套话
  2. 假 AI：看起来像 AI 写的，其实是规则拼的，或者根本没读内容

这个脚本用三个可量化的角度验证：
  · 跨话题独立性：完全不同的两篇，机制重合度必须很低
  · 内容特异性：输出里必须出现该话题的具体细节（商场→扶梯/试色，储蓄→触发条件）
  · 层级差异化：同一篇的 L1 与 L4 不能是同一段话

如果这三条都过，那"AI 真的在读你收藏的具体内容"就不是话术。
"""
import os, sys, time, json, difflib, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"aiv-{int(time.time())}"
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

# 两个领域完全不同的话题
TOPIC_A = "为什么商场一楼永远卖化妆品，顶楼才是电影院"
TOPIC_B = "普通人的第一笔储蓄，应该怎么配置"
# 各自必须出现的内容线索（说明 AI 真的读了）
A_HINTS = ("商场", "一楼", "扶梯", "试", "停留", "动线", "影院", "品类", "客流")
B_HINTS = ("储蓄", "钱", "触发", "冲动", "配置", "收", "风险", "现金")

try:
    a = post("/api/ladder/depth", {"topic": TOPIC_A, "layer": 2})
    b = post("/api/ladder/depth", {"topic": TOPIC_B, "layer": 2})
except Exception as e:
    chk("两次深度解读", False, str(e)[:70])
    print("=" * 60)
    sys.exit(1)

ins_a = (a.get("insight") or "") + (a.get("upset") or "") + (a.get("evidence") or "")
ins_b = (b.get("insight") or "") + (b.get("upset") or "") + (b.get("evidence") or "")

# ---- 1. 跨话题独立性 ----
ov = difflib.SequenceMatcher(None, a.get("insight") or "", b.get("insight") or "").ratio()
chk("不同话题的机制不重合", ov < 0.45,
    f"重合 {ov:.0%}（需 <45%；高了说明在套模板）")

# ---- 2. 内容特异性 ----
hit_a = [w for w in A_HINTS if w in ins_a]
hit_b = [w for w in B_HINTS if w in ins_b]
chk("商场那篇带商场细节", len(hit_a) >= 3, f"命中 {hit_a[:5]}")
chk("储蓄那篇带储蓄细节", len(hit_b) >= 3, f"命中 {hit_b[:5]}")
chk("两篇细节不串台", not (len([w for w in A_HINTS if w in ins_b]) >= 3),
    "话题 A 的细节没大量出现在话题 B")

# ---- 3. 层级差异化（这是关键：跨话题不同是自然的，同话题分层才见功夫）----
try:
    L = {}
    for _lv in (1, 2, 3, 4):
        L[_lv] = post("/api/ladder/depth", {"topic": TOPIC_A, "layer": _lv})

    ov14 = difflib.SequenceMatcher(
        None, L[1].get("insight") or "", L[4].get("insight") or "").ratio()
    chk("同篇 L1 与 L4 不是同一段话", ov14 < 0.45,
        f"重合 {ov14:.0%}（需 <45%）")

    # ★ 相邻层不许是同一件事 —— 这条才真正能抓住"套模板"
    #   （实测教训：只验"跨话题不同"时，删掉所有 focus 测试仍然全过，
    #     因为话题不同输出自然不同。必须验同话题的相邻层。）
    worst = 0.0
    worst_pair = ""
    for _lv in (2, 3, 4):
        o = difflib.SequenceMatcher(
            None, L[_lv - 1].get("insight") or "", L[_lv].get("insight") or "").ratio()
        if o > worst:
            worst, worst_pair = o, f"L{_lv-1}→L{_lv}"
    chk("相邻两层不是同义改写", worst < 0.55,
        f"最高 {worst:.0%}（{worst_pair}，需 <55%；超了说明下一层在重复上一层）")

    # L4 必须真的"推翻前提"，不是"更深的机制"
    l4txt = (L[4].get("insight") or "") + (L[4].get("upset") or "")
    PREMISE_WORDS = ("前提", "假设", "以为", "默认", "本来", "旧", "推翻", "范式")
    chk("L4 谈的是前提而不是机制", any(w in l4txt for w in PREMISE_WORDS),
        f"命中 {[w for w in PREMISE_WORDS if w in l4txt]}")

    chk("L4 有诚实边界（basis/caveat）",
        L[4].get("basis") == "inferred" or bool(L[4].get("caveat")),
        f"basis={L[4].get('basis')} caveat={'有' if L[4].get('caveat') else '无'}")
except Exception as e:
    chk("层级差异化", False, str(e)[:60])

# ---- 4. 输出不是空壳 ----
chk("输出有实质长度", len(a.get("insight") or "") >= 80,
    f"{len(a.get('insight') or '')} 字")
chk("有具体例子（不是空谈）", len(a.get("evidence") or "") >= 40,
    f"{len(a.get('evidence') or '')} 字")

print("=" * 60)
print("=== 话题 A（商场）机制 ===")
print((a.get("insight") or "")[:130])
print("=== 话题 B（储蓄）机制 ===")
print((b.get("insight") or "")[:130])
print("=" * 60)
ok = sum(res)
print(f"AI 场景价值：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
