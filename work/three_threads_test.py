# -*- coding: utf-8 -*-
"""三条独立对话线回归测试

2026-11-28 用户要求：「三种人格之间应该是独立的，需要三个聊天界面
而不是挤在一个」。

旧结构：所有消息写进同一个 .msgs，切人格后三条对话混在一条时间线里，
像一个人在自言自语换嗓音。
新结构：三个人格各有一个独立面板 + 独立上下文历史和独立模型记忆。
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CID = "c_t7lb4jti9hrk"          # 用户真实会话（197 篇收藏）
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:140]))
        pg.add_init_script(
            f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(13000)
        for _ in range(3):
            pg.evaluate("(()=>{const s=document.getElementById('spSkip'); if(s&&s.offsetHeight>0)s.click();})()")
            pg.wait_for_timeout(1200)
        # 等开场跑完、输入框真的可用（不是固定睡几秒就点）
        for _ in range(30):
            if not pg.evaluate("document.getElementById('inp')?.disabled ?? true"):
                break
            pg.wait_for_timeout(1000)
        pg.wait_for_timeout(1500)

        def counts():
            return pg.evaluate("""(()=>{const o={};
              ['先生','同伴','恋人'].forEach(k=>{
                const e=document.getElementById('msgs-'+k);
                o[k]={n:e?e.querySelectorAll('.msg').length:0,
                      vis:e?e.style.display!=='none':false};});
              return o;})()""")

        c0 = counts()
        check("三个面板都存在", all(k in c0 for k in ('先生', '同伴', '恋人')), str(c0))
        check("初始只见先生", c0['先生']['vis'] and not c0['同伴']['vis'] and not c0['恋人']['vis'],
              str({k: v['vis'] for k, v in c0.items()}))

        # 跟先生说一句，拿到真实回复
        n0 = c0['先生']['n']
        pg.click("#inp")
        pg.keyboard.type("我最近在想该不该换方向")
        pg.keyboard.press("Enter")
        got = ""
        for _ in range(30):
            pg.wait_for_timeout(1500)
            got = pg.evaluate("""(()=>{const e=document.getElementById('msgs-先生');
              const ms=[...e.querySelectorAll('.msg')];
              return (ms[ms.length-1]?.textContent||'').trim();})()""")
            body = "".join(c for c in got if not c.isdigit() and c not in ": ·")
            if len(body) > 18 and '在想' not in body and '正在' not in body:
                break
        c1 = counts()
        check("先生线程增长", c1['先生']['n'] >= n0 + 2, f"{n0}→{c1['先生']['n']}")
        check("同伴恋人未被写入", c1['同伴']['n'] == c0['同伴']['n']
              and c1['恋人']['n'] == c0['恋人']['n'],
              f"同伴={c1['同伴']['n']} 恋人={c1['恋人']['n']}")

        # 切同伴：应出现自己的面板，且先生被隐藏但内容保留
        pg.evaluate("setPersona('同伴')")
        pg.wait_for_timeout(4000)
        c2 = counts()
        check("切同伴后可见", c2['同伴']['vis'] and not c2['先生']['vis'],
              str({k: v['vis'] for k, v in c2.items()}))
        check("先生历史仍保留", c2['先生']['n'] == c1['先生']['n'],
              f"先生 {c1['先生']['n']}→{c2['先生']['n']}")
        check("同伴有自己的开场", c2['同伴']['n'] >= 1, f"同伴={c2['同伴']['n']}")

        # 切回先生：内容完整回来
        pg.evaluate("setPersona('先生')")
        pg.wait_for_timeout(2000)
        c3 = counts()
        check("切回先生内容完整", c3['先生']['n'] == c1['先生']['n'] and c3['先生']['vis'],
              f"{c3['先生']['n']} 条, vis={c3['先生']['vis']}")

        # 线程标签跟着换
        lbl = pg.evaluate("document.getElementById('threadBar')?.textContent || ''")
        check("线程标签指向先生", '先生' in lbl, lbl.strip()[:40])

        # 三份上下文必须真的隔离：先生有记录，且同伴/恋人里不能出现先生的原话
        ph = pg.evaluate("""(()=>{
          const S=(window.PH&&PH['先生'])||[], B=(window.PH&&PH['同伴'])||[],
                L=(window.PH&&PH['恋人'])||[];
          const st=S.map(m=>m.content).join('|');
          const bt=B.map(m=>m.content).join('|');
          const lt=L.map(m=>m.content).join('|');
          return {s:S.length, b:B.length, l:L.length,
                  leaked_s_to_b: st.includes('该不该换方向') && bt.includes('该不该换方向'),
                  leaked_s_to_l: st.includes('该不该换方向') && lt.includes('该不该换方向')};
        })()""")
        check("先生上下文有记录", ph['s'] >= 2, f"条数={ph['s']}")
        check("上下文不串台", (not ph['leaked_s_to_b']) and (not ph['leaked_s_to_l']),
              f"先生→同伴泄漏={ph['leaked_s_to_b']} 先生→恋人泄漏={ph['leaked_s_to_l']}")

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        b.close()

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"三条独立对话线：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
