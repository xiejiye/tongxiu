# -*- coding: utf-8 -*-
"""两个不同用户（收藏夹完全不同）→ 系统给出的画像/沉浸流必须不同。

用户反复强调：「每个用户的收藏夹是不一样的你要注意」。
证据不能只跑一个收藏夹 —— 必须并排对比。
"""
import sys, time, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"

USER_A = {
    "name": "用户A · 考研党",
    "favs": [
        {"title": "考研数学怎么复习才不白费时间？", "url": "https://www.zhihu.com/question/1001",
         "type": "answer", "days_ago": 12, "read_pct": 0},
        {"title": "英语单词到底该怎么背才记得住", "url": "https://www.zhihu.com/question/1002",
         "type": "answer", "days_ago": 30, "read_pct": 5},
        {"title": "二战还是直接工作，怎么选", "url": "https://www.zhihu.com/question/1003",
         "type": "answer", "days_ago": 45, "read_pct": 0},
        {"title": "每天学到凌晨却效率很低怎么办", "url": "https://www.zhihu.com/question/1004",
         "type": "answer", "days_ago": 60, "read_pct": 40},
        {"title": "大学四年该怎么规划", "url": "https://www.zhihu.com/question/1005",
         "type": "answer", "days_ago": 90, "read_pct": 0},
        {"title": "普通家庭的孩子怎么往上走", "url": "https://www.zhihu.com/question/1006",
         "type": "answer", "days_ago": 400, "read_pct": 0},
    ],
}

USER_B = {
    "name": "用户B · 创业/商业",
    "favs": [
        {"title": "普通人怎么判断一个生意能不能做", "url": "https://www.zhihu.com/question/2001",
         "type": "answer", "days_ago": 8, "read_pct": 0},
        {"title": "为什么奶茶店倒闭率这么高", "url": "https://www.zhihu.com/question/2002",
         "type": "answer", "days_ago": 20, "read_pct": 10},
        {"title": "加盟和自营到底哪个更坑", "url": "https://www.zhihu.com/question/2003",
         "type": "answer", "days_ago": 33, "read_pct": 0},
        {"title": "创业第一年最容易踩的坑", "url": "https://www.zhihu.com/question/2004",
         "type": "answer", "days_ago": 70, "read_pct": 60},
        {"title": "怎么算一家店的回本周期", "url": "https://www.zhihu.com/question/2005",
         "type": "answer", "days_ago": 110, "read_pct": 0},
        {"title": "小生意怎么和连锁品牌竞争", "url": "https://www.zhihu.com/question/2006",
         "type": "answer", "days_ago": 300, "read_pct": 0},
    ],
}


def setup(user, cid):
    h = {"X-Client-Id": cid}
    httpx.post(f"{BASE}/api/zhihu/import-favorites", headers=h, timeout=60,
               json={"favorites": user["favs"], "user": {"name": user["name"]}})
    return h


def main():
    out = {}
    for key, user, cid in [("A", USER_A, "diff-A-1"), ("B", USER_B, "diff-B-1")]:
        h = setup(user, cid)
        pc = httpx.get(f"{BASE}/api/persona/context", headers=h, timeout=60).json()
        im = httpx.get(f"{BASE}/api/immersion", headers=h, timeout=90).json()
        cards = im.get("cards") or []
        out[key] = {
            "user": user["name"],
            "count": pc.get("count"),
            "top_topics": [(t["tag"], t["n"]) for t in (pc.get("top_topics") or [])],
            "oldest_days": (pc.get("oldest") or {}).get("days_ago"),
            "screens": [(c.get("kind"),
                         (c.get("title") or "").replace(chr(10), " ")[:34],
                         (c.get("body") or "").replace(chr(10), " / ")[:70])
                        for c in cards],
        }

    for k in ("A", "B"):
        d = out[k]
        print("=" * 72)
        print(f"[{k}] {d['user']} · {d['count']} 篇")
        print("  话题:", d["top_topics"])
        print("  最久未读:", d["oldest_days"], "天")
        print("  沉浸流:")
        for kind, title, body in d["screens"]:
            print(f"    [{kind:8}] {title}")
            print(f"               {body}")

    print("\n" + "=" * 72)
    same_topics = out["A"]["top_topics"] == out["B"]["top_topics"]
    same_titles = [s[1] for s in out["A"]["screens"]] == [s[1] for s in out["B"]["screens"]]
    print("两人话题分布相同?", same_topics)
    print("两人沉浸流标题相同?", same_titles)
    print("结论:", "✓ 差异化成立（同一产品，两个用户看到不同剖面）"
          if not same_topics and not same_titles else "✗ 未体现差异化")
    return 0


if __name__ == "__main__":
    sys.exit(main())