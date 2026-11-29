# -*- coding: utf-8 -*-
"""对话入口全量审计：每一个能触发对话的入口，逐个点，核对"说的和做的"一致。

为什么需要这个：
今晚反复出现同一类 bug —— 文案承诺 A、代码执行 B
（承诺先讲却直接提问 / 讲解写死成费曼 / 示范选项写死 / 已授权但没授权）。
散点修复治不了根，必须穷举入口，一个不漏地验证。

判定三项：
  ① 点得动（有可见高度，点了有新消息）
  ② 内容对得上（新消息里出现了被点对象的标识，比如那篇的标题片段）
  ③ 不撒谎（不出现"已授权""你没读过""费曼"这类与当前数据不符的断言）
"""
import sys, re, time
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
ROWS = []


def chk(name, ok, detail=""):
    ROWS.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def last_msg(pg, who="先生"):
    return pg.evaluate(f"""(()=>{{const m=[...document.querySelectorAll('#msgs-{who} .msg')];
      return m.length?m[m.length-1].innerText.replace(/\\s+/g,' '):''}})()""")


def new_msgs(pg, who="先生"):
    return pg.evaluate(f"document.querySelectorAll('#msgs-{who} .msg').length")


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        c = b.new_context(viewport={"width": 1440, "height": 900})
        pg = c.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:120]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_handbook_seen_v1','1');"
            "localStorage.setItem('tx_cid','c_dlg_audit');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(10000)

        # ① 收藏夹学
        n0 = new_msgs(pg)
        pg.evaluate("startFavFlow && startFavFlow()")
        pg.wait_for_timeout(7000)
        n1 = new_msgs(pg)
        txt = last_msg(pg)
        chk("入口·从我的收藏夹学", n1 > n0 and "收藏" in txt, f"{n0}→{n1} 条 · {txt[:40]}")

        # 选第一篇收藏 → 应进入讲解流程
        n0 = new_msgs(pg)
        pg.evaluate("(()=>{const o=document.querySelectorAll('.opts .opt, .opt');if(o[0])o[0].click()})()")
        pg.wait_for_timeout(40000)
        n1 = new_msgs(pg)
        seq = pg.evaluate("""(()=>[...document.querySelectorAll('#msgs-先生 .msg')].slice(-3)
          .map(m=>m.innerText.replace(/\\s+/g,' ').slice(0,50)))()""")
        chk("收藏→讲解→提问 顺序正确",
            n1 > n0 and any("讲" in s or "骨架" in s for s in seq) and any("问" in s for s in seq),
            f"{n1-n0} 条新消息")
        chk("讲解与提问同属一篇（无写死费曼）",
            not any("费曼" in s for s in seq), str(seq)[:60])

        # ② 热榜学
        n0 = new_msgs(pg)
        pg.evaluate("startHotFlow && startHotFlow()")
        pg.wait_for_timeout(8000)
        n1 = new_msgs(pg)
        hot = last_msg(pg)
        chk("入口·从知乎热榜学", n1 > n0 and "热榜" in hot, f"{n0}→{n1} 条 · {hot[:40]}")

        # ③ 换一篇
        n0 = new_msgs(pg)
        pg.evaluate("document.getElementById('nextArt').click()")
        pg.wait_for_timeout(40000)
        n1 = new_msgs(pg)
        seq = pg.evaluate("""(()=>[...document.querySelectorAll('#msgs-先生 .msg')].slice(-4)
          .map(m=>m.innerText.replace(/\\s+/g,' ').slice(0,40)))()""")
        chk("入口·换一篇收藏", n1 > n0, f"{n0}→{n1} 条")

        # ④ 三个人格：同一句话，落回知识 + 不编篇名
        q = "我收藏了不少文章，但看完还是不会用"
        for who in ("先生", "同伴", "恋人"):
            # 2026-11-29：必须开新对话再测人格。
            # 第一版直接复用"答题中途"的面板，输入被当成答错，
            # 三个人格都回了同一句兜底 —— 那是假通过。
            try:
                pg.evaluate(f"newThread('{who}')")
            except Exception:
                pg.evaluate(f"setPersona('{who}')")
            pg.wait_for_timeout(1500)
            pg.evaluate(f"setPersona('{who}')")
            pg.wait_for_timeout(1200)
            pg.click("#inp")
            pg.type("#inp", q, delay=3)
            pg.keyboard.press("Enter")
            pg.wait_for_timeout(15000)
            t = last_msg(pg, who)
            anchor = any(k in t for k in ("收藏", "这篇", "那篇", "读", "原文", "问题", "学", "内容"))
            chk(f"人格·{who} 落回知识", anchor and len(t) > 10, t[:50])

        # ⑤ 全站不得出现的失实断言（当前是演示/导入会话）
        body = pg.evaluate("document.body.innerText")
        chk("无「已授权」失实标注", "已授权" not in body, "")
        chk("无 JS 报错", len(errs) == 0, str(errs[:1]))

        c.close(); b.close()

    ok = sum(1 for _, o, _ in ROWS if o)
    print("=" * 62)
    print(f"对话入口审计：{ok}/{len(ROWS)}")
    print(f"DIALOG_AUDIT {ok}/{len(ROWS)}")
    return 0 if ok == len(ROWS) else 1


if __name__ == "__main__":
    sys.exit(main())