# -*- coding: utf-8 -*-
"""P1 机制离线单测：不依赖服务，直接从 server/main.py 抽取函数源码执行。

覆盖 F3 检查清单：
- P1.1 四种用户回复（是什么/为什么/能用吗/都对吗）→ 问题池切换正确
- P1.3 卡点抽取 + 恋人注入 + 幂等
- P1.4 认知阶梯后缀注入 + 幂等；同话题锚点升层规则
"""
import ast
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

WANT_FUNCS = {"_cog_layer_of", "_sir_fallback_question", "_extract_stuck",
              "_lover_stuck_points", "_apply_mode", "_mode_of", "_turn_suffix"}
WANT_ASSIGNS = {"_SIR_FALLBACK", "_SIR_LAYER_CUES", "_STUCK_PAT", "_CHIT_CHAT",
                "_MODE_SUFFIX", "_TRACK_GUARD"}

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

import ladder

rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


# ── P1.1 层级判断 + 问题池切换 ──
cases = [("复利是什么意思", 1), ("为什么复利会有效", 2),
         ("这个结构能用吗，别的地方也成立？", 3), ("这整套假设都对吗", 4),
         ("嗯", 1)]
for text, want in cases:
    got = ns["_cog_layer_of"](text)
    check(f"P1.1 层级判断 {text[:14]!r}→L{want}", got == want, f"got L{got}")

for text, lay in cases[:4]:
    q = ns["_sir_fallback_question"](text)
    check(f"P1.1 L{lay} 问题池命中", q in ns["_SIR_FALLBACK"][lay], q)

q1 = ns["_sir_fallback_question"]("为什么会这样")
q2 = ns["_sir_fallback_question"]("为什么会这样呢")
check("P1.1 同层轮换不重复", q1 != q2, f"{q1} / {q2}")

# ── P1.3 卡点抽取 ──
s = ns["_extract_stuck"]("我不懂复利到底是怎么算的，先放放")
check("P1.3 抽取「我不懂X」", s == ["我不懂复利到底是怎么算的"], str(s))
s2 = ns["_extract_stuck"]("复利是什么意思")
check("P1.3 抽取「X是什么意思」", s2 == ["复利是什么意思"], str(s2))
check("P1.3 无卡点不记", ns["_extract_stuck"]("好的，今天天气不错") == [], "")

# ── P1.3 恋人注入 + 幂等 ──
ns["SESSION"] = {}
msgs = [{"role": "system", "content": "你是「月见」，他的赛博恋人。"},
        {"role": "user", "content": "我不懂复利到底是怎么算的"}]
ns["_lover_stuck_points"](msgs)
c1 = msgs[0]["content"]
check("P1.3 恋人注入卡点", "【他上次卡的地方】" in c1 and "我不懂复利" in c1, c1[-60:])
ns["_lover_stuck_points"](msgs)
check("P1.3 注入幂等", msgs[0]["content"].count("【他上次卡的地方】") == 1, "")
check("P1.3 卡点已持久化", ns["SESSION"].get("stuck_points") == ["我不懂复利到底是怎么算的"],
      str(ns["SESSION"].get("stuck_points")))
msgs2 = [{"role": "system", "content": "你是「先生」。"},
         {"role": "user", "content": "为什么复利有效"}]
ns["_lover_stuck_points"](msgs2)
check("P1.3 非恋人不注入", "【他上次卡的地方】" not in msgs2[0]["content"], "")

# ── P1.4 认知阶梯后缀 ──
ns["SESSION"] = {}
m3 = [{"role": "system", "content": "你是「先生」。你不给答案。"},
      {"role": "user", "content": "我觉得收藏了不读就等于没学，因为知识要过脑子才算数"}]
ns["_apply_mode"](m3)
c3 = m3[0]["content"]
check("P1.4 主张触发阶梯注入", "〈认知阶梯〉" in c3 and "第1层" in c3, c3[-90:])
ns["_apply_mode"](m3)
check("P1.4 注入幂等", m3[0]["content"].count("〈认知阶梯〉") == 1, "")
m4 = [{"role": "system", "content": "你是「先生」。"}, {"role": "user", "content": "嗯"}]
ns["_apply_mode"](m4)
check("P1.4 闲聊不注入", "〈认知阶梯〉" not in m4[0]["content"], "")
m5 = [{"role": "system", "content": "你是「阿修」，坐他旁边的同桌。"},
      {"role": "user", "content": "我觉得收藏了不读就等于没学，因为知识要过脑子才算数"}]
ns["_apply_mode"](m5)
check("P1.4 非先生不注入", "〈认知阶梯〉" not in m5[0]["content"], "")

# ── P1.4 同话题锚点升层 ──
f = ladder.free_chat_anchor_layer
check("P1.4 无锚点→L1", f([], "储蓄") == (1, 0, False), str(f([], "储蓄")))
l1 = [{"topic": "储蓄", "layer": 1}]
check("P1.4 第2个同话题锚点→升L2", f(l1, "储蓄") == (2, 1, True), str(f(l1, "储蓄")))
l2 = l1 + [{"topic": "储蓄", "layer": 2}]
check("P1.4 第3个只升一层→L3", f(l2, "储蓄") == (3, 2, True), str(f(l2, "储蓄")))
l4 = [{"topic": "储蓄", "layer": 4}] * 2
check("P1.4 封顶L4", f(l4, "储蓄") == (4, 2, False), str(f(l4, "储蓄")))
check("P1.4 异话题不串", f(l2, "复利") == (1, 0, False), str(f(l2, "复利")))

ok_n = sum(1 for _, ok, _ in rows if ok)
print("=" * 62)
print(f"P1 机制单测：{ok_n}/{len(rows)} 通过")
for n, ok, d in rows:
    if not ok:
        print(f"  失败: {n} — {d}")
sys.exit(0 if ok_n == len(rows) else 1)