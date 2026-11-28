# -*- coding: utf-8 -*-
"""收藏夹考古 —— 每个用户独有的知乎收藏时间长河

验证：从真实收藏夹 days_ago + tags 生成兴趣漂移叙事，
不同用户（不同收藏夹）得到不同的考古结果。
"""
import os,sys,time,json,urllib.request
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
def get(profile,cid):
    req=urllib.request.Request(BASE+"/api/demo/seed",
      data=json.dumps({"profile":profile}).encode(),
      headers={"Content-Type":"application/json","X-Client-Id":cid})
    json.load(urllib.request.urlopen(req,timeout=120))
    req=urllib.request.Request(BASE+"/api/favorites/archaeology",
      headers={"X-Client-Id":cid})
    return json.load(urllib.request.urlopen(req,timeout=60))

print("="*62); print("收藏夹考古"); print("="*62)
ts=int(time.time())
a=get("two_weeks",f"archA-{ts}")
b=get("market",f"archB-{ts}")
chk("考古API可用", a.get("ok") and b.get("ok"), f"A {a.get('count')} 篇 / B {b.get('count')} 篇")
chk("时间轴按时间排序", all(a["items"][i]["days"]>=a["items"][i+1]["days"]
    for i in range(len(a["items"])-1)), f"最久 {a['items'][0]['days']} 天前")
chk("有幽灵卡（未读完的旧收藏）", bool((a.get("ghost") or {}).get("title")),
    (a.get("ghost") or {}).get("title","")[:30])
chk("不同用户考古结果不同", a.get("story")!=b.get("story"),
    f"A漂移:{a.get('drift_new')} / B漂移:{b.get('drift_new')}")
chk("叙事紧扣知乎收藏", "收藏" in (a.get("story") or ""), (a.get("story") or "")[:48])
# 前端
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br=pw.chromium.launch(headless=True,
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pg=br.new_page(viewport={"width":1440,"height":900})
    cid=f"archui-{ts}"
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{cid}');")
    pg.goto(BASE+"/"); pg.wait_for_timeout(11000)
    pg.evaluate(f"""fetch('/api/demo/seed',{{method:'POST',
      headers:{{'Content-Type':'application/json','X-Client-Id':'{cid}'}},body:'{{}}'}})""")
    pg.wait_for_timeout(1500); pg.evaluate("restoreFromServer()"); pg.wait_for_timeout(1500)
    pg.evaluate("openFavoritesArchaeology()"); pg.wait_for_timeout(1000)
    n=pg.locator(".arch-item").count()
    chk("前端时间轴渲染", n>=3, f"{n} 个时间节点")
    br.close()
print("="*62); ok=sum(res)
print(f"收藏夹考古：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
