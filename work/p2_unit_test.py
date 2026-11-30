# -*- coding: utf-8 -*-
"""P2 机制离线单测：不依赖服务，直接从 server/main.py 抽取函数源码执行。

覆盖：
- P2.2 anchor_chain_candidates：跨话题判据（verified / 去重 / 通用认知排除）
- P2 收口 _ungrounded_memory_claim：脑补探测（收藏清单不算依据）
- P2.3 _persona_handoff：切换带状态 + 幂等 + 无状态不注入
- P2.4 _pm_bump 计数 + _TEMPLATE_LINES 探测样本覆盖兜底句池
"""
import ast
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

WANT_FUNCS = {"_pm_bump", "_ungrounded_memory_claim", "_persona_handoff",
              "_sys_marker_guard"}
WANT_ASSIGNS = {"_SIR_FALLBACK", "_TEMPLATE_LINES"}

src = open(os.path.join(ROOT, "server", "main.py"), encoding="utf-8").read()
tree = ast.parse(src)
ns = {"SESSION": {}, "Dict": dict, "List": list}
for node in tree.body:
    if isinstance(node, ast.FunctionDef) and node.name in WANT_FUNCS:
        exec(compile(ast.Module(body=[node], type_ignores=[]), "main.py", "exec"), ns)
    elif isinstance(node, ast.Assign):
        names = {t.id for t in node.targets if isinstance(t, ast.Name)}
        if names & WANT_ASSIGNS:
            exec(compile(ast.Module(body=[node], type_ignores=[]), "main.py", "exec"), ns)

import insight

rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


# ── P2.2 跨话题洞察候选 ──
A = {"topic": "储蓄", "verified": True, "layer": 1}
B = {"topic": "商场", "verified": True, "layer": 1}
check("P2.2 单话题不触发", insight.anchor_chain_candidates([A]) == [], "")
check("P2.2 两话题触发", insight.anchor_chain_candidates([A, B]) == ["储蓄", "商场"], "")
check("P2.2 未验证不算", insight.anchor_chain_candidates(
    [A, {"topic": "商场", "verified": False}]) == [], "")
check("P2.2 通用认知排除", insight.anchor_chain_candidates(
    [A, {"topic": "通用认知", "verified": True}]) == [], "")
check("P2.2 同话题去重", insight.anchor_chain_candidates([A, dict(A), B]) == ["储蓄", "商场"], "")
check("P2.2 空列表安全", insight.anchor_chain_candidates([]) == [], "")

# ── P2 收口：脑补探测 ──
ns["SESSION"] = {"real_favorites": [{"title": "普通人的一生该如何破局?"}]}
one = [{"role": "system", "content": "你是阿修"},
       {"role": "user", "content": "我今天又被领导骂了，烦死了，不想学了"}]
drift = "烦就先不学。不过我记得你之前说想读那篇《普通人的一生该如何破局?》，咱俩扫一眼开头？"
check("收口 单轮+清单篇名=脑补", ns["_ungrounded_memory_claim"](drift, one) is True,
      "收藏清单不算依据")
check("收口 无记忆宣称不报", ns["_ungrounded_memory_claim"](
    "烦就先不学，我也不催。咱俩挑一篇最短的？", one) is False, "")
hist = one + [{"role": "assistant", "content": "…"},
              {"role": "user", "content": "我想读《普通人的一生该如何破局?》"}]
check("收口 篇名在他亲口话里=有据", ns["_ungrounded_memory_claim"](drift, hist) is False, "")
ns["SESSION"] = {"stuck_points": ["我不懂普通人的一生该如何破局"]}
check("收口 篇名在卡点记录里=有据", ns["_ungrounded_memory_claim"](drift, one) is False, "")
ns["SESSION"] = {}
check("收口 无篇名宣称+单轮无记录=脑补", ns["_ungrounded_memory_claim"](
    "我记得你当时也这么说过。", one) is True, "")
check("收口 无篇名宣称+有历史=不报", ns["_ungrounded_memory_claim"](
    "我记得你当时也这么说过。", hist) is False, "")
# 收藏宣称（我记得你收过《X》）：真实清单是合法依据，清单外=编造收藏
ns["SESSION"] = {"real_favorites": [{"title": "学生党无力支付token费用怎么办？"}]}
check("收口 收藏宣称+篇名在清单=有据", ns["_ungrounded_memory_claim"](
    "我记得你收过一篇《学生党无力支付token费用怎么办？》，就从它开始？", one) is False, "")
check("收口 收藏宣称+篇名不在清单=脑补", ns["_ungrounded_memory_claim"](
    "我记得你收过一篇《如何建立个人知识体系》，就从它开始？", one) is True, "")
check("收口 收藏宣称不触发言语判据", ns["_ungrounded_memory_claim"](
    "你收过的那篇挺短的，咱俩念一遍？", one) is False, "")

# ── P2.3 人格切换带状态 ──
ns["SESSION"] = {}
SIR = [{"role": "system", "content": "你是「先生」。你不给答案。"},
       {"role": "user", "content": "我觉得保本最重要"}]
ns["_persona_handoff"](SIR)
check("P2.3 首次记录人格", ns["SESSION"].get("last_free_persona") == "先生", "")
check("P2.3 无认知状态不注入", "〈交接〉" not in SIR[0]["content"], "")
ns["SESSION"]["learned"] = [{"topic": "储蓄", "layer": 2, "verified": True,
                             "one_line": "保本比增值重要"}]
BUDDY = [{"role": "system", "content": "你是「阿修」，坐他旁边的同桌。"},
         {"role": "user", "content": "这段我读不动"}]
ns["_persona_handoff"](BUDDY)
c = BUDDY[0]["content"]
check("P2.3 切换注入交接", "〈交接〉" in c and "第2层" in c and "机制层" in c, c[-80:])
check("P2.3 交接带复述记录", "保本比增值重要" in c, "")
n0 = ns["SESSION"].get("persona_metrics", {}).get("handoffs", 0)
ns["_persona_handoff"](BUDDY)
check("P2.3 注入幂等", BUDDY[0]["content"].count("〈交接〉") == 1, "")
check("P2.3 幂等不重复计数",
      ns["SESSION"].get("persona_metrics", {}).get("handoffs", 0) == n0, "")
SAME = [{"role": "system", "content": "你是「阿修」，同桌。"},
        {"role": "user", "content": "再来一句"}]
ns["_persona_handoff"](SAME)
check("P2.3 同人格不注入", "〈交接〉" not in SAME[0]["content"], "")
LOVER = [{"role": "system", "content": "你是「月见」，他的赛博恋人。"},
         {"role": "user", "content": "今天好累"}]
ns["_persona_handoff"](LOVER)
check("P2.3 再切恋人也带状态", "〈交接〉" in LOVER[0]["content"], "")

# ── P2 收口衔接：系统标记守卫 ──
ns["SESSION"] = {}
G0 = [{"role": "system", "content": "你是「先生」。"},
      {"role": "user", "content": "嗯"}]
ns["_sys_marker_guard"](G0)
check("标记守卫 锚点未启动不注入", "系统记录动作" not in G0[0]["content"], "")
ns["SESSION"] = {"free_chat_turns": 5}
ns["_sys_marker_guard"](G0)
check("标记守卫 锚点启动后注入", "系统记录动作" in G0[0]["content"], "")
ns["_sys_marker_guard"](G0)
check("标记守卫 幂等", G0[0]["content"].count("系统记录动作") == 1, "")

# ── P2.4 计数器 + 模板探测样本 ──
ns["SESSION"] = {}
ns["_pm_bump"]("turns")
ns["_pm_bump"]("turns")
ns["_pm_bump"]("reply_chars", 42)
pm = ns["SESSION"].get("persona_metrics", {})
check("P2.4 计数累加", pm.get("turns") == 2 and pm.get("reply_chars") == 42, str(pm))
tpl = ns["_TEMPLATE_LINES"]
covered = all(s in tpl for pool in ns["_SIR_FALLBACK"].values() for s in pool)
check("P2.4 探测样本覆盖先生四层池", covered, f"{len(tpl)} 句")
check("P2.4 探测样本含恋人/同伴兜底",
      "我记得你当时也这么说过。" in "".join(tpl)
      and "（我当时也卡这儿。咱俩把这句的主语圈出来？我怀疑它主语换了三次。）" in tpl, "")

print()
n_ok = sum(1 for _, ok, _ in rows if ok)
print(f"P2 机制单测：{n_ok}/{len(rows)} 通过")
sys.exit(0 if n_ok == len(rows) else 1)