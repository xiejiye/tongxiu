"""下一篇读哪 —— 不是「猜你喜欢」，是「哪一篇能让你的结构多一条腿」

为什么不能用普通的推荐算法：
「猜你喜欢」优化的是点击率，会让你一直读同一类东西 ——
在短视频里这叫"信息茧房"，在这个产品里这叫**认知停滞**。
用户读 10 篇都是同一个领域的浅层，他的技能树还是一根柱子。

这里的推荐逻辑是反过来的：**找你结构上最缺的那一块**。
三条判据（按优先级）：

  1. 补空白领域 —— 你读了 5 篇全在「学习策略」，那推荐一篇「商业」
     理由不是"你可能感兴趣"，而是"你的这条结构还没在别的领域验证过"
  2. 补未读的深 —— 你有话题只读到 L2，它比新话题的 L1 更值得回访
     （最近发展区：略高于当前水平，不是全新）
  3. 有钩子的 —— 上次留下的问题还没解决，那一篇优先

每条推荐都必须说明**为什么是这篇**。说不清理由的推荐不该出现。
"""

from typing import Dict, List, Optional


def _topic_key(x: str) -> str:
    return (x or "").strip()[:40]


def recommend(learned: List[Dict], favorites: List[Dict],
              open_questions: List[Dict] = None,
              limit: int = 3, exclude: List[str] = None) -> List[Dict]:
    """返回最多 limit 条推荐，每条都带 reason"""
    learned = learned or []
    favorites = favorites or []
    open_questions = open_questions or []
    # exclude：刚推过、用户还没点进去的。
    # 为什么需要：实测回路验证里，回合 2 推 B，回合 4 又推 B ——
    # 逻辑上没错（B 确实只读到 L2），但用户视角是「你怎么又推同一篇」。
    # 推一次是提醒，推三次是骚扰。
    _excluded = {_topic_key(x) for x in (exclude or [])}

    # 读过的话题 & 领域
    read_topics = {_topic_key(it.get("topic")) for it in learned}
    read_domains = set()
    layered = {}   # topic -> 最高层
    for it in learned:
        t = _topic_key(it.get("topic"))
        layered[t] = max(layered.get(t, 0), int(it.get("layer") or 0))
        for d in (it.get("tags") or []):
            read_domains.add(d)

    out = []

    # ---- 1. 有未解问题的优先（蔡格尼克：心里挂着的事最想解决） ----
    # ★ 修过一个 bug：原来只在收藏夹标题里找 q_topics，
    #   但未解问题的话题往往就是「已读过的那篇」，根本不在收藏夹里
    #   → 匹配永远失败，第一条永远是"继续读"。改成直接用问题的话题。
    q_topics = []
    for q in open_questions:
        _t = _topic_key(q.get("topic"))
        if _t and _t not in q_topics:
            q_topics.append(_t)
    # 优先级：既在收藏里、又挂着问题的用收藏标题；否则用问题本身的话题
    _fav_titles = {_topic_key(f.get("title")): f.get("title") for f in favorites}
    for t in q_topics:
        if any(r["topic"] == t for r in out) or t in _excluded:
            continue
        out.append({
            "topic": t,
            "title": _fav_titles.get(t) or t,
            "reason": "上次读这篇留下了一个没解决的问题——回去把它解决掉，比读新的更值",
            "kind": "unfinished",
        })
        if len(out) >= limit:
            return out

    # ---- 2. 补未读的深：读到一半的话题优先 ----
    # ★ 但最多占一半：全推"继续读"会让人一直待在同一领域，
    #   那和"猜你喜欢"造成信息茧房没区别——只是从内容茧房换成深度茧房。
    partial = [(t, lv) for t, lv in layered.items() if 1 <= lv < 4]
    partial.sort(key=lambda x: -x[1])   # 越接近 L4 越优先（差一步就到底）
    _cont_quota = max(1, limit // 2)
    _cont_used = 0
    for t, lv in partial:
        if _cont_used >= _cont_quota:
            break
        if any(r["topic"] == t for r in out) or t in _excluded:
            continue
        nxt = lv + 1
        out.append({
            "topic": t, "title": t,
            "reason": (f"这篇你读到第 {lv} 层就停了——再往下是第 {nxt} 层，"
                       + ("差一步就到顶，现在回去最省力" if nxt >= 4
                          else f"再爬一层就能看见它在系统里的位置")),
            "kind": "continue",
        })
        _cont_used += 1
        if len(out) >= limit:
            return out

    # ---- 3. 补空白领域：没读过的领域优先 ----
    for f in favorites:
        t = _topic_key(f.get("title"))
        if t in read_topics:
            continue
        if any(r["topic"] == t for r in out) or t in _excluded:
            continue
        # 判断它是否属于"还没碰过的领域"
        f_domains = set(f.get("tags") or [])
        new_domains = f_domains - read_domains
        if new_domains:
            out.append({
                "topic": t, "title": f.get("title"),
                "reason": f"你读过的都在「{'、'.join(sorted(read_domains)[:2]) or '同一类'}」里"
                          f"——这篇属于「{'、'.join(sorted(new_domains)[:2])}」，"
                          f"能让你的结构在别的领域验证一次",
                "kind": "new_domain",
            })
        else:
            out.append({
                "topic": t, "title": f.get("title"),
                "reason": "还没读过——而且它和你读过的是同一类结构，读起来会更快",
                "kind": "unread",
            })
        if len(out) >= limit:
            return out

    # ---- 4. 兜底：还没读的收藏 ----
    for f in favorites:
        t = _topic_key(f.get("title"))
        if t in read_topics or any(r["topic"] == t for r in out):
            continue
        out.append({
            "topic": t, "title": f.get("title"),
            "reason": "你收藏了但一直没读",
            "kind": "unread",
        })
        if len(out) >= limit:
            break

    # ---- 5. 全读过了：推荐「往回爬」而不是硬凑 ----
    # 收藏夹读空是个真实状态（重度用户必然到这一步）。
    # 这时候正确的话术不是"再给你一篇"，而是"你已经读完了收藏夹"——
    # 然后指向真正的下一步：去热榜找新的，或者回访最深那条。
    if len(out) < limit and not favorites:
        out.append({
            "topic": "", "title": "去知乎热榜找一篇新的",
            "reason": "收藏夹已经读空了——去热榜挑一篇今天正在讨论的，"
                      "用你已经练出来的四层，第一次读就会比别人深",
            "kind": "hot",
        })
    elif len(out) < limit:
        # 收藏都读过了：挑最深那篇让他回访 L4
        deep = max(layered.items(), key=lambda x: x[1]) if layered else None
        if deep and deep[1] >= 3:
            out.append({
                "topic": deep[0], "title": deep[0],
                "reason": f"这篇你已经读到第 {deep[1]} 层——回访它，"
                          f"你会发现自己上次的理解比现在浅",
                "kind": "revisit",
            })

    return out[:limit]


def summary(learned: List[Dict], favorites: List[Dict],
            open_questions: List[Dict] = None,
            exclude: List[str] = None) -> Dict:
    recs = recommend(learned, favorites, open_questions, exclude=exclude)
    return {
        "recommendations": recs,
        "count": len(recs),
        # 让前端能说出"你的结构还缺什么"
        "read_domains": sorted({d for it in (learned or []) for d in (it.get("tags") or [])})[:6],
    }
