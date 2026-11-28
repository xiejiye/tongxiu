# -*- coding: utf-8 -*-
"""同一套 UI，两个收藏夹不同的用户，看到的内容必须不同。

之前只验了 API 层差异化（画像/沉浸流返回不同）；
这套验**界面上真的不一样** —— 评委看到的是 DOM，不是 JSON。
"""
import sys
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
ROWS = []


def check(n, ok, d=""):
    ROWS.append((n, ok, d))
    print(f"[{'PASS' if ok else 'FAIL'}] {n} | {d}")


USER_A = {
    "name": "用户A 考研",
    "favs": [
        {"title": "考研数学怎么复习才不白费时间？", "url": "https://www.zhihu.com/question/1001",
         "type": "answer", "days_ago": 12, "read_pct": 0},
        {"title": "英语单词到底该怎么背才记得住", "url": "https://www.zhihu.com/question/1002",
         "type": "answer", "days_ago": 30, "read_pct": 0},
        {"title": "大学四年该怎么规划", "url": "https://www.zhihu.com/question/1005",
         "type": "answer", "days_ago": 90, "read_pct": 0},
        {"title": "普通家庭的孩子怎么往上走", "url": "https://www.zhihu.com/question/1006",
         "type": "answer", "days_ago": 400, "read_pct": 0},
    ],
}
USER_B = {
    "name": "用户B 创业",
    "favs": [
        {"title": "普通人怎么判断一个生意能不能做", "url": "https://www.zhihu.com/question/2001",
         "type": "answer", "days_ago": 8, "read_pct": 0},
        {"title": "为什么奶茶店倒闭率这么高", "url": "https://www.zhihu.com/question/2002",
         "type": "answer", "days_ago": 20, "read_pct": 10},
        {"title": "加盟和自营到底哪个更坑", "url": "https://www.zhihu.com/question/2003",
         "type": "answer", "days_ago": 33, "read_pct": 0},
        {"title": "小生意怎么和连锁品牌竞争", "url": "https://www.zhihu.com/question/2006",
         "type": "answer", "days_ago": 300, "read_pct": 0},
    ],
}


def probe(browser, cid, user):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.add_init_script(
        f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{cid}');")
    # 准备数据（走同一接口，保证公平）
    pg.goto(BASE + "/")
    pg.wait_for_timeout(6000)
    pg.evaluate("""async (u)=>{ await api('/api/zhihu/import-favorites',
        {method:'POST', body: JSON.stringify({favorites:u.favs, user:{name:u.name}})}); }""",
        {"favs": user["favs"], "name": user["name"]})
    pg.reload()
    pg.wait_for_timeout(9000)
    strip = pg.evaluate("(()=>{const e=document.getElementById('profileStrip');"
                       "return e?(e.innerText||'').replace(/\\s+/g,' ').trim():''})()")
    pg.evaluate("openImmersion(true)")
    pg.wait_for_timeout(6000)
    taste = pg.evaluate("""(()=>{const c=[...document.querySelectorAll('#immStage .imm-card')]
        .find(x=>x.getAttribute('data-kind')==='taste');
        return c?(c.innerText||'').replace(/\\s+/g,' ').trim():'';})()""")
    fin = pg.evaluate("""(()=>{const c=[...document.querySelectorAll('#immStage .imm-card')]
        .find(x=>x.getAttribute('data-kind')==='finale');
        return c?(c.innerText||'').replace(/\\s+/g,' ').trim():'';})()""")
    ctx.close()
    return {"strip": strip, "taste": taste, "finale": fin}


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        A = probe(b, "uiperA-1", USER_A)
        B = probe(b, "uiperB-1", USER_B)
        b.close()

    print("\nA 画像条:", A["strip"][:110])
    print("B 画像条:", B["strip"][:110])
    print("\nA taste:", A["taste"][:110])
    print("B taste:", B["taste"][:110])
    print("\nA finale:", A["finale"][:110])
    print("B finale:", B["finale"][:110])

    check("两人画像条不同", A["strip"] != B["strip"] and len(A["strip"]) > 10,
          f"A {len(A['strip'])} 字 / B {len(B['strip'])} 字")
    check("画像条含各自话题",
          ("教育" in A["strip"]) and ("商业" in B["strip"] or "职场" in B["strip"]),
          f"A 教育={'教育' in A['strip']} · B 商业={'商业' in B['strip']}")
    check("两人 taste 屏文字不同", A["taste"] != B["taste"] and len(A["taste"]) > 10,
          f"A {len(A['taste'])} 字 / B {len(B['taste'])} 字")
    check("两人 finale 点名不同文章", A["finale"] != B["finale"] and len(A["finale"]) > 10,
          f"A {(A['finale'][:26])} / B {(B['finale'][:26])}")

    ok = sum(1 for _, o, _ in ROWS if o)
    print("=" * 62)
    print(f"界面差异化：{ok}/{len(ROWS)} 通过")
    for n, o, d in ROWS:
        if not o:
            print(f"  失败: {n} — {d}")
    return 0 if ok == len(ROWS) else 1


if __name__ == "__main__":
    sys.exit(main())