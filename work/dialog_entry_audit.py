# -*- coding: utf-8 -*-
"""对话入口全量审计（隔离版）：每个入口用**全新页面**，互不污染。

第一版失败原因（记录在案）：所有入口共用一个页面，前一个流程的
答题状态 / 弹层 / 面板切换会污染后一个，导致 0→0 条消息的假失败。
现在每个 check 用完就关页面，状态从零开始。

判定：点得动 / 内容对得上 / 不撒谎（无"已授权"、无判卷反馈、无写死费曼）
"""
import sys
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ROWS = []


def chk(name, ok, detail=""):
    ROWS.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def fresh(browser, cid):
    c = browser.new_context(viewport={"width": 1440, "height": 900})
    pg = c.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:100]))
    pg.add_init_script(
        "localStorage.setItem('tx_guided','1');"
        "localStorage.setItem('tx_handbook_seen_v1','1');"
        f"localStorage.setItem('tx_cid','{cid}');")
    pg.goto(BASE + "/")
    pg.wait_for_timeout(9000)
    return c, pg, errs


def msgs(pg, who="先生"):
    return pg.evaluate(f"document.querySelectorAll('#msgs-{who} .msg').length")


def text(pg, who="先生"):
    return pg.evaluate(f"""(()=>{{const m=[...document.querySelectorAll('#msgs-{who} .msg')];
      return m.length?m[m.length-1].innerText.replace(/\\s+/g,' '):''}})()""")


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)

        # ① 从我的收藏夹学
        c, pg, errs = fresh(b, "c_a1")
        n0 = msgs(pg)
        pg.evaluate("startFavFlow()")
        pg.wait_for_timeout(7000)
        n1 = msgs(pg)
        t = text(pg)
        chk("入口·从我的收藏夹学", n1 > n0 and ("收藏" in t or "挑一篇" in t),
            f"{n0}→{n1} 条 · {t[:40]}")
        c.close()

        # ② 从知乎热榜学
        c, pg, errs = fresh(b, "c_a2")
        n0 = msgs(pg)
        pg.evaluate("startHotFlow()")
        pg.wait_for_timeout(9000)
        n1 = msgs(pg)
        t = text(pg)
        chk("入口·从知乎热榜学", n1 > n0 and "热榜" in t, f"{n0}→{n1} 条 · {t[:36]}")
        c.close()

        # ③ 换一篇收藏（应走完整讲解，不是直接提问）
        c, pg, errs = fresh(b, "c_a3")
        n0 = msgs(pg)
        pg.evaluate("document.getElementById('nextArt').click()")
        pg.wait_for_timeout(45000)
        n1 = msgs(pg)
        seq = pg.evaluate("""(()=>[...document.querySelectorAll('#msgs-先生 .msg')].slice(-4)
          .map(m=>m.innerText.replace(/\\s+/g,' ').slice(0,40)))()""")
        chk("入口·换一篇（先讲再问）",
            n1 > n0 and any("骨架" in s or "讲" in s for s in seq),
            f"{n1-n0} 条 · {seq[-2][:30] if len(seq)>1 else ''}")
        chk("换篇后无写死费曼", not any("费曼" in s for s in seq), str(seq)[:40])
        c.close()

        # ④ 三个人格自由对话（新页面 + 新对话）
        for who in ("先生", "同伴", "恋人"):
            c, pg, errs = fresh(b, "c_p_" + ("xs" if who=="先生" else ("tb" if who=="同伴" else "yr")))
            pg.evaluate(f"newThread('{who}')")
            pg.wait_for_timeout(1200)
            pg.evaluate(f"setPersona('{who}')")
            pg.wait_for_timeout(800)
            pg.click("#inp")
            pg.type("#inp", "我收藏了不少文章，但看完还是不会用", delay=3)
            pg.keyboard.press("Enter")
            pg.wait_for_timeout(15000)
            t = text(pg, who)
            # 判据修正：先生是"只问不答"的机制，一个针对用户处境的追问
            # 本身就是合格的（它不需要提到"收藏"这个词）。
            # 第一版只认关键词 → 把「你缺的是哪一步？」判成跑偏，属于假失败。
            anchor = (any(k in t for k in ("收藏", "这篇", "那篇", "读", "原文", "问题", "学", "用"))
                      or ("？" in t and len(t) > 12))
            # 2026-11-29：失败提示不能被当成"正常回复"——
            # 上一版把「刚才那条没发出去（网络好像断了）…点收藏夹挑一篇」
            # 里的"收藏"当成了落回知识，属于假通过。
            _fail_words = ("没发出去", "断了", "再试一次", "验证通过", "服务出错")
            not_judge = not any(k in t for k in _fail_words)
            chk(f"人格·{who} 自由对话正常", anchor and not_judge and len(t) > 10, t[:46])
            c.close()

        b.close()

    ok = sum(1 for _, o, _ in ROWS if o)
    print("=" * 62)
    print(f"对话入口审计（隔离）：{ok}/{len(ROWS)}")
    print(f"DIALOG_AUDIT {ok}/{len(ROWS)}")
    return 0 if ok == len(ROWS) else 1


if __name__ == "__main__":
    sys.exit(main())