# -*- coding: utf-8 -*-
"""评委视角首次体验走查 —— 全新会话、零 localStorage。

目的不是跑断言，是回答一个问题：
一个第一次打开这个网页的人，能不能看懂这是什么、能做什么、从哪开始？
"""
import sys, time, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
TXT = "document.body.innerText.split('\\n').filter(function(x){return x.trim()}).join(' | ')"


def snap(pg, name, limit=600):
    pg.screenshot(path=f"tmp/w_{name}.png")
    txt = pg.evaluate(TXT)[:limit]
    print(f"\n--- {name} ---\n{txt}")


def main():
    cid = f"judge-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        t0 = time.time()
        pg.goto(BASE + "/")
        pg.wait_for_timeout(1200)
        snap(pg, "01_1s", 200)
        pg.wait_for_timeout(4000)
        snap(pg, "02_5s", 300)
        pg.wait_for_timeout(8000)
        snap(pg, "03_13s", 500)
        pg.wait_for_timeout(6000)
        snap(pg, "04_19s", 700)
        print("\n加载总耗时: %.1fs" % (time.time() - t0))
        print("JS 错误:", errs[:3])
        # 记录关键状态
        st = pg.evaluate("""(()=>{
          const vis = ['先生','同伴','恋人'].filter(function(k){
            const e=document.getElementById('msgs-'+k);
            return e && e.style.display!=='none';});
          return JSON.stringify({
            persona: document.documentElement.dataset.persona,
            visible: vis,
            badge: (document.getElementById('dataSrc')||{}).textContent,
            inputDisabled: (document.getElementById('inp')||{}).disabled,
            msgs: (document.getElementById('msgs-'+persona)||{}).children.length,
            hasConsoleBtn: !!document.getElementById('btnConsole'),
            hasTourBtn: !!document.getElementById('btnTour'),
          });})()""")
        print("\n状态:", st)
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
