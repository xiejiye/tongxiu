# -*- coding: utf-8 -*-
"""
修炼系统 · 间隔重复引擎（FSRS 风格）

参考：pieralukasz/true-recall 的 FSRS v6 实现
     https://github.com/pieralukasz/true-recall
     https://github.com/open-spaced-repetition/fsrs4anki

设计说明（诚实边界）：
- 采用 FSRS 的**记忆衰减模型**（核心公式，已验证 R(t=S)=0.9）
- 采用「稳定性/难度」双要素状态
- **不做** 21 参数训练（需要 400+ 复习记录才会收敛，黑客松场景无意义）
- 稳定性增长用简化规则，不是 FSRS 完整多项式

为什么要做：学习类产品如果只在「学会」那一刻给奖励，
一周后用户忘掉 70%，这个产品就是在骗人。
"""
import math
import time
from typing import Dict, List, Optional

# ---- FSRS 记忆衰减常数（v6 默认值）----
DECAY = -0.5
FACTOR = 19.0 / 81.0        # 使 R(t=S) = 0.9

# 目标保留率：低于这个值就该复习了
TARGET_RETENTION = 0.9
# 触发「该复习」的阈值（可提取性低于此值 → 进入待复习队列）
REVIEW_THRESHOLD = 0.85

# 评分档位（对齐 FSRS Rating）
RATING_AGAIN = 1   # 忘了
RATING_HARD = 2    # 勉强想起来
RATING_GOOD = 3    # 想起来了
RATING_EASY = 4    # 很轻松

RATING_NAMES = {
    RATING_AGAIN: "again",
    RATING_HARD: "hard",
    RATING_GOOD: "good",
    RATING_EASY: "easy",
}

# 首次学习时按评分给初始稳定性（天）
INIT_STABILITY = {
    RATING_AGAIN: 0.4,
    RATING_HARD: 1.2,
    RATING_GOOD: 3.0,
    RATING_EASY: 7.0,
}

# 难度初始值（1-10，越大越难）
INIT_DIFFICULTY = 5.0


def retrievability(elapsed_days: float, stability: float) -> float:
    """当前可提取性 R ∈ (0, 1]

    FSRS 记忆衰减公式：R = (1 + FACTOR * t / S) ^ DECAY
    - 刚复习完（t=0）→ R=1.0
    - 经过 S 天（t=S）→ R=0.9（这是 stability 的定义）
    - 越久（t 增大）→ R 单调递减
    """
    if stability is None or stability <= 0:
        return 0.0
    if elapsed_days <= 0:
        return 1.0
    return float((1 + FACTOR * elapsed_days / stability) ** DECAY)


def next_stability(S: float, D: float, R: float, rating: int) -> float:
    """复习后的新稳定性

    三条规则（简化自 FSRS）：
    1. 忘了（again）→ 稳定性大幅回落（记忆被重置一部分）
    2. 成功回忆 → 稳定性增长，且「回忆得越吃力（R 越低）增长得越多」
       —— 这符合「必要难度」理论：在快要忘记时复习，效果最好
    3. 难度越高，增长越慢
    """
    if rating == RATING_AGAIN:
        return max(0.3, S * 0.3)

    # 难度惩罚：(11-D)/10，D=1 时 1.0，D=10 时 0.1
    diff_factor = max(0.1, (11.0 - D) / 10.0)
    # 必要难度加成：R 越低（越接近遗忘）加成越高
    effort_bonus = 1.0 + (1.0 - R) * 1.5
    # 评分加成
    rating_bonus = {RATING_HARD: 0.75, RATING_GOOD: 1.0, RATING_EASY: 1.35}[rating]

    growth = 1.0 + diff_factor * effort_bonus * rating_bonus
    return max(S + 0.05, S * growth)


def next_difficulty(D: float, rating: int) -> float:
    """难度更新：答错变难，答对变简单，但幅度不大（难度是慢变量）"""
    delta = {RATING_AGAIN: +0.8, RATING_HARD: +0.3,
             RATING_GOOD: -0.2, RATING_EASY: -0.5}[rating]
    return min(10.0, max(1.0, D + delta))


def next_interval(stability: float, target_R: float = TARGET_RETENTION) -> int:
    """按目标保留率算下次间隔（天）

    从 R = (1 + FACTOR*t/S)^DECAY 反解 t：
    t = S / FACTOR * (target_R^(1/DECAY) - 1)
    """
    if stability <= 0:
        return 1
    inner = target_R ** (1.0 / DECAY) - 1.0
    days = stability / FACTOR * inner
    return max(1, min(365, int(round(days))))


def create_card(skill: str, article: str, rating: int = RATING_GOOD,
                now: Optional[float] = None) -> Dict:
    """学会一项技能 → 创建一张带记忆状态的卡"""
    now = now if now is not None else time.time()
    S = INIT_STABILITY[rating]
    D = INIT_DIFFICULTY + {RATING_AGAIN: 1.0, RATING_HARD: 0.5,
                           RATING_GOOD: 0.0, RATING_EASY: -1.0}[rating]
    D = min(10.0, max(1.0, D))
    interval = next_interval(S)
    return {
        "skill": skill,
        "article": article,
        "stability": S,
        "difficulty": D,
        "reps": 1,
        "lapses": 0,
        "last_review": now,
        "due": now + interval * 86400,
        "interval_days": interval,
        "created": now,
    }


def review_card(card: Dict, rating: int, now: Optional[float] = None) -> Dict:
    """复习一张卡 → 更新记忆状态"""
    now = now if now is not None else time.time()
    elapsed_days = max(0.0, (now - card.get("last_review", now)) / 86400.0)
    S = card.get("stability", 1.0)
    D = card.get("difficulty", INIT_DIFFICULTY)
    R = retrievability(elapsed_days, S)

    new_S = next_stability(S, D, R, rating)
    new_D = next_difficulty(D, rating)
    interval = next_interval(new_S)

    card = dict(card)
    card["stability"] = round(new_S, 3)
    card["difficulty"] = round(new_D, 2)
    card["reps"] = card.get("reps", 0) + 1
    if rating == RATING_AGAIN:
        card["lapses"] = card.get("lapses", 0) + 1
    card["last_review"] = now
    card["interval_days"] = interval
    card["due"] = now + interval * 86400
    card["last_R"] = round(R, 3)
    return card


def card_health(card: Dict, now: Optional[float] = None) -> Dict:
    """这张卡现在的记忆健康度（给前端可视化用）"""
    now = now if now is not None else time.time()
    elapsed_days = max(0.0, (now - card.get("last_review", now)) / 86400.0)
    S = card.get("stability", 1.0)
    R = retrievability(elapsed_days, S)

    if R >= 0.9:
        level, label = "fresh", "记得很牢"
    elif R >= 0.75:
        level, label = "ok", "还记着"
    elif R >= 0.6:
        level, label = "fading", "开始模糊"
    elif R >= 0.4:
        level, label = "weak", "快忘了"
    else:
        level, label = "lost", "基本忘了"

    return {
        "retrievability": round(R, 3),
        "elapsed_days": round(elapsed_days, 1),
        "level": level,
        "label": label,
        "need_review": R < REVIEW_THRESHOLD,
        "due_in_days": round(max(0, (card.get("due", now) - now) / 86400.0), 1),
    }


def due_cards(cards: List[Dict], now: Optional[float] = None) -> List[Dict]:
    """今天该复习的卡：可提取性低于阈值 或 已到期

    按「遗忘风险」排序（R 最低的在前）——这是 true-recall 的做法
    """
    now = now if now is not None else time.time()
    out = []
    for c in cards:
        h = card_health(c, now)
        if h["need_review"] or c.get("due", 0) <= now:
            out.append({**c, **h})
    return sorted(out, key=lambda x: x["retrievability"])


def stats(cards: List[Dict], now: Optional[float] = None) -> Dict:
    """记忆健康总览"""
    now = now if now is not None else time.time()
    if not cards:
        return {"total": 0, "due": 0, "avg_retrievability": 0,
                "at_risk": 0, "strong": 0, "distribution": {}}

    dist = {"fresh": 0, "ok": 0, "fading": 0, "weak": 0, "lost": 0}
    rs = []
    for c in cards:
        h = card_health(c, now)
        rs.append(h["retrievability"])
        dist[h["level"]] += 1

    return {
        "total": len(cards),
        "due": len(due_cards(cards, now)),
        "avg_retrievability": round(sum(rs) / len(rs), 3),
        "at_risk": dist["weak"] + dist["lost"],
        "strong": dist["fresh"] + dist["ok"],
        "distribution": dist,
    }
