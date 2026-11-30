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
# 2026-11-29：兼容 [标题] 点名（用户不一定会用书名号）
_REF2 = re.compile(r"[\[【]([^\]】]{2,60})[\]】]")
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
        titles = _REF.findall(last)
        if not titles:
            # ★ 2026-11-29：用户不一定用书名号点名——可能写 [标题] 或直接报标题。
            #   补两级：方括号、以及收藏清单里任一标题在消息中的子串命中。
            titles = _REF2.findall(last)
            if not titles:
                _favs = session.get("real_favorites") or []
                for _f in _favs:
                    _t = (_f.get("title") or "").strip()
                    if _t and len(_t) >= 8 and _t in last:
                        titles = [_t]
                        break
            # ★ 2026-11-29：他说「你先讲讲这篇文章讲了什么」时，当轮没有《》。
            #   回看最近几轮用户消息里的篇名，沿用最近一次提到的那篇。
            for m in reversed(msgs or []):
                if m.get("role") != "user":
                    continue
                c = m.get("content") or ""
                if c == last:
                    continue
                t = _REF.findall(c)
                if t:
                    titles = t
                    break
        if not titles:
            return msgs
        favs = session.get("real_favorites") or []
        hit = None
        for t in titles:
            hit = _match(t, favs)
            if hit:
                break
        if not hit:
            # ★ 2026-11-29：他说的是《热榜标题》这类不在收藏里的内容。
            #   实测问题：用户说「聊聊这条热榜：肯德基为什么下架吮指原味鸡」，
            #   先生却接着讲上一篇的「第一笔储蓄」——因为没注入，模型就漂回旧话题。
            #   补一条「他刚提到的内容」：就这条回应，且不许假装读过正文。
            t0 = titles[0].strip()
            if t0:
                _is_hot = "热榜" in last
                blk = ("【他刚提到的" + ("知乎热榜" if _is_hot else "内容") + "】《" + t0 + "》" + NL +
                       ("这条不在他的收藏夹里——不要说成「你收藏的这篇」。"
                        if _is_hot else "") +
                       "规则：就这一条回应，不要跳回之前聊过的话题；"
                       "尽量在回答里点出它的标题关键词，让他确认你在说他说的那条。"
                       "你手上没有这条的正文，不要假装读过、不要编造它的观点；"
                       "可以直接拆解这个话题本身——它在争什么、常见哪几种立场。")
                for m in msgs:
                    if m.get("role") == "system" and "【他刚提到的内容】" not in (m.get("content") or ""):
                        m["content"] = (m.get("content") or "") + NL + blk
                        break
            return msgs

        name = (hit.get("title") or "").strip()
        excerpt = (hit.get("excerpt") or "").strip()

        # ★ 2026-11-29：收藏里只有标题，但我们**本地文章库里可能是有全文的**
        #   （演示文章 / 当前正在读的那篇）。
        #   实测问题：先生对《为什么商场一楼永远卖化妆品，顶楼才是电影院？》
        #   说「我这边只有标题，没有正文」——可那篇的全文就在 engine.DEMO_ARTICLE 里。
        if not excerpt:
            try:
                import engine as _eng
                cands = [session.get("article"), getattr(_eng, "DEMO_ARTICLE", None),
                         getattr(_eng, "DEMO_ARTICLE_2", None)]
                for a in cands:
                    if not a:
                        continue
                    at = (getattr(a, "title", "") or "").strip()
                    if not at:
                        continue
                    if at == name or (len(name) >= 6 and (name in at or at in name)):
                        body_txt = (getattr(a, "content", "") or "").strip()
                        if body_txt:
                            excerpt = "【正文节选】" + body_txt[:600]
                            break
            except Exception:
                pass
        head = "【他刚点名的那一篇】《" + name + "》"
        if excerpt:
            body = head + NL + "摘要：" + excerpt[:400]
            rule = ("规则：讲这一篇时只用上面这段摘要。摘要没覆盖的地方，"
                    "直接说「这一段我这边没有」，不要用常识补全，不要编造作者观点。")
        else:
            body = head + NL + "（我们只有标题，没有正文。）"
            rule = ("规则：你手上只有标题，没有正文。不要假装读过这篇；"
                    "可以说明「我这边只有标题」，并请他把关键句或观点贴给你。"
                    "【只有标题时的策略】这个标题隐含了哪些前提？常见争议是什么？"
                    "你的任务不是替他读正文，是帮他在读之前想清楚「为什么收藏它」和「读它要先想通什么」。")

        for m in msgs:
            if m.get("role") == "system" and "【他刚点名的那一篇】" not in (m.get("content") or ""):
                m["content"] = (m.get("content") or "") + NL + body + NL + rule
                break
    except Exception:
        pass
    return msgs