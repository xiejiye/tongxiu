# -*- coding: utf-8 -*-
"""新开对话可聊 + 引导语 + 输入框上方快捷引用（热榜/收藏按时间）。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    cid = "c_t7lb4jti9hrk"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.add_init_script(
            f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{cid}');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6500)

        # ① 三个人格逐个「新开对话」，都要能聊
        for who in ["先生", "同伴", "恋人"]:
            pg.evaluate(f"newThread('{who}')")
            pg.wait_for_timeout(2600)
            pane_ok = pg.evaluate(
                f"""(()=>{{const e=document.getElementById('msgs-{who}');
                     return e ? e.querySelectorAll('.msg').length : -1}})()""")
            persona_now = pg.evaluate("document.documentElement.dataset.persona")
            disabled = pg.evaluate("document.getElementById('inp').disabled")
            check(f"{who} 新开后有引导语", pane_ok >= 1, f"{pane_ok} 条")
            check(f"{who} 新开后 persona 正确", persona_now == who, str(persona_now))
            check(f"{who} 新开后输入可用", disabled is False, f"disabled={disabled}")

        # ② 新开对话后真的能收到回复
        pg.evaluate("newThread('同伴')")
        pg.wait_for_timeout(2500)
        pg.click("#inp")
        pg.keyboard.type("新开之后还能聊吗")
        pg.keyboard.press("Enter")
        got = ""
        for _ in range(30):
            pg.wait_for_timeout(1200)
            got = pg.evaluate("""(()=>{const e=document.getElementById('msgs-同伴');
              const ms=[...e.querySelectorAll('.msg')];
              return (ms[ms.length-1]?.textContent||'').trim();})()""")
            body = "".join(c for c in got if not c.isdigit() and c not in ": ·")
            if len(body) > 8 and "在想" not in body and "正在" not in body:
                break
        check("新开对话后可正常聊天", len(got) > 8, got[:70].replace("\n", " "))

        # ③ 引用条存在
        check("输入框上方有引用条", pg.evaluate(
            "!!document.getElementById('composerTools')"), "composerTools")
        check("有热榜入口", pg.evaluate("!!document.getElementById('ctHot')"), "")
        check("有收藏入口", pg.evaluate("!!document.getElementById('ctFav')"), "")

        # ④ 打开收藏面板，按时间排序
        pg.click("#ctFav")
        pg.wait_for_timeout(3500)
        shown = pg.evaluate(
            "document.getElementById('ctPop')?.classList.contains('show')")
        check("收藏面板能打开", shown is True, str(shown))
        days = pg.evaluate("""(()=>{const p=document.getElementById('ctPop');
          if(!p) return [];
          return [...p.querySelectorAll('.ct-item i')].map(x=>x.textContent)
            .map(s=>{const m=s.match(/^(\\d+) 天前/); return m?+m[1]:1e9;}).slice(0,6);})()""")
        check("收藏按时间从近到远", all(days[i] <= days[i+1] for i in range(len(days)-1)) if len(days) > 1 else False,
              str(days))
        pg.screenshot(path="tmp/q1_fav_pop.png")

        # ⑤ 点一条能引用并发出
        first = pg.evaluate("""(()=>{const p=document.getElementById('ctPop');
          const it=p?.querySelector('.ct-item'); if(!it) return null;
          const t=it.textContent.slice(0,30); it.click(); return t;})()""")
        pg.wait_for_timeout(1500)
        # d9e6eb7 起选文先过「人格速览层」：点收藏条 → 三人格速览 → 点谁以谁开聊。
        # 这里点「同伴」人格行，带着这篇进现有 chat 链路（_ctQuote 发出第一句）。
        pg.evaluate("""(()=>{const r=document.querySelector('#ctPop .qp-row[data-p="同伴"]');
          if(r && !r.disabled) r.click();})()""")
        pg.wait_for_timeout(4000)
        check("点收藏可引用进对话", first is not None, str(first)[:40])
        self_sent = pg.evaluate("""(()=>{const e=document.getElementById('msgs-同伴');
          return e ? e.innerText.indexOf('我想聊聊我收藏的这篇') >= 0 : false})()""")
        check("引用已发进对话", self_sent is True, "")

        # ⑥ 热榜面板
        pg.click("#ctHot")
        pg.wait_for_timeout(3000)
        hot_shown = pg.evaluate(
            "document.getElementById('ctPop')?.classList.contains('show')")
        hot_n = pg.evaluate(
            "document.querySelectorAll('#ctPop .ct-item').length")
        check("热榜面板能打开且有内容", hot_shown is True and hot_n > 0,
              f"{hot_n} 条")

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        ctx.close(); b.close()

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"新开对话与引用：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
