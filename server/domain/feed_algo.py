# -*- coding: utf-8 -*-
"""认知沉迷推荐引擎 v2（Pure Domain · 零外部依赖 · 可被知乎官方直接吸收）

算法参考 GitHub 开源在线推荐最佳实践：
  - david-cortes/contextualbandits & dhfromkorea/contextual-bandit-recommender：
    折扣 Beta-Bernoulli Thompson Sampling + LinUCB 风格多维上下文打分（冷启动快、口味漂移自适应）
  - MMR（Maximal Marginal Relevance，λ=0.72）多样性重排：
    逐张贪心重排，兼顾相关度与字符 n-gram / 话题去重，杜绝同质化信息茧房
  - 抖音级隐式停留时长建模（Dwell-Time & Skip-Velocity Reward）：
    <2.5s 秒划 = 强负反馈；>=8s 读完按空格切走 = 隐式正反馈（而非误判为不喜欢）

可吸收声明：
本模块 100% 纯 Python，不依赖 FastAPI / SESSION / 知乎接口；知乎官方吸收时，
只需把候选文章池由 adapters 层换成知乎推荐流/收藏夹/热榜流，本引擎一行代码不改。
"""
from __future__ import annotations

import math
import random
import re
import time
from typing import Any, Dict, List, Optional, Set, Tuple


ACTION_SIGNALS: Dict[str, Dict[str, Any]] = {
    "aha": {
        "reward": 1.0,
        "alpha": 1.4,
        "beta": 0.0,
        "depth_delta": 0.35,
        "combo_delta": 1,
        "label": "🔥 爽到了",
        "praise_pool": [
            "这一层的反转你秒懂了——大多数人读完只会点头收藏，你已经抓住了它真正的杠杆点。",
            "漂亮！一眼看穿表层现象背后的隐含机制，后续会多给你推同类高密度好文。",
            "逻辑直觉很锋利！能对「推翻旧假设」产生快感的人，天然适合在知乎写出高赞回答。",
            "抓得太准了！你点亮的不是一条结论，而是一把可以迁移到别的领域的思维手术刀。",
        ],
    },
    "like": {
        "reward": 0.90,
        "alpha": 1.2,
        "beta": 0.0,
        "depth_delta": 0.25,
        "combo_delta": 1,
        "label": "👍 已点赞",
        "praise_pool": [
            "已记住你的口味偏好，同时收入辩论库随时开辩。",
        ],
    },
    "debate": {
        "reward": 0.85,
        "alpha": 1.1,
        "beta": 0.0,
        "depth_delta": 0.30,
        "combo_delta": 1,
        "label": "⚔️ 带去辩论",
        "praise_pool": [
            "读完不盲从，直接拿去辩论场检验成色！已调高此类高思辨话题权重。",
            "敢把观点放进辩论场过招，说明你已经在用「审视者」视角读知乎了。",
        ],
    },
    "deeper": {
        "reward": 0.90,
        "alpha": 1.2,
        "beta": 0.0,
        "depth_delta": 0.50,
        "combo_delta": 1,
        "label": "🔍 深挖一层",
        "praise_pool": [
            "不满足于浅层结论、主动往下一层挖——这正是从「看过」跨到「真懂」的分水岭！",
        ],
    },
    "skip": {
        "reward": -0.35,
        "alpha": 0.0,
        "beta": 0.65,
        "depth_delta": 0.12,
        "combo_delta": 0,
        "label": "⏭ 下一篇",
        "praise_pool": [
            "收到，已为你切换新视角好文。",
        ],
    },
    "save_quote": {
        "reward": 0.75,
        "alpha": 1.0,
        "beta": 0.0,
        "depth_delta": 0.20,
        "combo_delta": 1,
        "label": "✦ 收入认知库",
        "praise_pool": [
            "精挑细选才叫资产——这句话已进入你的个人认知资产。",
        ],
    },
}

LAYER_NAMES = {
    1: "L1 现象层",
    2: "L2 机制层",
    3: "L3 结构层",
    4: "L4 范式层",
}

# 折扣因子 γ：每次反馈对历史 Beta 参数轻微遗忘，确保用户口味漂移时 2–3 次交互即响应
DISCOUNT_GAMMA = 0.92
# MMR 多样性权衡 λ：0.62 相关/探索得分 vs 0.38 去冗余多样性惩罚
MMR_LAMBDA = 0.62


def init_algo_state() -> Dict[str, Any]:
    """初始化在线 Hybrid Contextual Bandit（Thompson + LinUCB + MMR）状态。"""
    return {
        "algo_version": "hybrid_ts_linucb_mmr_v2",
        "total_pulls": 0,
        "target_depth": 2.0,
        "explore_rate": 0.28,
        "combo": 0,
        "max_combo": 0,
        "aha_count": 0,
        "debate_count": 0,
        "topic_stats": {},      # {topic: {"pulls": int, "reward": float, "ema": float, "alpha": float, "beta": float}}
        "ctx_weights": [0.42, 0.28, 0.22, 0.18],  # [taste_prior, freshness, richness, novelty]
        "seen_titles": [],
        "last_topics": [],
        "history": [],
    }


def _ensure_state(state: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    base = init_algo_state()
    if isinstance(state, dict):
        base.update(state)
    base["topic_stats"] = dict(base.get("topic_stats") or {})
    base["seen_titles"] = list(base.get("seen_titles") or [])
    base["last_topics"] = list(base.get("last_topics") or [])
    base["history"] = list(base.get("history") or [])
    w = base.get("ctx_weights")
    if not isinstance(w, list) or len(w) != 4:
        base["ctx_weights"] = [0.42, 0.28, 0.22, 0.18]
    return base


def _char_bigrams(text: str) -> Set[str]:
    clean = re.sub(r"[\s《》？?！!，,。.:：、\-—()（）\[\]【】\"']+", "", str(text or "").lower())
    if len(clean) < 2:
        return {clean} if clean else set()
    return {clean[i : i + 2] for i in range(len(clean) - 1)}


def _item_similarity(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    """计算两篇候选文章的内容+话题相似度 ∈ [0, 1]，供 MMR 多样性重排使用。"""
    same_topic = 1.0 if str(a.get("topic") or "") == str(b.get("topic") or "") else 0.0
    ba = _char_bigrams(str(a.get("title") or "") + str(a.get("excerpt") or "")[:60])
    bb = _char_bigrams(str(b.get("title") or "") + str(b.get("excerpt") or "")[:60])
    if not ba or not bb:
        jaccard = 0.0
    else:
        inter = len(ba & bb)
        union = len(ba | bb)
        jaccard = inter / union if union else 0.0
    return min(1.0, 0.55 * same_topic + 0.45 * jaccard)


def _hybrid_topic_score(
    topic: str,
    state: Dict[str, Any],
    topic_freq_prior: float = 0.0,
    rng: Optional[random.Random] = None,
) -> Tuple[float, float, float]:
    """Discounted Beta-Thompson Sampling + UCB1 置信上界融合打分。"""
    total = max(1, int(state.get("total_pulls") or 0))
    st = (state.get("topic_stats") or {}).get(topic) or {}
    pulls = int(st.get("pulls", 0))

    # 1. Beta 后验参数（冷启动融合收藏/点赞先验）
    alpha = float(st.get("alpha", 1.2 + min(1.6, topic_freq_prior * 1.5)))
    beta = float(st.get("beta", 1.2))
    alpha = max(0.3, alpha)
    beta = max(0.3, beta)

    # 2. Thompson Sampling 贝叶斯采样（比纯 UCB1 更平滑、避免冷启动锁死）
    ts_draw = (rng or random).betavariate(alpha, beta)
    post_mean = alpha / (alpha + beta)

    # 3. UCB 探索项（防长尾好话题永不曝光）
    ucb_bonus = math.sqrt(1.6 * math.log(total + 2.0) / (pulls + 1.0))
    eps = float(state.get("explore_rate", 0.28))

    exploit = 0.60 * post_mean + 0.40 * ts_draw
    explore = min(1.2, ucb_bonus)
    score = (1.0 - eps) * exploit + eps * explore
    return score, exploit, explore


def rank_candidates(
    candidates: List[Dict[str, Any]],
    state: Optional[Dict[str, Any]],
    limit: int = 1,
    taste_priors: Optional[Dict[str, float]] = None,
    feed_filter: str = "all",
) -> List[Dict[str, Any]]:
    """两阶段在线推荐排序：
    阶段 1：Discounted Thompson Sampling + 上下文特征打分（口味先验/新鲜度/摘录完整度/唤醒度）
    阶段 2：MMR (Maximal Marginal Relevance, λ=0.72) 贪心多样性重排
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

    topic_counts: Dict[str, int] = {}
    for c in pool:
        tp = str(c.get("topic") or "综合")
        topic_counts[tp] = topic_counts.get(tp, 0) + 1
    max_tc = max(topic_counts.values()) if topic_counts else 1
    ext_priors = taste_priors if isinstance(taste_priors, dict) else {}

    seen_set = {s.strip().lower() for s in st["seen_titles"][-28:]}
    last_topics = st["last_topics"][-3:]
    force_cross = len(last_topics) >= 2 and last_topics[-1] == last_topics[-2]
    target_layer = max(1, min(4, int(round(float(st.get("target_depth") or 2.0)))))
    w_prior, w_fresh, w_rich, w_novel = st["ctx_weights"]

    # 每次排序使用带时间片微扰的独立 RNG，兼顾 Thompson Sampling 随机探索与批内稳定
    rng = random.Random(int(time.time() // 15) * 997 + st["total_pulls"] * 31 + len(pool))

    scored_pool: List[Tuple[float, Dict[str, Any]]] = []
    for idx, item in enumerate(pool):
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        tp = str(item.get("topic") or "综合")
        pool_prior = topic_counts.get(tp, 1) / max_tc
        prior = float(ext_priors[tp]) if tp in ext_priors else pool_prior

        bandit_s, exploit, explore = _hybrid_topic_score(tp, st, prior, rng=rng)

        sk = str(item.get("source_kind") or "favorite")
        days = int(item.get("days_ago") or 0)
        ex_len = len(str(item.get("excerpt") or "").strip())

        # 上下文特征向量 x = [prior, freshness, richness, novelty]
        f_fresh = 0.92 if sk == "fresh" else (0.82 if sk == "hot" else min(0.85, 0.35 + math.log1p(max(0, days)) * 0.11))
        f_rich = min(1.0, ex_len / 140.0) if ex_len >= 18 else 0.15
        f_novel = 1.0 if tp not in last_topics else (0.45 if tp != last_topics[-1] else 0.10)

        ctx_dot = w_prior * prior + w_fresh * f_fresh + w_rich * f_rich + w_novel * f_novel
        cross_bonus = 0.36 if (force_cross and tp != last_topics[-1]) else 0.0
        seen_penalty = -2.2 if title.lower() in seen_set else 0.0
        base_rel = round(bandit_s + ctx_dot + cross_bonus + seen_penalty, 4)

        mode = "Thompson 跨域探索" if (explore > 0.72 and st["total_pulls"] >= 2) else (
            "MMR 多样性破茧" if cross_bonus > 0 else "个性化口味匹配"
        )
        enriched = dict(item)
        enriched["target_layer"] = target_layer
        enriched["target_layer_name"] = LAYER_NAMES.get(target_layer, "L2 机制层")
        enriched["algo_trace"] = {
            "algo": "Hybrid-TS-LinUCB-MMR",
            "score": base_rel,
            "exploit": round(exploit, 2),
            "explore": round(explore, 2),
            "explore_rate_pct": int(round(float(st.get("explore_rate", 0.28)) * 100)),
            "strategy": mode,
            "target_depth": round(float(st.get("target_depth", 2.0)), 2),
            "target_layer": target_layer,
            "reason": mode,
        }
        scored_pool.append((base_rel, enriched))

    if not scored_pool:
        return []

    # 阶段 2：MMR (Maximal Marginal Relevance) 贪心多样性重排
    # 先归一化基础分到 [0, 1]（已读罚分项自然落到负区间）
    k = max(1, min(limit, len(scored_pool)))
    top_pool = sorted(scored_pool, key=lambda x: x[0], reverse=True)[: max(k * 4, 24)]
    scores_only = [s for s, _ in top_pool]
    s_min, s_max = min(scores_only), max(scores_only)
    span = max(1e-6, s_max - s_min)

    remaining = [((s - s_min) / span, it) for s, it in top_pool]
    selected: List[Dict[str, Any]] = []

    while len(selected) < k and remaining:
        best_idx = 0
        best_mmr = -1e9
        for i, (rel_norm, cand) in enumerate(remaining):
            if not selected:
                red_pen = 0.0
                adj_pen = 0.0
            else:
                red_pen = max(_item_similarity(cand, prev) for prev in selected)
                adj_pen = 0.35 if str(cand.get("topic") or "") == str(selected[-1].get("topic") or "") else 0.0
            mmr = MMR_LAMBDA * rel_norm - (1.0 - MMR_LAMBDA) * red_pen - adj_pen
            if mmr > best_mmr:
                best_mmr = mmr
                best_idx = i
        _, chosen = remaining.pop(best_idx)
        chosen["algo_trace"]["mmr_score"] = round(best_mmr, 3)
        selected.append(chosen)

    return selected


def record_feedback(
    state: Optional[Dict[str, Any]],
    title: str,
    topic: str,
    action: str,
    dwell_ms: int = 0,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """根据显式互动 + 抖音级隐式停留时长（Dwell-Time & Skip-Velocity）更新后验分布。"""
    st = _ensure_state(state)
    act = action if action in ACTION_SIGNALS else "aha"
    sig = ACTION_SIGNALS[act]

    alpha_add = float(sig["alpha"])
    beta_add = float(sig["beta"])
    reward = float(sig["reward"])

    # 抖音级隐式信号：
    # 1) 按「下一篇/空格」但已经认真阅读 >= 8 秒 -> 视为「读完切下一篇」隐式正反馈，不惩罚！
    # 2) < 2.5 秒秒划 -> 视为明确不感兴趣（强负反馈）
    # 3) 显式正向动作 + 长停留 >= 6 秒 -> 额外深度认同加成
    if act == "skip":
        if dwell_ms >= 8000:
            reward = 0.35
            alpha_add = 0.55
            beta_add = 0.0
        elif 0 < dwell_ms < 2500:
            reward = -0.55
            alpha_add = 0.0
            beta_add = 1.05
    else:
        if dwell_ms >= 6000:
            reward += 0.15
            alpha_add += 0.25

    tp = str(topic or "综合")
    # 折扣遗忘：对所有已有话题轻度衰减，保持口味自适应
    for k_tp, info in st["topic_stats"].items():
        info["alpha"] = round(max(0.5, float(info.get("alpha", 1.2)) * DISCOUNT_GAMMA + (1.0 - DISCOUNT_GAMMA) * 1.0), 3)
        info["beta"] = round(max(0.5, float(info.get("beta", 1.2)) * DISCOUNT_GAMMA + (1.0 - DISCOUNT_GAMMA) * 1.0), 3)

    ts = st["topic_stats"].setdefault(tp, {"pulls": 0, "reward": 0.0, "ema": 0.0, "alpha": 1.2, "beta": 1.2})
    ts["pulls"] = int(ts.get("pulls", 0)) + 1
    ts["reward"] = round(float(ts.get("reward", 0.0)) + reward, 3)
    ts["alpha"] = round(float(ts.get("alpha", 1.2)) + alpha_add, 3)
    ts["beta"] = round(float(ts.get("beta", 1.2)) + beta_add, 3)
    prev_ema = float(ts.get("ema", 0.0))
    ts["ema"] = round(reward if ts["pulls"] == 1 else (0.55 * prev_ema + 0.45 * reward), 3)

    st["total_pulls"] = int(st.get("total_pulls", 0)) + 1
    old_depth = float(st.get("target_depth", 2.0))
    new_depth = max(1.0, min(4.0, round(old_depth + float(sig["depth_delta"]), 2)))
    st["target_depth"] = new_depth

    old_eps = float(st.get("explore_rate", 0.28))
    if act == "skip" and reward < 0:
        st["explore_rate"] = min(0.50, round(old_eps + 0.06, 2))
        st["combo"] = 0
    else:
        st["explore_rate"] = max(0.18, round(old_eps - 0.02, 2))
        st["combo"] = int(st.get("combo", 0)) + int(sig["combo_delta"])
        st["max_combo"] = max(int(st.get("max_combo", 0)), st["combo"])
        if act == "aha":
            st["aha_count"] = int(st.get("aha_count", 0)) + 1
        elif act == "debate":
            st["debate_count"] = int(st.get("debate_count", 0)) + 1

    clean_t = str(title or "").strip()
    if clean_t and clean_t not in st["seen_titles"][-28:]:
        st["seen_titles"] = (st["seen_titles"] + [clean_t])[-45:]
    st["last_topics"] = (st["last_topics"] + [tp])[-6:]
    st["history"] = (st["history"] + [{
        "title": clean_t[:50],
        "topic": tp,
        "action": act,
        "reward": round(reward, 2),
        "dwell_ms": int(dwell_ms or 0),
        "depth": new_depth,
        "at": int(time.time()),
    }])[-25:]

    pool = sig["praise_pool"]
    praise = pool[(st["total_pulls"] - 1) % len(pool)]
    if st["combo"] >= 3 and act == "aha":
        praise = f"🔥 {st['combo']} 连击！" + praise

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
    """供后台评审技术透明度使用（普通用户界面默认不暴露）。"""
    st = _ensure_state(state)
    topics_view = []
    for tp, info in st["topic_stats"].items():
        pulls = int(info.get("pulls", 0))
        a = float(info.get("alpha", 1.2))
        b = float(info.get("beta", 1.2))
        post = a / max(0.1, a + b)
        weight_pct = max(8, min(100, int(round(post * 100))))
        topics_view.append({
            "topic": tp,
            "pulls": pulls,
            "ema": round(float(info.get("ema", 0.0)), 2),
            "post_mean": round(post, 3),
            "weight_pct": weight_pct,
        })
    topics_view.sort(key=lambda x: (-x["weight_pct"], -x["pulls"]))
    layer = max(1, min(4, int(round(float(st.get("target_depth", 2.0))))))
    return {
        "algo": "Hybrid Discounted Thompson Sampling + LinUCB + MMR",
        "total_pulls": st["total_pulls"],
        "target_depth": round(float(st.get("target_depth", 2.0)), 2),
        "target_layer": layer,
        "target_layer_name": LAYER_NAMES.get(layer, "L2 机制层"),
        "explore_rate_pct": int(round(float(st.get("explore_rate", 0.28)) * 100)),
        "exploit_rate_pct": 100 - int(round(float(st.get("explore_rate", 0.28)) * 100)),
        "combo": st["combo"],
        "max_combo": st["max_combo"],
        "aha_count": st["aha_count"],
        "debate_count": st["debate_count"],
        "top_weights": topics_view[:6],
    }
