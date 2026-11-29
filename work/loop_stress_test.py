"""高维沉迷回路 · 极限跑：连续 6 轮延伸→深读，验证不会在任何一轮断掉

用户要求：「给与跟之前看过的文章类似的延伸或相关更高维度的解读文章，
让读者颅内高潮一直看下去」「认知感觉持续升级的快感」

这里验证的是**回路本身**，不是单篇内容质量（extension_test 管那个）。
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"hd-{int(time.time())}"
res=[]
def chk(n, ok, d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")

with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True)
    pg=b.new_page(viewport={"width":1440,"height":900})
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
    pg.goto(BASE+"/")
    pg.wait_for_timeout(11000)
    pg.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}'}},body:'{{}}'}})")
    pg.wait_for_timeout(1800)
    pg.evaluate("restoreFromServer()")
    pg.wait_for_timeout(1800)

    # 走 3 轮：延伸 → 点第一条 → 继续延伸
    titles=[]
    lens=[]
    for rnd in range(6):
        # 层数只有 1..4，原来写 2+rnd 会请求第 5、6、7 层 → 前端拿不到延伸
        pg.evaluate(f"openExtensions({1 + rnd % 4})")
        # 2026-11-29：只等 2.5s 会在渲染完成前读到上一轮的卡片 →
        # 三轮标题相同，误判成"延伸方向不更新"。改为等占位文案消失。
        for _w in range(20):
            pg.wait_for_timeout(600)
            if pg.locator('#depthBody .ext-card').count() > 0:
                break
        cards=pg.locator("#depthBody .ext-card")
        n=cards.count()
        chk(f"第{rnd+1}轮延伸有方向", n>=2, f"{n} 个延伸方向")
        if n==0: break
        t=cards.first.get_attribute("data-title")
        hook=pg.evaluate("""(()=>{const c=document.querySelector('#depthBody .ext-card .hook');
          return c?c.textContent:'';})()""")
        titles.append(t)
        print(f"       → 「{t}」 hook: {hook[:42]}")
        cards.first.click()
        # 等深读完成
        for i in range(35):
            pg.wait_for_timeout(900)
            if pg.locator("#depthBody .depth-upset").count()>0: break
        insight=pg.evaluate("""(()=>{const e=document.querySelector('#depthBody .depth-insight');
          return e?e.textContent:'';})()""")
        chk(f"第{rnd+1}轮深读有洞察", len(insight)>80, f"{len(insight)}字")
        lens.append(len(insight))
        # 继续延伸按钮存在（回路没断）
        has=pg.locator("#dtExt").count()>0
        chk(f"第{rnd+1}轮回路未断", has, "有「继续延伸」" if has else "无出口")
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(300)

    # 每一轮的延伸标题应该不同（不是原地打转）
    chk("延伸方向持续更新", len(set(titles))==len(titles) and len(titles)>=2,
        f"{len(titles)} 轮标题各不相同: {[t[:12] for t in titles]}")
    chk("零 JS 错误", len(errs)==0, f"{len(errs)} 个")
    b.close()

print("="*62)
ok=sum(res)
print(f"高维沉迷回路：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
