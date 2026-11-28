# -*- coding: utf-8 -*-
"""评委视角：选「简单说说就行」之后，系统不能反过来考我。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
PANE = ("(()=>{const e=window.activePane();if(!e)return '';"
        "const ms=[...e.querySelectorAll('.msg')];"
        "return ms.slice(-4).map(m=>(m.textContent||'').trim().slice(0,200)).join(' || ');})()")


def main():
    cid = f"quick-{int(time.time())}"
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

        pg.click("#optHot")
        for _ in range(30):
            pg.wait_for_timeout(700)
            if pg.evaluate("(()=>{const e=window.activePane();"
                           "return e?e.querySelectorAll('.opt').length>2:false})()"):
                break
        pg.evaluate("""(()=>{const e=window.activePane();
          const opts=[...e.querySelectorAll('.opt')];
          const it=opts.find(o=>o.textContent.indexOf('万热度')>=0)||opts[0];
          if(it) it.click();})()""")

        # 等三个选项出现
        for _ in range(40):
            pg.wait_for_timeout(700)
            if pg.evaluate("(()=>{const e=window.activePane();"
                           "return e?e.innerText.indexOf('简单说说就行')>=0:false})()"):
                break
        print("三个选项已出现")

        # 点「简单说说就行」
        clicked = pg.evaluate("""(()=>{const e=window.activePane();
          const opts=[...e.querySelectorAll('.opt')];
          const q=opts.find(o=>o.textContent.indexOf('简单说说就行')>=0);
          if(!q) return null; q.click(); return q.textContent.slice(0,20);})()""")
        print("点了:", clicked)

        # 等结果（最多 90s）
        final = ""
        for _ in range(60):
            pg.wait_for_timeout(1500)
            final = pg.evaluate(PANE)
            if "到这儿就够了" in final or "轮到你" in final:
                break
        print("\n结果片段:", final[-300:])
        print("\n是否被反问('轮到你'/'你支持哪边')：", ("轮到你" in final) or ("你支持哪边" in final))
        print("是否有收尾说明：", "到这儿就够了" in final)
        print("输入框可用:", not pg.evaluate("document.getElementById('inp').disabled"))
        pg.screenshot(path="tmp/n2_quick.png")
        print("JS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
