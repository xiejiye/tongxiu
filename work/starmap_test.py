"""认知星图 —— 第三个完整交互体验（聊天 / 沉浸流 / 星图）

GitHub-inspired 设计证据：
调研 VisActor/VGraph(47★) 的 README，提炼三个核心能力：
  ① 多布局（layout on demand）  ② 富交互（节点点击/拖动）  ③ 图分析（枢纽识别）
本模块是自写实现，不是照抄代码。

断言验证的是这三条范式真的落地，而不是"有个 SVG 就过"。
"""
import os, sys, time
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"sm-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True)
    pg = b.new_page(viewport={"width":1440,"height":900})
    errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}');")
    pg.goto(BASE + "/")
    pg.wait_for_timeout(11000)
    pg.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}'}},body:'{{}}'}})")
    pg.wait_for_timeout(2000)
    pg.evaluate("restoreFromServer()")
    pg.wait_for_timeout(2000)

    # 首屏必须同时引导三套体验，不能把星图埋在侧栏（评委会错过）
    # ★ 开场压缩为 2 行后，「认知星图」是首屏的次入口 chip #fsStar（不是 span）
    pg.evaluate("""(()=>{
      const sp = document.getElementById('fsStar')
        || [...document.querySelectorAll('button')].find(x=>x.textContent.includes('认知星图'));
      if(sp) sp.click();
    })()""")
    pg.wait_for_timeout(1800)
    chk("首屏可直达星图",
        pg.evaluate("document.getElementById('starMap').classList.contains('show')"),
        "点开场白里的「认知星图」引导")
    pg.evaluate("closeStarMap()")
    pg.wait_for_timeout(300)

    pg.click("#btnStarMap")
    pg.wait_for_timeout(2200)
    st = pg.evaluate("""(()=>({
      shown:document.getElementById('starMap').classList.contains('show'),
      nodes:document.querySelectorAll('#smSvg .sm-node').length,
      edges:document.querySelectorAll('#smSvg path').length,
      hubs:[...document.querySelectorAll('#smSvg .sm-node')]
        .filter(n=>n.querySelector('circle').getAttribute('fill')==='var(--amber)').length,
      labels:[...document.querySelectorAll('#smSvg .sm-node text')].map(t=>t.textContent)
    }))()""")
    chk("星图能打开", st["shown"], f"显示={st['shown']}")
    chk("节点与连线齐全", st["nodes"] >= 10 and st["edges"] >= 10,
        f"{st['nodes']} 节点 / {st['edges']} 边")
    chk("枢纽技能被放大标色", st["hubs"] >= 2, f"{st['hubs']} 个枢纽（琥珀色）")
    chk("中心是用户自己", "你" in st["labels"], "有「你」节点")

    # VGraph 范式1：多布局
    before = pg.evaluate("""[...document.querySelectorAll('#smSvg .sm-node')]
      .map(n=>n.getAttribute('transform'))""")
    pg.click('.sm-layout[data-l="force"]')
    pg.wait_for_timeout(500)
    after = pg.evaluate("""[...document.querySelectorAll('#smSvg .sm-node')]
      .map(n=>n.getAttribute('transform'))""")
    chk("布局可切换", before != after, "环形 → 自由，节点位置改变")
    pg.click('.sm-layout[data-l="byDomain"]')
    pg.wait_for_timeout(400)
    chk("第三种布局可用", pg.locator("#smSvg .sm-node").count() >= 10, "分簇布局正常")

    # VGraph 范式2：节点交互（点击详情）
    hub = pg.locator("#smSvg .sm-node").filter(has_text="以教促学")
    if hub.count() == 0:
        hub = pg.locator("#smSvg .sm-node").nth(1)
    hub.first.click()
    pg.wait_for_timeout(500)
    det = pg.evaluate("document.getElementById('smDetail').innerText")
    chk("点击节点有详情", "枢纽技能" in det or "技能" in det, det[:70].replace(chr(10)," | "))

    # VGraph 范式2b：拖动节点
    pg.click('.sm-layout[data-l="radial"]')
    pg.wait_for_timeout(400)
    node = pg.locator("#smSvg .sm-node").nth(1)
    box = node.bounding_box()
    if box:
        pg.mouse.move(box["x"]+box["width"]/2, box["y"]+box["height"]/2)
        pg.mouse.down()
        pg.mouse.move(box["x"]+box["width"]/2+60, box["y"]+box["height"]/2+40, steps=5)
        pg.mouse.up()
        pg.wait_for_timeout(300)
        moved = node.get_attribute("transform")
        chk("节点可拖动", moved != before[1], f"transform={moved}")

    chk("零 JS 错误", len(errs)==0, f"{len(errs)} 个")
    pg.screenshot(path="tmp/shots/171_starmap_test.png")

    # 移动端星图：三个体验不能只在桌面端好看
    mp = b.new_context(viewport={"width":390,"height":844},
        has_touch=True, is_mobile=True).new_page()
    merr=[]; mp.on("pageerror", lambda e: merr.append(str(e)))
    mp.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}m');")
    mp.goto(BASE+"/"); mp.wait_for_timeout(10000)
    mp.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}m'}},body:'{{}}'}})")
    mp.wait_for_timeout(1500)
    mp.evaluate("restoreFromServer()"); mp.wait_for_timeout(1500)
    # ★ 三面板改造后 #msgs 不存在；开场压缩后「认知星图」改成了 #fsStar chip
    mp.evaluate("""(()=>{const s=document.getElementById('fsStar')
      || [...document.querySelectorAll('button')].find(x=>x.textContent.includes('认知星图'));
      if(s) s.click();})()""")
    mp.wait_for_timeout(1800)
    mr = mp.evaluate("""(()=>{const c=document.getElementById('smClose').getBoundingClientRect();
      return {shown:document.getElementById('starMap').classList.contains('show'),
        nodes:document.querySelectorAll('#smSvg .sm-node').length,
        closeOK:c.width>0&&c.top>=0&&c.right<=innerWidth,
        layouts:[...document.querySelectorAll('.sm-layout')].filter(b=>b.offsetWidth>0).length};})()""")
    chk("移动端星图可用", mr["shown"] and mr["nodes"]>=10 and mr["closeOK"] and mr["layouts"]==3,
        f"{mr['nodes']}节点/{mr['layouts']}布局/关闭可点={mr['closeOK']}")
    chk("移动端零 JS 错误", len(merr)==0, f"{len(merr)} 个")

    # 认知名片：按钮写"下载 PNG"就必须真下载 PNG（不是把 SVG 改名）
    import os as _os
    _dl = os.path.abspath("tmp/dl")
    _os.makedirs(_dl, exist_ok=True)
    _ctx = b.new_context(viewport={"width":1440,"height":900}, accept_downloads=True)
    dp = _ctx.new_page()
    derr=[]; dp.on("pageerror", lambda e: derr.append(str(e)))
    dp.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}card');")
    dp.goto(BASE+"/"); dp.wait_for_timeout(10000)
    dp.evaluate(f"fetch('/api/demo/seed',{{method:'POST',headers:{{'Content-Type':'application/json','X-Client-Id':'{CID}card'}},body:'{{}}'}})")
    dp.wait_for_timeout(1500)
    dp.evaluate("restoreFromServer()"); dp.wait_for_timeout(1500)
    # play5 S1 起「认知名片」收进侧栏「03 进阶工具」折叠区，先展开再点（入口仍可达）
    dp.evaluate("(()=>{const tb=document.getElementById('toolsBody'); if(tb && tb.style.display==='none') document.getElementById('toolsToggle')?.click();})()")
    dp.wait_for_timeout(400)
    dp.click("#btnCard"); dp.wait_for_timeout(2000)
    try:
        with dp.expect_download(timeout=20000) as _di:
            dp.click("#cardDownload")
        _d = _di.value
        _p = os.path.join(_dl, _d.suggested_filename)
        _d.save_as(_p)
        _sig = open(_p,"rb").read(8).hex()
        chk("名片下载真 PNG", _d.suggested_filename.endswith(".png") and _sig=="89504e470d0a1a0a",
            f"{_d.suggested_filename} · 签名 {_sig[:16]}")
        _hook = dp.evaluate("""(()=>{const s=document.getElementById('cardArt').querySelector('svg');
          return [...s.querySelectorAll('text')].map(t=>t.textContent).find(t=>t.includes('你的呢'))||'';})()""")
        chk("名片带传播钩子", "你的呢" in _hook and "以教促学" in _hook, _hook)
    except Exception as _e:
        chk("名片下载真 PNG", False, str(_e)[:60])
    chk("名片零 JS 错误", len(derr)==0, f"{len(derr)} 个")
    b.close()

print("=" * 62)
ok = sum(res)
print(f"认知星图：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
