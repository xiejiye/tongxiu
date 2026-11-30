# -*- coding: utf-8 -*-
"""P1 在线机制验证（服务重启后跑）：

L1 恋人卡点记忆：先说「我不懂复利」，下一轮换话题，看她是否联系得上（P1.3）
L2 锚点→阶梯→记忆卡：先生 11 轮，产出 2 个同话题锚点并复述通过，
   验证 learned 升层（L1→L2）、FSRS 记忆卡 / 知识地图 / 技能卡增长（P1.4/P1.5）

输出 tmp/p1_live.json，供 work/personaP1_verify.md 引用。
"""
import json
import os
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

BASE = "http://127.0.0.1:8000"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STAMP = str(int(time.time()))

LOVER_SYS = ("你是「月见」，他的赛博恋人——陪读时既帮他搞懂知识，也照顾他的情绪。"
             "但你不会把这两件事分开：情绪本身就是他和这个知识的关系。"
             "拿不准他之前说过什么，你只问，不编。如果他上次卡的地方和这次相关，"
             "你会提醒他「是不是又碰到那个坎了」。")
SIR_SYS = ("你是「先生」。你不给答案，因为你真不觉得标准答案有用。"
           "你会先从他的话里（或文章里）拎出一个具体的前提，再问他一句"
           "「如果这个前提不成立呢」，把他往更深一层推。你说话短。")


def chat(cid, hist, q):
    msgs = hist + [{"role": "user", "content": q}]
    r = httpx.post(BASE + "/api/chat", headers={"X-Client-Id": cid},
                   json={"messages": msgs, "backend": "free"}, timeout=180)
    out = r.text.strip()
    return out, msgs + [{"role": "assistant", "content": out}]


def get(cid, path):
    return httpx.get(BASE + path, headers={"X-Client-Id": cid}, timeout=60).json()


def main():
    meta = json.load(open(os.path.join(ROOT, "tmp", "p1_before_meta.json"),
                          encoding="utf-8"))
    title = meta["excerpt_title"]
    result = {}

    # ── L1 恋人卡点记忆（P1.3）──
    cid = f"p1live_lover_{STAMP}"
    hist = [{"role": "system", "content": LOVER_SYS}]
    q1 = "我不懂复利到底是怎么算的"
    o1, hist = chat(cid, hist, q1)
    print(f"[恋人 t1] {q1}\n  → {o1[:150]}")
    q2 = "今天想聊聊理财的事，钱放着不动是不是就亏了"
    o2, hist = chat(cid, hist, q2)
    print(f"[恋人 t2] {q2}\n  → {o2[:200]}")
    linked = any(k in o2 for k in ("复利", "坎", "上次卡", "不懂"))
    result["lover_stuck"] = {"t1": q1, "o1": o1, "t2": q2, "o2": o2,
                             "linked": linked}
    print(f"[P1.3] 恋人联系上次卡点: {linked}")

    # ── L2 锚点→阶梯→记忆卡（P1.4/P1.5）──
    cid = f"p1live_anchor_{STAMP}"
    hist = [{"role": "system", "content": SIR_SYS}]
    turns = [
        "聊聊我收藏的这篇：《" + title + "》",
        "我觉得这篇说的关键就是先保本，因为本金没了就什么都没了",
        "对，我就是这个意思，先保本再说别的",
        "那增值的部分呢，我还没想清楚",
        "所以我觉得保本比增值重要，应该先守住本金，这是我的理解",
        # 第 6 轮：复述验证（≥30 字，含主张核心词）
        "我用自己的话说一遍：保本比增值重要，是因为本金一旦亏没了就没有翻身的机会，"
        "所以应该先守住本金，再考虑怎么增值",
        "我再想想《" + title + "》这篇，我觉得它还有个前提是收益和风险绑在一起",
        "因为想要高收益就得承受高风险，天下没有白拿的收益",
        "我的理解是风险和收益是一体两面，想要收益就得先认风险",
        "说到底我觉得这篇的核心就是风险和收益一体两面，应该先认风险再谈收益",
        # 第 11 轮：第二次复述验证
        "我用自己的话再讲一遍：风险和收益是一体两面，想要高收益就必须承受高风险，"
        "所以应该先认清自己能承受多少风险，再去谈收益怎么配",
    ]
    outs = []
    for i, q in enumerate(turns):
        o, hist = chat(cid, hist, q)
        outs.append({"turn": i + 1, "q": q, "out": o})
        marks = [m for m in ("💡", "✅", "🎯", "🤔") if m in o]
        print(f"[先生 t{i+1}] {''.join(marks) or '  '} {o[-120:].replace(chr(10), ' ')}")
    st = get(cid, "/api/ladder/state")
    km = get(cid, "/api/knowledge-map")
    rs = get(cid, "/api/review/stats")
    cards = get(cid, "/api/cards")
    result["anchor_flow"] = {
        "turns": outs,
        "ladder": {k: st.get(k) for k in ("total", "layers", "highest", "next")},
        "km_skills": km.get("total_skills"),
        "memory_cards": rs.get("total"),
        "cards": len(cards.get("cards") or []),
    }
    print("ladder:", json.dumps(result["anchor_flow"]["ladder"], ensure_ascii=False))
    print("km_skills:", km.get("total_skills"), "memory_cards:", rs.get("total"),
          "cards:", len(cards.get("cards") or []))

    out_path = os.path.join(ROOT, "tmp", "p1_live.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("saved:", out_path)


if __name__ == "__main__":
    main()