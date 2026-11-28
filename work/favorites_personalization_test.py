# -*- coding: utf-8 -*-
"""每个用户收藏夹不一样 —— 沉浸流必须按当前用户知乎收藏夹生成

用户明确要求：「你的所有问答都要结合知乎平台的数据，要时刻紧扣知乎平台，
每个用户的收藏夹是不一样的你要注意」

这里验证：两个不同 profile 的用户，读同一套文章，沉浸流的偏好指纹屏不同。
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")

def get_stream(profile, cid):
    req=urllib.request.Request(BASE+"/api/demo/seed",
        data=json.dumps({"profile":profile}).encode(),
        headers={"Content-Type":"application/json","X-Client-Id":cid})
    json.load(urllib.request.urlopen(req,timeout=120))
    req=urllib.request.Request(BASE+"/api/immersion",headers={"X-Client-Id":cid})
    return json.load(urllib.request.urlopen(req,timeout=60))

print("="*62)
print("知乎收藏夹个性化 —— 每个用户不一样")
print("="*62)
ts=str(int(time.time()))
a=get_stream("two_weeks",f"favA-{ts}")
b=get_stream("market",f"favB-{ts}")
ta=[c for c in a["cards"] if c["kind"]=="taste"]
tb=[c for c in b["cards"] if c["kind"]=="taste"]
chk("学习向用户有偏好指纹屏", len(ta)==1, f"{len(ta)} 屏")
chk("商业向用户有偏好指纹屏", len(tb)==1, f"{len(tb)} 屏")
if ta and tb:
    chk("两用户收藏夹偏好不同", ta[0]["body"]!=tb[0]["body"],
        f"A:{ta[0]['body'][:24]} / B:{tb[0]['body'][:24]}")
    chk("偏好屏来自知乎收藏夹标签",
        "知识管理" in ta[0]["body"] and "商业运营" in tb[0]["body"],
        "A=知识管理 B=商业运营")
    chk("偏好屏紧扣知乎平台",
        "收藏夹" in ta[0]["body"] and "收藏夹" in tb[0]["body"],
        "两屏都点明知乎收藏夹")
# 开场屏也该用真实收藏数
op=a["cards"][0]
chk("开场用真实收藏数", "5 篇" in op["body"] and "知乎收藏夹" in op["body"],
    op["body"][:50])

# 前端一键切换入口：评委现场可演示"两个收藏夹不同"
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br=pw.chromium.launch(headless=True,
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pg=br.new_page(viewport={"width":1440,"height":900})
    cid=f"uitest-{int(time.time())}"
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{cid}');")
    pg.goto(BASE+"/"); pg.wait_for_timeout(11000)
    pg.evaluate(f"""fetch('/api/demo/seed',{{method:'POST',
      headers:{{'Content-Type':'application/json','X-Client-Id':'{cid}'}},body:'{{}}'}})""")
    pg.wait_for_timeout(1500); pg.evaluate("restoreFromServer()"); pg.wait_for_timeout(1500)
    pg.evaluate("openImmersion()"); pg.wait_for_timeout(1000)
    chk("有一键切换收藏夹入口",
        pg.locator("#immProfileSwitch").count()==1,
        "沉浸流底部换收藏夹按钮")
    pg.click("#immProfileSwitch"); pg.wait_for_timeout(2200)
    chk("切换后偏好屏真的变化",
        "商业运营" in pg.evaluate("document.getElementById('immStage').textContent"),
        "知识管理 → 商业运营")
    br.close()
print("="*62)
ok=sum(res)
print(f"收藏夹个性化：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
