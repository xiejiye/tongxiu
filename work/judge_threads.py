# -*- coding: utf-8 -*-
"""验证：对话记录 / 新建对话 / 刷新恢复。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
NL = "String.fromCharCode(10)"


def main():
    cid = f"thr-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:180]))
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6000)

        print("线程条按钮 new/hist:",
              pg.evaluate("!!document.getElementById('tbNew')"),
              pg.evaluate("!!document.getElementById('tbHist')"))

        pg.click("#inp")
        pg.keyboard.type("我在想知识管理到底怎么做")
        pg.keyboard.press("Enter")
        for _ in range(30):
            pg.wait_for_timeout(1200)
            txt = pg.evaluate("(()=>{const e=window.activePane();"
                              "const ms=[...e.querySelectorAll('.msg')];"
                              "return (ms[ms.length-1]?.textContent||'').trim();})()")
            body = "".join(c for c in txt if not c.isdigit() and c not in ": ·")
            if len(body) > 16 and "在想" not in body and "正在" not in body:
                break
        print("聊完 PH 条数:", pg.evaluate("(PH['先生']||[]).length"))

        pg.click("#tbHist")
        pg.wait_for_timeout(1200)
        print("记录面板打开:", pg.evaluate(
            "document.getElementById('threadListOv')?.classList.contains('show')"))
        rows = pg.evaluate(
            "(()=>{const e=document.getElementById('tlBody');if(!e)return '';"
            "return (e.innerText||'').split(" + NL + ").filter(x=>x.trim()).join(' | ');})()")
        print("记录内容:", rows[:180])
        pg.screenshot(path="tmp/m1_threads.png")

        pg.click("#tlClose")
        pg.wait_for_timeout(500)
        pg.click("#tbNew")
        pg.wait_for_timeout(3000)
        print("新建后 PH 条数:", pg.evaluate("(PH['先生']||[]).length"))

        pg.reload()
        pg.wait_for_timeout(10000)
        print("刷新后 PH 条数:", pg.evaluate("(PH['先生']||[]).length"))
        print("刷新后面板消息数:", pg.evaluate(
            "(()=>{const e=document.getElementById('msgs-先生');return e?e.querySelectorAll('.msg').length:0})()"))
        print("JS错误:", errs[:2])
        ctx.close(); b.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
