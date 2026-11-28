# -*- coding: utf-8 -*-
"""评委视角：沉浸流是不是真的「惊艳」。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
GET_IMM = ("(()=>{const e=document.getElementById('immersion');"
           "if(!e) return '';"
           "const t=(e.innerText||'').split(String.fromCharCode(10))"
           ".filter(function(x){return x.trim()}).join(' | ');"
           "return t.slice(0,320);})()")


def main():
    cid = f"imm-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6000)
        pg.click("#fcImm")
        pg.wait_for_timeout(7000)

        print("屏 1:", pg.evaluate(GET_IMM))
        pg.screenshot(path="tmp/k1_imm.png")

        for i in range(1, 5):
            pg.keyboard.press("ArrowDown")
            pg.wait_for_timeout(2200)
            print(f"\n屏 {i+1}:", pg.evaluate(GET_IMM))
            if i == 2:
                pg.screenshot(path="tmp/k3_imm.png")

        # 进度指示
        prog = pg.evaluate("""(()=>{const e=document.getElementById('immersion');
          const bar=e?e.querySelector('.imm-progress,.imm-bar,.imm-dots'):null;
          return JSON.stringify({hasProgress: !!bar,
            dots: e? e.querySelectorAll('.imm-dot,.imm-pip').length:0});})()""")
        print("\n进度指示:", prog)
        print("JS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
