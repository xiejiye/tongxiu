# -*- coding: utf-8 -*-
"""架构 Sprint-2（ARCH-2）抽域验证件：逐函数「原样搬家」三重证据。

对每个搬入 domain/ 的函数：
  ① 字节级源码比对：domain 里的函数源码段 == git tag arch-2-before 里
     main.py 的原源码段（ast.get_source_segment 逐字比对，证明是「移动」不是「重写」）；
  ② 同一性：main.<name> is domain.<mod>.<name>（装配层走的就是搬入的那份，
     不存在两份副本漂移）；且 main.py 顶层不再重复定义该函数；
  ③ 同输入同输出：从 arch-2-before 原源码 exec 出「原行为」函数，
     与 domain 版在同一组输入电池上逐一比对输出（含 None/空串/边界/中文/代理字符）。

依赖：本地 git tag arch-2-before（回滚点 B，plan §4.7）。
输出末行：ARCH2_DOMAIN n/n（run_all 口径）。
"""
import ast
import os
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

# ── 取原行为：arch-2-before 的 main.py 原源码 ──────────────────────
orig_src = subprocess.run(
    ["git", "show", "arch-2-before:server/main.py"],
    cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout
if not orig_src:
    print("FAIL: 取不到 git tag arch-2-before:server/main.py（回滚点 B 缺失）")
    print("ARCH2_DOMAIN 0/1")
    sys.exit(1)
orig_tree = ast.parse(orig_src)
orig_nodes = {}
for n in orig_tree.body:
    if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
        orig_nodes[n.name] = n
    elif isinstance(n, ast.Assign):
        for t in n.targets:
            if isinstance(t, ast.Name):
                orig_nodes[t.id] = n

import main  # noqa: E402  （装配层：验证同一性用）
import domain.learning as d_learning  # noqa: E402
import domain.persona as d_persona  # noqa: E402
import domain.writeback as d_writeback  # noqa: E402

main_tree = ast.parse(open(os.path.join(ROOT, "server", "main.py"),
                           encoding="utf-8").read())
main_defined = {n.name for n in main_tree.body
                if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}

rows = []


def check(name, ok, detail=""):
    rows.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def original_exec(name, ns):
    """把原源码节点 exec 进 ns（纯函数，零副作用），得到「原行为」参照。"""
    node = orig_nodes[name]
    exec(compile(ast.Module(body=[node], type_ignores=[]),
                 "arch-2-before:main.py", "exec"), ns)
    return ns[name]


def verify_func(mod, mod_src, name, battery, deps=()):
    """三重证据：字节比对 + 同一性 + 同输入同输出。deps=原行为参照的前置依赖。"""
    new_tree = ast.parse(mod_src)
    new_node = next(n for n in new_tree.body
                    if isinstance(n, ast.FunctionDef) and n.name == name)
    old_seg = ast.get_source_segment(orig_src, orig_nodes[name])
    new_seg = ast.get_source_segment(mod_src, new_node)
    check(f"{name} 源码字节级一致", old_seg == new_seg,
          f"{len(old_seg or '')} chars")
    f_new = getattr(mod, name)
    check(f"{name} main同一性(非副本)", getattr(main, name) is f_new
          and name not in main_defined, "main.fn is domain.fn")
    ns = {}
    for dep in deps:
        original_exec(dep, ns)
    f_old = original_exec(name, ns)
    bad = []
    for i, args in enumerate(battery):
        try:
            r_old = f_old(*args)
        except Exception as ex:
            r_old = ("EXC", type(ex).__name__)
        try:
            r_new = f_new(*args)
        except Exception as ex:
            r_new = ("EXC", type(ex).__name__)
        if r_old != r_new or type(r_old) is not type(r_new):
            bad.append((i, repr(args)[:60], repr(r_old)[:40], repr(r_new)[:40]))
    check(f"{name} 同输入同输出 {len(battery)} 例", not bad, str(bad[:2]))


def load_mod_src(mod):
    return open(os.path.join(ROOT, "server", "domain", mod.__name__.split(".")[-1] + ".py"),
                encoding="utf-8").read()


# ── domain/learning.py：认知 loop 四函数 ───────────────────────────
L_SRC = load_mod_src(d_learning)

ANCHOR_MSGS = [
    {"role": "system", "content": "你是先生。"},
    {"role": "user", "content": "我觉得收藏了不读就等于没学，因为知识要过脑子才算数"},
    {"role": "assistant", "content": "这个说法依赖一个前提：读=学会。要是反过来呢？"},
    {"role": "user", "content": "我的理解是：收藏不读等于知识没进脑子"},
    {"role": "assistant", "content": "那它的边界在哪？如果收藏只是为了备忘呢？"},
]
verify_func(d_learning, L_SRC, "_extract_anchor_from_turns", [
    (None,), ([],),
    ([{"role": "user", "content": "嗯"}],),
    (ANCHOR_MSGS[:2],),
    (ANCHOR_MSGS,),
    (ANCHOR_MSGS + [{"role": "user", "content": "《储蓄的意义》这篇你怎么看？"}],),
    ([{"role": "user", "content": "今天天气怎么样？"},
      {"role": "assistant", "content": "晴天。"}],),
    ([{"role": "user", "content": "收藏不读等于知识没进脑子，这是我的想法"},
      {"role": "assistant", "content": "这个结论失效的情况是什么？"},
      {"role": "user", "content": "说说看"},
      {"role": "assistant", "content": "前提是知识必须内化。"}],),
])

verify_func(d_learning, L_SRC, "_validate_rephrase", [
    ("收藏不读等于没学", ""), ("收藏不读等于没学", None),
    ("收藏不读等于没学", "短"), ("收藏不读等于没学", "知识要过脑子才算数"),
    ("收藏不读等于没学", "我觉得知识要过脑子才算数，收藏不读就等于没学，所以要复述"),
    (["收藏", "知识", "脑子"], "知识要过脑子才算数"),
    (["收藏", "知识", "脑子"], "完全无关的一句话啊啊啊"),
    ([], "任意十个字以上的复述内容"),
    ("", "一二三四五六七八九十"),
])

verify_func(d_learning, L_SRC, "_split_anchor_insight", [
    (None,), ("",), ("太短了",),
    ("这个说法依赖一个前提：读=学会。要是反过来呢？",),
    ("完全没有标点的一句话但是足够长可以切开了吧",),
    ("前半句，后半句。",),
    ("，开头就是标点的长句子看看怎么切。",),
    ("一二三四五六七八九十，一二三四五六七八九十。",),
])

verify_func(d_learning, L_SRC, "_salvage_match", [
    (None, None), ("", ""), ("短", "短"),
    ("读=学会这个前提", "完全无关的话"),
    ("读=学会这个前提", "我觉得读不等于学会，前提不成立"),
    ("知识要过脑子才算数", "过脑子才算数，我懂了"),
    ("知识要过脑子才算数", "知识过脑子"),
    ("「带标点」的句子：测试！", "带标点的句子测试"),
])

# ── domain/persona.py：人格上下文 / 立场声线 七节点 ────────────────
P_SRC = load_mod_src(d_persona)

verify_func(d_persona, P_SRC, "_clean_text", [
    (None,), (123,), ("",), ("正常标题",),
    ("带孤立代理\ud800字符",), ("带替换符\ufffd标题",),
    ("\ud800\udfff\ufffd混合\ufffd文本",), ("emoji 😀 正常",),
    (["列表原样返回"],),
])

# _FACT_PAT 是赋值节点：单独字节比对 + 同一性
_pat_old = ast.get_source_segment(orig_src, orig_nodes["_FACT_PAT"])
_pat_new_tree = ast.parse(P_SRC)
_pat_node = next(n for n in _pat_new_tree.body if isinstance(n, ast.Assign)
                 and getattr(n.targets[0], "id", "") == "_FACT_PAT")
check("_FACT_PAT 源码字节级一致",
      _pat_old == ast.get_source_segment(P_SRC, _pat_node), "")
check("_FACT_PAT main同一性(非副本)", main._FACT_PAT is d_persona._FACT_PAT, "")

verify_func(d_persona, P_SRC, "_extract_facts", [
    (None,), ("",), ("好的",),
    ("我叫小明，我在准备考研",),
    ("我最近在学认知科学，我卡在复述这一步。",),
    ("我打算下个月开始写作！我这周先读书？",),
    ("我专业是计算机",),
    ("我在做一个很长很长很长很长很长很长很长很长很长很长的事",),
    ("第一行我叫小明\n第二行我在学数学",),
], deps=("_FACT_PAT",))

verify_func(d_persona, P_SRC, "_stance_core", [
    (None,), ("",), ("如何看待年轻人存钱难？",),
    ("为什么商场一楼永远卖化妆品，顶楼才是电影院？",),
    ("如何评价AI写作？",), ("关于储蓄的意义。",),
    ("这是一个非常非常非常非常非常非常非常非常非常长的标题超过二十二个字",),
    ("？",), ("怎么看待",),
])

verify_func(d_persona, P_SRC, "_stance_sides", [
    ("如何看待存钱难？", []),
    ("如何看待存钱难？", None),
    ("如何看待存钱难？", [{"name": "先存后花"}, {"name": "及时行乐"}]),
    ("如何看待存钱难？", ["成本论"]),
    ("如何看待存钱难？", ["甲", "乙", "丙"]),
    ("如何看待存钱难？", [{"name": ""}, "  ", {"name": "重复"}, {"name": "重复"}]),
    ("", ["一个非常非常非常非常非常长的立场名超过十六字"]),
    ("如何评价AI写作？", [{"name": "工具论"}, "人文论"]),
], deps=("_stance_core",))

verify_func(d_persona, P_SRC, "_stance_closing", [
    ("先生", "我站「先存后花」", "因为复利需要本金"),
    ("同伴", "我站「及时行乐」", "人生短暂"),
    ("恋人", "", ""),
    ("先生", None, None),
    ("陌生人", "标签", "依据"),
    ("先生", "一个非常非常非常非常非常非常非常非常长的标签超过二十四字",
     "一个非常非常非常非常非常非常非常非常非常非常非常非常非常非常非常非常长的依据超过六十字"),
])

verify_func(d_persona, P_SRC, "_stance_fallback", [
    ("存钱难", "先存后花", "因为复利需要本金"),
    ("", "", ""),
    ("话题", None, None),
])

# ── domain/writeback.py：回写判据（单一事实来源）──────────────────
W_SRC = load_mod_src(d_writeback)

verify_func(d_writeback, W_SRC, "_publish_gate", [
    ("", ""), (None, None), ("   ", "  "),
    ("我觉得收藏不读等于没学", ""),
    ("", "我没想过读=学会这个前提"),
    ("我的理解一句话", "盲区一句话"),
    ("\n\t ", ""),
])

# 判据登记随搬家归位：PortRegistry 解析到 domain.writeback（懒解析零副作用）
import ports  # noqa: E402
_gate = ports.registry.resolve("write_back", "publish_draft", 1)
check("PortRegistry 判据指向 domain.writeback", _gate is d_writeback._publish_gate,
      "resolve(write_back,publish_draft,1)")

print("=" * 62)
ok_n = sum(rows)
print(f"ARCH2_DOMAIN {ok_n}/{len(rows)}")
sys.exit(0 if ok_n == len(rows) else 1)