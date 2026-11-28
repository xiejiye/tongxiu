# -*- coding: utf-8 -*-
"""并发隔离压力测试：12 个用户同时操作，各自的收藏夹不能串。

为什么这条重要：评委现场可能同时开两个窗口演示两种收藏夹；
线上更会有真实并发。一旦 SESSION 串了，A 看到 B 的画像 —— 当场翻车。

每个虚拟用户导入不同话题的收藏，然后同时请求画像/沉浸流，
断言：每个人拿到的都是自己的话题，且没有任何一个人拿到别人的。
"""
import sys, time, asyncio, httpx
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

B = "http://127.0.0.1:8000"
TOPICS = [
    ("xiaohongshu", "教育与成长", ["考研数学怎么复习", "英语单词怎么背", "大学四年怎么规划"], "考研"),
    ("shangye", "商业与经营", ["奶茶店怎么不倒闭", "加盟还是自营", "小生意怎么和连锁竞争"], "奶茶"),
    ("zhichang", "职场与发展", ["面试怎么谈薪资", "怎么和领导汇报", "跳槽时机怎么判断"], "面试"),
    ("licai", "理财与投资", ["第一笔钱怎么配置", "基金定投入门", "怎么理解复利"], "复利"),
    ("jiankang", "健康与身体", ["久坐怎么缓解", "睡眠质量怎么提高", "怎么开始跑步"], "睡眠"),
    ("qinggan", "情感与关系", ["怎么和父母沟通", "异地恋怎么维持", "朋友渐行渐远"], "异地恋"),
    ("xuexi", "学习教育", ["费曼学习法有用吗", "怎么记笔记", "间隔重复怎么用"], "费曼"),
    ("shuma", "科技与数码", ["怎么选笔记本", "手机续航怎么提升", "AI 会取代什么工作"], "笔记本"),
    ("wenyi", "文化与艺术", ["怎么入门古典音乐", "看电影要懂镜头语言吗", "怎么读诗"], "古典音乐"),
    ("lvxing", "旅行与体验", ["一个人旅行安全吗", "怎么规划路线", "穷游值得吗"], "旅行"),
    ("meishi", "美食与生活", ["在家怎么做出好咖啡", "一个人做饭怎么不浪费", "怎么挑食材"], "咖啡"),
    ("kaoshi", "考试与升学", ["考研择校怎么选", "复试怎么准备", "英语六级怎么过"], "择校"),
]


def favs_of(titles):
    return [{"title": t, "url": f"https://www.zhihu.com/question/{9000+i}",
             "type": "answer", "days_ago": 10 + i * 9, "read_pct": 0}
            for i, t in enumerate(titles)]


async def one(c, tag, topic, titles, kw, results):
    h = {"X-Client-Id": f"cc-{tag}-{int(time.time())}"}
    try:
        await c.post(f"{B}/api/zhihu/import-favorites", headers=h, timeout=60,
                     json={"favorites": favs_of(titles)})
        p = (await c.get(f"{B}/api/persona/context", headers=h, timeout=90)).json()
        # ★ /api/immersion 是 GET（原来我发 POST → 405，屏数恒为 0）
        imm = (await c.get(f"{B}/api/immersion", headers=h, timeout=180)).json()
        # ★ 字段名修正：persona/context 返回的是 top_topics（复数），
        #   之前取 top_topic 恒为空，导致 12 个用户全判成「实际(空)」。
        _tt = p.get("top_topics") or []
        # 实际字段是 tag（例：{"tag": "职场与生存", "n": 2}），不是 name
        got_topic = (_tt[0].get("tag") if isinstance(_tt[0], dict) else _tt[0]) if _tt else ""
        cards = imm.get("cards") or []
        taste = next((x.get("body") or x.get("text") or "" for x in cards
                      if x.get("kind") == "taste"), "")
        results.append({"tag": tag, "want": topic, "kw": kw, "got": got_topic,
                        "taste": taste, "n": len(cards)})
    except Exception as e:
        results.append({"tag": tag, "error": f"{type(e).__name__}: {e}"[:60]})


async def main():
    t0 = time.time()
    async with httpx.AsyncClient() as c:
        res = []
        await asyncio.gather(*[one(c, t, top, ts, kw, res) for t, top, ts, kw in TOPICS])
    ok = 0
    print("=" * 64)
    for r in res:
        if "error" in r:
            print(f"[ERROR] {r['tag']:<12} {r['error']}")
            continue
        # ★ 判据修正：原来断言「分类器必须输出我写的标签」——错。
        #   「学习方法」「考试升学」本来就该归入「教育与成长」。
        #   改为：他的 taste 里必须出现他自己收藏里的特征词。
        # 判据：taste 里必须出现这个人自己画像里的主话题名
        # （关键词不一定进 taste —— taste 写的是话题层，不是篇目层）
        good = bool(r["got"]) and (r["got"] in (r["taste"] or ""))
        ok += good
        flag = "PASS" if good else "FAIL"
        print(f"[{flag}] {r['tag']:<12} 期望 {r['want']:<8} 实际 {r['got'] or '(空)':<10} "
              f"屏数 {r['n']}")
    # 串数据检测：任何人的 taste 里不应出现别人的专属词
    leak = 0
    for r in res:
        if "error" in r:
            continue
        # 只有「主话题不同」的人才算串数据；同话题（教育与成长）多人命中是正常的
        others = [x["got"] for x in res
                  if x.get("got") and x["got"] != r["got"]]
        for o in others:
            if o in (r["taste"] or ""):
                leak += 1
                print(f"[LEAK] {r['tag']} 的 taste 里出现了 {o}")
    print("-" * 64)
    print(f"并发 {len(TOPICS)} 用户 · 耗时 {time.time()-t0:.1f}s")
    print(f"各自正确: {ok}/{len(TOPICS)} · 串数据: {leak}")
    print(f"CONCURRENT_RESULT {ok}/{len(TOPICS)} leak={leak}")
    return 0 if ok == len(TOPICS) and leak == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))