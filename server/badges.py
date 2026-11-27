# -*- coding: utf-8 -*-
"""认知徽章 —— 奖励的不是行为数量，是思维方式

## 为什么现有的奖励不够

皮肤是装饰，卡牌是收集。它们的共同问题：
**和「认知升级」没有关系，而且会贬值。**

第 1 张传说卡的快感，和第 20 张完全不同。
这是外部奖励的通病——阈值会被抬高，需要不断加大剂量。

## 徽章不一样

徽章描述的不是「你做了多少」，而是「你变成了什么样的人」。

  ❌ 「连续学习 7 天」 → 行为数量，可以刷
  ✅ 「边界意识」 → 你连续三次主动说出「这个方法什么时候失效」
                 这只能靠真实的理解，刷不出来

徽章的价值在于：**它是思维方式的证据，而思维方式一旦改变就不会消失。**
用户看到「我有边界意识」，看到的不是奖励，是他自己。

## 设计原则

1. **判据必须来自真实数据**，不能是计数器
2. **每个徽章对应一种认知能力**，不是一种行为
3. **稀有度由难度自然产生**，不靠随机
4. **拿不到时显示进度**，让「差一点」成为动力
"""
from typing import Dict, List

# ============ 徽章定义 ============
# 每条：key / 名称 / 描述 / 认知能力 / 判据函数签名说明

BADGES = [
    {
        "key": "container",
        "name": "容器思维",
        "ability": "先建容器，再谈产出",
        "desc": "你在 3 篇以上文章里看到了「先有承接结构，再谈加工」这条共性",
        "rarity": "rare",
        "how": "同一结构在 3+ 篇文章里被洞察到",
    },
    {
        "key": "boundary",
        "name": "边界意识",
        "ability": "知道方法什么时候失效",
        "desc": "你连续 3 次读到了「这一层的适用范围」而不是只记住结论",
        "rarity": "rare",
        "how": "3 次以上读到带 caveat 的深层解读",
    },
    {
        "key": "bridge",
        "name": "跨域连接者",
        "ability": "在不同领域看见同一条结构",
        "desc": "你在 3 个以上不同领域之间找到了共通的骨架",
        "rarity": "epic",
        "how": "洞察链覆盖 3+ 个不同领域",
    },
    {
        "key": "overturn",
        "name": "旧认知推翻者",
        "ability": "敢于让自己原来的理解碎掉",
        "desc": "你完成了 2 次范式层的跃迁——旧模型碎了，新模型立起来",
        "rarity": "epic",
        "how": "有 2 次以上 L4 级阅读记录",
    },
    {
        "key": "deep_diver",
        "name": "深潜者",
        "ability": "能在一件事上钻到底",
        "desc": "同一话题你从最浅层一路读到最深，中间没换目标",
        "rarity": "legend",
        "how": "同一话题跨越 L1 到 L4",
    },
    {
        "key": "self_aware",
        "name": "自知之明",
        "ability": "能看见自己的盲区",
        "desc": "你主动查过 3 次以上「我以为懂了但缺一块」",
        "rarity": "rare",
        "how": "认知缺口查询 3+ 次",
    },
    {
        "key": "question_keeper",
        "name": "带问的人",
        "ability": "把没想通的问题记着",
        "desc": "你同时保有 5 个以上未想通的问题，而不是读完就忘",
        "rarity": "common",
        "how": "未解问题队列 5+",
    },
    {
        "key": "returner",
        "name": "回访者",
        "ability": "会回来看自己变深了多少",
        "desc": "你查过自己的成长轨迹，看见了过去和现在的差别",
        "rarity": "common",
        "how": "查看成长轨迹 1+ 次",
    },
]

RARITY_META = {
    "common": {"label": "素", "color": "#8b94b5", "weight": 1},
    "rare": {"label": "珍", "color": "#5b8cff", "weight": 2},
    "epic": {"label": "奇", "color": "#a78bfa", "weight": 3},
    "legend": {"label": "圣", "color": "#fbbf24", "weight": 4},
}


# ============ 判据：全部来自真实数据，不用计数器 ============

def _uniq_topics(learned: List[Dict]) -> int:
    return len({(x.get("topic") or "").strip() for x in learned if x.get("topic")})


def _layers_reached(learned: List[Dict]) -> List[int]:
    out = []
    for it in learned:
        try:
            out.append(max(1, min(4, int(it.get("layer") or 1))))
        except (TypeError, ValueError):
            out.append(1)
    return out


def compute_badges(session_data: Dict) -> Dict:
    """计算用户当前拥有/接近的徽章

    Args:
        session_data: 含 learned / chain_seen / gaps_seen / growth_seen /
                      open_questions / chain_domains

    Returns:
        {"earned": [...], "progress": [...], "total": n}
    """
    learned = session_data.get("learned") or []
    layers = _layers_reached(learned)
    chain_seen = int(session_data.get("chain_seen") or 0)
    gaps_seen = int(session_data.get("gaps_seen") or 0)
    growth_seen = int(session_data.get("growth_seen") or 0)
    queue = session_data.get("open_questions") or []
    chain_domains = session_data.get("chain_domains") or []

    earned = []
    progress = []

    def add_badge(key, cur, need, unit=""):
        meta = next((b for b in BADGES if b["key"] == key), None)
        if not meta:
            return
        item = dict(meta)
        item["current"] = cur
        item["need"] = need
        item["unit"] = unit
        if cur >= need:
            item["earned"] = True
            earned.append(item)
        else:
            item["earned"] = False
            item["pct"] = round(cur / need * 100) if need else 0
            progress.append(item)

    # 1) 容器思维：洞察链查到过 + 覆盖多个话题
    add_badge("container", min(_uniq_topics(learned), chain_seen), 3, "次")

    # 2) 边界意识：L3+ 的深读次数（这些一定带 caveat）
    deep = sum(1 for l in layers if l >= 3)
    add_badge("boundary", deep, 3, "次")

    # 3) 跨域连接者：洞察链覆盖的领域数
    add_badge("bridge", len(set(chain_domains)), 3, "个领域")

    # 4) 旧认知推翻者：L4 次数
    l4 = sum(1 for l in layers if l >= 4)
    add_badge("overturn", l4, 2, "次")

    # 5) 深潜者：同一话题跨到 L4
    by_topic = {}
    for it in learned:
        t = (it.get("topic") or "").strip()
        if not t:
            continue
        try:
            lv = max(1, min(4, int(it.get("layer") or 1)))
        except (TypeError, ValueError):
            lv = 1
        by_topic.setdefault(t, set()).add(lv)
    deepest = max((max(v) for v in by_topic.values() if v), default=0)
    has_l1 = any(1 in v for v in by_topic.values() if v)
    add_badge("deep_diver", min(deepest, 4) if has_l1 else 0, 4, "层")

    # 6) 自知之明
    add_badge("self_aware", gaps_seen, 3, "次")

    # 7) 带问的人
    open_q = sum(1 for q in queue if not q.get("solved"))
    add_badge("question_keeper", open_q, 5, "个")

    # 8) 回访者
    add_badge("growth_seen", 0, 1, "")  # 占位，下面单独处理
    progress = [p for p in progress if p["key"] != "growth_seen"]
    if growth_seen >= 1:
        meta = next(b for b in BADGES if b["key"] == "returner")
        item = dict(meta)
        item.update({"current": 1, "need": 1, "unit": "次", "earned": True})
        earned.append(item)

    # 排个序：稀有度高的在前
    order = {"legend": 0, "epic": 1, "rare": 2, "common": 3}
    # 「差一点」只显示有进展的（current > 0）——0/3 那种不该占位，
    # 它是「还没开始」不是「差一点」，混在一起会稀释真正的临近感
    started = [p for p in progress if p.get("current", 0) > 0]
    not_started_n = len(progress) - len(started)

    earned.sort(key=lambda x: order.get(x["rarity"], 9))
    started.sort(key=lambda x: -x.get("pct", 0))

    return {
        "earned": earned,
        "progress": started[:4],
        "not_started_count": not_started_n,
        "total": len(earned),
        "all_total": len(BADGES),
    }
