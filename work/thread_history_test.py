# -*- coding: utf-8 -*-
"""对话记录：横排人格 tab + 竖排历史，新建对话后旧对话仍可找到。"""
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
    cid = f"hist-{int(time.time())}"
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

        # ① 造三段历史（先生两段、同伴一段），全部归档
        pg.evaluate("""(()=>{
          localStorage.removeItem('tx_archive_v1');
          const mk=(p,title,n)=>{
            window.PH[p]=[];
            for(let i=0;i<n;i++){
              window.PH[p].push({role:'user',content:title+' 第'+i+'句'});
              window.PH[p].push({role:'assistant',content:'回应'+i});
            }
            archiveThread(p);
          };
          mk('先生','第一段：知识管理',4);
          mk('先生','第二段：复利与储蓄',6);
          mk('同伴','第三段：内卷',4);
          window.PH['先生']=[];
          window.PH['同伴']=[];
          return true;
        })()""")
        n = pg.evaluate("loadArchive().length")
        check("三段历史已归档", n == 3, f"归档 {n} 条")

        # ② 打开面板：三个人格 tab 横排
        pg.evaluate("openThreadList('先生')")
        pg.wait_for_timeout(800)
        tabs = pg.evaluate("""(()=>{const e=document.getElementById('tlTabs');
          return e?[...e.querySelectorAll('.tl-tab')].map(x=>x.textContent.replace(/\\s+/g,'').trim()):[];})()""")
        check("横排三个人格 tab", len(tabs) == 3, str(tabs))
        pg.screenshot(path="tmp/p1_tl_tabs.png")

        # ③ 竖排显示该人格的历史（先生应有 2 条）
        rows_now = pg.evaluate("""(()=>{const e=document.getElementById('tlBody');
          return e?[...e.querySelectorAll('.tl-row')].map(x=>x.textContent.replace(/\\s+/g,' ').trim().slice(0,32)):[];})()""")
        check("先生竖排 2 条历史", len(rows_now) == 2, str(rows_now))

        # ④ 切到「同伴」tab，历史随之切换
        pg.evaluate("""(()=>{const t=[...document.querySelectorAll('.tl-tab')].find(x=>x.dataset.k==='同伴');
          if(t) t.click();})()""")
        pg.wait_for_timeout(600)
        rows_b = pg.evaluate("""(()=>{const e=document.getElementById('tlBody');
          return e?[...e.querySelectorAll('.tl-row')].map(x=>x.textContent.replace(/\\s+/g,' ').trim().slice(0,30)):[];})()""")
        check("切 tab 后列表随之切换", len(rows_b) == 1, str(rows_b))
        pg.screenshot(path="tmp/p2_tl_buddy.png")

        # ⑤ 点一条历史能接上
        pg.evaluate("""(()=>{const r=document.querySelector('.tl-row[data-id]'); if(r) r.click();})()""")
        pg.wait_for_timeout(1800)
        resumed = pg.evaluate("(()=> (window.PH['同伴']||[]).length)()")
        check("点历史可接上", resumed >= 4, f"恢复 {resumed} 条")

        # ⑥ 新建对话不会丢历史
        before = pg.evaluate("loadArchive().length")
        pg.evaluate("newThread('同伴')")
        pg.wait_for_timeout(2200)
        after = pg.evaluate("loadArchive().length")
        check("新建对话后历史仍在", after >= before, f"{before} → {after}")
        check("新建后当前线程已清空重开", pg.evaluate("(window.PH['同伴']||[]).length") <= 2,
              f"当前 {(pg.evaluate('(window.PH[chr(39)+chr(39)]||[]).length') if False else pg.evaluate('(window.PH[\"同伴\"]||[]).length'))} 条")

        # ⑦ 刷新后历史仍在（localStorage 持久化）
        pg.reload()
        pg.wait_for_timeout(9000)
        after2 = pg.evaluate("loadArchive().length")
        check("刷新后历史仍在", after2 >= 3, f"归档 {after2} 条")

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        ctx.close(); b.close()

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"对话记录：{ok_n}/{len(rows)} 通过")
    for n2, ok, d in rows:
        if not ok:
            print(f"  失败: {n2} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
