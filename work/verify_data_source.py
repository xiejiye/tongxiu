# -*- coding: utf-8 -*-
"""验证：当前会话里的收藏夹数据是真实的还是演示数据。

评委/审计方最该质疑的一点：「你说接入了知乎数据，凭什么信？」
这个脚本不打嘴仗，直接列证据：
· 条数、是否有真实 URL（域名必须是 zhihu.com）
· 是否有真实收藏时间（days_ago 分布）
· 与内置 MOCK_FAVORITES 的重合度（重合高 = 很可能还是演示数据）
"""
import sys, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
CID = sys.argv[1] if len(sys.argv) > 1 else "c_t7lb4jti9hrk"
H = {"X-Client-Id": CID}

st = httpx.get(f"{BASE}/api/zhihu/favorites-status", headers=H, timeout=30).json()
mf = httpx.get(f"{BASE}/api/zhihu/my-favorites", headers=H, timeout=60).json()
favs = mf.get("favorites") or []

print(f"会话 {CID}")
print(f"  mode={st.get('mode')}  count={st.get('count')}  oauth_ready={st.get('oauth_ready')}")
print(f"  实际取到 {len(favs)} 条")

real_url = [f for f in favs if "zhihu.com" in (f.get("url") or "")]
demo_url = [f for f in favs if "/p/demo-" in (f.get("url") or "") or "/question/demo" in (f.get("url") or "")]
dated = [f for f in favs if isinstance(f.get("days_ago"), int) and f["days_ago"] > 0]
print(f"  含 zhihu.com 真实域名: {len(real_url)}")
print(f"  仍是 demo- 占位链接: {len(demo_url)}")
print(f"  有真实收藏天数: {len(dated)}")
if dated:
    ds = [f["days_ago"] for f in dated]
    print(f"  天数分布: 最老 {max(ds)} 天 / 最新 {min(ds)} 天 / 中位 {sorted(ds)[len(ds)//2]} 天")

MOCK_TITLES = {
    "费曼学习法：为什么教是最好的学",
    "为什么商场一楼永远卖化妆品，顶楼才是电影院？",
    "如何系统性地搭建个人知识管理体系？",
    "为什么聪明人也经常做蠢事？——认知偏差入门",
    "普通人的第一笔储蓄，应该怎么配置？",
}
mock_hit = [f for f in favs if (f.get("title") or "") in MOCK_TITLES]
print(f"  与内置演示数据重合: {len(mock_hit)} 条")

verdict = ("真实导入数据" if len(real_url) >= len(favs) * 0.9 and len(demo_url) == 0
           and len(mock_hit) <= 1 else "疑似演示数据")
print(f"\n判定：{verdict}")
