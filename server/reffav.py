# -*- coding: utf-8 -*-
"""他点名的那一篇：把收藏里被提到的文章内容注入人格上下文。

2026-11-29 实测：用户说「我想聊聊我收藏的这篇：《普通人的第一笔储蓄…》」，
先生回「这篇我记不清里面具体写了什么，只记得你收了它」——
因为它只拿到标题列表，没有正文/摘要。诚实，但没用。

规则（不可放宽）：
  · 只在用户消息里出现《标题》且能匹配到收藏时注入
  · 只有摘要就说只有摘要，没有摘要就说没有正文
  · 绝不编造作者观点、绝不假装读过全文
"""
import re
from typing import Dict, List

_REF = re.compile("《([^》]{2,60})》")
NL = chr(10)


def _match(title: str, favs: List[Dict]):
    t = (title or "").strip()
    if not t:
        return None
    for f in favs or []:
        ft = (f.get("title") or "").strip()
        if not ft:
            continue
        if ft == t or (len(t) >= 6 and (t in ft or ft in t)):
            return f
    return None


def inject(msgs: List[Dict], session) -> List[Dict]:
    """原地注入，返回同一个 msgs（便于链式调用）。"""
    try:
        last = ""
        for m in reversed(msgs or []):
            if m.get("role") == "user":
                last = m.get("content") or ""
                break
        if "《" not in last:
            return msgs
        titles = _REF.findall(last)
        if not titles:
            return msgs
        favs = session.get("real_favorites") or []
        hit = None
        for t in titles:
            hit = _match(t, favs)
            if hit:
                break
        if not hit:
            return msgs

        name = (hit.get("title") or "").strip()
        excerpt = (hit.get("excerpt") or "").strip()
        head = "【他刚点名的那一篇】《" + name + "》"
        if excerpt:
            body = head + NL + "摘要：" + excerpt[:400]
            rule = ("规则：讲这一篇时只用上面这段摘要。摘要没覆盖的地方，"
                    "直接说「这一段我这边没有」，不要用常识补全，不要编造作者观点。")
        else:
            body = head + NL + "（我们只有标题，没有正文。）"
            rule = ("规则：你手上只有标题，没有正文。不要假装读过这篇；"
                    "可以说明「我这边只有标题」，并请他把关键句或观点贴给你。")

        for m in msgs:
            if m.get("role") == "system" and "【他刚点名的那一篇】" not in (m.get("content") or ""):
                m["content"] = (m.get("content") or "") + NL + body + NL + rule
                break
    except Exception:
        pass
    return msgs