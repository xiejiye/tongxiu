# -*- coding: utf-8 -*-
"""人格领域纯函数 —— 架构 Sprint-2（ARCH-2）自 main.py 原样搬入。

服务 PersonaChatPort（人格上下文/声线）与 WriteBackPort（立场语境文案）：
    _clean_text       剔除孤立代理字符/替换符（收藏夹标题清洗）
    _FACT_PAT         「他亲口说过的事」抽取模式（只认用户亲口话）
    _extract_facts    规则式事实抽取（宁可少记，不可记错）
    _stance_core      剥问句外壳得短话题（只用标题，不编观点）
    _stance_sides     立场三选文案（立场名只取真实返回，不写死）
    _stance_closing   收束仪式（三人格各一句，只引用他站的那边）
    _stance_fallback  模型不可用降级草稿（只用话题+他写的依据）

纪律：函数体字节级不动（work/arch2_domain_test.py 证据）；零顶层 import、
零副作用。写 SESSION 的 _remember_facts / 调模型的端点仍留装配层 main.py。
"""


def _clean_text(t):
    """剔除孤立代理字符/替换符 —— 旧会话里被错误解码的标题会带这些。"""
    if not isinstance(t, str):
        return t
    return "".join(ch for ch in t
                   if not (0xD800 <= ord(ch) <= 0xDFFF) and ch != chr(0xFFFD))


# ── 他亲口说过的事（三个共享，跨轮次）──────────────────────────
# 只从**用户消息**里抽取，绝不从模型输出推断 —— 这是"记住"和"编造"的分界。
# 抽取是规则式的（不做语义推测），宁可少记，不可记错。
_FACT_PAT = ("我叫", "我在准备", "我在做", "我最近在", "我卡在", "我想学",
             "我在学", "我打算", "我下个月", "我这周", "我今年", "我专业是")


def _extract_facts(text: str):
    t = (text or "").strip().replace(chr(10), " ")
    out = []
    for p in _FACT_PAT:
        i = t.find(p)
        if i < 0:
            continue
        seg = t[i:i + 28]
        for sep in ("，", "。", "！", "？", "；", " "):
            seg = seg.split(sep)[0]
        seg = seg.strip()
        if 4 <= len(seg) <= 26:
            out.append(seg)
    return out


def _stance_core(title):
    """剥掉问句外壳，得到可站边的短话题（只用标题，不编观点）。"""
    t = str(title or "").strip()
    for p in ("如何看待", "怎么看待", "如何评价", "怎么评价", "如何理解", "为什么", "关于"):
        if t.startswith(p):
            t = t[len(p):].strip()
    for s in ("？", "?", "。", "！", "!", "，", ","):
        t = t.replace(s, "")
    return (t[:22] or str(title or "这个话题")[:22]).strip()


def _stance_sides(title, stances):
    """三选一（正 / 反 / 中立）：文案按话题与已返回的真实立场名生成，不写死同一套。

    立场名只取 brief/breakdown 已返回的 stances（真实搜索/提炼来的）；
    没有立场名时只用话题核心重述标题，不编观点（诚实底线）。
    """
    core = _stance_core(title)
    names = []
    for st in (stances or []):
        if isinstance(st, dict):
            n = str(st.get("name") or "").strip()
        else:
            n = str(st or "").strip()
        if n and n not in names:
            names.append(n[:16])
    if len(names) >= 2:
        pro_label = "我站「" + names[0] + "」"
        con_label = "我站「" + names[1] + "」"
    elif len(names) == 1:
        pro_label = "我站「" + names[0] + "」"
        con_label = "我站反面：" + core + "没那么简单"
    else:
        pro_label = "我站「" + core + "」这一边"
        con_label = "我站反面：" + core + "没那么简单"
    neutral_label = "两边我都不全站：" + core + "得看前提"
    return [
        {"key": "pro", "label": pro_label,
         "hint": "选这边就把理由写成一句能被反问的话——攻防会拿它当靶子"},
        {"key": "con", "label": con_label,
         "hint": "站另一头不是唱反调：说清「哪一点」让你过不去"},
        {"key": "neutral", "label": neutral_label,
         "hint": "中立也要有依据：写清你在什么前提下站哪边"},
    ]


def _stance_closing(persona, label, evidence):
    """收束仪式：三个人格各一句（不是通用模板），只引用他站的那边与他写的依据。"""
    ev = (evidence or "").strip()[:60]
    lbl = (label or "这一边").strip()[:24]
    if persona == "同伴":
        return ("老实说我也犹豫过站哪边。你到头来选的这头，最让你信的是「" + ev
                + "」——咱就把它写成一段能发出去的话，别人回你的时候你不至于被问住。")
    if persona == "恋人":
        return ("你为这个立场争了两轮，它大概不只是观点了——「" + ev
                + "」这句，是不是戳到你以前某件旧事？说出来，我把它写成你能发出去的话。")
    return ("你守的是「" + lbl + "」。先把情绪拿掉：刚才你最站得住的那句是「" + ev
            + "」——它成立的前提是什么？前提一变，你还站这边吗？"
              "这就是你写回知乎那段的骨头。")


def _stance_fallback(topic, label, evidence):
    """模型不可用时的降级草稿：只用话题 + 他自己写的依据重述，不编场景、不编数据。"""
    ev = (evidence or "").strip()
    lbl = (label or "这一边").strip()
    return ("关于「" + topic + "」，我站「" + lbl + "」。" + chr(10) + chr(10)
            + "理由就一句：" + ev + chr(10) + chr(10)
            + "这句我说得出口，也经得起反问——因为它不是捡来的观点，"
              "是我在两轮追问里被逼出来的那句。" + chr(10) + chr(10)
            + "你们碰到这种事，会站哪一边？")
