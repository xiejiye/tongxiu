# -*- coding: utf-8 -*-
"""认知成长轨迹 —— 让「我在变深」变成可见的证据

## 为什么这个比奖励重要

发皮肤、发经验、升级，这些是**外部奖励**。
外部奖励的问题是：一旦拿到就贬值，需要不断加大剂量。

但「三个月前我是这么想的，现在我是这么想的」——
这是**内部证据**，而且它只会随时间越来越有分量。

人的自我认知不是靠别人告诉他「你进步了」建立的，
是靠他自己看见「我原来那么浅」的那一刻建立的。

## 三个可见的东西

1. **同一话题的层级跃迁**：同一篇文章，你第一次读在 L1，三个月后到 L3
2. **认知加速度**：你花多少篇才爬一层（越往后越快 = 方法在生效）
3. **思想快照**：每层留下的 one_line，按时间排开就是一部思想史
"""
from typing import Dict, List


def build_timeline(learned: List[Dict]) -> Dict:
    """把学习记录整理成「思想史」"""
    if not learned:
        return {"points": [], "total": 0}

    points = []
    for it in learned:
        try:
            layer = int(it.get("layer") or 1)
        except (TypeError, ValueError):
            layer = 1
        points.append({
            "topic": (it.get("topic") or "")[:40],
            "layer": max(1, min(4, layer)),
            "line": (it.get("one_line") or "")[:120],
            "at": it.get("at") or 0,
        })
    points.sort(key=lambda x: x["at"])
    return {"points": points, "total": len(points)}


def find_ascents(learned: List[Dict]) -> List[Dict]:
    """找出「同一话题上的层级跃迁」——这是最有力的进步证据

    用户可能不记得自己三个月前怎么想，
    但系统替他记着：同一篇文章，你当时在 L1，现在在 L3。
    """
    by_topic = {}
    for it in learned:
        t = (it.get("topic") or "").strip()
        if not t:
            continue
        try:
            layer = int(it.get("layer") or 1)
        except (TypeError, ValueError):
            layer = 1
        by_topic.setdefault(t, []).append({
            "layer": max(1, min(4, layer)),
            "at": it.get("at") or 0,
            "line": (it.get("one_line") or "")[:100],
        })

    ascents = []
    for topic, recs in by_topic.items():
        if len(recs) < 2:
            continue
        recs.sort(key=lambda x: x["at"])
        first, last = recs[0], recs[-1]
        if last["layer"] > first["layer"]:
            ascents.append({
                "topic": topic[:40],
                "from_layer": first["layer"],
                "to_layer": last["layer"],
                "jump": last["layer"] - first["layer"],
                "from_line": first["line"],
                "to_line": last["line"],
                "days": max(0, int((last["at"] - first["at"]) / 86400)),
            })
    ascents.sort(key=lambda x: (-x["jump"], -x["days"]))
    return ascents


def compute_acceleration(learned: List[Dict]) -> Dict:
    """认知加速度：第一次到达每一层各用了多少篇

    比「篇/层」直观——用户能看懂「第 2 篇就上了 L2，第 5 篇上了 L3」。
    而且它天然显示「越往后越快还是越慢」。
    """
    if len(learned) < 3:
        return {"enough": False}

    ordered = sorted(learned, key=lambda x: x.get("at") or 0)
    layers = []
    for it in ordered:
        try:
            layers.append(max(1, min(4, int(it.get("layer") or 1))))
        except (TypeError, ValueError):
            layers.append(1)

    # 第一次到达每一层时，已经读了几篇
    reach = {}
    for i, lv in enumerate(layers):
        for l in range(1, lv + 1):
            reach.setdefault(l, i + 1)

    top = max(layers)
    if top < 2:
        return {"enough": True, "highest": 1, "reach": reach,
                "note": "还在第 1 层积累，往下读会开始爬"}

    # 相邻层的间隔：间隔在缩短 = 在加速
    gaps = []
    for l in range(2, top + 1):
        if l in reach and (l - 1) in reach:
            gaps.append(reach[l] - reach[l - 1])
    speeding = len(gaps) >= 2 and gaps[-1] < gaps[0]

    return {
        "enough": True,
        "highest": top,
        "reach": {str(k): v for k, v in reach.items()},
        "gaps": gaps,
        "speeding_up": speeding,
        "note": ("越往后爬得越快——说明你的方法在生效" if speeding
                 else "节奏稳定，继续读会看到层级间隔缩短"),
    }


def build_history(learned: List[Dict]) -> Dict:
    """完整的历史视图"""
    tl = build_timeline(learned)
    asc = find_ascents(learned)
    acc = compute_acceleration(learned)

    # 首尾对比：这是「我变了」最直接的证据
    points = tl["points"]
    first, last = (points[0], points[-1]) if points else (None, None)

    return {
        "total": tl["total"],
        "points": points[-20:],
        "ascents": asc[:4],
        "acceleration": acc,
        "first": first,
        "last": last,
        "has_evidence": bool(asc) or (bool(first) and bool(last) and first != last),
    }
