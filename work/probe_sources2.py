# -*- coding: utf-8 -*-
"""第二轮探测：修编码问题（zhihu search v3 的 params 编码）、细看 bing/360 的真实 HTML 结构。"""
import httpx
import json
import re
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
HEADERS = {
    "User-Agent": UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
}
QUERY = "费曼学习法"
TIMEOUT = 15.0


def _strip_tags(html: str) -> str:
    html = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def main():
    out = {}
    with httpx.Client(timeout=TIMEOUT, trust_env=False, follow_redirects=True,
                      headers=HEADERS) as client:
        # 1) zhihu search_v3（用 params 让 httpx 处理编码）
        try:
            r = client.get("https://www.zhihu.com/api/v4/search_v3",
                           params={"t": "general", "q": QUERY, "correction": 1,
                                   "offset": 0, "limit": 10})
            out["zhihu_search_v3"] = {"status": r.status_code, "body": r.text[:200]}
        except Exception as e:
            out["zhihu_search_v3"] = {"status": None, "exc": str(e)[:150]}

        time.sleep(1)

        # 2) bing cn 原始 HTML 结构采样
        try:
            r = client.get("https://cn.bing.com/search",
                           params={"q": QUERY, "count": 10, "mkt": "zh-CN"})
            html = r.text
            # 找出所有 h2 结构
            h2s = re.findall(r'<h2[^>]*>.{0,220}?</h2>', html, re.S)[:6]
            algos = re.findall(r'class="b_algo"', html)
            out["bing_cn"] = {
                "status": r.status_code, "len": len(html),
                "final_url": str(r.url)[:120],
                "b_algo_count": len(algos),
                "h2_samples": [re.sub(r"\s+", " ", h)[:200] for h in h2s],
                "title_tag": re.search(r"<title>(.*?)</title>", html, re.S).group(1)[:100] if re.search(r"<title>(.*?)</title>", html, re.S) else "",
            }
        except Exception as e:
            out["bing_cn"] = {"status": None, "exc": str(e)[:150]}

        time.sleep(1)

        # 3) so.com 原始 HTML 结构采样
        try:
            r = client.get("https://www.so.com/s", params={"q": QUERY})
            html = r.text
            h3s = re.findall(r'<h3[^>]*>.{0,200}?</h3>', html, re.S)[:6]
            out["so360"] = {
                "status": r.status_code, "len": len(html),
                "final_url": str(r.url)[:120],
                "h3_samples": [re.sub(r"\s+", " ", h)[:180] for h in h3s],
                "title_tag": re.search(r"<title>(.*?)</title>", html, re.S).group(1)[:100] if re.search(r"<title>(.*?)</title>", html, re.S) else "",
            }
        except Exception as e:
            out["so360"] = {"status": None, "exc": str(e)[:150]}

        time.sleep(1)

        # 4) sogou 微信搜素（含知乎内容的垂直搜索）
        try:
            r = client.get("https://sogou.com/sogou",
                           params={"query": QUERY, "insite": "zhihu.com"})
            html = r.text
            links = re.findall(r'href="([^"]*zhihu\.com[^"]*)"', html)
            out["sogou_insite_zhihu"] = {
                "status": r.status_code, "len": len(html),
                "zhihu_links": len(links),
                "links_sample": links[:5],
            }
        except Exception as e:
            out["sogou_insite_zhihu"] = {"status": None, "exc": str(e)[:150]}

        time.sleep(1)

        # 5) sogou 通用搜索是否含知乎结果（看解析结果里有没有 zhihu）
        try:
            r = client.get("https://www.sogou.com/web", params={"query": QUERY + " 知乎", "num": 10})
            html = r.text
            zhihu_hits = len(re.findall(r'zhihu\.com', html))
            out["sogou_with_zhihu_kw"] = {
                "status": r.status_code, "zhihu_mentions": zhihu_hits,
            }
        except Exception as e:
            out["sogou_with_zhihu_kw"] = {"status": None, "exc": str(e)[:150]}

    with open("work/source_probe_round2.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1)[:3500])


if __name__ == "__main__":
    main()
