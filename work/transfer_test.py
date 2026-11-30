"""第五层：范式迁移挑战 —— 四层读完后的真正升级

用户要「认知感觉持续升级」「一直看下去」。四层是深度单位不是终点。
这里验证：把结构搬到新领域、当场做题、程序判卷——零模型调用。

特别锁住一个静默退化：挑战入口的 onclick 曾被异步的"下一篇推荐"
覆盖 body.innerHTML 冲掉——界面在、点了没反应。
"""
import os, sys, time, json
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
from playwright.sync_api import sync_playwright

BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
CID=f"tr-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")

with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True)
    pg=b.new_page(viewport={"width":1440,"height":900})
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
    pg.goto(BASE+"/"); pg.wait_for_timeout(10000)
    pg.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}'}},body:'{{}}'}})")
    pg.wait_for_timeout(1600); pg.evaluate("restoreFromServer()"); pg.wait_for_timeout(1600)

    pg.evaluate("showNextStops()"); pg.wait_for_timeout(2200)
    chk("第五层挑战入口存在", pg.locator("#btnTransfer").count()>0,
        "LEVEL 5 · 范式迁移")

    # ★ 关键：等异步推荐加载完再点——测的就是绑定没被覆盖冲掉
    pg.click("#btnTransfer"); pg.wait_for_timeout(1200)
    scene=pg.evaluate("(document.querySelector('.tc-scene')||{}).innerText||''")
    chk("挑战真的能点开", len(scene)>20, f"情境 {len(scene)}字: {scene[:34]}")

    opts=pg.locator(".tc-opt").count()
    chk("三个选项", opts==3, f"{opts} 个选项")
    # ★ 用户要求：所有问答紧扣知乎平台——挑战题必须有"回到知乎"的落点
    hook=pg.evaluate("(document.querySelector('.tc-zhihu')||{}).textContent||''")
    chk("挑战紧扣知乎平台", "知乎" in hook and "收藏" in hook,
        hook[:48])

    # 答一题，验证判卷 + 正确答案高亮 + 解释
    pg.locator(".tc-opt").first.click(); pg.wait_for_timeout(800)
    why=pg.evaluate("(document.querySelector('.tc-why')||{}).innerText||''")
    marked=pg.locator(".tc-opt.right").count()
    chk("当场判卷有解释", len(why)>20, why[:56].replace(chr(10)," "))
    chk("正确答案被高亮", marked>=1, f"{marked} 个绿色标记")

    # 能进下一题（回路未断）
    nxt=pg.locator(".ladder-go.act-main").count()
    chk("挑战回路未断", nxt>0, "有「下一题」出口")

    # 进阶题库：答对基础题后解锁更难的组合题
    import json as _j, urllib.request as _u
    def _ch(lv):
        r=_u.urlopen(_u.Request(f"{BASE}/api/transfer/challenge?idx=0&level={lv}",
          headers={"X-Client-Id":CID}),timeout=60)
        return _j.load(r)
    b0=_ch(0); b1=_ch(1)
    chk("进阶题解锁不同领域", b0["domain"]!=b1["domain"] and b1["level"]==1,
        f"基础[{b0['domain']}] → 进阶[{b1['domain']}]")

    # 解锁状态持久化：连对 3 题后刷新（新请求同 CID）仍解锁
    def _post(path, obj):
        req=_u.Request(BASE+path,data=_j.dumps(obj).encode(),
          headers={"Content-Type":"application/json","X-Client-Id":CID})
        return _j.load(_u.urlopen(req,timeout=60))
    _u2=f"{CID}persist"
    _post("/api/demo/seed", {})
    for _i in range(3):
        _q=json.load(_u.urlopen(_u.Request(BASE+f"/api/transfer/challenge?idx={_i}&level=0",
          headers={"X-Client-Id":CID}),timeout=60))
        _post("/api/transfer/check",{"idx":_i,"choice":1,"level":0})
    _after=_u.urlopen(_u.Request(BASE+"/api/transfer/challenge?idx=0",
      headers={"X-Client-Id":CID}),timeout=60)
    _after=json.load(_after)
    chk("解锁状态跨刷新保留", _after.get("unlocked") is True,
        f"unlocked={_after.get('unlocked')} · 连对3题后模拟刷新")

    # 成绩回流到认知名片：两套体验打通
    pg.evaluate("document.getElementById('depthClose').click()")
    pg.wait_for_timeout(300)
    # play5 S1 起「认知名片」收进侧栏「03 进阶工具」折叠区，先展开再点（入口仍可达）
    pg.evaluate("(()=>{const tb=document.getElementById('toolsBody'); if(tb && tb.style.display==='none') document.getElementById('toolsToggle')?.click();})()")
    pg.wait_for_timeout(400)
    pg.click("#btnCard"); pg.wait_for_timeout(2000)
    card=pg.evaluate("""[...document.querySelectorAll('#cardArt text')]
      .map(t=>t.textContent).filter(t=>t.includes('范式迁移'))""")
    chk("成绩回流到认知名片", len(card)>0 and "题答对" in card[0],
        card[0] if card else "名片没有迁移成绩")

    chk("零 JS 错误", len(errs)==0, f"{len(errs)} 个")
    b.close()

print("="*62)
ok=sum(res)
print(f"范式迁移挑战：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
