# -*- coding: utf-8 -*-
"""从自由文本里抢救结构化的深度解读

为什么单独一个文件：免费模型输出 JSON 极不稳定——
① 用 markdown 代码块包裹
② 干脆只写正文不写 JSON
③ 输出被 max_tokens 截断

代码要比模型更耐心。解析失败不能让「认知阶梯」直接断掉，
否则用户点「再深一层」得到一句「模型没给出内容」，爽感全毁。
"""
import json
import re

KEYS = ["upset", "insight", "evidence", "hook", "one_line"]

# 中文键名的同义写法（模型有时会用中文键）
CN_ALIAS = {
    "upset": ["失调", "漏掉", "推翻", "上一层"],
    "insight": ["洞察", "核心结构", "结构", "要点"],
    "evidence": ["证据", "例子", "反例", "实例"],
    "hook": ["钩子", "悬念", "下一层", "往下"],
    "one_line": ["一句话", "一句", "浓缩", "复述"],
}


def _try_json(text: str):
    """按从严格到宽松的顺序尝试解析 JSON"""
    t = text.strip()
    # 1. 直接解析
    try:
        d = json.loads(t)
        if isinstance(d, dict) and d:
            return d
    except (json.JSONDecodeError, TypeError):
        pass

    # 2. markdown 代码块包裹
    for pat in (r"```(?:json)?\s*(\{.*?\})\s*```", r"(\{[^{}]*\{[^{}]*\}[^{}]*\})",
                r"(\{.*\})"):
        m = re.search(pat, t, re.S)
        if not m:
            continue
        try:
            d = json.loads(m.group(1))
            if isinstance(d, dict) and d:
                return d
        except (json.JSONDecodeError, TypeError):
            continue

    # 3. 最后尝试修复被截断的 JSON（免费模型最常翻的车）
    return _repair_truncated(t)


def _repair_truncated(text: str):
    """修复被 max_tokens 截断的 JSON

    推理模型会把额度花在 reasoning_content 上，正文常常写到一半就断了。
    补救：从后往前砍到能解析的位置，再补齐引号和括号。
    """
    t = text.strip()
    start = t.find("{")
    if start < 0:
        return None
    body = t[start:]
    for cut in range(len(body), 0, -20):
        frag = body[:cut]
        if frag.count('"') % 2 == 1:
            frag += '"'
        for ch_open, ch_close in (("{", "}"), ("[", "]")):
            n_open = frag.count(ch_open) - frag.count(ch_close)
            if n_open > 0:
                frag += ch_close * n_open
        try:
            d = json.loads(frag)
            if isinstance(d, dict) and d.get("insight"):
                return d
        except (json.JSONDecodeError, TypeError):
            continue
    return None


def _field_by_key(text: str, key: str):
    """按键名提取值：支持 upset: xxx 和 "upset"：xxx 两种"""
    # 键名后跟冒号，值一直到下一个键名或结尾
    others = "|".join(k for k in KEYS if k != key)
    pat = (
        r'(?:^|\n)\s*[*\-\s]*["\']?' + re.escape(key) + r'["\']?\s*[:：]\s*'
        r'(.+?)'
        r'(?=\n\s*[*\-\s]*["\']?(?:' + others + r')["\']?\s*[:：]|\Z)'
    )
    m = re.search(pat, text, re.S | re.I)
    if not m:
        return ""
    v = m.group(1).strip()
    # 去掉包裹的引号和尾部标点
    v = v.strip('"\'`')
    v = re.sub(r'[，,。;；]+$', '', v)
    return v.strip()


def _field_by_cn(text: str, key: str):
    """用中文同义词找值"""
    for alias in CN_ALIAS.get(key, []):
        pat = r'(?:^|\n)\s*[*\-\s]*' + re.escape(alias) + r'[^\n:：]{0,6}[:：]' + r'\s*(.+)'
        m = re.search(pat, text)
        if m:
            v = m.group(1).strip().strip('"\'`')
            v = re.sub(r'[，,。;；]+$', '', v)
            if len(v) >= 4:   # 5 个字也可能是有效洞察（如「忽略了成本」）
                return v[:600]
    return ""


def salvage_depth(text: str) -> dict:
    """主入口：从任意文本里抢救出深度解读结构"""
    if not text or not text.strip():
        return {}

    # 路线 A：JSON
    d = _try_json(text)
    if d:
        return d

    # 路线 B：键值对
    out = {}
    for k in KEYS:
        v = _field_by_key(text, k) or _field_by_cn(text, k)
        if v:
            out[k] = v[:600]
    if out.get("insight"):
        return out

    # 路线 C：按段落硬分（至少让用户有内容可读）
    # 先清掉 markdown 噪音
    body = re.sub(r"```[a-z]*", "", text)
    body = re.sub(r"^#{1,6}\s*", "", body, flags=re.M)
    paras = [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip()]
    paras = [p for p in paras if len(p) >= 10]   # 短段也可能是关键句
    if not paras:
        # 连段落都没有：整段当洞察
        single = body.strip()
        if len(single) >= 20:
            return {"upset": "再往下看一层，你会发现不止于此。", "insight": single[:600]}
        return {}

    res = {}
    # 第一段通常是「你漏了什么」
    res["upset"] = paras[0][:220]
    if len(paras) >= 2:
        res["insight"] = paras[1][:600]
    if len(paras) >= 3:
        res["evidence"] = paras[2][:320]
    if len(paras) >= 4:
        res["hook"] = paras[3][:180]
    return res
