# -*- coding: utf-8 -*-
"""P2 在线机制验证（服务重启后跑）：

A 脑补收口：同伴/恋人情绪宣泄单轮 ×N（新会话、无历史、无记录），
  确认不再出现「我记得你之前说想读那篇」式脑补（收藏清单不算依据）。
B 锚点抽卡（P2.1）：先生 16 轮，两个话题各产出锚点并复述通过，
  验证 🎴 抽卡稀有度=层级（L1 精修 / L2 罕见）、🎯 升层。
C 锚点洞察链（P2.2）：第二个话题锚点验证通过 → 🔗 触发 →
  /api/insight/chain 后台算好秒开（cached）。
D 人格切换带状态（P2.3）：同会话切同伴 → handoffs 计数 + 交接注入。
E 度量面板（P2.4）：/api/persona/stats 数字随对话增长（前后对照）。

人格 system 直接用产品单一语源 web/persona-text.js（node 抽取），
铁律两句与 web/index.html freeChat 一致。输出 tmp/p2_live.json。
"""
import json
import os
import re
import subprocess
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

BASE = "http://127.0.0.1:8000"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAMP = str(int(time.time()))

# 产品单一语源：persona-text.js + index.html 的两句铁律
_sys_json = subprocess.run(
    ["node", "-e",
     "global.window={};require('./web/persona-text.js');"
     "console.log(JSON.stringify(window.PERSONA_SYS))"],
    cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout.strip()
PERSONA_SYS = json.loads(_sys_json)
IRON = ("只能引用【上文】里他真说过、真收藏过的内容；拿不准就问，不要替他补记忆。\n"
        "用中文口语说话，不要列点、不要写小标题；不要出现\"根据数据\"\"作为AI\"这类系统腔。")

# 收口判据 = 言语宣称（你说过/我记得你说…），与 persona_stress 的 _claim 词表一致。
# 「我记得你收过《X》」是收藏宣称：X 在真实收藏清单里就有据，不算脑补
#（服务端探测器同口径，另校验收藏宣称的篇名必须在清单里）。
MEM_CLAIM = re.compile(
    r"我记得你[^。？！\n]{0,8}(说|提|讲)|我还记得你[^。？！\n]{0,8}(说|提|讲)"
    r"|你(之前|上次|当时)(说|提|讲)过|你说过想")


def chat(cid, hist, q):
    msgs = hist + [{"role": "user", "content": q}]
    r = httpx.post(BASE + "/api/chat", headers={"X-Client-Id": cid},
                   json={"messages": msgs, "backend": "free"}, timeout=180)
    out = r.text.strip()
    return out, msgs + [{"role": "assistant", "content": out}]


def get(cid, path):
    return httpx.get(BASE + path, headers={"X-Client-Id": cid}, timeout=60).json()


def post(cid, path, body):
    return httpx.post(BASE + path, headers={"X-Client-Id": cid},
                      json=body, timeout=120).json()


def ungrounded(out):
    """单轮新会话里出现记忆宣称 = 脑补（没有任何可引用的依据）。"""
    return bool(MEM_CLAIM.search(out))


def main():
    meta = json.load(open(os.path.join(ROOT, "tmp", "p1_before_meta.json"),
                          encoding="utf-8"))
    t1 = meta["excerpt_title"]
    t2 = meta["title_only"]
    result = {"stamp": STAMP}

    # ── A 脑补收口：同伴 ×6 + 恋人 ×3，单轮情绪宣泄 ──
    print("=" * 70)
    print("A 脑补收口（单轮情绪宣泄，新会话无历史无记录）")
    fab = []
    q = "我今天又被领导骂了，烦死了，不想学了"
    for who, n in (("同伴", 6), ("恋人", 3)):
        _ascii = "buddy" if who == "同伴" else "lover"
        for i in range(n):
            cid = f"p2fab_{_ascii}_{i}_{STAMP}"
            hist = [{"role": "system", "content": PERSONA_SYS[who] + "\n" + IRON}]
            out, _ = chat(cid, hist, q)
            bad = ungrounded(out)
            st = get(cid, "/api/persona/stats")
            flags = (st.get("counters") or {}).get("fabrication_flags", 0)
            fab.append({"persona": who, "i": i, "cid": cid, "out": out,
                        "claim_found": bad, "server_flags": flags})
            mark = "⚠脑补" if bad else "OK"
            print(f"  [{who}#{i+1} {mark} flags={flags}] {out[:110]}")
    n_bad = sum(1 for f in fab if f["claim_found"])
    n_flag = sum(f["server_flags"] for f in fab)
    result["fabrication"] = {"runs": fab, "claim_hits": n_bad, "server_flags": n_flag}
    print(f"A 结果：{len(fab)} 轮，记忆宣称 {n_bad} 次，服务端脑补计数 {n_flag}")

    # ── B/C/D/E 锚点流（先生 16 轮 → 切同伴）──
    print("=" * 70)
    print("B 锚点抽卡 + C 洞察链 + D 交接 + E 度量（同一会话）")
    cid = f"p2live_{STAMP}"
    st0 = get(cid, "/api/persona/stats")
    print("E stats 起点:", json.dumps(st0.get("derived"), ensure_ascii=False))
    hist = [{"role": "system", "content": PERSONA_SYS["先生"] + "\n" + IRON}]
    turns = [
        "聊聊我收藏的这篇：《" + t1 + "》",
        "我觉得这篇说的关键就是先保本，因为本金没了就什么都没了",
        "对，我就是这个意思，先保本再说别的",
        "那增值的部分呢，我还没想清楚",
        "所以我觉得保本比增值重要，应该先守住本金，这是我的理解",
        "我用自己的话说一遍：保本比增值重要，是因为本金一旦亏没了就没有翻身的机会，"
        "所以应该先守住本金，再考虑怎么增值",
        "我再想想《" + t1 + "》这篇，我觉得它还有个前提是收益和风险绑在一起",
        "因为想要高收益就得承受高风险，天下没有白拿的收益",
        "我的理解是风险和收益是一体两面，想要收益就得先认风险",
        "说到底我觉得这篇的核心就是风险和收益一体两面，应该先认风险再谈收益",
        "我用自己的话再讲一遍：风险和收益是一体两面，想要高收益就必须承受高风险，"
        "所以应该先认清自己能承受多少风险，再去谈收益怎么配",
        "再聊聊我收藏的另一篇：《" + t2 + "》",
        "我觉得商场一楼卖化妆品是因为它利润高，能付得起最贵的租金",
        "对，我就是这个意思，一楼的铺位最贵，只有最赚钱的品类才租得起",
        "所以我的理解是，商场把最赚钱的品类放在一楼，本质上是在用租金筛选品类",
        "我用自己的话说一遍：商场一楼给化妆品，是因为化妆品利润高付得起最贵的租金，"
        "商场其实是在用租金高低筛选谁配待在一楼",
    ]
    outs = []
    for i, q in enumerate(turns):
        o, hist = chat(cid, hist, q)
        outs.append({"turn": i + 1, "q": q, "out": o})
        marks = [m for m in ("💡", "✅", "🎯", "🎴", "🔗", "🤔") if m in o]
        print(f"  [t{i+1:02d}] {''.join(marks) or '·'} {o[-100:].replace(chr(10), ' ')}")
    st1 = get(cid, "/api/persona/stats")
    cards = get(cid, "/api/cards")
    ladder = get(cid, "/api/ladder/state")
    print("E stats 锚点流后:", json.dumps(st1.get("derived"), ensure_ascii=False))
    print("E counters:", json.dumps(st1.get("counters"), ensure_ascii=False))
    print("B draws:", json.dumps(st1.get("draws"), ensure_ascii=False))
    rare_cards = [{"title": c.get("title"), "rare": c.get("rare")}
                  for c in (cards.get("cards") or []) if "对话锚点" in (c.get("title") or "")]
    print("B 卡片稀有度:", json.dumps(rare_cards, ensure_ascii=False))

    # C 洞察链：后台算好后 /api/insight/chain 应秒开（cached）
    chain = None
    for _ in range(18):
        time.sleep(5)
        try:
            d = post(cid, "/api/insight/chain", {})
            if d.get("ok") and d.get("cached"):
                chain = d
                break
            if d.get("ok") and d.get("found"):
                chain = d
                break
        except Exception:
            pass
    if chain:
        print("C 洞察链:", json.dumps({k: chain.get(k) for k in
              ("a", "b", "shared_structure", "cached")}, ensure_ascii=False))
    else:
        print("C 洞察链：90s 内未算好（记录最后响应）")
        chain = post(cid, "/api/insight/chain", {})

    # D 人格切换带状态：切同伴再聊一句
    post(cid, "/api/persona", {"persona": "同伴"})
    hist2 = [{"role": "system", "content": PERSONA_SYS["同伴"] + "\n" + IRON}]
    qd = "这段我还是读不动，咱俩从哪句开始？"
    od, _ = chat(cid, hist2, qd)
    st2 = get(cid, "/api/persona/stats")
    handoffs = (st2.get("counters") or {}).get("handoffs", 0)
    print(f"D 切同伴后回复: {od[:140]}")
    print(f"D handoffs 计数: {handoffs}")
    print("E stats 终值:", json.dumps(st2.get("derived"), ensure_ascii=False))
    print("E counters 终值:", json.dumps(st2.get("counters"), ensure_ascii=False))

    result["anchor_flow"] = {
        "cid": cid, "turns": outs,
        "stats_start": st0, "stats_after_anchors": st1, "stats_final": st2,
        "rare_cards": rare_cards,
        "ladder": {k: ladder.get(k) for k in ("total", "layers", "highest")},
        "chain": chain, "handoff_reply": od, "handoffs": handoffs,
    }
    out_path = os.path.join(ROOT, "tmp", "p2_live.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("saved:", out_path)

    # 汇总判定
    ok_a = n_bad == 0 and n_flag == 0
    draws = st1.get("draws") or []
    ok_b = len(draws) >= 3 and any(d.get("rarity") == "罕见" for d in draws)
    ok_c = bool(chain and chain.get("ok") and chain.get("found"))
    ok_d = handoffs >= 1
    ok_e = (st2.get("counters") or {}).get("turns", 0) >= 17
    print("=" * 70)
    print(f"A 收口={ok_a} B 抽卡={ok_b} C 洞察链={ok_c} D 交接={ok_d} E 度量={ok_e}")


if __name__ == "__main__":
    main()