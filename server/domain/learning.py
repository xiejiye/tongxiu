# -*- coding: utf-8 -*-
"""认知 loop 领域纯函数 —— 架构 Sprint-2（ARCH-2）自 main.py 原样搬入。

服务 PersonaChatPort（锚点验证机制）与 ReviewSchedulePort（回原文重述判据）：
    _extract_anchor_from_turns  从最近对话提取认知锚点（P0.7）
    _validate_rephrase          复述是否含核心要素（玩法④复习同用）
    _split_anchor_insight       锚点 insight 切前/后半句（纠偏再试）
    _salvage_match              纠偏补句命中判定（2 字滑窗）

纪律：函数体字节级不动（work/arch2_domain_test.py 对 arch-2-before 原源码
逐函数比对 + 同输入同输出真跑）；本模块零顶层 import、零副作用，
不写 SESSION、不调模型 —— 判据语义与玩法机制一字未改。
"""


def _extract_anchor_from_turns(msgs):
    """从最近 5 轮对话提取认知锚点（P0.7）
    
    返回 None 或 {"claim": str, "topic": str, "insight": str, "why_key": str}
    """
    if not msgs or len(msgs) < 4:
        return None
    
    # 只看最近 5 轮（用户+助手各 2-3 轮）
    recent = msgs[-10:] if len(msgs) >= 10 else msgs
    
    user_texts = []
    ai_texts = []
    for m in recent:
        if m.get("role") == "user":
            user_texts.append(m.get("content", ""))
        elif m.get("role") == "assistant":
            ai_texts.append(m.get("content", ""))
    
    if not user_texts or not ai_texts:
        return None
    
    # ★ 2026-11-30 补强：原来只认「我觉得/就是/因为…」，实测用户说
    #   「我的理解是：收藏不读等于知识没进脑子」根本命不中 → 锚点永不触发。
    #   扩词 + 放宽为「≥12 字的非疑问陈述句也算主张」（避免永远问不出锚点）。
    import re as _re_anchor
    claim_keywords = ["我觉得", "我认为", "应该", "就是", "其实", "因为", "所以",
                      "我的理解", "我的想法", "说到底", "说白了", "换句话说",
                      "意思是", "我想通了", "不对劲", "说明"]
    user_claim = None
    for txt in reversed(user_texts):
        _has_sw = any(k in txt for k in claim_keywords)
        _is_stm = len(txt) >= 12 and not txt.strip().endswith(("？", "?", "吗"))
        if (_has_sw or _is_stm) and len(txt) >= 8:
            user_claim = txt[:100]  # 取前 100 字
            break
    
    if not user_claim:
        return None
    
    # 提取话题（从标题或关键词）
    topic = "通用认知"
    for txt in user_texts + ai_texts:
        if "《" in txt and "》" in txt:
            import re
            titles = re.findall(r"《([^》]+)》", txt)
            if titles:
                topic = titles[0][:20]
                break
    
    # 提取洞察（AI 指出的盲区/前提/反例）
    insight_keywords = ["前提", "假设", "依赖", "要是", "如果", "反过来", "边界", "失效"]
    insight = ""
    for txt in reversed(ai_texts):
        if any(k in txt for k in insight_keywords):
            insight = txt[:100]
            break
    
    if not insight:
        return None
    
    return {
        "claim": user_claim.strip(),
        "topic": topic,
        "insight": insight.strip(),
        "why_key": "为什么这么说",
    }


def _validate_rephrase(claim, user_rephrase):
    """轻量验证：用户复述是否包含核心要素（P0.7）
    
    返回 True/False
    """
    if not user_rephrase or len(user_rephrase) < 10:
        return False
    
    # 简单规则：复述里要有原主张的核心关键词（至少 2 个）
    claim_words = [w for w in claim if len(w) >= 2]
    matched = sum(1 for w in claim_words if w in user_rephrase)
    
    # 至少匹配 2 个关键词，或者长度超过 30 字（详细解释）
    return matched >= 2 or len(user_rephrase) >= 30


# ── 玩法 B：锚点验证「纠偏再试」──────────────────────────────
# 复述不匹配不再无声循环：给一次纠偏——程序补锚点 insight 的前半句，
# 用户接后半句。提示内容只来自程序持有的锚点文本（P0 诚实底线，不编）。
def _split_anchor_insight(insight):
    """把锚点 insight 切成前/后半句。只切持有文本；太短切不动就返回空。"""
    s = (insight or "").strip()
    if len(s) < 12:
        return "", ""
    import re as _re_sp
    mid = len(s) // 2
    # 优先在中点附近的标点处切，保证两半都有实义（各 ≥4 字）
    cuts = [m.start() + 1 for m in _re_sp.finditer(r"[，。；！？、,;!?]", s)]
    cuts = [c for c in cuts if 4 <= c <= len(s) - 4]
    if cuts:
        c = min(cuts, key=lambda x: abs(x - mid))
        return s[:c].rstrip("，。；！？、,;!? "), s[c:].strip()
    return s[:mid].strip(), s[mid:].strip()


def _salvage_match(back, reply):
    """纠偏补句判定：用户补的话命中后半句核心词（2 字滑窗 ≥2 个不同命中）。

    宽进严出：用自己的话接上也算，只要抓住那几个关键词；
    完全无关的话（共享不到 2 个二字组）不算补对。
    """
    import re as _re_sv
    b = _re_sv.sub(r"[\s，。；！？、,;!?：:「」\"'（）()…]", "", back or "")
    r = (reply or "").strip()
    if len(b) < 4 or len(r) < 4:
        return False
    grams = {b[i:i + 2] for i in range(len(b) - 1)}
    hits = sum(1 for g in grams if g in r)
    return hits >= 2
