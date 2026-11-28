# -*- coding: utf-8 -*-
"""评委视角：走完主路径（挑一篇 → 讲解 → 被考 → 闭环）。

只记录「看到了什么、卡在哪」，不跑断言。
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
TEXT = "document.body.innerText"


def pane_text(pg, limit=700):
    return pg.evaluate("""(()=>{const e=window.activePane&&activePane();
      return e?e.innerText.split('\\n').filter(x=>x.trim()).join(' | ').slice(0,""" + str(limit) + """):'';})()""")


def main():
    cid = f"journey-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        t0 = time.time()
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6000)

        print("=== 步骤1：首屏 ===")
        print(pane_text(pg, 400))

        # 点「从我的收藏夹学」
        print("\n=== 步骤2：点「从我的收藏夹学」 ===")
        try:
            pg.click("#optFav", timeout=6000)
        except Exception as e:
            print("点不到:", str(e)[:80])
        pg.wait_for_timeout(4000)
        print(pane_text(pg, 600))
        pg.screenshot(path="tmp/j1_favlist.png")

        # 挑第一篇文章
        print("\n=== 步骤3：挑第一篇 ===")
        picked = pg.evaluate("""(()=>{
          const pane=window.activePane&&activePane(); if(!pane) return null;
          const opts=[...pane.querySelectorAll('.opt')];
          if(!opts.length) return null;
          const t=(opts[0].textContent||'').trim().slice(0,50);
          opts[0].click(); return t;})()""")
        print("点了:", picked)
        pg.wait_for_timeout(9000)
        print("\n讲解中（截取）:", pane_text(pg, 500))
        pg.screenshot(path="tmp/j2_teach.png")

        # 等讲解完、出现提问
        print("\n=== 步骤4：等第一个问题 ===")
        for _ in range(40):
            pg.wait_for_timeout(1000)
            txt = pane_text(pg, 900)
            if '轻档' in txt or '第一问' in txt or '验证' in txt:
                break
        print("当前:", pane_text(pg, 700))
        pg.screenshot(path="tmp/j3_question.png")

        # 回答
        print("\n=== 步骤5：回答 ===")
        try:
            pg.fill("#inp", "因为讲的时候要组织语言，组织不出来就是没懂")
            pg.keyboard.press("Enter")
        except Exception as e:
            print("输入失败:", str(e)[:80])
        pg.wait_for_timeout(12000)
        print("回答后:", pane_text(pg, 800))
        pg.screenshot(path="tmp/j4_after_answer.png")

        print("\n总耗时: %.1fs" % (time.time() - t0))
        print("JS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
