# -*- coding: utf-8 -*-
"""演示控制台 —— 8 个体验一张地图，评委自己控制节奏

不自动播放（太长且失去探索感），而是 Frigade checklist 完整形态：
每张卡一句话讲清为什么值得看 + 点击直达。
"""
import os,sys,time
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
from playwright.sync_api import sync_playwright
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
CID=f"dc-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True,
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pg=b.new_page(viewport={"width":1440,"height":900})
    errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
    pg.goto(BASE+"/"); pg.wait_for_timeout(11000)
    pg.evaluate(f"""fetch('/api/demo/seed',{{method:'POST',
      headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}'}},body:'{{}}'}})""")
    pg.wait_for_timeout(1500); pg.evaluate("restoreFromServer()"); pg.wait_for_timeout(1500)
    pg.click("#btnConsole"); pg.wait_for_timeout(400)
    n=pg.locator(".console-card").count()
    chk("控制台8张卡", n==8, f"{n} 张")
    titles=[pg.locator(".console-card .cc-title").nth(i).inner_text() for i in range(n)]
    need=["开场四幕","三个人格","沉浸流","认知星图","顿悟碰撞","第五层","收藏夹考古","权威答主"]
    chk("覆盖全部体验", all(any(k in t for t in titles) for k in need), str(titles[:4]))
    # 点击直达（星图）
    pg.locator(".console-card").nth(3).click(); pg.wait_for_timeout(1500)
    chk("卡片直达体验",
        pg.evaluate("document.getElementById('starMap').classList.contains('show')"),
        "点第4张 → 认知星图打开")
    chk("打开后自动收起控制台",
        not pg.evaluate("document.getElementById('demoConsole').classList.contains('show')"),
        "不遮挡体验")
    chk("零 JS 错误", len(errs)==0, f"{len(errs)} 个")
    b.close()
print("="*62); ok=sum(res)
print(f"演示控制台：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
