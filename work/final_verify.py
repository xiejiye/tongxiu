# -*- coding: utf-8 -*-
import sys, json
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

URL = "https://unconscious-barnacle-d0a0b6a8693-1551525248.tcloudbaseapp.com/tongxiu-web/"
errs, bad, apis = [], [], []

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=["--no-proxy-server"])
    ctx = b.new_context(viewport={"width":1366,"height":900},
        user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    def on_resp(r):
        u = r.url
        if "/api/" in u:
            apis.append({"u": u[-70:], "s": r.status})
        if r.status >= 400:
            bad.append({"u": u[-80:], "s": r.status})
    pg.on("response", on_resp)
    pg.goto(URL, wait_until="domcontentloaded", timeout=90000)
    pg.wait_for_timeout(10000)
    txt = pg.inner_text("body")[:400]
    pg.screenshot(path="tmp/final_shot.png", full_page=False)
    api_base = pg.evaluate("window.API_BASE || '(empty)'")
    print(json.dumps({
        "title": pg.title(),
        "api_base": api_base,
        "text_head": txt,
        "page_errors": errs[:5],
        "http_4xx": bad[:10],
        "api_calls": apis[:12],
    }, ensure_ascii=False, indent=1))
    b.close()
