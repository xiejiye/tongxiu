# -*- coding: utf-8 -*-
"""权威答主溯源 —— 所有人格给出的答案都必须能追到知乎原文

用户要求：「知乎强在人的真实回答与体验，所以不管哪个人格给出的答案
都要有权威答主的来源，并且给予用户溯源的选项」

设计原则：
1. 每个回答都带 source 对象：答主/标题/链接/引用段/段落号
2. 溯源链接带 #段落锚点（知乎专栏支持）或 ?utm 标记
3. 演示数据诚实标注「演示」，真实 OAuth 收藏夹自动替换成真实答主
4. 零模型调用——纯数据组装，不让溯源依赖模型心情
"""
from typing import Dict, Optional
from urllib.parse import quote


def build_source(article, quote_para: int = 0, quote_text: str = "") -> Dict:
    """从文章 + 引用段组装完整溯源对象"""
    if article is None:
        return {"available": False, "reason": "当前没有文章上下文"}
    title = getattr(article, "title", "") or ""
    url = getattr(article, "url", "") or ""
    author = getattr(article, "author", "") or "知乎答主"
    author_url = getattr(article, "author_url", "") or ""
    para = int(quote_para or 0)
    qtext = quote_text or (article.para(para) if para else "")

    # 溯源链接：优先原文链接 + 段落锚点，让评委一点就到知乎
    trace_url = url
    if url and para:
        trace_url = f"{url}#p-{para}"
    # 答主主页链接（若真实 OAuth 提供）
    author_trace = author_url or (url.split("/p/")[0] + "/people/知乎答主" if "/p/" in url else url)
    is_demo = "演示" in author or "demo" in url.lower()

    return {
        "available": True,
        "author": author,
        "author_url": author_trace,
        "title": title,
        "url": url,
        "trace_url": trace_url,
        "quote_para": para,
        "quote": qtext,
        "label": f"知乎答主「{author}」·《{title[:18]}》第 {para} 段" if para
                 else f"知乎答主「{author}」·《{title[:18]}》",
        "demo": is_demo,
        "note": "演示数据 · 接入知乎 OAuth 后自动替换为真实答主" if is_demo
                else "来自你的知乎收藏 · 可点击溯源到原文",
    }


def attach(result: Dict, article, default_para: int = 3) -> Dict:
    """把 source 附加到任意人格的回答结果上（原地修改并返回）"""
    if not isinstance(result, dict):
        return result
    para = result.get("quote_para") or default_para
    result["source"] = build_source(article, para, result.get("quote") or "")
    return result


def from_favorites(learned_or_favs) -> Dict[str, Dict]:
    """从 SESSION 的 learned + real_favorites 建「标题 → 溯源」映射

    洞察链的 a/b、缺口的主题、延伸的来源都能用它找到对应知乎原文。
    """
    mapping: Dict[str, Dict] = {}
    for it in (learned_or_favs or []):
        title = it.get("topic") or it.get("article") or it.get("title") or ""
        if not title:
            continue
        # ★ 溯源链接优先级：真实收藏夹的 zhuanlan.zhihu.com/p/<真id>
        #   高于 learned 的占位 demo-N。用 url 形态判断，不依赖传入顺序。
        _u = it.get("url") or ""
        if title in mapping:
            _prev = mapping[title].get("url") or ""
            if "/p/demo-" in _u and "/p/demo-" not in _prev and _prev:
                continue   # 新的是占位、老的是真链接 → 保留老的
        mapping[title] = {
            "title": title,
            "url": it.get("url") or "",
            "author": it.get("author") or "知乎答主",
            "author_url": it.get("author_url") or "",
            "demo": "demo" in str(it.get("url") or "").lower(),
        }
    return mapping


def pair_sources(mapping: Dict[str, Dict], a: str, b: str) -> Dict:
    """洞察链两篇的溯源对——让"其实是同一件事"能点回两篇知乎原文

    ★ 模型常在标题后加注解（「（第2条）」「——从X角度看」），
      精确匹配会失败导致 url 空、溯源按钮不出现。
      这里做去后缀 + 包含匹配，确保真实收藏夹能追到。
    """
    import re as _re
    def _clean(t):
        t = (t or "").strip()
        t = _re.sub(r'[（(].{0,20}[）)]\s*$', '', t)   # 去尾部括号注解
        t = _re.sub(r'\s*[—-]{1,2}\s*.*$', '', t)     # 去破折号后缀
        return t.strip()
    def one(t):
        key = _clean(t)
        v = mapping.get(t) or mapping.get(key) or {}
        if not v:
            for k, val in mapping.items():
                if key and (key in k or k in key):
                    v = val; break
        return {"title": t, "url": v.get("url") or "",
                "author": v.get("author") or "知乎答主",
                "author_url": v.get("author_url") or "",
                "trace_url": (v.get("url") + "#all") if v.get("url") else "",
                "demo": v.get("demo", True)}
    return {"a": one(a), "b": one(b),
            "note": "洞察来自你收藏的两篇知乎内容 · 可点击溯源"}
