# -*- coding: utf-8 -*-
"""真实收藏夹导入回归测试

2026-11-28 用户提供知乎号，要求接真实收藏夹。
OAuth 要等赛事 12.05 发凭证，但收藏夹导入可以立刻可用：
用户在自己浏览器打开收藏夹 → 粘贴 → 全站换成真实数据。

这套测的是「导入之后，每一个功能真的用了真实数据」，不是只测接口返回 200。
"""
import sys, time, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx
import urllib.parse

BASE = "http://127.0.0.1:8000"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


# 一批"看起来像真人收藏"的数据，带不同天数/进度
FAVS = [
    {"title": "费曼学习法：为什么教是最好的学", "url": "https://zhuanlan.zhihu.com/p/111",
     "type": "article", "excerpt": "讲不清就是没懂", "days_ago": 187, "read_pct": 12},
    {"title": "为什么商场一楼永远卖化妆品，顶楼才是电影院？", "url": "https://www.zhihu.com/question/222",
     "type": "answer", "excerpt": "冲动消费买最贵铺位", "days_ago": 62, "read_pct": 0},
    {"title": "如何系统性地搭建个人知识管理体系？", "url": "https://zhuanlan.zhihu.com/p/333",
     "type": "article", "excerpt": "收藏不等于学会", "days_ago": 241, "read_pct": 0},
    {"title": "为什么聪明人也经常做蠢事？——认知偏差入门", "url": "https://www.zhihu.com/question/444",
     "type": "answer", "excerpt": "确认偏误", "days_ago": 133, "read_pct": 3},
    {"title": "普通人的第一笔储蓄，应该怎么配置？", "url": "https://www.zhihu.com/question/555",
     "type": "answer", "excerpt": "先建应急金", "days_ago": 305, "read_pct": 0},
    {"title": "为什么我们总是高估短期、低估长期？", "url": "https://www.zhihu.com/question/666",
     "type": "answer", "excerpt": "双曲贴现", "days_ago": 88, "read_pct": 50},
]


def main():
    CID = f"imp-{int(time.time())}"
    H = {"X-Client-Id": CID}

    # ① 结构化导入
    r = httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H, timeout=60,
                   json={"favorites": FAVS}).json()
    check("结构化导入", r.get("ok") and r.get("count") == len(FAVS),
          f"count={r.get('count')}")

    # ② 状态切成 real
    st = httpx.get(f"{BASE}/api/zhihu/favorites-status", headers=H, timeout=30).json()
    check("状态切为 real", st.get("mode") == "real" and st.get("count") == len(FAVS),
          f"mode={st.get('mode')} count={st.get('count')}")

    # ②b 两个接口必须说同一件事（favorites-status vs my-favorites）
    #     曾经 status 报 18 篇、my-favorites 回 5 篇 mock，
    #     导致顶栏绿色「已授权18篇」而开场白写「5 篇」。
    mf = httpx.get(f"{BASE}/api/zhihu/my-favorites", headers=H, timeout=30).json()
    mf_list = mf.get("favorites") or []
    check("两个接口口径一致",
          mf.get("mode") == "real" and len(mf_list) == st.get("count"),
          f"status={st.get('mode')}/{st.get('count')} my-fav={mf.get('mode')}/{len(mf_list)}")
    titles_in = {f["title"] for f in FAVS}
    check("my-favorites 是导入的那批",
          bool(mf_list) and (mf_list[0].get("title") in titles_in),
          f"首条={(mf_list[0].get('title') if mf_list else '')[:30]}")

    # ③ raw_text 解析（用户实际会粘贴的格式）
    CID2 = f"imp-raw-{int(time.time())}"
    H2 = {"X-Client-Id": CID2}
    txt = "\n".join(f"{f['title']} {f['url']}" for f in FAVS[:4])
    r2 = httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H2, timeout=60,
                    json={"raw_text": txt}).json()
    check("raw_text 解析", r2.get("ok") and r2.get("count") == 4,
          f"count={r2.get('count')}")
    # 纯标题无链接也要能导
    r2b = httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H2, timeout=60,
                     json={"raw_text": "纯标题一条\n纯标题第二条"}).json()
    check("纯标题也能导", r2b.get("ok") and r2b.get("count") == 2,
          f"count={r2b.get('count')}")

    # ④ 沉浸流用真实收藏夹（还没学过任何文章的情况）
    im = httpx.get(f"{BASE}/api/immersion", headers=H, timeout=120).json()
    cards = im.get("cards") or []
    kinds = [c.get("kind") for c in cards]
    check("沉浸流非冷启动", kinds and kinds[0] != "cold",
          f"{len(cards)} 屏 {kinds}")
    # 必须出现真实数字 305 天（FAVS 里最老的）
    alltxt = " ".join((c.get("title") or "") + (c.get("body") or "") for c in cards)
    check("沉浸流用真实天数", "305" in alltxt, "出现 305 天（最老一篇）")
    check("沉浸流点名最老一篇", "储蓄" in alltxt, "点名《第一笔储蓄…》")

    # ⑤ 洞察链用真实收藏 + 溯源带真实 url
    ic = httpx.post(f"{BASE}/api/insight/chain", headers=H, timeout=240, json={}).json()
    check("洞察链 found", ic.get("found") is True, f"a={(ic.get('a') or '')[:24]}")
    srcs = ic.get("sources") or {}
    a_url = (srcs.get("a") or {}).get("url") or ""
    a_demo = (srcs.get("a") or {}).get("demo")
    check("溯源是真链接", a_url.startswith("https://") and a_demo is False,
          f"url={a_url[:46]} demo={a_demo}")

    # ⑥ 洞察链的两篇必须来自我导入的那批（不能是演示数据）
    titles = {f["title"] for f in FAVS}
    a_t = (ic.get("a") or "").strip("《》")
    b_t = (ic.get("b") or "").strip("《》")
    check("洞察链用导入的数据",
          any(a_t and a_t in t for t in titles) and any(b_t and b_t in t for t in titles),
          f"a={a_t[:20]} b={b_t[:20]}")

    # ⑦ 考古端点也该用真实收藏
    try:
        ar = httpx.get(f"{BASE}/api/favorites/archaeology", headers=H, timeout=60).json()
        ok_ar = (ar.get("items") or []) and ar.get("span_days")
        check("收藏夹考古用真实数据", bool(ok_ar),
              f"items={len(ar.get('items') or [])} span={ar.get('span_days')}")
    except Exception as e:
        check("收藏夹考古用真实数据", False, str(e)[:60])

    # ⑧ 清空后回到 mock
    cl = httpx.post(f"{BASE}/api/zhihu/clear-favorites", headers=H, timeout=30).json()
    st2 = httpx.get(f"{BASE}/api/zhihu/favorites-status", headers=H, timeout=30).json()
    check("清空回到 mock", cl.get("ok") and st2.get("mode") == "mock",
          f"mode={st2.get('mode')}")

    # ⑨ 空输入不崩、给明确错误
    r9 = httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H, timeout=30,
                    json={"raw_text": "   "}).json()
    check("空输入不崩", r9.get("ok") is False and "error" in r9,
          r9.get("error", "")[:40])

    # ⑨b 填演示数据不能覆盖真实收藏夹（数据丢失级回归）
    #   实测过：导入 197 篇后点「沉浸式回顾」触发 demo/seed，
    #   真实收藏被 5 条演示数据顶掉，画像条从 197 篇变 5 篇。
    CID6 = f"imp-keep-{int(time.time())}"
    H6 = {"X-Client-Id": CID6}
    httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H6, timeout=60,
               json={"favorites": FAVS[:3]})
    httpx.post(f"{BASE}/api/demo/seed", headers=H6, timeout=90, json={})
    _k = httpx.get(f"{BASE}/api/zhihu/favorites-status", headers=H6, timeout=30).json()
    check("填演示数据不覆盖真实收藏", _k.get("count") == 3,
          f"seed 后 count={_k.get('count')}（应为 3）")

    # ⑩ 持久化：real_favorites 必须在 store 的立即落盘字段里
    #    （否则服务一重启，用户导入的真实收藏全没）
    try:
        src = open("server/main.py", encoding="utf-8").read()
        eager_ok = '"real_favorites"' in src and "_EAGER" in src
        # 粗判：_EAGER 定义块里要能同时看到这两个字段
        import re as _re
        m = _re.search(r"_EAGER\s*=\s*\{(.*?)\}", src, _re.S)
        block = m.group(1) if m else ""
        check("导入数据立即落盘",
              "real_favorites" in block and "real_user" in block,
              f"_EAGER 含 real_favorites={'real_favorites' in block}")
    except Exception as e:
        check("导入数据立即落盘", False, str(e)[:50])

    # ⑪ 考古不能编时间戳（没有 days_ago 时必须 time_known=False）
    CID3 = f"imp-arch-{int(time.time())}"
    H3 = {"X-Client-Id": CID3}
    httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H3, timeout=60,
               json={"favorites": [{"title": f"无时间收藏{i}", "url": f"https://www.zhihu.com/question/{i}"}
                                    for i in range(4)]})
    ar3 = httpx.get(f"{BASE}/api/favorites/archaeology", headers=H3, timeout=60).json()
    check("无时间戳不编漂移", ar3.get("time_known") is False
          and "不编造" in (ar3.get("story") or ""),
          f"time_known={ar3.get('time_known')} story={((ar3.get('story') or '')[:34])}")

    # ⑫ 人格上下文端点：必须给出真收藏的画像（两端口径要一致）
    CID4 = f"imp-pc-{int(time.time())}"
    H4 = {"X-Client-Id": CID4}
    dated = [
        {"title": "机械专业未来往哪个方向走？", "url": "https://www.zhihu.com/question/1",
         "type": "answer", "days_ago": 400},
        {"title": "大学该怎么学英语？", "url": "https://www.zhihu.com/question/2",
         "type": "answer", "days_ago": 90},
        {"title": "普通人如何攒下第一笔钱？", "url": "https://www.zhihu.com/question/3",
         "type": "answer", "days_ago": 30},
        {"title": "为什么跑步让人快乐？", "url": "https://www.zhihu.com/question/4",
         "type": "answer", "days_ago": 10},
    ]
    httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H4, timeout=60,
               json={"favorites": dated})
    pc = httpx.get(f"{BASE}/api/persona/context", headers=H4, timeout=60).json()
    check("人格画像可读", pc.get("ok") and pc.get("has_favorites") and pc.get("count") == 4,
          f"count={pc.get('count')}")
    check("画像给出最久未读", (pc.get("oldest") or {}).get("days_ago") == 400,
          f"oldest={(pc.get('oldest') or {}).get('title','')[:24]} "
          f"{(pc.get('oldest') or {}).get('days_ago')}天")
    check("画像有话题分布", len(pc.get("top_topics") or []) >= 2,
          str([(t['tag'], t['n']) for t in (pc.get('top_topics') or [])]))

    # ⑬ 两端口径一致（考古 vs 画像）——同一份数据不能算出两个数
    ar4 = httpx.get(f"{BASE}/api/favorites/archaeology", headers=H4, timeout=60).json()
    a4 = {d['tag']: d['n'] for d in (ar4.get('top_domains') or [])}
    b4 = {d['tag']: d['n'] for d in (pc.get('top_topics') or [])}
    common = set(a4) & set(b4)
    check("考古与画像口径一致",
          bool(common) and all(a4[k] == b4[k] for k in common),
          f"{ {k: (a4[k], b4[k]) for k in common} }")

    # ⑭ 洞察链必须用真实收藏（而不是拿"没读过 2 篇"糊弄）
    #    这个 bug 真实发生过：服务跑旧代码时端点回 error，
    #    看起来像"功能没做"，实际是"没重启"。断言它必须给出真实配对。
    CID5 = f"imp-ic-{int(time.time())}"
    H5 = {"X-Client-Id": CID5}
    httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=H5, timeout=60,
               json={"favorites": FAVS})
    ic5 = httpx.post(f"{BASE}/api/insight/chain", headers=H5, timeout=300, json={}).json()
    check("冷启动洞察链可用", ic5.get("ok") is True and bool(ic5.get("a")) and bool(ic5.get("b")),
          f"a={(ic5.get('a') or '')[:22]} b={(ic5.get('b') or '')[:22]} err={ic5.get('error','')}")
    check("冷启动洞察链有三层内容",
          bool(ic5.get("shared_question")) and bool(ic5.get("shared_structure")),
          f"q={(ic5.get('shared_question') or '')[:22]}")

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"收藏夹导入：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
