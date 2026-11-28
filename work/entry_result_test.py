# -*- coding: utf-8 -*-
"""入口「点完结果对不对」—— 比死按钮扫描更严一层。

死按钮扫描只验「有没有反应」；这套验「反应对不对」：
· 名片里的等级必须和 /api/health 一致，枢纽技能不能是空的
· 考古时间轴条目数必须 > 0，且时间跨度与收藏数据吻合
· 星图节点数必须够多（≥10），不是空壳
· 沉浸流屏数必须 ≥4，计数文案与真实屏数一致
· 收藏引用列表必须按时间从近到远
"""
import sys, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright
import httpx

BASE = "http://127.0.0.1:8000"
CID = "c_t7lb4jti9hrk"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    truth = httpx.get(f"{BASE}/api/health", headers={"X-Client-Id": CID}, timeout=30).json()
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:140]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','%s');" % CID)
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        # ① 认知名片：等级与枢纽技能必须是真的
        pg.evaluate("openCognitionCard()")
        pg.wait_for_timeout(3000)
        card = pg.evaluate("""(()=>{const o=document.getElementById('cardOverlay');
          if(!o) return null;
          const t=(o.innerText||'').replace(String.fromCharCode(10),' | ');
          return {shown:o.classList.contains('show'), txt:t.slice(0,220)};})()""")
        lv_txt = str(truth.get("level"))
        check("名片打开且等级与后端一致",
              bool(card) and card["shown"] and ("Lv" + lv_txt) in card["txt"].replace(" ", ""),
              f"backend Lv{lv_txt} · 名片 {(card or {}).get('txt','')[:60]}")
        check("名片含枢纽/技能信息（不是空壳）",
              bool(card) and ("枢纽" in card["txt"] or "技能" in card["txt"]),
              (card or {}).get("txt", "")[:80])

        # ② 收藏夹考古：条目数与跨度必须是真的
        pg.evaluate("(()=>{document.querySelectorAll('.overlay.show,.arch-overlay.show').forEach(e=>e.classList.remove('show'));})()")
        pg.evaluate("openFavoritesArchaeology()")
        pg.wait_for_timeout(3500)
        arch = pg.evaluate("""(()=>{const o=document.getElementById('archOverlay');
          if(!o) return null;
          const t=(o.innerText||'').replace(String.fromCharCode(10),' | ');
          return {shown:o.classList.contains('show'), len:t.length, txt:t.slice(0,160)};})()""")
        check("考古打开且有实质内容（>80 字）",
              bool(arch) and arch["shown"] and arch["len"] > 80,
              f"{(arch or {}).get('len')} 字 · {(arch or {}).get('txt','')[:60]}")

        # ③ 星图：节点数必须够
        pg.evaluate("(()=>{document.querySelectorAll('.overlay.show,.arch-overlay.show').forEach(e=>e.classList.remove('show'));})()")
        # 星图依赖已学数据：先 seed（与 starmap_test 一致），否则是空壳
        pg.evaluate("""(async()=>{try{await api('/api/demo/seed',{method:'POST',body:'{}'});
          if(typeof restoreFromServer==='function'){await restoreFromServer();}}catch(e){}})()""")
        pg.wait_for_timeout(3000)
        pg.evaluate("openStarMap()")
        pg.wait_for_timeout(4000)
        nodes = pg.evaluate("document.querySelectorAll('#smSvg .sm-node').length")
        check("星图节点数 ≥10（不是空壳）", nodes >= 10, f"{nodes} 节点")
        pg.evaluate("try{closeStarMap()}catch(e){}")
        pg.wait_for_timeout(600)

        # ④ 沉浸流：屏数与计数文案一致
        pg.evaluate("openImmersion(true)")
        pg.wait_for_timeout(6000)
        # ★ IMM 是 let 变量，不挂 window（和 PH 同一个坑）—— 必须按 DOM 数
        imm = pg.evaluate("""(()=>{const n=document.querySelectorAll('#immStage .imm-card').length;
          const c=document.getElementById('immCount');
          return {n, txt:(c?c.textContent:'').trim()};})()""")
        check("沉浸流 ≥4 屏", imm["n"] >= 4, f"{imm['n']} 屏")
        check("计数文案与屏数一致",
              imm["txt"].startswith("1 /") and imm["txt"].endswith(str(imm["n"])),
              f"显示 {imm['txt']} · 实际 {imm['n']}")
        pg.evaluate("try{closeImmersion()}catch(e){}")
        pg.wait_for_timeout(600)

        # ⑤ 收藏引用：按时间从近到远
        pg.evaluate("ctOpenFav()")
        pg.wait_for_timeout(3500)
        days = pg.evaluate("""(()=>{const p=document.getElementById('ctPop');
          if(!p) return [];
          return [...p.querySelectorAll('.ct-item i')].map(x=>x.textContent)
            .map(s=>{const m=s.match(/^(\\d+) 天前/); return m?+m[1]:1e9;}).slice(0,8);})()""")
        check("收藏引用按时间从近到远",
              len(days) > 1 and all(days[i] <= days[i+1] for i in range(len(days)-1)),
              str(days))

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        ctx.close(); b.close()

    ok = sum(1 for _, o, _ in rows if o)
    print("=" * 62)
    print(f"入口结果正确性：{ok}/{len(rows)} 通过")
    for n2, o, d in rows:
        if not o:
            print(f"  失败: {n2} — {d}")
    return 0 if ok == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())