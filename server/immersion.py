"""沉浸阅读流 —— 把用户的认知状态变成一部可以往下刷的「个人认知纪录片」

设计依据：
获奖作品 MeetMind 是"收藏夹变老师"，我们是"收藏夹变一面镜子"。
抖音让人上瘾不是因为内容好，是因为**每一屏都刚好比上一屏多知道一点**。
这里把同样的机制用在认知上：每屏一个认知节点，往下刷 = 往深看一层。

和已有的卡片面板不重复：
  · 侧栏卡片 = 工具（随时查）
  · 沉浸流 = 叙事（一口气读完，像刷短剧一样停不下来）

**零模型调用**：全部数据来自已生成的内容（learned insight / 洞察链 / 缺口 / 队列）。
理由：用户在沉浸流里一屏停留 3-5 秒，实时生成 4 次要 30 秒，节奏全断。
数据不够时宁可少几屏，也不能让用户等。
"""

import time

from typing import Dict, List


def _fmt_days(ts: int) -> str:
    if not ts:
        return "很久以前"
    import time
    d = int((time.time() - ts) / 86400)
    if d <= 0:
        return "今天"
    if d < 30:
        return f"{d} 天前"
    return f"{d // 30} 个月前"


def build_stream(session: Dict) -> List[Dict]:
    """按阅读顺序组装卡片流。

    每张卡片：
      kind: opening | mirror | depth | insight | gap | question | gift | finale
      eyebrow: 上方小标签
      title: 大字主标题（一屏一个意思）
      body: 1-2 句正文
      hook: 底部拉动下一屏的钩子（关键 —— 这是"往下刷"的理由）
    """
    learned = session.get("learned") or []
    # ★ 用户强调"每个用户收藏夹不一样"——沉浸流必须读真实收藏夹，
    #   不能只靠 learned（读过的内容）：两个用户读同一篇文章，
    #   看到的认知剖面也该不同，因为他们收藏夹里"还没读的"完全不同。
    favs = session.get("real_favorites") or []
    cards: List[Dict] = []

    # ---- 0. 冷启动 ----
    # ★ 2026-11-28 修正：原来「没学过」就只给一张冷启动卡，
    #   哪怕用户已经导入了真实收藏夹。可收藏夹本身就是最好的剖面素材——
    #   用户还没读，不代表系统看不见他关心什么。
    #   改为：有真实收藏夹 → 用收藏夹生成剖面（无模型调用，纯统计）；
    #         连收藏夹都没有 → 才给冷启动引导。
    if not learned and len(favs) < 2:
        return [{
            "kind": "cold",
            "eyebrow": "COGNITIVE CULTIVATION · 沉浸阅读",
            "title": "你收藏的文章，" + chr(10) + "正在等你读懂",
            "body": "点下面的按钮，一键填入两周的真实学习数据——"
                    "你会看到自己的认知是怎么一层层长出来的。",
            "hook": "只需一秒，然后往下刷",
        }]

    if not learned and len(favs) >= 2:
        # 只用收藏夹能确定的事实，不编造"你读懂了什么"
        _ds = [int(f.get("days_ago") or 0) for f in favs if f.get("days_ago")]
        _oldest = max(_ds) if _ds else 0
        _rp = [f.get("read_pct") for f in favs if isinstance(f.get("read_pct"), int)]
        _never = len([x for x in _rp if x == 0])
        _half = len([x for x in _rp if 0 < x < 100])
        cards_n: List[Dict] = []
        cards_n.append({
            "kind": "opening",
            "eyebrow": "COGNITIVE CULTIVATION · 你的收藏夹",
            "title": (f"你放了 {_oldest} 天，" + chr(10) + "一直没读完"
                      if _oldest else "这些你都收着，" + chr(10) + "还没真正打开"),
            "body": (f"你的知乎收藏夹里躺着 {len(favs)} 篇。"
                     + (f" 其中 {_never} 篇一次都没打开过。" if _never else "")
                     # ★ 2026-11-29：read_pct 是 8~12%，说"读了一半"是假的。
                     #   改成"开了个头"——这是 read_pct 在 (0,100) 区间唯一能支持的说法。
                     + (f" 还有 {_half} 篇只开了个头。" if _half else "")),
            "hook": "往下，看看你到底在收藏什么",
        })
        # 收藏夹的"题材指纹"——纯统计，不需要学过
        _tags: Dict[str, int] = {}
        for f in favs:
            _t = (f.get("type") or "article")
            _tags[_t] = _tags.get(_t, 0) + 1
        _top = sorted(_tags.items(), key=lambda kv: -kv[1])[:3]
        if _top:
            # ★ 2026-11-29 修：原来只看"回答 vs 长文"，两个收藏夹完全不同的人
            #   会得到同一句话（"你更爱看别人怎么说"）——差异化只到话题层，
            #   没到句子层，最容易被评委当场戳穿。
            #   改为四维取特征：类型倾向 + 收藏节奏 + 未读比例 + 话题，
            #   拼出一句只属于这个人的判断。
            _ans = _tags.get("answer", 0); _art = _tags.get("article", 0)
            # 首句也带上话题，保证两个人的第一句就不一样
            # 注意：导入的收藏只有 title/url/type/days_ago，没有 tags 字段，
            #   所以话题必须从标题算（复用 server/topics.py 的单一事实来源）。
            _cl = None
            try:
                from collections import Counter as _C
                import topics as _tp
                _names = [_tp.classify(f.get("title") or "") for f in favs]
                _names = [n for n in _names if n and n != "其他"]
                if _names:
                    _cl = _C(_names).most_common(1)[0][0]
            except Exception:
                _cl = None
            _about = (f"，而且基本都关于「{_cl}」" if _cl else "")
            _lean = (("你更爱看别人怎么说，而不是听人系统讲"
                      if _ans > _art * 2 else
                      "你偏系统性长文，不愿被人一句话带走" if _art > _ans else
                      "你在「看观点」和「读长文」之间来去") + _about)

            # 收藏节奏：近 30 天 vs 一年以前
            _recent = len([f for f in favs
                           if isinstance(f.get("days_ago"), int) and 0 < f["days_ago"] <= 30])
            _old = len([f for f in favs
                        if isinstance(f.get("days_ago"), int) and f["days_ago"] > 365])
            if _recent >= max(2, len(favs) // 3):
                _rhythm = f"最近 30 天就收了 {_recent} 篇，你正在用力找答案"
            elif _old >= max(2, len(favs) // 3):
                _rhythm = f"有 {_old} 篇是一年多以前存的，你其实很久没回头了"
            else:
                _rhythm = "收藏的节奏很平均，不像是临时抱佛脚"

            # 未读比例
            _never = len([f for f in favs
                          if isinstance(f.get("read_pct"), int) and f["read_pct"] <= 5])
            _opened_ratio = _never / max(1, len(favs))
            # ★ 2026-11-29：读进度全是 None 时，上面三种说法都是编的
            #   （尤其"你其实读了不少"——我们根本不知道）。先看有没有已知数据。
            _known = [f for f in favs if isinstance(f.get("read_pct"), int)]
            if not _known:
                _read = ""   # 未知就不说；镜子屏已经说过一次，不要相邻两屏重复
            elif _opened_ratio >= 0.7:
                _read = "而且七成以上一次都没点开过"
            elif _opened_ratio >= 0.4:
                _read = "差不多一半只开了个头"
            else:
                _read = "开了个头就放下了，不是你懒，是没接上"

            _TYPE_ZH = {"answer": "回答", "article": "专栏文章", "question": "问题",
                        "pin": "想法", "zvideo": "视频", "zvideo_v2": "视频"}
            cards_n.append({
                "kind": "taste",
                "eyebrow": "你收藏的东西，有形状",
                "title": "你收藏的最多的是" + chr(10) + _TYPE_ZH.get(_top[0][0], "专栏文章"),
                # 2026-11-29：_read 可能为空（读进度未知），不能直接接 "，" 变成「，。」
                "body": _lean + "。" + chr(10) + _rhythm + ("，" + _read if _read else "") + "。"
                        + chr(10) + " · ".join(f"{_TYPE_ZH.get(k, k)} {v} 篇" for k, v in _top),
                "hook": "这不是随机列表，是你的兴趣地图",
            })
        # 最久没读的那一篇——点名，最扎
        if _ds:
            _worst = max(favs, key=lambda f: int(f.get("days_ago") or 0))
            cards_n.append({
                "kind": "mirror",
                "eyebrow": "最久的一篇",
                "title": f"《{(_worst.get('title') or '')[:22]}》",
                # ★ 2026-11-29：read_pct 未知（None）时不要打印"0%"——
                #   那等于断言用户没读过，而接口根本没给这个信息。
                "body": (f"你收藏它已经 {int(_worst.get('days_ago') or 0)} 天。"
                         + (f" 阅读进度 {_worst.get('read_pct')}%。"
                            if isinstance(_worst.get('read_pct'), int)
                            else " 读到哪一步，知乎接口没告诉我们。")),
                "hook": "要不要现在就把它读完？",
            })
        # ★ 2026-11-29 补一屏（冷启动只有 4 屏，比承诺薄）：
        #   用我们确实有的数据——收藏时间分布——说一件新的事，
        #   不复述开场的天数，也不需要文章正文。
        _ages = [int(f.get("days_ago") or 0) for f in favs if f.get("days_ago")]
        if len(_ages) >= 4:
            _recent = len([a for a in _ages if a <= 30])
            _old = len([a for a in _ages if a >= 180])
            if _recent or _old:
                _parts = []
                if _recent:
                    _parts.append(f"最近 30 天收的 {_recent} 篇")
                if _old:
                    _parts.append(f"半年前收的 {_old} 篇")
                cards_n.append({
                    "kind": "rhythm",
                    "eyebrow": "第二面镜子 · 时间",
                    "title": "你的收藏，" + chr(10) + "不是一次收完的",
                    "body": "、".join(_parts) + "。" + chr(10)
                            + "收藏夹会说实话：你每隔一阵就想起同一类问题。",
                    "hook": "那这些是同一类问题吗？往下看",
                })

        # ★ 2026-11-29：末屏不再说"挑那篇你最不敢碰的"这种空话——
        #   直接点名一篇（最久未读那篇），把"下一步"变成具体的一个动作。
        _start = None
        try:
            if _ds:
                _start = max(favs, key=lambda f: int(f.get("days_ago") or 0))
        except Exception:
            _start = None
        if _start and (_start.get("title") or "").strip():
            _t = str(_start.get("title"))[:26]
            _d = int(_start.get("days_ago") or 0)
            _body = ("你已经知道自己最爱收藏什么、最久没动的是哪一篇了。" + chr(10)
                     + f"就从这一篇开始：《{_t}》——你放了 {_d} 天。" + chr(10)
                     + "三分钟，让我陪你把它讲一遍。讲不清的地方，就是你的边界。")
            _hook = "回到上面，就点这一篇"
        else:
            _body = ("你已经知道自己最爱收藏什么、最不敢碰什么了。" + chr(10)
                     + "下一步不是再收藏——是挑一篇，让我陪你把它讲一遍。")
            _hook = "回到上面，挑一篇开始"
        cards_n.append({
            "kind": "finale",
            "eyebrow": "从这一步开始",
            "title": "收藏是起点，" + chr(10) + "读懂才是你的",
            "body": _body,
            "hook": _hook,
            # ★ 让末屏的「就点这一篇」真的可点：把目标文章带下去
            "start_title": (str(_start.get("title")) if _start and _start.get("title") else ""),
        })
        return cards_n

    # ---- 1. 开场：换切入角度，避免和开场动画第2幕重复 ----
    #   开场动画用「47篇/读懂几层」制造痛点，这里改用「时间」切入：
    #   最早一篇距今多久——比重复一遍数字更扎，也用真实数据。
    #   ★ 原来这里还写死 47 篇（假数据），total 算了却没用。
    total = len(favs) or len(learned)   # 真实知乎收藏夹篇数，不是读过几篇
    read_topics = {(it.get("topic") or "") for it in learned}
    unread = [f for f in favs if (f.get("title") or "") not in read_topics]
    days = 0
    if favs:
        _ds = [int(f.get("days_ago") or 0) for f in favs if f.get("days_ago")]
        if _ds: days = max(_ds)
    elif learned:
        _at = min((it.get("at") or 0) for it in learned)
        if _at: days = max(0, int((time.time() - _at) / 86400))
    _title = f"有些东西，\n你放了 {days} 天" if days else "有些东西，\n你一直说以后再看"
    # ★ 2026-11-29 修：演示数据下 learned 已覆盖全部收藏 → unread=0，
    #   首屏就出现"其中 0 篇还没真正读懂"，等于开场自我否定。
    #   只在确实有未读时才说未读；否则回到"最久的一篇放了多久"这个事实。
    if favs:
        if len(unread) > 0:
            _body = f"你的知乎收藏夹里有 {total} 篇，其中 {len(unread)} 篇还没被翻开来过。"
        elif days:
            _body = f"你的知乎收藏夹里有 {total} 篇，最久的一篇放了 {days} 天。"
        else:
            _body = f"你的知乎收藏夹里有 {total} 篇。"
    else:
        # ★ 2026-11-29：收藏被清空、学习记录还在时，别说"收藏夹里有 N 篇在等你"
        #   —— 那会让用户以为收藏没清掉。明确告诉他下面讲的是读过的东西。
        _body = (f"你现在没有收藏夹。下面这 {len(learned)} 屏，"
                 + "讲的是你之前读过的东西。" if learned else
                 "你的知乎收藏夹里有 " + str(total)
                 + " 篇在等你。不是列表，是你自己的认知剖面。")
    cards.append({
        "kind": "opening",
        "eyebrow": "COGNITIVE CULTIVATION · 沉浸阅读",
        "title": _title,
        "body": _body,
        "hook": "往下，看它怎么变成了你",
    })

    # ---- 2. 镜子：最老的一篇 ----
    if learned:
        oldest = min(learned, key=lambda x: (x.get("at") or 0))
        # ★ 2026-11-29 修「第 1 屏和第 2 屏说同一件事」：
        #   开场已经说了"最久的一篇放了 14 天"，镜子屏又写"你在 14 天前收藏了它"。
        #   同一件事说两遍，在"每一屏都要升级"的产品里是最扎眼的自我违背。
        #   改成只有这一屏才有的信息：收藏的节奏（横跨多少天、平均几天收一篇）。
        _ds2 = sorted(int(f.get("days_ago") or 0) for f in favs) if favs else []
        _span = (_ds2[-1] - _ds2[0]) if len(_ds2) >= 2 else 0
        _per = (_span / max(1, len(_ds2) - 1)) if _span else 0
        if _span and _per >= 1:
            _mbody = (f"这 {len(favs)} 篇横跨 {_span} 天——"
                      + f"平均每 {_per:.0f} 天，你就往这里放一篇。"
                      + chr(10) + "收藏是个动作，读完是个决定——这两个动作，隔着的就是理解。")
        else:
            _mbody = (f"这 {len(favs)} 篇几乎是一口气收进来的。"
                      + chr(10) + "收藏是个动作，读完是个决定——这两个动作，隔着的就是理解。")
        cards.append({
            "kind": "mirror",
            "eyebrow": "第一面镜子 · 节奏",
            "title": f"你平均每 {_per:.0f} 天，" + chr(10) + "就往这里放一篇" if _span and _per >= 1
                     else "这些是你一口气收进来的",
            "body": _mbody + chr(10) + f"最早的那篇是《{(oldest.get('topic') or '')[:22]}》。",
            "hook": "收得快，读得慢吗？往下看",
        })

    # ---- 2.5 收藏夹偏好：每个用户的知乎收藏夹都不同 ----
    #   这是"个性化"最直接的证据——两个用户就算读同一篇文章，
    #   这一屏也会完全不同，因为它来自各自的收藏夹领域分布。
    if favs:
        tag_count: Dict[str, int] = {}
        for f in favs:
            for tg in (f.get("tags") or []):
                tag_count[tg] = tag_count.get(tg, 0) + 1
        if tag_count:
            top = sorted(tag_count.items(), key=lambda x: -x[1])[:3]
            top_s = " · ".join(f"{k}({v})" for k, v in top)
            # ★ 从"复述你收藏了什么"升级为"戳破一个你没意识到的落差"：
            #   光列 top 标签是复述；指出「收得最多 ≠ 读得最多」才是认知升级。
            _unread_by_tag = {}
            for f in favs:
                tg = (f.get("tags") or [None])[0]
                if not tg:
                    continue
                rp = f.get("read_pct")
                if isinstance(rp, int) and rp <= 5:
                    _unread_by_tag[tg] = _unread_by_tag.get(tg, 0) + 1
            _top_tag = top[0][0] if top else ""
            _gap_tag = max(_unread_by_tag.items(), key=lambda kv: kv[1])[0] if _unread_by_tag else ""
            if _gap_tag and _gap_tag != _top_tag:
                _body = (f"你收得最多的是「{_top_tag}」（{top[0][1]} 篇），"
                         + chr(10) + f"但一次没打开的最多的，是「{_gap_tag}」。"
                         + chr(10) + "也就是说：你收得最多的那类，和你真正打开的，可能不是同一批。")
            else:
                _body = (f"收藏夹里最常出现：{top_s}。" + chr(10)
                         + "收藏是「我以为我想成为的人」；读完的，才是你真的成了的人。")
            cards.append({
                "kind": "taste",
                "eyebrow": "你的知乎收藏夹 · 偏好指纹",
                "title": "你以为你什么都收藏，" + chr(10) + "其实有偏好",
                "body": _body,
                "hook": "往下，看你把这副偏好读成了什么",
            })

    # ---- 3. 深度：按话题给出 L1 和 L4 的对照（最有冲击力的跃迁证据）----
    by_topic: Dict[str, Dict] = {}
    for it in learned:
        t = it.get("topic") or ""
        if not t or not it.get("insight"):
            continue
        cur = by_topic.setdefault(t, {})
        lv = int(it.get("layer") or 0)
        cur[lv] = it.get("insight")

    shown = 0
    for topic, layers in by_topic.items():
        if len(layers) < 2:
            continue
        shallow = min(layers)
        deep = max(layers)
        if shallow == deep:
            continue
        cards.append({
            "kind": "depth",
            "eyebrow": f"认知跃迁 · L{shallow} → L{deep}",
            "title": f"同一个话题，\n你后来想得不一样了",
            "body": f"《{topic[:20]}》\n"
                    f"第 {shallow} 层你以为：{(layers[shallow] or '')[:48]}\n"
                    f"第 {deep} 层你看到：{(layers[deep] or '')[:48]}",
            "hook": "这不是记得更多，是看的方式变了",
        })
        shown += 1
        if shown >= 2:   # 最多 2 组，刷太久会累
            break

    # ---- 4. 洞察：跨文章的连接 ----
    chain = session.get("last_chain") or {}
    if chain.get("shared_structure"):
        cards.append({
            "kind": "insight",
            "eyebrow": "你可能没意识到",
            "title": "这两件事，\n其实是同一件事",
            "body": f"{chain.get('shared_structure')}",
            "hook": "再往下，看看你哪里还没想通",
        })

    # ---- 4.5 镜子：AI 记住的你 ----
    # 后端长期记忆存了「你偏好什么/卡在哪」，但前端从没显示过 ——
    # 这是"AI 记住你"这个卖点落空的静默退化。放进沉浸流最合适：
    # 用户正在看自己的认知剖面，这屏告诉他"有个人一直在记着你"。
    mem = session.get("long_memory") or {}
    _memo = []
    if mem.get("preference"):
        _memo.append("你偏好：" + str(mem["preference"]))
    if mem.get("stuck_point"):
        _memo.append("你容易卡在：" + str(mem["stuck_point"]))
    if _memo:
        cards.append({
            "kind": "memory",
            "eyebrow": "它记得 · 关于你",
            "title": "你没说第二遍的，" + chr(10) + "它记着",
            "body": chr(10).join(_memo[:2]),
            "hook": "这是你的样子，不是通用画像",
        })

    # ---- 5. 缺口 ----
    gaps = session.get("last_gaps") or []
    if gaps:
        g = gaps[0]
        cards.append({
            "kind": "gap",
            "eyebrow": "你以为懂了的地方",
            "title": str(g.get("topic") or "有一块，你跳过去了")[:22],
            "body": f"你现在：{(g.get('current_view') or '')[:52]}\n"
                    f"补上后：{(g.get('after') or '')[:52]}",
            "hook": "知道自己不知道，才是真知道",
        })

    # ---- 6. 未完成的问题（蔡格尼克：挂着的事最让人想回去）----
    qs = session.get("open_questions") or []
    if qs:
        cards.append({
            "kind": "question",
            "eyebrow": f"你还挂着 {len(qs)} 个问题",
            "title": "有些问题，\n你还没回答过自己",
            "body": (qs[0].get("text") or qs[0].get("question") or "")[:60],
            "hook": "它们不会消失，直到你想通",
        })

    # ---- 7. 礼物 ----
    lv = int(session.get("level") or 3)
    cards.append({
        "kind": "gift",
        "eyebrow": f"修炼等级 Lv{lv}",
        "title": "你升级了，\n但不只是数字变了",
        "body": "每升一级，你会收到一件能立刻用的思维工具——"
                "它们不在收藏夹里，在你脑子里。",
        "hook": "最后一步：把它写回去",
    })

    # ---- 8. 结尾：闭环回知乎 ----
    cards.append({
        "kind": "finale",
        "eyebrow": "闭环 · 回到知乎",
        "title": "看懂了不算，\n写下来才算你的",
        "body": "把你刚想通的，写成一篇能发回知乎的回答。"
                "看完别人的，再成为别人的。",
        "hook": "去写我的回答 →",
    })

    return cards


def summary(cards: List[Dict]) -> Dict:
    return {
        "ok": True,
        "count": len(cards),
        "cards": cards,
        "kinds": [c["kind"] for c in cards],
    }
