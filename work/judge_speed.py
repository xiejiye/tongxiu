# -*- coding: utf-8 -*-
"""评委视角：量化「几秒见到价值」。

不跑断言，只回答三个问题：
1. 几秒能过掉动画和引导？
2. 进去之后第一眼看到什么？
3. 有没有一眼就懂的「主要动作」？
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"


def main():
    cid = f"judge2-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:180]))
        t0 = time.time()
        pg.goto(BASE + "/")

        # 等 splash 消失
        t_splash = None
        for _ in range(40):
            pg.wait_for_timeout(200)
            gone = pg.evaluate("""(()=>{const s=document.getElementById('splash');
              return !s || getComputedStyle(s).display==='none' || s.classList.contains('gone');})()""")
            if gone:
                t_splash = time.time() - t0
                break
        print(f"① 动画结束: {t_splash:.1f}s" if t_splash else "① 动画没结束(40s)")

        pg.screenshot(path="tmp/w2_after_splash.png")

        # 引导是否出现 / 有没有跳过
        guide = pg.evaluate("""(()=>{const g=document.getElementById('guideOverlay');
          const shown = g && g.classList.contains('show');
          const sk = document.getElementById('guideSkip');
          return JSON.stringify({shown: !!shown,
            skipVisible: !!(sk && sk.offsetHeight>0),
            rows: (document.getElementById('guideRows')||{}).children?.length||0});})()""")
        print("② 引导:", guide)

        # 点「开始」
        try:
            pg.click("#guideNext", timeout=4000)
        except Exception:
            pass
        pg.wait_for_timeout(1200)
        t_value = time.time() - t0
        print(f"③ 进入产品: {t_value:.1f}s")

        # 等第一条消息出现
        first = ""
        for _ in range(40):
            pg.wait_for_timeout(500)
            first = pg.evaluate("""(()=>{const e=window.activePane&&activePane();
              if(!e) return ''; const m=e.querySelector('.msg');
              return m?(m.textContent||'').trim().slice(0,110):'';})()""")
            if first:
                break
        print(f"④ 首条消息: {time.time()-t0:.1f}s")
        print("   内容:", first)

        pg.screenshot(path="tmp/w2_first_screen.png")
        vis = pg.evaluate("document.body.innerText.split('\\n').filter(x=>x.trim()).slice(0,28).join(' | ')")
        print("\n⑤ 首屏可见文字:\n", vis[:700])
        print("\nJS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
