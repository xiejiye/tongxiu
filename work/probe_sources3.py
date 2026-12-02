# -*- coding: utf-8 -*-
"""第三轮探测：
1) bing cn 换更强选择器解析（h2 a 直接取，绕开 <li class=b_algo> 的嵌套差异）
2) sogou 通用搜索抓完整条目（title+url+snippet），看能否解析含知乎的条目
3) zhihu search_v3 换参数（en_api=1 / 分号参数）再试一次
"""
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


def parse_bing(html: str):
    """宽松解析：所有 <h2><a href=...>title</a>，snippet 取 h2 后最近的 <p>"""
    items = []
    # 按 b_algo 块切
    blocks = re.split(r'<li class="b_algo"', html)
    for blk in blocks[1:]:
        hm = re.search(r'<h2[^>]*>\s*<a[^>]+href="(http[^"]+)"[^>]*>(.*?)</a>', blk, re.S)
        if not hm:
            continue
        url, title_html = hm.group(1), hm.group(2)
        title = _strip_tags(title_html)
        sm = re.search(r'<p[^>]*>(.*?)</p>', blk, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else ""
        cm = re.search(r'<cite[^>]*>(.*?)</cite>', blk, re.S)
        site = _strip_tags(cm.group(1)) if cm else ""
        if title and url.startswith("http"):
            items.append({"title": title[:100], "url": url[:200],
                          "site": site[:60] or "bing", "snippet": snippet[:200]})
    return items


def parse_sogou(html: str):
    items = []
    # 搜狗结构：div.vrwrap / div.rb，标题 <h3 class="vr-title"><a href=...>
    for m in re.finditer(
            r'<h3 class="vr-title[^"]*">\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>\s*</h3>(.*?)(?=<h3 class="vr-title|<div class="rb|$)',
            html, re.S):
        href, title_html, rest = m.group(1), m.group(2), m.group(3)
        title = _strip_tags(title_html)
        url = href if href.startswith("http") else "https://www.sogou.com" + href
        sm = re.search(r'(?:str_info_div|fz-mid|text-layout|str-text-info)[^>]*>(.*?)(?:</div>|</p>|</span>)',
                       rest, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else _strip_tags(rest)[:180]
        if title and url:
            items.append({"title": title[:100], "url": url[:200],
                          "site": "sogou", "snippet": snippet[:200]})
    return items


def main():
    out = {}
    with httpx.Client(timeout=TIMEOUT, trust_env=False, follow_redirects=True,
                      headers=HEADERS) as client:
        # 1) bing cn
        try:
            r = client.get("https://cn.bing.com/search",
                           params={"q": QUERY, "count": 10, "mkt": "zh-CN"})
            items = parse_bing(r.text)
            out["bing_cn"] = {"status": r.status_code, "items_n": len(items),
                              "items": items[:6]}
        except Exception as e:
            out["bing_cn"] = {"exc": str(e)[:150]}
        time.sleep(1.5)

        # 2) sogou 通用
        try:
            r = client.get("https://www.sogou.com/web", params={"query": QUERY, "num": 10})
            items = parse_sogou(r.text)
            # 检查是否含知乎链接
            zhihu_in = [i for i in items if "zhihu.com" in i["url"]]
            out["sogou"] = {"status": r.status_code, "items_n": len(items),
                            "zhihu_items_n": len(zhihu_in), "items": items[:6]}
        except Exception as e:
            out["sogou"] = {"exc": str(e)[:150]}
        time.sleep(1.5)

        # 3) sogou 加「知乎」关键词（模拟现有 web_search 的 query 风格："知乎 费曼学习法 观点 争议"）
        try:
            r = client.get("https://www.sogou.com/web",
                           params={"query": f"知乎 {QUERY} 观点 争议", "num": 10})
            items = parse_sogou(r.text)
            zhihu_in = [i for i in items if "zhihu.com" in i["url"]]
            out["sogou_zhihu_kw"] = {"status": r.status_code, "items_n": len(items),
                                     "zhihu_items_n": len(zhihu_in), "items": items[:6]}
        except Exception as e:
            out["sogou_zhihu_kw"] = {"exc": str(e)[:150]}
        time.sleep(1.5)

        # 4) zhihu search_v3 再试（用 & 分隔的 params + 更多必填）
        for name, params in [
            ("zhihu_v3_plain", {"t": "general", "q": QUERY}),
            ("zhihu_v3_full", {"t": "general", "q": QUERY, "correction": 1,
                               "offset": 0, "limit": 10, "show_all_topics": 0}),
        ]:
            try:
                r = client.get("https://www.zhihu.com/api/v4/search_v3",
                               params=params,
                               headers={**HEADERS, "Referer": "https://www.zhihu.com/search?type=content"})
                body = r.text[:150]
                out[name] = {"status": r.status_code, "body": body}
            except Exception as e:
                out[name] = {"exc": str(e)[:150]}
            time.sleep(1)

    with open("work/source_probe_round3.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    for k, v in out.items():
        if "items" in v:
            print(f"=== {k}: status={v['status']} items={v['items_n']} zhihu={v.get('zhihu_items_n','-')}")
            for it in v["items"][:3]:
                print("   ", it["site"], "|", it["title"][:46], "|", it["url"][:66])
        else:
            print(f"=== {k}: {json.dumps(v, ensure_ascii=False)[:160]}")


if __name__ == "__main__":
    main()
