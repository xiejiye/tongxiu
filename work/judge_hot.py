# -*- coding: utf-8 -*-
"""评委视角：热榜流程是否「先介绍、再问读者」。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
PANE = ("(()=>{const e=window.activePane();if(!e)return '';"
        "const ms=[...e.querySelectorAll('.msg')];"
        "return ms.slice(-3).map(m=>(m.textContent||'').trim().slice(0,220)).join(' || ');})()")


def main():
    cid = f"hot-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6000)

        t0 = time.time()
        pg.click("#optHot")
        # 等热榜列表
        for _ in range(30):
            pg.wait_for_timeout(700)
            if pg.evaluate("(()=>{const e=window.activePane();"
                           "return e?e.querySelectorAll('.opt').length>2:false})()"):
                break
        print(f"热榜列表出现: {time.time()-t0:.1f}s")

        # 点第一条
        pg.evaluate("""(()=>{const e=window.activePane();
          const opts=[...e.querySelectorAll('.opt')];
          const it=opts.find(o=>o.textContent.indexOf('万热度')>=0)||opts[0];
          if(it) it.click();})()""")
        t1 = time.time()
        # 等「这条在争什么」
        got_brief = None
        for _ in range(40):
            pg.wait_for_timeout(600)
            txt = pg.evaluate(PANE)
            if "这条在争什么" in txt or "这条的简介没取到" in txt:
                got_brief = time.time() - t1
                break
        print(f"简介出现: {got_brief if got_brief else '未出现'}"
              + (f" ({got_brief:.1f}s)" if got_brief else ""))

        # 等三个选择
        choices = pg.evaluate("""(()=>{const e=window.activePane();
          return [...e.querySelectorAll('.opt')].map(o=>o.textContent.replace(/\\s+/g,' ').trim().slice(0,26));})()""")
        print("可选动作:", choices[-4:])
        pg.screenshot(path="tmp/n1_hot_intro.png")

        print("\n当前屏幕:", pg.evaluate(PANE)[:420])
        print("\nJS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
