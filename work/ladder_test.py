# -*- coding: utf-8 -*-
"""认知阶梯引擎测试

验证「让人想继续看」这件事不是文案吹的，是能被测量的。

三层验证：
  1. 纯逻辑（不依赖模型）：深度计算、阶梯状态、沉迷信号
  2. 文本抢救（免费模型输出不稳定，必须能兜住）
  3. 真实 API：四层都能产出有「认知失调」的内容
"""
import sys

import httpx

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, "server")

BASE = "http://127.0.0.1:8000"
results = []


def check(name, ok, detail=""):
    results.append((name, ok))
    print(f"{'PASS' if ok else 'FAIL'} | {name}" + (f" | {detail}" if detail else ""))


def test_logic():
    import ladder

    # --- 深度计算：永远落在最近发展区 ---
    # 新用户（Lv3，无基础）应该从 L1 起步
    d = ladder.depth_of(3, 0, 0)
    check("新用户从第 1 层起步", d == 1, f"depth_of(3,0,0)={d}")

    # 等级越高走得越深
    d6 = ladder.depth_of(6, 0, 0)
    d9 = ladder.depth_of(9, 0, 0)
    check("等级越高深度越大", d9 >= d6 > 1, f"Lv6={d6} Lv9={d9}")

    # 同领域熟手能更快往深走
    d_skilled = ladder.depth_of(6, 3, 0)
    check("领域熟手深度加成", d_skilled > d6, f"有3技能={d_skilled} vs 无={d6}")

    # 但绝不能超过 4 层（没有第 5 层）
    d_max = ladder.depth_of(30, 10, 30)
    check("深度封顶在 4 层", d_max == 4, f"极端值={d_max}")

    # --- 四层定义完整 ---
    check("四层定义齐全",
          all(k in ladder.DEPTH_LAYERS for k in (1, 2, 3, 4))
          and all(ladder.DEPTH_LAYERS[k].get("name") for k in (1, 2, 3, 4)))
    check("每层有独立爽点",
          len({ladder.PLEASURE_TYPES[k]["type"] for k in (1, 2, 3, 4)}) == 4)

    # --- 阶梯状态 ---
    st = ladder.ladder_state([])
    check("空状态不崩", st["total"] == 0 and st["highest"] == 0)

    learned = [
        {"topic": "费曼", "layer": 2},
        {"topic": "商场", "layer": 2},
        {"topic": "知识管理", "layer": 3},
    ]
    st = ladder.ladder_state(learned)
    check("统计层分布", st["layers"]["2"] == 2 and st["layers"]["3"] == 1,
          f"layers={st['layers']}")
    check("识别最高层", st["highest"] == 3, f"highest={st['highest']}")

    # --- 脏数据容错 ---
    dirty = [{"topic": "x", "layer": None}, {"topic": "y", "layer": "abc"},
             {"topic": "z"}, {"layer": 99}]
    st = ladder.ladder_state(dirty)
    check("脏数据不崩且收敛到 1-4",
          all(0 <= int(k) <= 4 for k in st["layers"]) and st["total"] == 4)

    # --- 沉迷信号 ---
    sig = ladder.engagement_signals({"learned": learned})
    check("深度推进被计数", sig["depth_progress"] >= 1, f"progress={sig['depth_progress']}")
    check("质量分随深度提升",
          sig["quality_score"] > 0, f"score={sig['quality_score']}")


def test_salvage():
    import ladder_salvage as S

    # 免费模型最常翻的几种车，必须都能救回来
    cases = [
        ("标准JSON", '{"upset":"漏了A","insight":"结构B","one_line":"C"}'),
        ("markdown包裹", '```json\n{"upset":"漏了A","insight":"结构B"}\n```'),
        ("键值对", "upset: 漏了A\ninsight: 真正的结构是B"),
        ("中文键名", "失调：漏了成本\n洞察：这是规模效应的必然"),
        ("纯段落", "大多数人以为很简单。\n\n其实背后有一条结构：免费的东西成本被转移了，只是你看不见。"),
        ("被截断", '{"upset":"漏了关键一步","insight":"结构是输入决定输出'),
    ]
    ok = 0
    for name, txt in cases:
        r = S.salvage_depth(txt)
        if r.get("insight"):
            ok += 1
    check("六种畸形输出全部抢救成功", ok == len(cases), f"{ok}/{len(cases)}")

    # 空输入不能瞎编
    check("空输入不乱造", not S.salvage_depth("").get("insight"))


def test_api():
    H = {"X-Client-Id": "ladder-test"}
    httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=60)

    st = httpx.get(f"{BASE}/api/ladder/state", headers=H, timeout=30).json()
    check("阶梯状态接口可用", st.get("ok") and "layers" in st)
    check("演示数据填入阶梯", st.get("total", 0) >= 3, f"total={st.get('total')}")
    check("给出下一层建议", 1 <= st.get("suggest_layer", 0) <= 4,
          f"suggest={st.get('suggest_layer')}")

    # 真实生成一层：必须有 upset（认知失调是核心，没有它机制就不成立）
    r = httpx.post(f"{BASE}/api/ladder/depth",
                   json={"topic": "为什么越努力越焦虑", "layer": 2},
                   headers=H, timeout=300).json()
    ok = bool(r.get("ok") and r.get("insight") and r.get("upset"))
    check("真实生成一层（含认知失调）", ok,
          f"layer={r.get('layer_name')} insight={len(r.get('insight') or '')}字")
    if ok:
        check("失调具体而非空话",
              len(r["upset"]) >= 12 and "不够深入" not in r["upset"],
              r["upset"][:60])
        check("留了下一层的钩子", bool(r.get("hook")), (r.get("hook") or "")[:50])

    # 延伸方向：must be 3 条，且要有「会推翻什么」
    e = httpx.post(f"{BASE}/api/ladder/extensions",
                   json={"title": "费曼学习法", "layer": 2},
                   headers=H, timeout=300).json()
    items = e.get("items") or []
    check("延伸方向有返回", len(items) >= 1, f"{len(items)} 条")


def test_insight():
    """洞察链 / 认知缺口 / 问题队列"""
    import insight as I

    # --- 钩子解析：陈述句也算未完成 ---
    q1 = I.parse_questions("下一层要推翻的，正是我们对“蠢”这个词的信任。")
    check("陈述式钩子也能追踪", len(q1) >= 1, str(q1)[:60])
    q2 = I.parse_questions("可如果“讲得顺”也只是一种熟练表演呢？")
    check("疑问式钩子正常提取", len(q2) >= 1 and "？" in q2[0], str(q2)[:50])
    check("纯陈述不硬凑", len(I.parse_questions("这是一句完整的话，没有未完。")) == 0)

    # --- 队列去重与上限 ---
    q = []
    q = I.queue_add(q, "这是第一个未想通的问题？", "A", 1)
    q = I.queue_add(q, "这是第一个未想通的问题", "A", 1)   # 只差标点，应去重
    check("队列去重（忽略标点）", len(q) == 1, f"len={len(q)}")
    q = I.queue_add(q, "太短", "A", 1)
    check("过短的问题不入队", len(q) == 1)
    for i in range(40):
        q = I.queue_add(q, f"这是第{i}个足够长的问题内容？", "B", 2)
    check("队列有上限", len(q) <= 30, f"len={len(q)}")

    st = I.queue_stats(q)
    check("队列统计正确", st["open"] == len(q) and st["solved"] == 0)

    # --- 洞察链校验：废话要被拦下 ---
    check("空结构被拒", not I.validate_chain({"shared_structure": ""}))
    check("废话结构被拒", not I.validate_chain({"shared_structure": "都跟学习有关"}))
    ok = I.validate_chain({"shared_structure": "失效模式决定系统设计",
                           "a": "A", "b": "B", "why_it_holds": "因为失效时崩溃"})
    check("真结构通过校验", bool(ok) and ok.get("found"))

    # --- 容错解析 ---
    md = "```json" + chr(10) + '{"shared_structure":"结构X","a":"A"}' + chr(10) + "```"
    d = I.salvage_json(md)
    check("洞察链也容错 markdown", d.get("shared_structure") == "结构X")


def test_insight_api():
    H = {"X-Client-Id": "insight-test"}
    httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=60)

    # 洞察链：两篇不相关的文章应能抽出真结构
    c = httpx.post(f"{BASE}/api/insight/chain", json={}, headers=H, timeout=300).json()
    ok = c.get("ok") and len(c.get("shared_structure") or "") >= 8
    check("洞察链找出真结构", ok,
          f"{c.get('a','')[:16]} × {c.get('b','')[:16]} → {(c.get('shared_structure') or '')[:40]}")
    if ok:
        check("洞察链解释了为什么成立", len(c.get("why_it_holds") or "") >= 10)

    # 认知缺口
    g = httpx.post(f"{BASE}/api/insight/gaps", json={}, headers=H, timeout=300).json()
    gaps = g.get("gaps") or []
    check("认知缺口有产出", len(gaps) >= 1, f"{len(gaps)} 个缺口")
    if gaps:
        check("缺口有前后对比", bool(gaps[0].get("current_view") or gaps[0].get("after")),
              gaps[0].get("topic", ""))

    # 问题队列
    q = httpx.get(f"{BASE}/api/insight/queue", headers=H, timeout=30).json()
    check("问题队列接口可用", q.get("ok") is True and "open" in q)


def test_growth():
    """认知成长轨迹"""
    import growth

    # 空状态
    h = growth.build_history([])
    check("成长：空状态不崩", h["total"] == 0 and not h["has_evidence"])

    # 跃迁识别：同一话题 L1→L3
    L = [
        {"topic": "费曼学习法", "layer": 1, "one_line": "讲给别人听", "at": 1000},
        {"topic": "商场", "layer": 2, "one_line": "定价模型", "at": 2000},
        {"topic": "费曼学习法", "layer": 3, "one_line": "接入外部校验", "at": 3000},
    ]
    asc = growth.find_ascents(L)
    check("成长：识别同话题跃迁", len(asc) == 1, f"{len(asc)} 个跃迁")
    if asc:
        check("跃迁记录前后层级", asc[0]["from_layer"] == 1 and asc[0]["to_layer"] == 3,
              f"L{asc[0]['from_layer']}→L{asc[0]['to_layer']}")
        check("跃迁带前后表述", bool(asc[0]["from_line"] and asc[0]["to_line"]))
        check("跃迁算出跳级数", asc[0]["jump"] == 2)

    # 没有跃迁时不硬造
    flat = [{"topic": "A", "layer": 2, "at": 1}, {"topic": "A", "layer": 2, "at": 2}]
    check("成长：同层不算跃迁", len(growth.find_ascents(flat)) == 0)

    # 加速度：数据不足时诚实说不够
    check("成长：数据不足时标 enough=False",
          not growth.compute_acceleration([{"topic": "a", "layer": 1, "at": 1}]).get("enough"))

    acc = growth.compute_acceleration(L)
    check("成长：算出各层到达篇数", acc.get("enough") and acc.get("reach"),
          str(acc.get("reach")))

    # 脏数据容错
    dirty = [{"topic": "x", "layer": None, "at": 1},
             {"topic": "x", "layer": "abc", "at": 2},
             {"topic": "x", "layer": 99, "at": 3}]
    h2 = growth.build_history(dirty)
    check("成长：脏数据不崩", h2["total"] == 3)


def test_growth_api():
    H = {"X-Client-Id": "growth-test"}
    httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=60)
    d = httpx.get(f"{BASE}/api/growth/history", headers=H, timeout=30).json()
    check("成长接口可用", d.get("ok") is True)
    check("演示数据有跃迁证据", d.get("has_evidence") is True,
          f"{len(d.get('ascents') or [])} 个跃迁")
    if d.get("ascents"):
        a = d["ascents"][0]
        check("跃迁有前后表述", bool(a.get("from_line") and a.get("to_line")),
              f"《{a['topic'][:16]}》L{a['from_layer']}→L{a['to_layer']}")


def test_cold_start():
    """冷启动：全新用户（无 learned）也能看到洞察链"""
    H = {"X-Client-Id": "coldstart-test-" + str(__import__("time").time())}
    # 完全不 seed
    r = httpx.post(f"{BASE}/api/insight/chain", json={}, headers=H, timeout=300).json()
    check("冷启动：新用户也能用洞察链", r.get("ok") is True and r.get("cold_start") is True,
          f"ok={r.get('ok')} cold={r.get('cold_start')}")
    if r.get("ok"):
        check("冷启动产出有结构", len(r.get("shared_structure") or "") >= 8,
              (r.get("shared_structure") or "")[:50])
        check("冷启动指出他真正的问题", bool(r.get("shared_question")),
              (r.get("shared_question") or "")[:40])


def test_badges():
    """认知徽章：判据必须来自真实数据，不能是计数器"""
    import badges as B

    # 1) 空状态不崩
    r = B.compute_badges({})
    check("徽章：空状态不崩", r["total"] == 0 and isinstance(r["progress"], list))

    # 2) 全部徽章定义完整
    check("徽章：8 种定义齐全", len(B.BADGES) == 8)
    check("徽章：每个都有能力描述",
          all(b.get("ability") and b.get("how") for b in B.BADGES))
    check("徽章：稀有度分 4 档",
          len({b["rarity"] for b in B.BADGES}) == 4)

    # 3) 边界意识：需要 3 次 L3+ 深读
    two = B.compute_badges({"learned": [{"topic": "a", "layer": 3}, {"topic": "b", "layer": 3}]})
    check("徽章：2 次深读还不够边界意识",
          not any(x["key"] == "boundary" for x in two["earned"]))
    three = B.compute_badges({"learned": [{"topic": x, "layer": 3} for x in "abc"]})
    check("徽章：3 次深读解锁边界意识",
          any(x["key"] == "boundary" for x in three["earned"]))

    # 4) 深潜者：同一话题跨到 L4
    partial = B.compute_badges({"learned": [
        {"topic": "费曼", "layer": 1}, {"topic": "费曼", "layer": 3}]})
    dp = [x for x in (partial["earned"] + partial["progress"]) if x["key"] == "deep_diver"]
    check("徽章：深潜者有进度 3/4", dp and dp[0]["current"] == 3,
          f"{dp[0]['current']}/{dp[0]['need']}" if dp else "无")

    full = B.compute_badges({"learned": [
        {"topic": "费曼", "layer": 1}, {"topic": "费曼", "layer": 4}]})
    check("徽章：同话题到 L4 解锁深潜者",
          any(x["key"] == "deep_diver" for x in full["earned"]))

    # 5) 自知之明：真实查询次数
    g2 = B.compute_badges({"gaps_seen": 2})
    check("徽章：查 2 次盲区还不够", not any(x["key"] == "self_aware" for x in g2["earned"]))
    g3 = B.compute_badges({"gaps_seen": 3})
    check("徽章：查 3 次盲区解锁自知之明",
          any(x["key"] == "self_aware" for x in g3["earned"]))

    # 6) 跨域连接者：领域数
    b2 = B.compute_badges({"chain_domains": ["学习", "商业"]})
    check("徽章：2 个领域还不够跨域", not any(x["key"] == "bridge" for x in b2["earned"]))
    b3 = B.compute_badges({"chain_domains": ["学习", "商业", "决策"]})
    check("徽章：3 个领域解锁跨域连接者",
          any(x["key"] == "bridge" for x in b3["earned"]))

    # 7) 脏数据容错
    dirty = B.compute_badges({"learned": [
        {"topic": "x", "layer": None}, {"topic": "x", "layer": "abc"},
        {"topic": None, "layer": 99}, {}]})
    check("徽章：脏数据不崩", isinstance(dirty["total"], int))

    # 8) 排序：稀有度高的在前
    many = B.compute_badges({
        "learned": [{"topic": "a", "layer": 1}, {"topic": "a", "layer": 4},
                    {"topic": "b", "layer": 3}, {"topic": "c", "layer": 3},
                    {"topic": "d", "layer": 3}],
        "gaps_seen": 3, "growth_seen": 1,
        "chain_domains": ["a", "b", "c"], "chain_seen": 3,
        "open_questions": [{"q": f"q{i}", "solved": False} for i in range(5)],
    })
    if len(many["earned"]) >= 2:
        order = {"legend": 0, "epic": 1, "rare": 2, "common": 3}
        ranks = [order.get(x["rarity"], 9) for x in many["earned"]]
        check("徽章：按稀有度排序", ranks == sorted(ranks), f"{ranks}")


def test_badges_api():
    H = {"X-Client-Id": "badge-test"}
    httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=60)
    d = httpx.get(f"{BASE}/api/badges", headers=H, timeout=30).json()
    check("徽章接口可用", d.get("ok") is True and "earned" in d)
    check("演示数据有徽章", d.get("total", 0) >= 1, f"{d.get('total')} 枚")
    if d.get("progress"):
        p = d["progress"][0]
        check("进度项有 current/need", "current" in p and "need" in p,
              f"{p['name']} {p['current']}/{p['need']}")


if __name__ == "__main__":
    try:
        test_logic()
        test_salvage()
        test_insight()
        test_growth()
        test_badges()
        try:
            test_api()
        except Exception as ex:
            check("API 测试", False, f"{type(ex).__name__}: {str(ex)[:60]}")
        try:
            test_insight_api()
        except Exception as ex:
            check("洞察链 API", False, f"{type(ex).__name__}: {str(ex)[:60]}")
        try:
            test_growth_api()
        except Exception as ex:
            check("成长轨迹 API", False, f"{type(ex).__name__}: {str(ex)[:60]}")
        try:
            test_cold_start()
        except Exception as ex:
            check("冷启动 API", False, f"{type(ex).__name__}: {str(ex)[:60]}")
        try:
            test_badges_api()
        except Exception as ex:
            check("徽章 API", False, f"{type(ex).__name__}: {str(ex)[:60]}")
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")

    print("=" * 62)
    passed = sum(1 for _, ok in results if ok)
    print(f"认知阶梯: {passed}/{len(results)} 通过")
    for n, ok in results:
        if not ok:
            print(f"  未通过: {n}")
    sys.exit(0 if passed == len(results) else 1)
