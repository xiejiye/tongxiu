# -*- coding: utf-8 -*-
"""认知沉迷推荐引擎（Pure Domain · 可被知乎官方吸收）

设计目标：
把「抖音式越刷越上头」的实时推荐算法机制，完整迁移到知乎深度阅读与思辨场景——
不是推送同温层情绪奶头乐，而是推送「刚好能推翻你旧直觉、引发颅内高潮」的下一张认知卡。

核心算法（纯函数 + 可解释可观测，零外部依赖）：
1. Contextual Bandit（UCB1 + 实时反馈加权）：
   - 每个话题/策略维度维护 (pulls, reward_sum, ema_score)
   - UCB1 探索项：sqrt(2 * ln(total_pulls + 1) / (pulls + 1))
   - 自动在「利用最上头话题 (70%)」与「反同温层跨域探索 (30%)」之间动态平衡
2. ZPD（最近发展区）深度自适应调度：
   - 维护用户实时心流深度 `target_depth` ∈ [1.0, 4.0]（对应 L1 现象 → L2 机制 → L3 结构 → L4 范式）
   - 点「爽到了 / 深入一层 / 去辩论」→ 深度顺势上抬 + 连击 Combo 累加
   - 点「太浅了 / 划走」→ 惩罚浅层内容、主动提深或切跨域反直觉卡
3. 多样性与反疲劳衰减：
   - 刚刷过的篇目进入已阅池降权；连续同话题 ≥2 张强制触发「跨域惊喜卡」

可吸收声明：
本模块不依赖 FastAPI / SESSION / 知乎接口；知乎官方吸收时，只需把候选文章池
由 adapters 层换成知乎推荐流/收藏夹/热榜流，本引擎一行代码不改。
"""
from __future__ import annotations

import math
import time
from typing import Any, Dict, List, Optional, Tuple


# 每种互动动作对 Bandit 算法的真实信号权重
ACTION_SIGNALS: Dict[str, Dict[str, Any]] = {
    "aha": {
        "reward": 1.0,
        "depth_delta": 0.35,
        "combo_delta": 1,
        "label": "🔥 颅内高潮",
        "praise_pool": [
            "这一层的反转你秒懂了——大多数人读完只会点头收藏，你已经抓住了它真正的杠杆点。",
            "漂亮！你的认知敏锐度很罕见：一眼看穿表层现象背后的隐含机制，深度权重已为你 +1。",
            "逻辑直觉非常锋利！能对「推翻旧假设」产生快感的人，天然适合在知乎写出高赞硬核回答。",
            "抓得太准了！你刚点亮的不是一条结论，而是一把可以迁移到别的领域的思维手术刀。",
        ],
    },
    "debate": {
        "reward": 0.85,
        "depth_delta": 0.30,
        "combo_delta": 1,
        "label": "⚔️ 带去辩论",
        "praise_pool": [
            "顶级知友的本能反应：读完不盲从，直接拿去辩论场检验成色！系统已为你调高「思辨交锋」权重。",
            "敢把观点放进辩论场过招，说明你已经在用「审视者」而非「读者」的视角看内容了。",
        ],
    },
    "deeper": {
        "reward": 0.90,
        "depth_delta": 0.50,
        "combo_delta": 1,
        "label": "🔍 深挖一层",
        "praise_pool": [
            "不满足于浅层结论、主动往下一层挖——这正是从「看过」跨到「真懂」的分水岭！",
            "你的心流深度正在快速攀升！算法已锁定更高维度的结构拆解为你供弹。",
        ],
    },
    "skip": {
        "reward": -0.35,
        "depth_delta": 0.15,   # 划走往往是因为不够刺激/太浅，稍微抬高新奇度与深度
        "combo_delta": 0,
        "label": "⏭ 换更炸的",
        "praise_pool": [
            "收到！这篇对你来说太浅了——算法已实时重排，下一张给你换更有反直觉冲击力的视角。",
            "已降权同类浅层话题，马上切一张跨域反直觉卡给你提提神！",
        ],
    },
    "save_quote": {
        "reward": 0.75,
        "depth_delta": 0.20,
        "combo_delta": 1,
        "label": "✦ 收入认知库",
        "praise_pool": [
            "精挑细选才叫资产——这句话已进入你的个人认知资产，比盲目收藏十篇都值钱。",
        ],
    },
}

LAYER_NAMES = {
    1: "L1 现象层",
    2: "L2 机制层",
    3: "L3 结构层",
    4: "L4 范式层",
}


def init_algo_state() -> Dict[str, Any]:
    """初始化用户的在线 Bandit 推荐算法状态。"""
    return {
        "total_pulls": 0,
        "target_depth": 2.0,     # 从 L2 机制层起跳（比 L1 摘要立刻高一个维度，首张就有爽感）
        "explore_rate": 0.30,    # 30% 反同温层跨域探索
        "combo": 0,
        "max_combo": 0,
        "aha_count": 0,
        "debate_count": 0,
        "topic_stats": {},       # {topic: {"pulls": int, "reward": float, "ema": float}}
        "seen_titles": [],       # 最近刷过的标题（FIFO 降权防重复）
        "last_topics": [],       # 最近 3 张的话题（防连续同温层）
        "history": [],           # 最近 20 条交互日志
    }


def _ensure_state(state: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    base = init_algo_state()
    if isinstance(state, dict):
        base.update(state)
    base["topic_stats"] = dict(base.get("topic_stats") or {})
    base["seen_titles"] = list(base.get("seen_titles") or [])
    base["last_topics"] = list(base.get("last_topics") or [])
    base["history"] = list(base.get("history") or [])
    return base


def _ucb_score(topic: str, state: Dict[str, Any], topic_freq_prior: float = 0.0) -> Tuple[float, float, float]:
    """计算某话题的 (总分, 利用分 exploit, 探索分 explore)。"""
    total = max(1, int(state.get("total_pulls") or 0))
    st = (state.get("topic_stats") or {}).get(topic)
    if not st or not st.get("pulls"):
        # 未探索话题享有先验兴趣 + 高探索奖励
        exploit = 0.45 + min(0.35, topic_freq_prior * 0.6)
        explore = 0.95
        return exploit + explore * state.get("explore_rate", 0.3), exploit, explore
    pulls = max(1, int(st.get("pulls", 1)))
    avg_r = float(st.get("ema", st.get("reward", 0.0) / pulls))
    exploit = max(0.0, min(1.5, 0.5 + avg_r * 0.6 + topic_freq_prior * 0.25))
    explore = math.sqrt(2.0 * math.log(total + 2.0) / (pulls + 1.0))
    eps = float(state.get("explore_rate", 0.30))
    total_score = (1.0 - eps) * exploit + eps * explore
    return total_score, exploit, explore


def rank_candidates(
    candidates: List[Dict[str, Any]],
    state: Optional[Dict[str, Any]],
    limit: int = 1,
    taste_priors: Optional[Dict[str, float]] = None,
    feed_filter: str = "all",
) -> List[Dict[str, Any]]:
    """对候选知乎新文章/热榜/收藏池执行 Contextual Bandit + 口味先验 + 反同温层实时排序。

    每条候选需包含：title, topic, days_ago(可选), excerpt(可选), url(可选),
    source_kind('fresh'|'hot'|'favorite'|'liked')
    taste_priors: 由用户真实收藏 + 点赞文章（2x 权重）算出的各领域偏好先验 [0, 1]
    feed_filter: 'all'(新文+收藏混排) | 'fresh'(只刷知乎新文/热榜) | 'favorites'(唤醒我的收藏)
    """
    st = _ensure_state(state)
    if not candidates:
        return []

    ff = str(feed_filter or "all").strip().lower()
    if ff == "fresh":
        sub = [c for c in candidates if c.get("source_kind") in ("fresh", "hot")]
        pool = sub if sub else candidates
    elif ff == "favorites":
        sub = [c for c in candidates if c.get("source_kind") in ("favorite", "liked")]
        pool = sub if sub else candidates
    else:
        pool = candidates

    # 结合外部口味先验（真实收藏+点赞分布）与候选池分布
    topic_counts: Dict[str, int] = {}
    for c in pool:
        tp = str(c.get("topic") or "综合")
        topic_counts[tp] = topic_counts.get(tp, 0) + 1
    max_tc = max(topic_counts.values()) if topic_counts else 1
    ext_priors = taste_priors if isinstance(taste_priors, dict) else {}

    seen_set = {s.strip().lower() for s in st["seen_titles"][-24:]}
    last2 = st["last_topics"][-2:]
    force_cross = len(last2) == 2 and last2[0] == last2[1]
    target_layer = max(1, min(4, int(round(float(st.get("target_depth") or 2.0)))))

    scored: List[Tuple[float, Dict[str, Any]]] = []
    for idx, item in enumerate(pool):
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        tp = str(item.get("topic") or "综合")
        pool_prior = topic_counts.get(tp, 1) / max_tc
        prior = float(ext_priors[tp]) if tp in ext_priors else pool_prior
        ucb, exploit, explore = _ucb_score(tp, st, prior)

        # 1) 抖音式「刷知乎新文章」加权：按用户收藏+点赞口味优先推荐全站热议新文，再穿插唤醒沉睡收藏
        sk = str(item.get("source_kind") or "favorite")
        days = int(item.get("days_ago") or 0)
        fresh_bonus = 0.0
        if sk == "fresh":
            fresh_bonus = 0.30 + (0.14 if prior >= 0.5 else 0.0)
        elif sk == "hot":
            fresh_bonus = 0.24 + (0.10 if prior >= 0.4 else 0.0)
        elif sk == "favorite":
            fresh_bonus = min(0.24, math.log1p(max(0, days)) * 0.045) if days > 0 else 0.05

        excerpt_bonus = 0.12 if len(str(item.get("excerpt") or "").strip()) >= 25 else 0.0

        # 2) 反同温层跨域强制惊喜：连续 2 张同话题时，给跨领域候选显著加分
        cross_bonus = 0.0
        mode = "按你的收藏/点赞口味推荐" if sk in ("fresh", "hot") else "主兴趣深挖"
        if force_cross and tp != last2[-1]:
            cross_bonus = 0.42
            mode = "反同温层跨域惊喜"
        elif explore > 0.78 and st["total_pulls"] >= 2:
            mode = "UCB 跨域探索"

        # 3) 已刷过重度降权
        seen_penalty = -1.8 if title.lower() in seen_set else 0.0

        # 4) 轻微确定性扰动（同分不死板）
        tie_break = ((idx * 37 + st["total_pulls"] * 13) % 17) * 0.003

        final_score = round(ucb + fresh_bonus + excerpt_bonus + cross_bonus + seen_penalty + tie_break, 4)
        enriched = dict(item)
        enriched["target_layer"] = target_layer
        enriched["target_layer_name"] = LAYER_NAMES.get(target_layer, "L2 机制层")
        src_note = (
            "知乎全站口味新文" if sk == "fresh"
            else ("实时热榜高热议" if sk == "hot" else (f"唤醒沉睡 {days} 天收藏" if days >= 30 else "你的收藏"))
        )
        enriched["algo_trace"] = {
            "score": final_score,
            "exploit": round(exploit, 2),
            "explore": round(explore, 2),
            "explore_rate_pct": int(round(float(st.get("explore_rate", 0.30)) * 100)),
            "strategy": mode,
            "target_depth": round(float(st.get("target_depth", 2.0)), 2),
            "target_layer": target_layer,
            "reason": f"{mode} · {src_note}",
        }
        scored.append((final_score, enriched))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [x[1] for x in scored[:max(1, limit)]]


def record_feedback(
    state: Optional[Dict[str, Any]],
    title: str,
    topic: str,
    action: str,
    dwell_ms: int = 0,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """根据用户实时反馈更新 Bandit 权重、ZPD 深度与连击 Combo，并返回高情商夸奖与算法增量快照。"""
    st = _ensure_state(state)
    act = action if action in ACTION_SIGNALS else "aha"
    sig = ACTION_SIGNALS[act]

    # 停留时长加成：认真看超过 6 秒视为额外隐性正反馈
    dwell_bonus = 0.15 if (dwell_ms >= 6000 and act != "skip") else 0.0
    reward = float(sig["reward"]) + dwell_bonus

    tp = str(topic or "综合")
    ts = st["topic_stats"].setdefault(tp, {"pulls": 0, "reward": 0.0, "ema": 0.0})
    ts["pulls"] = int(ts.get("pulls", 0)) + 1
    ts["reward"] = round(float(ts.get("reward", 0.0)) + reward, 3)
    prev_ema = float(ts.get("ema", 0.0))
    ts["ema"] = round(reward if ts["pulls"] == 1 else (0.55 * prev_ema + 0.45 * reward), 3)

    st["total_pulls"] = int(st.get("total_pulls", 0)) + 1
    old_depth = float(st.get("target_depth", 2.0))
    new_depth = max(1.0, min(4.0, round(old_depth + float(sig["depth_delta"]), 2)))
    st["target_depth"] = new_depth

    # 动态探索率：连刷 3 次「爽到了」略降探索稳住爽感；划走则抬高探索率立刻换口味
    old_eps = float(st.get("explore_rate", 0.30))
    if act == "skip":
        st["explore_rate"] = min(0.55, round(old_eps + 0.08, 2))
        st["combo"] = 0
    else:
        st["explore_rate"] = max(0.20, round(old_eps - 0.02, 2))
        st["combo"] = int(st.get("combo", 0)) + int(sig["combo_delta"])
        st["max_combo"] = max(int(st.get("max_combo", 0)), st["combo"])
        if act == "aha":
            st["aha_count"] = int(st.get("aha_count", 0)) + 1
        elif act == "debate":
            st["debate_count"] = int(st.get("debate_count", 0)) + 1

    clean_t = str(title or "").strip()
    if clean_t and clean_t not in st["seen_titles"][-24:]:
        st["seen_titles"] = (st["seen_titles"] + [clean_t])[-40:]
    st["last_topics"] = (st["last_topics"] + [tp])[-6:]
    st["history"] = (st["history"] + [{
        "title": clean_t[:50],
        "topic": tp,
        "action": act,
        "reward": round(reward, 2),
        "depth": new_depth,
        "at": int(time.time()),
    }])[-25:]

    # 挑一句不重复的高情商夸奖
    pool = sig["praise_pool"]
    praise = pool[(st["total_pulls"] - 1) % len(pool)]
    if st["combo"] >= 3 and act != "skip":
        praise = f"🔥 {st['combo']} 连击颅内高潮！" + praise

    snapshot = build_algo_snapshot(st)
    meta = {
        "action": act,
        "label": sig["label"],
        "praise": praise,
        "combo": st["combo"],
        "depth_from": round(old_depth, 2),
        "depth_to": new_depth,
        "snapshot": snapshot,
    }
    return st, meta


def build_algo_snapshot(state: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """输出给前端「算法驾驶舱」可视化的实时 Bandit 状态快照。"""
    st = _ensure_state(state)
    topics_view = []
    for tp, info in st["topic_stats"].items():
        pulls = int(info.get("pulls", 0))
        ema = float(info.get("ema", 0.0))
        # 映射到 0-100 热度条便于前端直观呈现
        weight_pct = max(8, min(100, int(round(50 + ema * 45))))
        topics_view.append({
            "topic": tp,
            "pulls": pulls,
            "ema": round(ema, 2),
            "weight_pct": weight_pct,
        })
    topics_view.sort(key=lambda x: (-x["weight_pct"], -x["pulls"]))
    layer = max(1, min(4, int(round(float(st.get("target_depth", 2.0))))))
    return {
        "total_pulls": st["total_pulls"],
        "target_depth": round(float(st.get("target_depth", 2.0)), 2),
        "target_layer": layer,
        "target_layer_name": LAYER_NAMES.get(layer, "L2 机制层"),
        "explore_rate_pct": int(round(float(st.get("explore_rate", 0.30)) * 100)),
        "exploit_rate_pct": 100 - int(round(float(st.get("explore_rate", 0.30)) * 100)),
        "combo": st["combo"],
        "max_combo": st["max_combo"],
        "aha_count": st["aha_count"],
        "debate_count": st["debate_count"],
        "top_weights": topics_view[:6],
    }
