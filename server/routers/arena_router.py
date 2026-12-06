# -*- coding: utf-8 -*-
"""认知修炼 V4 核心四引擎独立路由模块（FastAPI APIRouter）。

架构分层（可供知乎官方团队直接审阅与吸收）：
  routers/arena_router.py (HTTP 薄适配层)
      ↓
  ports.py (8-Port 能力契约：CognitiveFeedPort / DebateCoachPort / RoundtablePort)
      ↓
  domain/{feed_algo, debate, roundtable, persona_catalog}.py (100% 零框架耦合纯领域引擎)
      ↓
  adapters/ + budget.call (可一键替换为知乎全站内容池与官方直答推理)
"""
from __future__ import annotations

import asyncio
import os
import time as _time_mod
from typing import Any, Callable, Dict, List

from fastapi import APIRouter


_FEED_CARD_CACHE: Dict[str, Dict] = {}
_GLOBAL_FAVS_CACHE: List[Dict] = []

_CURATED_FRESH_BACKUP: List[Dict] = [
    {"title": "为什么越自律的人，有时候反而越容易陷入低水平勤奋？", "topic": "教育与成长",
     "excerpt": "很多看起来极其努力的日程表，其实是用战术上的忙碌掩盖战略上的逃避：只在舒适区重复执行，却从不复盘反馈回路。", "source_kind": "fresh"},
    {"title": "AI 时代普通人最稀缺的能力，到底是不是提问与判断力？", "topic": "AI 与大模型",
     "excerpt": "当生成答案的边际成本趋近于零，真正拉开差距的是定义好问题、识别幻觉前提、以及对复杂取舍负责的判断力。", "source_kind": "fresh"},
    {"title": "为什么很多高薪岗位看似体面，却让人越来越失去不可替代性？", "topic": "职场与生存",
     "excerpt": "大平台流程越精细，个人越容易被切割成标准化螺丝钉；如果能力只绑定在内部工具上，离开平台估值就会瞬间折半。", "source_kind": "fresh"},
    {"title": "消费主义是怎么悄悄把「情绪缺口」包装成「自我投资」的？", "topic": "社会与人生",
     "excerpt": "当你为焦虑买单时，买到的不是能力增长，而是短暂的掌控错觉；三天后新鲜感退去，反而留下更深的愧疚与囤积。", "source_kind": "fresh"},
]


def create_arena_router(
    *,
    session_getter: Callable[[], Dict[str, Any]],
    cache_store: Dict[str, Any],
    budget_mod: Any,
    zhihu_auth_mod: Any,
    dedupe_favorites: Callable[[List[Dict]], List[Dict]],
    auto_sync_once: Callable[[], Any],
    zhihu_hot: Callable[[], Any],
) -> APIRouter:
    """工厂函数：注入基础设施依赖，返回包含「极速刷知乎 / 辩论场 / 10人格圆桌 / 点赞库」的全部 V4 路由。"""
    router = APIRouter(tags=["V4-Cognitive-Arena"])

    async def _get_favorites_reliable() -> List[Dict]:
        global _GLOBAL_FAVS_CACHE
        sess = session_getter()
        favs = dedupe_favorites(sess.get("real_favorites") or [])
        if favs:
            _GLOBAL_FAVS_CACHE = favs
            return favs
        if _GLOBAL_FAVS_CACHE:
            sess["real_favorites"] = list(_GLOBAL_FAVS_CACHE)
            return list(_GLOBAL_FAVS_CACHE)
        try:
            await asyncio.wait_for(auto_sync_once(), timeout=3.5)
        except Exception:
            pass
        favs = dedupe_favorites(sess.get("real_favorites") or [])
        if favs:
            _GLOBAL_FAVS_CACHE = favs
            return favs
        if os.environ.get("ZHIHU_ACCESS_SECRET"):
            try:
                import zhihu_cli as _zc
                r = await asyncio.wait_for(asyncio.to_thread(_zc.recent_favorites, 40), timeout=2.5)
                if isinstance(r, dict) and r.get("ok") and r.get("items"):
                    favs = dedupe_favorites(r["items"])
                    if favs:
                        sess["real_favorites"] = favs
                        sess["fav_source"] = "cli_self_account"
                        _GLOBAL_FAVS_CACHE = favs
                        return favs
            except Exception:
                pass
        return dedupe_favorites(list(zhihu_auth_mod.MOCK_FAVORITES))

    async def _build_feed_pool(extra_likes=None, include_search: bool = True):
        import topics as _topics
        sess = session_getter()
        favs = await _get_favorites_reliable()
        likes = list(extra_likes or []) + list(sess.get("liked_articles") or [])

        raw_taste: Dict[str, float] = {}
        for f in favs:
            tp = _topics.classify(str(f.get("title") or "")) or "综合"
            raw_taste[tp] = raw_taste.get(tp, 0.0) + 1.0
        for lk in likes:
            tp = str(lk.get("topic_tag") or _topics.classify(str(lk.get("topic") or lk.get("title") or "")) or "综合")
            raw_taste[tp] = raw_taste.get(tp, 0.0) + 2.0
        max_tw = max(raw_taste.values()) if raw_taste else 1.0
        taste_priors = {k: round(v / max_tw, 3) for k, v in raw_taste.items()}
        top_taste_topics = sorted(raw_taste.keys(), key=lambda k: raw_taste[k], reverse=True)

        q_topic = top_taste_topics[0] if top_taste_topics else "AI 与思考"
        ck_fresh = f"fresh_zhihu_{q_topic}"
        _now_f = _time_mod.time()

        async def _fetch_hot():
            try:
                hr = await asyncio.wait_for(zhihu_hot(), timeout=2.2)
                return (hr.get("items") or []) if isinstance(hr, dict) else []
            except Exception:
                return []

        async def _fetch_fresh():
            if not include_search:
                return (cache_store[ck_fresh][1] if ck_fresh in cache_store else [])
            if ck_fresh in cache_store and (_now_f - cache_store[ck_fresh][0] < 1800):
                return cache_store[ck_fresh][1]
            try:
                import zhihu_cli as _zc
                sr = await asyncio.wait_for(asyncio.to_thread(_zc.search_zhihu, q_topic, 8), timeout=2.2)
                if isinstance(sr, dict) and sr.get("ok") and sr.get("items"):
                    cache_store[ck_fresh] = (_now_f, sr["items"])
                    return sr["items"]
            except Exception:
                pass
            return []

        hot_items, fresh_list = await asyncio.gather(_fetch_hot(), _fetch_fresh())

        pool: List[Dict] = []
        seen = set()

        # 1) 知乎官方站内搜索新文（5000次/天 · 保留真实答主与可溯源原文摘录）
        for it in (fresh_list or []):
            ft = str(it.get("title") or "").strip()
            if not ft or ft.lower() in seen:
                continue
            seen.add(ft.lower())
            ex_txt = str(it.get("summary") or it.get("excerpt") or it.get("snippet") or "").strip()
            auth = str(it.get("author") or "").strip()
            pool.append({
                "title": ft,
                "topic": _topics.classify(ft) or q_topic,
                "days_ago": 0,
                "excerpt": ex_txt[:300],
                "url": it.get("url") or "",
                "author": auth,
                "source_kind": "fresh",
            })

        # 2) 知乎实时热榜
        for h in (hot_items or [])[:12]:
            ht = str(h.get("title") or "").strip()
            if not ht or ht.lower() in seen:
                continue
            seen.add(ht.lower())
            pool.append({
                "title": ht,
                "topic": _topics.classify(ht) or "知乎热议",
                "days_ago": 0,
                "excerpt": str(h.get("excerpt") or h.get("hot") or "").strip()[:280],
                "url": h.get("url") or "",
                "author": "",
                "source_kind": "hot",
            })

        if sum(1 for x in pool if x["source_kind"] in ("fresh", "hot")) < 4:
            for bk in _CURATED_FRESH_BACKUP:
                if bk["title"].lower() not in seen:
                    seen.add(bk["title"].lower())
                    pool.append(dict(bk, days_ago=0, url="", author=""))

        # 3) 本人真实收藏
        for f in favs:
            t = str(f.get("title") or "").strip()
            if not t or t.lower() in seen:
                continue
            seen.add(t.lower())
            pool.append({
                "title": t,
                "topic": _topics.classify(t) or "综合",
                "days_ago": f.get("days_ago"),
                "excerpt": str(f.get("excerpt") or "").strip()[:320],
                "url": f.get("url") or "",
                "author": str(f.get("author") or "").strip(),
                "source_kind": "favorite",
            })

        return pool, taste_priors

    def _merge_algo_state(client_state, server_state) -> Dict:
        from domain import feed_algo as _fa
        cs = client_state if isinstance(client_state, dict) else {}
        ss = server_state if isinstance(server_state, dict) else {}
        if int(cs.get("total_pulls") or 0) > int(ss.get("total_pulls") or 0):
            base = dict(cs)
        elif ss:
            base = dict(ss)
        elif cs:
            base = dict(cs)
        else:
            base = _fa.init_algo_state()
        if cs.get("seen_titles") and len(cs.get("seen_titles", [])) > len(base.get("seen_titles", [])):
            base["seen_titles"] = list(cs["seen_titles"])[-40:]
        return base

    # ── 1. 🔥 极速刷知乎（0ms 批量预载 + 后台精炼 + 在线 Bandit）──
    @router.post("/api/feed/batch")
    async def feed_batch(body: Dict = None):
        from domain import feed_algo as _fa, debate as _db
        body = body or {}
        sess = session_getter()
        feed_filter = str(body.get("feed_filter") or "all").strip().lower()
        count = max(1, min(8, int(body.get("count") or 6)))
        extra_likes = body.get("liked_articles") if isinstance(body.get("liked_articles"), list) else None
        pool, taste_priors = await _build_feed_pool(extra_likes=extra_likes, include_search=(feed_filter != "favorites"))
        algo_state = _merge_algo_state(body.get("algo_state"), sess.get("feed_algo"))
        ranked = _fa.rank_candidates(
            pool, algo_state, limit=count, taste_priors=taste_priors, feed_filter=feed_filter
        )
        cards: List[Dict] = []
        for pick in ranked:
            layer = int(pick.get("target_layer") or 2)
            ck = f"{pick['title'].strip().lower()}|L{layer}|v3"
            cached = _FEED_CARD_CACHE.get(ck)
            if cached:
                c = dict(cached)
                c["algo_trace"] = pick.get("algo_trace") or {}
                c["target_layer"] = layer
                c["target_layer_name"] = pick.get("target_layer_name") or f"L{layer}"
                c["instant"] = False
            else:
                c = _db.build_instant_feed_card(pick)
            cards.append(c)

        return {
            "ok": True,
            "cards": cards,
            "algo_state": algo_state,
            "algo_snapshot": _fa.build_algo_snapshot(algo_state),
            "taste_top": sorted(taste_priors.keys(), key=lambda k: taste_priors[k], reverse=True)[:3],
        }

    @router.post("/api/feed/enrich")
    async def feed_enrich(body: Dict = None):
        from domain import debate as _db
        body = body or {}
        title = str(body.get("title") or "").strip()
        if not title:
            return {"ok": False, "error": "缺少标题"}
        topic = str(body.get("topic") or "综合").strip()
        excerpt = str(body.get("excerpt") or "").strip()
        layer = max(1, min(4, int(body.get("layer") or 2)))
        ck = f"{title.lower()}|L{layer}|v3"
        cached = _FEED_CARD_CACHE.get(ck)
        if cached:
            return {"ok": True, "card": dict(cached), "cached": True}

        prompt = _db.build_feed_card_prompt(title, topic, excerpt, layer)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="feed_card", max_tokens=1100)
        item = {
            "title": title, "topic": topic, "excerpt": excerpt,
            "author": body.get("author") or "",
            "url": body.get("url") or "", "days_ago": body.get("days_ago"),
            "source_kind": body.get("source_kind") or "favorite",
            "target_layer": layer,
            "target_layer_name": body.get("target_layer_name") or f"L{layer}",
            "algo_trace": body.get("algo_trace") or {},
        }
        card = _db.parse_feed_card(raw, item)
        if card.get("from_llm"):
            if len(_FEED_CARD_CACHE) > 90:
                for k0 in list(_FEED_CARD_CACHE.keys())[:25]:
                    _FEED_CARD_CACHE.pop(k0, None)
            _FEED_CARD_CACHE[ck] = dict(card)
        return {"ok": True, "card": card, "cached": False}

    @router.post("/api/feed/next")
    @router.get("/api/feed/next")
    async def feed_next(body: Dict = None):
        from domain import feed_algo as _fa, debate as _db
        body = body or {}
        sess = session_getter()
        feed_filter = str(body.get("feed_filter") or "all").strip().lower()
        want_enrich = bool(body.get("enrich", False))
        extra_likes = body.get("liked_articles") if isinstance(body.get("liked_articles"), list) else None
        pool, taste_priors = await _build_feed_pool(extra_likes=extra_likes, include_search=(feed_filter != "favorites"))
        algo_state = _merge_algo_state(body.get("algo_state"), sess.get("feed_algo"))
        ranked = _fa.rank_candidates(
            pool, algo_state, limit=2, taste_priors=taste_priors, feed_filter=feed_filter
        )
        if not ranked:
            return {"ok": False, "error": "暂无可用候选文章"}

        pick = ranked[0]
        nxt = ranked[1] if len(ranked) > 1 else None
        layer = int(pick.get("target_layer") or 2)
        ck = f"{pick['title'].strip().lower()}|L{layer}|v3"

        card = _FEED_CARD_CACHE.get(ck)
        if card:
            card = dict(card)
            card["algo_trace"] = pick.get("algo_trace") or {}
            card["target_layer"] = layer
            card["target_layer_name"] = pick.get("target_layer_name") or f"L{layer}"
        elif want_enrich:
            prompt = _db.build_feed_card_prompt(
                pick["title"], pick.get("topic") or "综合", pick.get("excerpt") or "", layer
            )
            raw = await budget_mod.call([{"role": "user", "content": prompt}], task="feed_card", max_tokens=1100)
            card = _db.parse_feed_card(raw, pick)
            if card.get("from_llm"):
                _FEED_CARD_CACHE[ck] = dict(card)
        else:
            card = _db.build_instant_feed_card(pick)

        seen_list = list(algo_state.get("seen_titles") or [])
        if pick["title"] not in seen_list[-24:]:
            algo_state = dict(algo_state)
            algo_state["seen_titles"] = (seen_list + [pick["title"]])[-40:]
        sess["feed_algo"] = algo_state

        return {
            "ok": True,
            "card": card,
            "algo_state": algo_state,
            "algo_snapshot": _fa.build_algo_snapshot(algo_state),
            "taste_top": sorted(taste_priors.keys(), key=lambda k: taste_priors[k], reverse=True)[:3],
            "next_preview": ({
                "title": nxt["title"][:32],
                "topic": nxt.get("topic") or "综合",
                "source_kind": nxt.get("source_kind") or "favorite",
                "strategy": (nxt.get("algo_trace") or {}).get("strategy") or "口味探索",
            } if nxt else None),
        }

    @router.post("/api/feed/feedback")
    async def feed_feedback(body: Dict = None):
        from domain import feed_algo as _fa
        body = body or {}
        sess = session_getter()
        title = str(body.get("title") or "").strip()
        topic = str(body.get("topic") or "综合").strip()
        action = str(body.get("action") or "aha").strip()
        dwell_ms = int(body.get("dwell_ms") or 0)

        cur_state = _merge_algo_state(body.get("algo_state"), sess.get("feed_algo"))
        new_state, meta = _fa.record_feedback(
            cur_state, title=title, topic=topic, action=action, dwell_ms=dwell_ms
        )
        sess["feed_algo"] = new_state

        if action in ("aha", "debate", "deeper", "save_quote") and title:
            _lr = sess.setdefault("learned", [])
            if not any((x.get("topic") or "").strip() == title for x in _lr):
                _lr.append({
                    "topic": title,
                    "layer": new_state.get("target_depth", 2),
                    "one_line": str(body.get("one_liner") or title)[:100],
                    "tags": [topic],
                    "verified": action in ("aha", "debate"),
                    "at": _time_mod.time(),
                })
                sess["learned"] = _lr[-50:]

        return {"ok": True, **meta, "algo_state": new_state}

    @router.post("/api/feed/deeper")
    async def feed_deeper(body: Dict = None):
        from domain import feed_algo as _fa, debate as _db
        body = body or {}
        sess = session_getter()
        title = str(body.get("title") or "").strip()
        topic = str(body.get("topic") or "综合").strip()
        excerpt = str(body.get("excerpt") or "").strip()
        cur_layer = max(1, min(4, int(body.get("layer") or 2)))
        nxt_layer = min(4, cur_layer + 1)

        cur_state = _merge_algo_state(body.get("algo_state"), sess.get("feed_algo"))
        new_state, meta = _fa.record_feedback(
            cur_state, title=title, topic=topic, action="deeper", dwell_ms=6500
        )
        sess["feed_algo"] = new_state

        ck = f"{title.lower()}|L{nxt_layer}|v3"
        card = _FEED_CARD_CACHE.get(ck)
        if not card:
            prompt = _db.build_feed_card_prompt(title, topic, excerpt, nxt_layer)
            raw = await budget_mod.call([{"role": "user", "content": prompt}], task="feed_card", max_tokens=950)
            card = _db.parse_feed_card(raw, {
                "title": title, "topic": topic, "excerpt": excerpt,
                "url": body.get("url") or "", "days_ago": body.get("days_ago"),
                "source_kind": body.get("source_kind") or "favorite",
                "target_layer": nxt_layer,
                "target_layer_name": _fa.LAYER_NAMES.get(nxt_layer, f"L{nxt_layer}"),
            })
            if card.get("from_llm"):
                _FEED_CARD_CACHE[ck] = dict(card)
        card = dict(card)
        card["target_layer"] = nxt_layer
        card["target_layer_name"] = _fa.LAYER_NAMES.get(nxt_layer, f"L{nxt_layer}")
        return {"ok": True, "card": card, "algo_state": new_state, **meta}

    # ── 2. 👍 点赞文章库 ──
    @router.post("/api/likes/add")
    async def likes_add(body: Dict = None):
        from domain import debate as _db
        import topics as _topics
        body = body or {}
        sess = session_getter()
        title = str(body.get("title") or "").strip()
        url = str(body.get("url") or "").strip()
        excerpt = str(body.get("excerpt") or body.get("opponent_claim") or "").strip()
        if not title and url:
            title = url[:40]
        if len(title) < 2:
            return {"ok": False, "error": "请填写文章标题或贴入知乎链接"}
        links = _db.build_zhihu_links(title, url)
        item = {
            "topic": title[:80],
            "topic_tag": str(body.get("topic_tag") or _topics.classify(title) or "点赞弹药"),
            "opponent_claim": (excerpt[:140] if len(excerpt) >= 12 else f"关于「{title[:40]}」，争议最激烈的观点其实暗藏一个未验证前提。"),
            "context": excerpt[:300],
            "url": links["zhihu_url"],
            "zhihu_url": links["zhihu_url"],
            "comment_url": links["comment_url"],
            "question_url": links["question_url"],
            "source": "liked",
            "added_at": int(_time_mod.time()),
        }
        likes = list(sess.get("liked_articles") or [])
        likes = [x for x in likes if (x.get("topic") or "").strip() != item["topic"]]
        likes.insert(0, item)
        sess["liked_articles"] = likes[:30]
        return {"ok": True, "item": item, "likes": sess["liked_articles"]}

    @router.post("/api/likes/remove")
    async def likes_remove(body: Dict = None):
        body = body or {}
        sess = session_getter()
        t = str(body.get("topic") or body.get("title") or "").strip()
        likes = [x for x in (sess.get("liked_articles") or []) if (x.get("topic") or "").strip() != t]
        sess["liked_articles"] = likes
        return {"ok": True, "likes": likes}

    # ── 3. ⚔️ 知友辩论场（默认客观公正 / 10认知透镜 / 串子整活 + 无限轮续打）──
    @router.get("/api/debate/presets")
    async def debate_presets():
        from domain import debate as _db, persona_catalog as _pc
        import topics as _topics
        sess = session_getter()
        favs = await _get_favorites_reliable()
        hot_items = []
        try:
            hr = await asyncio.wait_for(zhihu_hot(), timeout=2.0)
            hot_items = (hr.get("items") or []) if isinstance(hr, dict) else []
        except Exception:
            hot_items = []

        favorites: List[Dict] = []
        for f in favs[:12]:
            t = str(f.get("title") or "").strip()
            if not t:
                continue
            ex = str(f.get("excerpt") or "").strip()
            links = _db.build_zhihu_links(t, f.get("url") or "")
            claim = ex[:115] if len(ex) >= 20 else f"关于「{t}」，大多数知友都觉得结论早就定死了，根本没必要再讨论其他可能性。"
            favorites.append({
                "topic": t,
                "topic_tag": _topics.classify(t) or "综合",
                "days_ago": f.get("days_ago"),
                "opponent_claim": claim,
                "context": ex[:280],
                "url": links["zhihu_url"],
                "source_kind": "favorite",
                **links,
            })

        hot: List[Dict] = []
        for h in hot_items[:8]:
            t = str(h.get("title") or "").strip()
            if not t:
                continue
            ex = str(h.get("excerpt") or h.get("hot") or "").strip()
            links = _db.build_zhihu_links(t, h.get("url") or "")
            claim = ex[:115] if len(ex) >= 20 else f"关于热榜话题「{t}」，高赞观点一边倒，你觉得他们漏掉了什么关键前提？"
            hot.append({
                "topic": t,
                "topic_tag": _topics.classify(t) or "知乎热议",
                "days_ago": 0,
                "opponent_claim": claim,
                "context": ex[:280],
                "url": links["zhihu_url"],
                "source_kind": "hot",
                **links,
            })

        likes = list(sess.get("liked_articles") or [])
        return {
            "ok": True,
            "presets": favorites[:4] or hot[:4],
            "favorites": favorites,
            "likes": likes,
            "hot": hot,
            "personas": _pc.list_personas(),
            "default_trio": list(_pc.DEFAULT_DEBATE_TRIO),
        }

    @router.post("/api/debate/scan")
    async def debate_scan(body: Dict = None):
        from domain import debate as _db
        body = body or {}
        sess = session_getter()
        opponent_claim = str(body.get("opponent_claim") or "").strip()
        topic = str(body.get("topic") or opponent_claim[:28]).strip()
        context = str(body.get("context") or "").strip()
        url = str(body.get("url") or "").strip()
        mode = str(body.get("mode") or "objective").strip().lower()
        personas = body.get("personas") if isinstance(body.get("personas"), list) else None
        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None
        if len(opponent_claim) < 4:
            return {"ok": False, "error": "先贴一句对手的观点（至少 4 个字），我立刻帮你扫描逻辑破绽。"}

        prompt = _db.build_scan_prompt(topic, opponent_claim, context, personas=personas, mode=mode, custom_personas=custom_personas)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="debate_scan", max_tokens=1500)
        scan = _db.parse_scan_result(raw, topic, opponent_claim, personas=personas, url=url, mode=mode, custom_personas=custom_personas)
        sess["debate_arena"] = {
            "topic": scan["topic"],
            "opponent_claim": opponent_claim,
            "context": context[:400],
            "url": scan.get("zhihu_url") or url,
            "mode": mode,
            "personas": scan.get("personas"),
            "opponent_hp": 100,
            "round": 0,
            "best_score": 0,
            "history": [{"role": "opponent", "text": opponent_claim}],
        }
        return {"ok": True, "scan": scan}

    @router.post("/api/debate/spar")
    async def debate_spar(body: Dict = None):
        from domain import debate as _db
        import topics as _topics
        body = body or {}
        sess = session_getter()
        user_reply = str(body.get("user_reply") or "").strip()
        if len(user_reply) < 4:
            return {"ok": False, "error": "写一句你的反驳（至少 4 字），或者点上方任意方案直接出招！"}

        arena = dict(sess.get("debate_arena") or {})
        topic = str(body.get("topic") or arena.get("topic") or "知乎思辨交锋").strip()
        opp_claim = str(body.get("opponent_claim") or arena.get("opponent_claim") or "").strip()
        mode = str(body.get("mode") or arena.get("mode") or "objective").strip().lower()
        personas = body.get("personas") if isinstance(body.get("personas"), list) else arena.get("personas")
        prev_hp = int(body.get("opponent_hp") if body.get("opponent_hp") is not None else arena.get("opponent_hp", 100))
        rnd = int(body.get("round") if body.get("round") is not None else arena.get("round", 0)) + 1
        client_hist = body.get("history") if isinstance(body.get("history"), list) else []
        history = list(client_hist if len(client_hist) >= len(arena.get("history") or []) else (arena.get("history") or []))
        if not history and opp_claim:
            history = [{"role": "opponent", "text": opp_claim}]

        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None
        prompt = _db.build_spar_prompt(topic, opp_claim, user_reply, rnd, history, personas=personas, mode=mode, custom_personas=custom_personas)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="debate_spar", max_tokens=1500)
        res = _db.parse_spar_result(raw, user_reply, prev_hp=prev_hp, personas=personas, mode=mode, custom_personas=custom_personas)

        history.append({"role": "user", "text": user_reply[:300]})
        history.append({"role": "opponent", "text": res["opponent_counter"]})
        arena.update({
            "topic": topic, "opponent_claim": opp_claim, "mode": mode,
            "personas": res.get("personas"), "opponent_hp": res["opponent_hp"],
            "round": rnd, "best_score": max(int(arena.get("best_score") or 0), res["avg_score"]),
            "history": history[-16:],
        })
        sess["debate_arena"] = arena

        _lr = sess.setdefault("learned", [])
        if not any((x.get("topic") or "").strip() == topic for x in _lr):
            _lr.append({
                "topic": topic, "layer": 3 if res["avg_score"] >= 85 else 2,
                "one_line": user_reply[:100], "tags": [_topics.classify(topic) or "思辨交锋"],
                "verified": True, "at": _time_mod.time(),
            })
            sess["learned"] = _lr[-50:]

        return {"ok": True, "round": rnd, **res}

    @router.post("/api/debate/followup")
    async def debate_followup(body: Dict = None):
        from domain import debate as _db
        body = body or {}
        sess = session_getter()
        new_opp = str(body.get("new_opponent_reply") or "").strip()
        if len(new_opp) < 4:
            return {"ok": False, "error": "先粘贴知乎评论区对手最新回复你的那句话（至少 4 字）！"}

        arena = dict(sess.get("debate_arena") or {})
        topic = str(body.get("topic") or arena.get("topic") or new_opp[:28]).strip()
        mode = str(body.get("mode") or arena.get("mode") or "objective").strip().lower()
        personas = body.get("personas") if isinstance(body.get("personas"), list) else arena.get("personas")
        rnd = int(body.get("round") if body.get("round") is not None else arena.get("round", 1)) + 1
        client_hist = body.get("history") if isinstance(body.get("history"), list) else []
        history = list(client_hist if len(client_hist) >= len(arena.get("history") or []) else (arena.get("history") or []))

        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None
        prompt = _db.build_followup_prompt(topic, new_opp, history, rnd, personas=personas, mode=mode, custom_personas=custom_personas)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="debate_followup", max_tokens=1500)
        fu = _db.parse_followup_result(raw, topic, new_opp, personas=personas, mode=mode, custom_personas=custom_personas)

        history.append({"role": "opponent", "text": new_opp[:360]})
        arena.update({"topic": topic, "mode": mode, "personas": fu.get("personas"), "round": rnd, "history": history[-16:]})
        sess["debate_arena"] = arena
        return {"ok": True, "round": rnd, "followup": fu}

    # ── 4. ✨ UGC 自定义人格工坊（一键召唤/喂语料养成「齐夏」等任意角色）──
    @router.post("/api/persona/forge")
    async def persona_forge(body: Dict = None):
        from domain import persona_catalog as _pc
        body = body or {}
        name = str(body.get("name") or "").strip()[:16]
        if len(name) < 1:
            return {"ok": False, "error": "先给这个人格起个名字（例如：齐夏、鲁迅、查理·芒格）！"}
        source = str(body.get("source") or "").strip()[:28]
        samples = str(body.get("samples") or "").strip()[:480]
        lens = "viral" if str(body.get("lens") or "") == "viral" else "rational"
        avatar = str(body.get("avatar") or "assets/personas/jichen.webp").strip()

        prompt = _pc.build_forge_persona_prompt(name, source=source, samples=samples, lens=lens)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="persona_forge", max_tokens=900)
        persona = _pc.parse_forged_persona(raw, name, source=source, samples=samples, lens=lens, avatar=avatar)
        return {"ok": True, "persona": persona}

    # ── 5. 🪑 10+N 人格看山圆桌大辩论 ──
    @router.post("/api/roundtable/init")
    async def roundtable_init(body: Dict = None):
        from domain import roundtable as _rt, persona_catalog as _pc
        body = body or {}
        topic = str(body.get("topic") or "").strip() or "AI 时代普通人最稀缺的能力是什么？"
        context = str(body.get("context") or "").strip()[:300]
        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None
        thoughts = _rt.build_instant_thoughts(topic, round_num=0, custom_personas=custom_personas)
        return {
            "ok": True,
            "topic": topic,
            "context": context,
            "personas": _pc.list_personas() + _pc.normalize_custom_personas(custom_personas),
            "thoughts": thoughts,
        }

    @router.post("/api/roundtable/speak")
    async def roundtable_speak(body: Dict = None):
        from domain import roundtable as _rt
        body = body or {}
        persona_id = str(body.get("persona_id") or "先生").strip()
        thought = str(body.get("thought") or "").strip()
        topic = str(body.get("topic") or "知乎热议话题").strip()
        context = str(body.get("context") or "").strip()
        history = body.get("history") if isinstance(body.get("history"), list) else []
        round_num = int(body.get("round") or len(history) + 1)
        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None

        prompt = _rt.build_roundtable_speak_prompt(
            persona_id, thought, topic, context, history, custom_personas=custom_personas
        )
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="roundtable_speak", max_tokens=1500)
        res = _rt.parse_roundtable_speak(
            raw, persona_id, thought, topic, round_num=round_num, custom_personas=custom_personas
        )
        return {"ok": True, "round": round_num, **res}

    @router.post("/api/roundtable/user-interject")
    async def roundtable_user_interject(body: Dict = None):
        from domain import roundtable as _rt
        body = body or {}
        topic = str(body.get("topic") or "知乎热议话题").strip()
        user_text = str(body.get("text") or "").strip()
        if len(user_text) < 2:
            return {"ok": False, "error": "写一句你想插的话（至少 2 个字）！"}
        history = body.get("history") if isinstance(body.get("history"), list) else []
        round_num = int(body.get("round") or len(history) + 1)
        custom_personas = body.get("custom_personas") if isinstance(body.get("custom_personas"), list) else None

        prompt = _rt.build_user_interject_prompt(topic, user_text, history, custom_personas=custom_personas)
        raw = await budget_mod.call([{"role": "user", "content": prompt}], task="roundtable_interject", max_tokens=1000)
        res = _rt.parse_user_interject(
            raw, topic, user_text, round_num=round_num, custom_personas=custom_personas
        )
        return {"ok": True, "round": round_num, **res}

    return router
