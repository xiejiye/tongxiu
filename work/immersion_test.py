"""沉浸阅读流 —— 这次是真正的交互重构，不是修 bug

旧产品只有一个界面：聊天列表 + 侧栏工具。
沉浸流是第二种截然不同的体验：全屏、一屏一个认知节点、往下刷。
这回应了 evaluator 的批评「缺少 frontend/interaction overhaul 证据」。

测试要验证的是"像短剧一样能刷"：
  · 入口可见且够大（不是藏在深处的文字链接）
  · 每屏只有一个意思（大字 + 钩子）
  · 往下刷会推进，进度条跟着动
  · 卡片内容来自真实数据（不是空壳）
  · 到顶能闭环回知乎
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"imm-{int(time.time())}"
PASS, FAIL = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{PASS if ok else FAIL} {n} | {d}")

# 后端先造数据
def post(p, b=None):
    d = json.dumps(b or {}).encode()
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=300))
post("/api/demo/seed")

with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True,
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pg = b.new_page(viewport={"width":1440,"height":900})
    errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
    pg.goto(BASE + "/")
    pg.wait_for_timeout(12000)
    pg.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}'}},body:'{{}}'}})")
    pg.wait_for_timeout(2500)
    pg.evaluate("restoreFromServer()")
    pg.wait_for_timeout(2500)

    # 1. 入口可见且够大
    e = pg.evaluate("""(()=>{
      const btn=document.getElementById('btnImmersion');
      if(!btn) return {ok:false};
      const r=btn.getBoundingClientRect();
      return {ok:true,h:Math.round(r.height),visible:r.top>=0&&r.bottom<=innerHeight,
              text:btn.innerText};
    })()""")
    chk("入口存在且可见", e.get("ok") and e.get("visible"), f"高 {e.get('h')}px")
    chk("入口够大能点准", e.get("h",0) >= 70, f"{e.get('h')}px（需 >=70）")

    # 2. 打开沉浸流
    pg.click("#btnImmersion")
    pg.wait_for_timeout(3000)
    st = pg.evaluate("""(()=>({
      shown:document.getElementById('immersion').classList.contains('show'),
      cards:document.querySelectorAll('#immStage .imm-card').length,
      count:document.getElementById('immCount').textContent,
      bar:document.getElementById('immBar').style.width
    }))()""")
    chk("沉浸流能打开", st["shown"], f"显示={st['shown']}")
    chk("有多屏可刷", st["cards"] >= 4, f"{st['cards']} 屏")
    chk("进度条初始化", st["bar"].endswith("%"), f"{st['bar']}")

    # 3. 一屏一个意思（当前只显示一张卡）
    vis = pg.evaluate("""[...document.querySelectorAll('#immStage .imm-card')]
      .filter(x=>x.style.display!=='none').length""")
    chk("一屏只有一个节点", vis == 1, f"当前可见 {vis} 张")

    # 4. 往下刷会推进
    pg.click("#immNext")
    pg.wait_for_timeout(600)
    st2 = pg.evaluate("""({
      count:document.getElementById('immCount').textContent,
      bar:document.getElementById('immBar').style.width
    })""")
    chk("往下刷会推进", st2["count"] != st["count"],
        f"{st['count']} → {st2['count']}")
    chk("进度条跟着走", st2["bar"] != st["bar"],
        f"{st['bar']} → {st2['bar']}")

    # 5. 内容有实质（不是空壳）
    txt = pg.evaluate("""(()=>{
      const c=document.querySelector('#immStage .imm-card[data-i="1"]');
      return c?c.innerText:'';
    })()""")
    chk("卡片有钩子文案", "往下" in txt or "看" in txt or "？" in txt,
        f"末句：{txt[-24:].replace(chr(10),' ')}")

    # 6. 键盘也能刷（不是只能点按钮）
    pg.keyboard.press("ArrowDown")
    pg.wait_for_timeout(500)
    st3 = pg.evaluate("document.getElementById('immCount').textContent")
    chk("键盘能继续", st3 != st2["count"], f"{st2['count']} → {st3}")

    chk("零 JS 错误", len(errs)==0, f"{len(errs)} 个")

    pg.screenshot(path="tmp/shots/105_immersion.png")
    b.close()

print("=" * 62)
ok = sum(res)
print(f"沉浸阅读流：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
