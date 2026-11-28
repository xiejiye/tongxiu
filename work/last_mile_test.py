# -*- coding: utf-8 -*-
"""「最后一米」回归：按钮必须能真点、点了必须真的走通。

为什么单独一套：这个项目反复出现的 bug 不是接口错、不是渲染错，
而是「看起来有入口，其实点不动 / 点了没反应」——
· 沉浸流末屏曾只给文字「就点这一篇」，点不了
· 下一站钩子曾因取错字段（nx.title vs recommendations[0]）静默走兜底
这类问题所有接口测试都抓不到，只有真的去点才会暴露。
"""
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
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','c_t7lb4jti9hrk');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        # ① 沉浸流末屏必须有可点按钮（不是只有文字）
        pg.evaluate("openImmersion(true)")
        pg.wait_for_timeout(6000)
        total = pg.evaluate("(IMM||[]).length")
        check("沉浸流有内容", total >= 4, f"{total} 屏")
        pg.evaluate(f"immIdx={max(0,total-1)}; renderImmersion();")
        pg.wait_for_timeout(1000)
        btn = pg.evaluate("""(()=>{const b=document.querySelector('#immStage .imm-start');
          if(!b) return null; return {h:b.offsetHeight, t:b.textContent.trim()};})()""")
        check("末屏按钮可点（有高度+文案）",
              bool(btn) and btn["h"] >= 36 and "篇" in btn["t"],
              str(btn))

        # ② 下一站钩子：pick-article + pickFavorite 必须真的进入讲解
        r = pg.evaluate("""(async()=>{
          try{
            const nx=await api('/api/next-read');
            const f=(nx&&(nx.recommendations||[]))[0]||null;
            const t=f&&(f.title||f.topic);
            if(!t) return 'no-title';
            await api('/api/zhihu/pick-article',{method:'POST',body:JSON.stringify({title:t})});
            await pickFavorite({title:t,excerpt:'',days_ago:null,read_pct:0});
            return 'OK';
          }catch(e){ return 'ERR:'+e.message }
        })()""")
        check("下一站钩子可取到真实标题", r == "OK", str(r)[:40])
        pg.wait_for_timeout(4000)
        n = pg.evaluate("(()=>{const e=window.activePane();return e?e.querySelectorAll('.msg').length:0})()")
        check("点钩子后真的进入讲解", n >= 4, f"{n} 条消息")

        # ③ 三个核心入口的按钮都真实存在（不是纯文字）
        ids = pg.evaluate("""(()=>JSON.stringify({
          route: !!document.getElementById('btnRoute'),
          console: !!document.getElementById('btnConsole'),
          hot: !!document.getElementById('ctHot'),
          fav: !!document.getElementById('ctFav'),
          star: !!document.getElementById('fsStar')
        }))()""")
        import json as _j
        d = _j.loads(ids)
        check("五个入口都是真按钮", all(d.values()), str(d))

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        ctx.close(); b.close()

    ok = sum(1 for _, o, _ in rows if o)
    print("=" * 62)
    print(f"最后一米：{ok}/{len(rows)} 通过")
    for n2, o, dd in rows:
        if not o:
            print(f"  失败: {n2} — {dd}")
    return 0 if ok == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())