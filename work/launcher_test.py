# -*- coding: utf-8 -*-
"""输入框 chips 第二批六功能（P0/P1）+ 12 chip 布局 真跑验证。

P0-1 搜问题 / P0-2 继续上次 / P0-3 收藏考古 / P0-4 金句卡 / P1-1 今日认知 / P1-2 热榜分类
布局（玩法 A 后契约）：新手核心 5 chip +「+ 更多」；锚点解锁后 12 chip 两行；
1440px 不排爆；820px 可用；390px 行内横滚。
纪律：正常路径 + 空数据置灰 + 异常路径不崩 + 零 JS 错误。
"""
import sys
import time
import os
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CID = "c_launch_" + str(int(time.time()))
RESULTS = []
TMP = os.path.join(os.path.dirname(__file__), "..", "tmp")


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail) if detail else ""))


def gate(pg, cid):
    return pg.evaluate(
        "(()=>{const b=document.getElementById('" + cid + "');"
        "return b?{disabled:b.disabled,title:b.title}:null;})()")


def layout_js(pg):
    # ★ 玩法 A 后：只数「可见」chip/行（进阶组收起时 display:none，
    #   offsetTop 恒 0 会污染单行判定）。「+ 更多」单独报告。
    return pg.evaluate("""(()=>{
      const vis = el => !!(el && el.offsetParent !== null);
      const rows=[...document.querySelectorAll('.composer-tools .ct-row')].filter(vis);
      const chips=[...document.querySelectorAll('.composer-tools .ct-chip')].filter(vis);
      const rowInfo=rows.map(r=>{
        const cs=[...r.querySelectorAll('.ct-chip')].filter(vis);
        const tops=new Set(cs.map(c=>c.offsetTop));
        return {n:cs.length, oneLine:tops.size===1,
                scrollW:r.scrollWidth, clientW:r.clientWidth};
      });
      const ct=document.getElementById('composerTools');
      return {chips:chips.length, rows:rowInfo,
              moreVisible: vis(document.getElementById('ctMore')),
              advVisible: vis(document.getElementById('ctRowAdv')),
              overflow: ct.scrollWidth>ct.clientWidth+2};
    })()""")


def main():
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900},
                            accept_downloads=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        # ── 0. 布局 · 玩法 A 梯队解锁：新手核心 5 +「+ 更多」；解锁后 12 chip 两行 ──
        # 首访会自动填演示数据（既有机制，不动）→ 先 reset 本会话拿真空状态
        pg.evaluate("async()=>{await api('/api/reset',{method:'POST',body:{}});"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(600)
        L0 = layout_js(pg)
        check("布局·新手核心 5 + 更多",
              L0["chips"] == 6 and L0["moreVisible"] and not L0["advVisible"]
              and len(L0["rows"]) == 1,
              "visible=" + str(L0["chips"]) + " more=" + str(L0["moreVisible"])
              + " adv=" + str(L0["advVisible"]))
        # 种数据（learned 非空）→ 进阶组自动展开成完整两行
        pg.evaluate("async()=>{await api('/api/demo/seed',{method:'POST',body:{}});"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(800)
        L = layout_js(pg)
        check("布局·解锁后 12 chip 两行",
              L["chips"] == 12 and len(L["rows"]) == 2
              and not L["moreVisible"] and L["advVisible"],
              "chips=" + str(L["chips"]) + " rows=" + str([r["n"] for r in L["rows"]]))
        check("布局·1440px 每行单行不排爆",
              all(r["oneLine"] for r in L["rows"]) and not L["overflow"],
              str([(r["oneLine"], r["scrollW"], r["clientW"]) for r in L["rows"]]))
        pg.locator("#composerTools").screenshot(path=os.path.join(TMP, "launch_chips_1440.png"))
        # 820px（侧栏隐藏断点 ≤880）
        pg.set_viewport_size({"width": 820, "height": 1180})
        pg.wait_for_timeout(600)
        L8 = layout_js(pg)
        check("布局·820px 不横向溢出", not L8["overflow"],
              "scrollW/clientW=" + str([(r["scrollW"], r["clientW"]) for r in L8["rows"]]))
        pg.locator("#composerTools").screenshot(path=os.path.join(TMP, "launch_chips_820.png"))
        # 390px 移动端：行内横滚
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.wait_for_timeout(600)
        L3 = layout_js(pg)
        check("布局·390px 行内可横滚",
              all(r["scrollW"] > r["clientW"] for r in L3["rows"]) and not L3["overflow"],
              str([(r["scrollW"], r["clientW"]) for r in L3["rows"]]))
        pg.locator("#composerTools").screenshot(path=os.path.join(TMP, "launch_chips_390.png"))
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(400)

        # ── 1. 空数据置灰（reset 本测试会话）──
        pg.evaluate("async()=>{await api('/api/reset',{method:'POST',body:{}});"
                    "CUR_TOPIC=null; await ctRefreshGates();}")
        pg.wait_for_timeout(800)
        g = gate(pg, "ctResume")
        check("空数据·继续上次置灰", g and g["disabled"] and "卡点" in g["title"], g and g["title"])
        g = gate(pg, "ctQuote")
        check("空数据·金句卡置灰", g and g["disabled"] and "锚点" in g["title"], g and g["title"])
        g = gate(pg, "ctSearch")
        check("搜问题·恒可用", g and not g["disabled"], g and g["title"])
        g = gate(pg, "ctHotCat")
        check("热榜分类·恒可用", g and not g["disabled"], g and g["title"])

        # ── 2. P0-1 搜问题：短输入校验 + 异常路径不崩 ──
        pg.evaluate("document.getElementById('ctSearch').click()")
        pg.wait_for_timeout(500)
        check("搜问题·弹出搜索框",
              pg.evaluate("!!document.getElementById('ctSearchInp')"))
        pg.evaluate("ctDoSearch('a')")
        pg.wait_for_timeout(300)
        st = pg.evaluate("(document.getElementById('ctSearchSt')||{textContent:''}).textContent")
        check("搜问题·短输入诚实提示", "至少输入 2 个字" in st, st)
        # 异常路径：临时让 breakdown 抛错，验证 catch 文案不崩
        pg.evaluate("""async()=>{
          window._apiBak=api;
          api=async(path,opts)=>{ if(path==='/api/zhihu/breakdown') throw new Error('模拟网络故障');
                                 return window._apiBak(path,opts); };
          await ctDoSearch('AI 会取代程序员吗');
          api=window._apiBak;
        }""")
        pg.wait_for_timeout(500)
        st = pg.evaluate("(document.getElementById('ctSearchSt')||{textContent:''}).textContent")
        check("搜问题·接口失败诚实文案", "暂时不可用" in st and "模拟网络故障" in st, st)
        pg.evaluate("_ctClose()")

        # ── 3. P0-2 继续上次：空→灰已验；种数据→亮→点击注入 ──
        pg.evaluate("async()=>{await api('/api/demo/seed',{method:'POST',body:{}});"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(1000)
        g = gate(pg, "ctResume")
        check("种数据·继续上次点亮", g and not g["disabled"], g and g["title"])
        r = pg.evaluate("async()=>await api('/api/resume')")
        check("续读·resume 有话题/卡点", r and r["has"] and (r["topic"] or r["stuck"]),
              "topic=" + str(r.get("topic"))[:30] + " stuck=" + str(r.get("stuck"))[:20])
        pg.evaluate("document.getElementById('ctResume').click()")
        pg.wait_for_timeout(2500)
        sent = pg.evaluate("document.getElementById('msgs-先生').innerText")
        check("续读·人格发接着说", "接着" in sent and "《" in sent, sent[-90:].replace("\n", " "))
        inj = pg.evaluate("(PH['先生']||[]).some(m=>(m.content||'').includes('断点上下文'))")
        check("续读·卡点话题注入上下文", inj)
        g = gate(pg, "ctMap")
        check("续读·立场地图随之点亮", g and not g["disabled"], g and g["title"])

        # ── 4. P0-3 收藏考古：列 3 篇附天数 → 点一篇走速览层 ──
        pg.evaluate("document.getElementById('ctArch').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        arch = pg.evaluate("""(()=>{
          const its=[...document.querySelectorAll('#ctPop .ct-item')];
          return {n:its.length, txt:its.map(x=>x.textContent)};
        })()""")
        check("考古·列出 3 篇", arch["n"] == 3, "n=" + str(arch["n"]))
        check("考古·附天数/没读完", any(("放了" in t or "天数未知" in t) for t in arch["txt"]),
              " | ".join(arch["txt"])[:120])
        pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "launch_arch.png"))
        pg.evaluate("document.querySelector('#ctPop .ct-item').click()")
        pg.wait_for_timeout(1500)
        qp = pg.evaluate("document.querySelectorAll('#ctPop .qp-row').length")
        check("考古·点一篇进人格速览层", qp == 3, "qp-row=" + str(qp))
        pg.evaluate("_ctClose()")

        # ── 5. P0-4 金句卡：canvas 绘制 + 换一条 + 皮肤渐变 + 下载 PNG ──
        g = gate(pg, "ctQuote")
        check("种数据·金句卡点亮", g and not g["disabled"], g and g["title"])
        pg.evaluate("document.getElementById('ctQuote').click()")
        pg.wait_for_timeout(1200)
        check("金句卡·弹层+canvas",
              pg.evaluate("document.getElementById('qcOverlay').classList.contains('show')"
                          " && !!document.getElementById('qcCanvas')"))
        pix = pg.evaluate("""(()=>{const cv=document.getElementById('qcCanvas');
          const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
          let nz=0; for(let i=0;i<d.length;i+=4000){if(d[i]||d[i+1]||d[i+2])nz++;}
          return nz;})()""")
        check("金句卡·canvas 非空白", pix > 50, "nonzeroSamples=" + str(pix))
        u1 = pg.evaluate("document.getElementById('qcCanvas').toDataURL()")
        pg.evaluate("document.getElementById('qcNext').click()")
        pg.wait_for_timeout(400)
        u2 = pg.evaluate("document.getElementById('qcCanvas').toDataURL()")
        check("金句卡·换一条重绘", u1 != u2)
        # 皮肤渐变：切到夜航（深色）重绘，卡面应变化
        pg.evaluate("document.documentElement.dataset.skin='夜航'; qcDraw();")
        pg.wait_for_timeout(300)
        u3 = pg.evaluate("document.getElementById('qcCanvas').toDataURL()")
        check("金句卡·背景跟随皮肤", u3 != u2)
        pg.locator("#qcOverlay").screenshot(path=os.path.join(TMP, "launch_quote_dark.png"))
        pg.evaluate("document.documentElement.dataset.skin='纸墨'; qcDraw();")
        pg.wait_for_timeout(300)
        pg.locator("#qcOverlay").screenshot(path=os.path.join(TMP, "launch_quote_paper.png"))
        try:
            with pg.expect_download(timeout=8000) as dl:
                pg.evaluate("document.getElementById('qcDown').click()")
            d = dl.value
            fp = d.path()
            sz = os.path.getsize(fp) if fp else 0
            check("金句卡·一键下载 PNG", sz > 5000, "bytes=" + str(sz))
        except Exception as e:
            check("金句卡·一键下载 PNG", False, str(e)[:80])
        pg.evaluate("document.getElementById('qcClose').click()")
        pg.wait_for_timeout(300)

        # ── 6. P1-2 热榜分类：tabs + 过滤 + 综合不丢 + 按收藏排序 ──
        hot = pg.evaluate("async()=>{try{const d=await api('/api/zhihu/hot');"
                          "return (d.items||[]).length;}catch(e){return -1;}}")
        pg.evaluate("document.getElementById('ctHot').click()")
        pg.wait_for_timeout(2500)
        if hot > 0:
            pg.wait_for_selector("#ctPop .ct-cat", timeout=15000)
            cats = pg.evaluate("""(()=>{
              const ts=[...document.querySelectorAll('#ctPop .ct-cat')];
              return ts.map(t=>({c:t.dataset.c, on:t.classList.contains('on'),
                                 n:parseInt((t.querySelector('i')||{textContent:'0'}).textContent)}));
            })()""")
            check("热榜·4 个分类 tab", len(cats) == 4, str([c["c"] for c in cats]))
            zh = next((c for c in cats if c["c"] == "综合"), None)
            check("热榜·综合含全部不丢", zh and zh["n"] == hot,
                  "综合=" + str(zh and zh["n"]) + " total=" + str(hot))
            check("热榜·默认综合激活", zh and zh["on"])
            # 点一个非空分类 → 过滤
            target = next((c for c in cats if c["c"] != "综合" and c["n"] > 0), None)
            if target:
                pg.evaluate("document.querySelector('#ctPop .ct-cat[data-c=\""
                            + target["c"] + "\"]').click()")
                pg.wait_for_timeout(400)
                shown = pg.evaluate("document.querySelectorAll('#ctPop .ct-item').length")
                check("热榜·分类过滤生效", shown == target["n"],
                      target["c"] + " shown=" + str(shown) + " badge=" + str(target["n"]))
            # 收藏话题排序：最贴合的分类排第一
            order = pg.evaluate("""async()=>{
              const pc=await api('/api/persona/context').catch(()=>null);
              const fit=ctCatFit(pc&&pc.top_topics);
              const want=['科技','商业','人文'].sort((a,b)=>fit[b]-fit[a]);
              const got=[...document.querySelectorAll('#ctPop .ct-cat')]
                        .map(t=>t.dataset.c).filter(c=>c!=='综合');
              return {want, got, fit};
            }""")
            check("热榜·按收藏分布排序", order["want"] == order["got"],
                  "want=" + str(order["want"]) + " got=" + str(order["got"]))
            pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "launch_hotcat.png"))
            # 热榜分类 chip：默认落在最贴合且有内容的分类
            pg.evaluate("_ctClose(); document.getElementById('ctHotCat').click()")
            pg.wait_for_timeout(2000)
            act = pg.evaluate("""(()=>{const t=document.querySelector('#ctPop .ct-cat.on');
              return t?t.dataset.c:null;})()""")
            check("热榜分类 chip·默认最贴合分类", act is not None, "active=" + str(act))
            pg.evaluate("_ctClose()")
        else:
            txt = pg.evaluate("(document.querySelector('#ctPop .ct-empty')||{textContent:''}).textContent")
            check("热榜·取不到时诚实文案", "取不到" in txt or "没有条目" in txt, txt)

        # ── 7. P0-1 搜问题正常路径（真实搜索+拆图，模型依赖，长等待）──
        pg.evaluate("document.getElementById('ctSearch').click()")
        pg.wait_for_timeout(400)
        pg.evaluate("document.getElementById('ctSearchInp').value='AI 会取代程序员吗'")
        pg.evaluate("ctDoSearch('AI 会取代程序员吗')")
        map_ok = False
        honest = False
        t0 = time.time()
        while time.time() - t0 < 120:
            pg.wait_for_timeout(2000)
            if pg.evaluate("document.getElementById('mmOverlay').classList.contains('show')"):
                map_ok = True
                break
            s = pg.evaluate("(document.getElementById('ctSearchSt')||{textContent:''}).textContent")
            if "没搜到" in s or "没提炼出" in s or "暂时不可用" in s:
                honest = True
                break
        check("搜问题·正常路径出图或诚实降级", map_ok or honest,
              "map=" + str(map_ok) + " honest=" + str(honest))
        if map_ok:
            seed = pg.evaluate("""(()=>{const s=document.getElementById('mmSeed');
              return s?{name:(s.querySelector('.mm-seed-name')||{textContent:''}).textContent,
                        line:(s.querySelector('.mm-seed-line')||{textContent:''}).textContent,
                        go:!!s.querySelector('.mm-seed-go')}:null;})()""")
            check("搜问题·地图下人格起手句", seed and seed["name"] and seed["line"] and seed["go"],
                  str(seed))
            pg.locator("#mmOverlay").screenshot(path=os.path.join(TMP, "launch_search_map.png"))
            pg.evaluate("document.querySelector('#mmSeed .mm-seed-go').click()")
            pg.wait_for_timeout(2000)
            closed = pg.evaluate("!document.getElementById('mmOverlay').classList.contains('show')")
            check("搜问题·接着聊关图进对话", closed)
        pg.evaluate("_ctClose()")

        # ── 8. P1-1 今日认知：无缓存等待文案 → 出卡+人格解读 / 诚实降级；缓存秒出 ──
        pg.evaluate("document.getElementById('ctInsight').click()")
        pg.wait_for_timeout(900)
        wait_txt = pg.evaluate("(document.getElementById('ctInsStage')||{textContent:''}).textContent")
        already = pg.evaluate("!!document.querySelector('#depthBody .chain-pair')")
        chain_ok = False
        honest_fail = False
        t0 = time.time()
        while time.time() - t0 < 150:
            if pg.evaluate("!!document.querySelector('#depthBody .chain-pair')"):
                chain_ok = True
                break
            bt = pg.evaluate("(document.getElementById('depthBody')||{innerText:''}).innerText")
            if "没能从你的收藏" in bt or "通用观察" in bt:
                honest_fail = True
                break
            pg.wait_for_timeout(1500)
        check("今日认知·无缓存先给等待文案", "正在从你的收藏里找" in wait_txt or already,
              wait_txt or "(缓存秒出)")
        check("今日认知·出洞察卡或诚实降级", chain_ok or honest_fail,
              "chain=" + str(chain_ok) + " honestFail=" + str(honest_fail))
        if chain_ok:
            note = pg.evaluate("""(()=>{const n=document.getElementById('ctInsNote');
              return n?{name:(n.querySelector('.mm-seed-name')||{textContent:''}).textContent,
                        line:(n.querySelector('.mm-seed-line')||{textContent:''}).textContent}:null;})()""")
            check("今日认知·人格化解读", note and note["name"] and note["line"], str(note))
            pg.locator("#depthOverlay").screenshot(path=os.path.join(TMP, "launch_insight.png"))
            # 缓存秒出：关掉再点，应在 3 秒内直接出卡（命中缓存）
            pg.evaluate("document.getElementById('depthOverlay').classList.remove('show')")
            pg.wait_for_timeout(300)
            pg.evaluate("document.getElementById('ctInsight').click()")
            pg.wait_for_timeout(3000)
            fast = pg.evaluate("!!document.querySelector('#depthBody .chain-pair')")
            check("今日认知·缓存秒出", fast)
        pg.evaluate("const o=document.getElementById('depthOverlay'); if(o)o.classList.remove('show');")

        # ── 9. 零 JS 错误 ──
        check("全程零 JS 错误", len(errs) == 0, " | ".join(errs[:5]))

        b.close()

    passed = sum(1 for _, ok, _ in RESULTS if ok)
    total = len(RESULTS)
    print("\n==== launcher_test: %d/%d ====" % (passed, total))
    fails = [n for n, ok, _ in RESULTS if not ok]
    if fails:
        print("FAILED: " + " | ".join(fails))
    return passed, total


if __name__ == "__main__":
    main()