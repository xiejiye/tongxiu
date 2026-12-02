# -*- coding: utf-8 -*-
"""候选备用搜索源探测脚本（P0 第一步）。

对每个候选源发真实请求（trust_env=False + 真实 UA + 超时），
记录：状态码 / 是否反爬 / 能否解析出 title+url+snippet 结构化结果。

输出：work/source_probe_result.json（供 verify 文档引用）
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
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,"
              "image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Cache-Control": "no-cache",
}
QUERY = "费曼学习法"
TIMEOUT = 15.0


def _strip_tags(html: str) -> str:
    html = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def _abs(base: str, href: str) -> str:
    if not href:
        return ""
    if href.startswith("//"):
        return "https:" + href
    if href.startswith("http"):
        return href
    try:
        from urllib.parse import urljoin
        return urljoin(base, href)
    except Exception:
        return href


# ── 搜狗 ─────────────────────────────────────────────
def probe_sogou(client: httpx.Client):
    r = client.get("https://www.sogou.com/web", params={"query": QUERY, "num": 10})
    out = {"status": r.status_code, "anti_bot": False, "items": [], "note": ""}
    if r.status_code != 200:
        out["note"] = f"HTTP {r.status_code}"
        return out
    html = r.text
    if "antispider" in r.url.host or "验证码" in html[:3000]:
        out["anti_bot"] = True
        out["note"] = "跳到 antispider / 验证码"
        return out
    # 搜狗结果结构：.vrwrap 或 .rb h3 a
    items = []
    for m in re.finditer(
            r'<h3[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>\s*</h3>(.*?)(?=<h3|$)',
            html, re.S):
        href, title_html, rest = m.group(1), m.group(2), m.group(3)
        title = _strip_tags(title_html)
        url = _abs("https://www.sogou.com", href)
        # snippet：紧跟其后的 .str-text-info 或 p
        sm = re.search(r'(?:str-text-info|fz-mid space-txt|text-layout)[^>]*>(.*?)</(?:p|div|span)>',
                       rest, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else _strip_tags(rest)[:160]
        if title and url:
            items.append({"title": title[:80], "url": url[:160],
                          "site": "sogou", "snippet": snippet[:160]})
    out["items"] = items[:8]
    out["note"] = f"解析出 {len(items)} 条"
    return out


# ── 必应 cn ──────────────────────────────────────────
def probe_bing_cn(client: httpx.Client):
    r = client.get("https://cn.bing.com/search",
                   params={"q": QUERY, "count": 10, "mkt": "zh-CN"})
    out = {"status": r.status_code, "anti_bot": False, "items": [], "note": ""}
    if r.status_code != 200:
        out["note"] = f"HTTP {r.status_code} · final_url={r.url}"
        return out
    html = r.text
    if "captcha" in html.lower()[:2000]:
        out["anti_bot"] = True
        out["note"] = "captcha"
        return out
    items = []
    for m in re.finditer(
            r'<li class="b_algo".*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>(.*?)</a></h2>(.*?)</li>',
            html, re.S):
        href, title_html, rest = m.group(1), m.group(2), m.group(3)
        title = _strip_tags(title_html)
        sm = re.search(r'<p[^>]*>(.*?)</p>', rest, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else ""
        site = ""
        sm2 = re.search(r'cite[^>]*>(.*?)</cite>', rest, re.S)
        if sm2:
            site = _strip_tags(sm2.group(1))[:60]
        if title and href.startswith("http"):
            items.append({"title": title[:80], "url": href[:160],
                          "site": site or "bing", "snippet": snippet[:160]})
    out["items"] = items[:8]
    out["note"] = f"解析出 {len(items)} 条"
    return out


# ── 360 搜索 ────────────────────────────────────────
def probe_so360(client: httpx.Client):
    r = client.get("https://www.so.com/s", params={"q": QUERY, "pn": 1})
    out = {"status": r.status_code, "anti_bot": False, "items": [], "note": ""}
    if r.status_code != 200:
        out["note"] = f"HTTP {r.status_code} · final_url={r.url}"
        return out
    html = r.text
    if "verify" in str(r.url).lower() or "验证" in html[:2000]:
        out["anti_bot"] = True
        out["note"] = "verify 页"
        return out
    items = []
    for m in re.finditer(
            r'<h3 class="res-title[^"]*">\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>\s*</h3>(.*?)</li>',
            html, re.S):
        href, title_html, rest = m.group(1), m.group(2), m.group(3)
        title = _strip_tags(title_html)
        url = _abs("https://www.so.com", href)
        sm = re.search(r'<p class="res-desc[^"]*"[^>]*>(.*?)</p>', rest, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else _strip_tags(rest)[:160]
        if title and url:
            items.append({"title": title[:80], "url": url[:160],
                          "site": "so.com", "snippet": snippet[:160]})
    out["items"] = items[:8]
    out["note"] = f"解析出 {len(items)} 条"
    return out


# ── DuckDuckGo HTML 版 ──────────────────────────────
def probe_ddg(client: httpx.Client):
    r = client.get("https://html.duckduckgo.com/html/", params={"q": QUERY})
    out = {"status": r.status_code, "anti_bot": False, "items": [], "note": ""}
    if r.status_code != 200:
        out["note"] = f"HTTP {r.status_code}"
        return out
    html = r.text
    if "anomaly" in html.lower()[:3000] or "challenge" in html.lower()[:3000]:
        out["anti_bot"] = True
        out["note"] = "bot challenge"
        return out
    items = []
    for m in re.finditer(
            r'<a rel="nofollow" class="result__a" href="([^"]+)"[^>]*>(.*?)</a>(.*?)(?=result__a|$)',
            html, re.S):
        href, title_html, rest = m.group(1), m.group(2), m.group(3)
        title = _strip_tags(title_html)
        # ddg 的 href 是跳转：//duckduckgo.com/l/?uddg=<urlencode>
        url = href
        mm = re.search(r"[?&]uddg=([^&]+)", href)
        if mm:
            from urllib.parse import unquote
            url = unquote(mm.group(1))
        sm = re.search(r'class="result__snippet"[^>]*>(.*?)</a>', rest, re.S)
        snippet = _strip_tags(sm.group(1)) if sm else ""
        if title and url.startswith("http"):
            items.append({"title": title[:80], "url": url[:160],
                          "site": "duckduckgo", "snippet": snippet[:160]})
    out["items"] = items[:8]
    out["note"] = f"解析出 {len(items)} 条"
    return out


# ── 知乎站内搜索（api/v4/search_v3，预期 403）──────────
def probe_zhihu_api(client: httpx.Client):
    r = client.get("https://www.zhihu.com/api/v4/search_v3",
                   params={"t": "general", "q": QUERY, "correction": 1,
                           "offset": 0, "limit": 10},
                   headers={**HEADERS, "Referer": "https://www.zhihu.com/search?q=" + QUERY})
    out = {"status": r.status_code, "anti_bot": r.status_code == 403,
           "items": [], "note": r.text[:120]}
    if r.status_code == 200:
        try:
            d = r.json()
            out["note"] = "200! keys=" + ",".join(list(d.keys())[:8])
        except Exception:
            out["note"] = "200 但非 JSON"
    return out


PROBES = {
    "sogou": probe_sogou,
    "bing_cn": probe_bing_cn,
    "so360": probe_so360,
    "duckduckgo_html": probe_ddg,
    "zhihu_search_v3": probe_zhihu_api,
}


def main():
    results = {}
    with httpx.Client(timeout=TIMEOUT, trust_env=False, follow_redirects=True,
                      headers=HEADERS) as client:
        for name, fn in PROBES.items():
            t0 = time.time()
            try:
                res = fn(client)
                res["elapsed_s"] = round(time.time() - t0, 2)
            except Exception as e:
                res = {"status": None, "anti_bot": False, "items": [],
                       "note": f"EXC {type(e).__name__}: {str(e)[:120]}",
                       "elapsed_s": round(time.time() - t0, 2)}
            results[name] = res
            print(f"[{name}] status={res['status']} anti_bot={res['anti_bot']} "
                  f"items={len(res['items'])} {res['elapsed_s']}s · {res['note'][:80]}")
            time.sleep(1.2)   # 别把探测搞成压测
    with open("work/source_probe_result.json", "w", encoding="utf-8") as f:
        json.dump({"query": QUERY, "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
                   "results": results}, f, ensure_ascii=False, indent=1)
    print("saved -> work/source_probe_result.json")


if __name__ == "__main__":
    main()
