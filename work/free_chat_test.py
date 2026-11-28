# -*- coding: utf-8 -*-
"""自由对话回归测试 —— 用户随便说一句，人格必须真的回。

这是 2026-11-28 用户实测踩到的最严重缺陷：
一进来打「你好」，界面毫无反应，看起来像"三个人格根本没接大模型"。
根因两处：① 输入框默认 disabled；② send() 只有 light/stance/heavy 三个分支，
其他状态直接落空。两处都修了，这里固化住。
"""
import sys, time
if hasattr(sys.stdout,'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    CID = f"fc-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.add_init_script(
            f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(13000)

        # ① 开场输入框就必须可用（不用先选文章）
        dis = pg.evaluate("document.getElementById('inp').disabled")
        check("开场输入框可用", dis is False, f"disabled={dis}")

        # ② 三种人格下发一句话，都必须真的回
        for who in ("先生", "同伴", "恋人"):
            pg.evaluate(f"setPersona('{who}')")
            pg.wait_for_timeout(2500)
            n0 = pg.evaluate("""(()=>{const e=document.getElementById('msgs-'+document.documentElement.dataset.persona);return e?e.querySelectorAll('.msg').length:0;})()""")
            try:
                pg.click("#inp", timeout=6000)
                pg.keyboard.type("你好")
                pg.keyboard.press("Enter")
            except Exception as e:
                check(f"{who} 能发消息", False, str(e)[:50])
                continue
            # 等真正的回复——必须排除"在想…/我看看…/嗯，我在听…"这类占位
            # （第一版判据太松，把"我看看…"当成回复，结果输入框还没 unlock 就判 FAIL）
            _holders = ("在想", "我看看", "我在听", "正在", "没接住")
            txt = ""
            for _ in range(60):
                pg.wait_for_timeout(1500)
                txt = pg.evaluate("""(()=>{
                  const e=document.getElementById('msgs-'+document.documentElement.dataset.persona);
                  const ms=e?[...e.querySelectorAll('.msg')]:[];
                  return (ms[ms.length-1]?.textContent||'').trim();
                })()""")
                body = txt
                for junk in ("先生", "同伴", "阿修", "月见", "恋人", "🔊"):
                    body = body.replace(junk, "")
                body = "".join(c for c in body if not c.isdigit() and c not in ": ·")
                if len(body.strip()) > 8 and not any(h in body for h in _holders):
                    break
            n1 = pg.evaluate("""(()=>{const e=document.getElementById('msgs-'+document.documentElement.dataset.persona);return e?e.querySelectorAll('.msg').length:0;})()""")
            body = txt
            for junk in ("先生", "同伴", "阿修", "月见", "恋人", "🔊"):
                body = body.replace(junk, "")
            body = "".join(c for c in body if not c.isdigit() and c not in ": ·")
            check(f"{who} 收到真实回复", n1 > n0 and len(body.strip()) > 8,
                  f"消息 {n0}→{n1} 回复={body.strip()[:46]!r}")

        # ③ 回复完输入框还能继续用（等最后一个 freeChat 真正结尾）
        for _ in range(20):
            if not pg.evaluate("document.getElementById('inp').disabled"):
                break
            pg.wait_for_timeout(1000)
        again = pg.evaluate("document.getElementById('inp').disabled")
        check("回复后可继续输入", again is False, f"disabled={again}")

        # ④ 不能有 JS 报错
        check("无 JS 报错", len(errs) == 0, str(errs[:1]))

        b.close()

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"自由对话测试：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
