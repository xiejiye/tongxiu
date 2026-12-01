# -*- coding: utf-8 -*-
"""play4 Sprint1 真跑验证：②三师会审 + ①打捞沉船（P0 两个玩法）。

②: httpx 直驱 verdict/ask+choose（三格并置特征词 / 空理由拒绝 / 幂等 / 与三连语义区分）
   + Playwright 走通 quickpeek → 一屏三格 → 三选一 → 理由收录 → 金句卡 canvas。
①: Playwright 考古面板打捞按钮 → 速览层开聊（开光仪式）→ httpx 驱动锚点验证
   → 「已打捞」标记 + 首屏副 CTA 翻转；真实收藏元数据零回写（前后快照全等）。
"""
import sys
import os
import time
import json
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
TMP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tmp")
RESULTS = []

TS = str(int(time.time()))
CID_V = "c_p4v_" + TS        # 会审后端直驱
CID_VUI = "c_p4vui_" + TS    # 会审 UI
CID_S = "c_p4s_" + TS        # 打捞 UI + 后端

TITLE = "普通人的第一笔储蓄，应该怎么配置？"
EXCERPT = "先建应急金，再谈收益——顺序错了全都白搭。"
REASON = "阿修陪我抠卡点，我最需要有人一起读"
INSIGHT = "这个说法依赖一个前提：读一遍就能记住吗？遗忘曲线说明，不复习就会慢慢忘掉。"
CLAIM = "我觉得收藏不读等于知识没进脑子，认真读一遍才算数"


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail) if detail else ""))


def api(cid, path, method="GET", body=None):
    with httpx.Client(timeout=30) as c:
        r = c.request(method, BASE + path, json=body, headers={"X-Client-Id": cid})
        return r.json()


def chat(cid, text, extra=None):
    msgs = [{"role": "system",
             "content": "你是先生，陪用户读懂知乎收藏。只能引用上文真实内容，不要编。"}]
    if extra:
        msgs += extra
    msgs.append({"role": "user", "content": text})
    with httpx.Client(timeout=150) as c:
        r = c.post(BASE + "/api/chat",
                   json={"messages": msgs, "backend": "free"},
                   headers={"X-Client-Id": cid})
        return r.text


def wait_input(pg, timeout_s=60):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if not pg.evaluate("document.getElementById('inp').disabled"):
            return True
        pg.wait_for_timeout(500)
    return False


def canvas_nonzero(pg, sel="#qcCanvas"):
    return pg.evaluate("""(sel)=>{const cv=document.querySelector(sel);
      if(!cv) return 0;
      const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
      let nz=0; for(let i=0;i<d.length;i+=4000){if(d[i]||d[i+1]||d[i+2])nz++;}
      return nz;}""", sel)


# ── ② 三师会审：后端直驱 ─────────────────────────────────────
def test_verdict_api():
    print("\n===== ② 三师会审：后端直驱 =====")
    api(CID_V, "/api/reset", "POST", {})
    r = api(CID_V, "/api/verdict/ask", "POST", {"title": TITLE, "excerpt": EXCERPT})
    cells = r.get("cells") or []
    texts = [c.get("text", "") for c in cells]
    check("V·ask一次返回3格并置", r.get("ok") and r.get("mode") == "side_by_side"
          and len(cells) == 3
          and [c.get("persona") for c in cells] == ["先生", "同伴", "恋人"],
          "mode=" + str(r.get("mode")) + " n=" + str(len(cells)))
    check("V·三格互不相同", len(set(texts)) == 3)
    sir, xiu, yue = texts
    check("V·先生格特征词(前提/成立)", "前提" in sir and "成立" in sir, sir[:44])
    check("V·阿修格特征词(咱/也卡/你念我对)",
          "咱" in xiu and "也卡" in xiu and "你念我对" in xiu, xiu[:44])
    check("V·月见格特征词(最扎/念给我听/咱俩)",
          "最扎" in yue and "念给我听" in yue and "咱俩" in yue, yue[:44])
    check("V·三格只引用持有文本", "先建应急金" in sir and "先建应急金" in xiu)

    # 与三连读法的语义区分：会审=一次并置 3 格；三连=接力（stage=0 起步、单问句）
    t = api(CID_V, "/api/triple/start", "POST", {"title": TITLE, "excerpt": EXCERPT})
    check("V·与三连语义区分(并置vs接力)",
          "cells" not in t and t.get("stage") == 0 and isinstance(t.get("ask"), str)
          and "cells" in r and "stage" not in r,
          "triple.stage=" + str(t.get("stage")) + " verdict.cells=" + str(len(cells)))

    n0 = api(CID_V, "/api/anchors").get("count", 0)
    check("V·空理由拒绝", api(CID_V, "/api/verdict/choose", "POST",
                              {"choice": "先生", "reason": ""}).get("ok") is False)
    check("V·短理由拒绝(<4字)", api(CID_V, "/api/verdict/choose", "POST",
                                   {"choice": "先生", "reason": "嗯嗯"}).get("ok") is False)
    check("V·非法选择拒绝", api(CID_V, "/api/verdict/choose", "POST",
                                {"choice": "路人", "reason": REASON}).get("ok") is False)
    check("V·拒绝后不产锚点", api(CID_V, "/api/anchors").get("count", 0) == n0)

    r2 = api(CID_V, "/api/verdict/choose", "POST", {"choice": "同伴", "reason": REASON})
    rw = r2.get("reward") or {}
    check("V·choose收录成功", r2.get("ok") and r2.get("done") and rw.get("claim") == REASON,
          "rarity=" + str(rw.get("rarity")))
    an = api(CID_V, "/api/anchors")
    top = (an.get("items") or [{}])[0]
    check("V·learned新增1条且claim=理由原文",
          an.get("count") == n0 + 1 and top.get("claim") == REASON
          and top.get("topic") == TITLE and top.get("verdict") is True,
          "claim=" + str(top.get("claim"))[:30])
    check("V·read_methods自我倾向计数", rw.get("read_methods") == {"同伴": 1},
          str(rw.get("read_methods")))
    st = api(CID_V, "/api/persona/stats")
    draws = st.get("draws") or []
    check("V·抽卡/技能卡链路复用", bool(draws) and draws[-1].get("verdict") is True
          and api(CID_V, "/api/cards").get("cards"),
          "draws[-1]=" + str(draws[-1:])[:80])

    n1 = api(CID_V, "/api/anchors").get("count", 0)
    r3 = api(CID_V, "/api/verdict/choose", "POST", {"choice": "同伴", "reason": REASON})
    check("V·重复选择幂等(done标志)", r3.get("ok") is False and r3.get("done") is True
          and api(CID_V, "/api/anchors").get("count") == n1)

    r4 = api(CID_V, "/api/verdict/ask", "POST", {"title": TITLE, "excerpt": ""})
    c4 = [c.get("text", "") for c in (r4.get("cells") or [])]
    check("V·只有标题诚实降级", len(c4) == 3 and len(set(c4)) == 3
          and "只有标题" in c4[0] and "只有标题" in c4[1]
          and "前提" in c4[0] and "也卡" in c4[1] and "念给我听" in c4[2],
          c4[0][:40])


# ── ② 三师会审：UI 全程 ─────────────────────────────────────
def test_verdict_ui():
    print("\n===== ② 三师会审：UI 全程 =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID_VUI + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        pg.evaluate("document.getElementById('ctFav').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        first_title = pg.evaluate(
            "document.querySelector('#ctPop .ct-item').textContent")
        pg.evaluate("document.querySelector('#ctPop .ct-item').click()")
        pg.wait_for_selector("#ctPop .qp-row", timeout=15000)
        btns = pg.evaluate("""(()=>{
          const v=document.getElementById('qpVerdict'), t=document.getElementById('qpTriple');
          return {v:v?v.textContent:'', t:!!t};})()""")
        check("VUI·速览层会审按钮与三连并列",
              "三师会审" in btns["v"] and "并排" in btns["v"] and btns["t"], btns["v"])
        pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "play4_v_quickpeek.png"))

        pg.evaluate("document.getElementById('qpVerdict').click()")
        pg.wait_for_selector("#vdOverlay.show", timeout=10000)
        pg.wait_for_timeout(400)
        grid = pg.evaluate("""(()=>{
          const cs=[...document.querySelectorAll('#vdOverlay .vd-cell')];
          return {n:cs.length, tops:cs.map(c=>c.offsetTop),
                  texts:cs.map(c=>c.querySelector('.vd-text').textContent),
                  names:cs.map(c=>c.querySelector('.vd-name').textContent)};})()""")
        check("VUI·一屏三格并排(同排不同文)",
              grid["n"] == 3 and len(set(grid["tops"])) == 1
              and len(set(grid["texts"])) == 3
              and grid["names"] == ["先生问", "阿修抠", "月见锚"],
              "tops=" + str(grid["tops"]))
        pg.locator("#vdOverlay").screenshot(path=os.path.join(TMP, "play4_v_grid.png"))

        pg.evaluate("document.querySelector('#vdOverlay .vd-cell[data-p=\"同伴\"] .vd-pick').click()")
        pg.wait_for_timeout(300)
        sel = pg.evaluate("""(()=>{
          const on=document.querySelector('#vdOverlay .vd-cell.on');
          const row=document.getElementById('vdReasonRow');
          return {pick:on?on.dataset.p:'', row:row&&row.style.display!=='none',
                  go:document.getElementById('vdGo').disabled};})()""")
        check("VUI·三选一→理由输入出现", sel["pick"] == "同伴" and sel["row"] and sel["go"],
              str(sel))
        pg.fill("#vdReason", "嗯嗯")
        pg.wait_for_timeout(200)
        check("VUI·理由<4字提交置灰", pg.evaluate("document.getElementById('vdGo').disabled"))
        pg.fill("#vdReason", REASON)
        pg.wait_for_timeout(200)
        check("VUI·合法理由解锁提交", not pg.evaluate("document.getElementById('vdGo').disabled"))
        pg.evaluate("document.getElementById('vdGo').click()")

        ok_txt = ""
        for _ in range(30):
            pg.wait_for_timeout(700)
            ok_txt = pg.evaluate("document.body.innerText")
            if "会审完成" in ok_txt:
                break
        check("VUI·裁决完成播报+读法倾向", "会审完成" in ok_txt and "读法倾向" in ok_txt,
              ok_txt[-80:].replace("\n", " "))
        check("VUI·会审弹层收起",
              not pg.evaluate("document.getElementById('vdOverlay').classList.contains('show')"))
        pg.wait_for_selector("#qcOverlay.show", timeout=10000)
        pg.wait_for_timeout(900)
        pix = canvas_nonzero(pg)
        check("VUI·理由画成金句卡canvas", pix > 50, "nonzeroSamples=" + str(pix))
        pg.locator("#qcOverlay").screenshot(path=os.path.join(TMP, "play4_v_quote.png"))
        pg.evaluate("document.getElementById('qcClose').click()")

        ev = pg.evaluate("""async()=>{
          const a=await api('/api/anchors'); return (a.items||[])[0];}""")
        check("VUI·learned收录会审锚点", ev and ev.get("verdict") is True
              and ev.get("claim") == REASON, "claim=" + str(ev.get("claim"))[:30])
        check("VUI·零JS错误", not errs, "; ".join(errs[:3]))
        b.close()


# ── ① 打捞沉船：UI 入口 + 后端锚点链路 ───────────────────────
def test_salvage():
    print("\n===== ① 打捞沉船：UI 入口 + 锚点链路 =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID_S + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        # 考古数据 + 真实收藏快照（红线：打捞全程零回写）
        a0 = api(CID_S, "/api/favorites/archaeology")
        ghost = a0.get("ghost") or {}
        gt, gd = ghost.get("title", ""), ghost.get("days", 0)
        fav0 = api(CID_S, "/api/zhihu/my-favorites")
        st0 = api(CID_S, "/api/zhihu/favorites-status")
        print("ghost:", gt, "days:", gd)
        check("S·考古返回ghost非空", bool(gt) and not ghost.get("salvaged"), gt)

        # 首屏副 CTA：ghost 推上第一屏
        hero = pg.evaluate("""(()=>{const b=document.getElementById('fsSalvage');
          return b?{vis:b.offsetParent!==null, txt:b.textContent, dis:b.disabled}:null;})()""")
        check("S·首屏副CTA打捞按钮", hero and hero["vis"] and "打捞" in hero["txt"]
              and str(gd) in hero["txt"], str(hero))

        # 考古面板：打捞按钮（ghost 数据源，附天数）
        pg.evaluate("document.getElementById('ctArch').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        sb = pg.evaluate("""(()=>{const b=document.getElementById('ctSalvageGo');
          return b?b.textContent:'';})()""")
        check("S·考古面板打捞按钮", gt[:10] in sb and "沉了 " + str(gd) + " 天" in sb, sb)
        pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "play4_s_arch.png"))

        # 一键捞起 → 速览层开读
        pg.evaluate("document.getElementById('ctSalvageGo').click()")
        pg.wait_for_selector("#ctPop .qp-row", timeout=15000)
        qp = pg.evaluate("""(()=>{
          const t=document.querySelector('#ctPop .qp-title');
          return {n:document.querySelectorAll('#ctPop .qp-row').length,
                  title:t?t.textContent:'', sv:window._salvage};})()""")
        check("S·捞起走速览层(三人格)", qp["n"] == 3 and gt[:10] in qp["title"]
              and qp["sv"] and qp["sv"]["title"] == gt, str(qp["title"]))
        pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "play4_s_quickpeek.png"))

        # 点先生开聊 → 开光仪式（特征词 + 真实天数）
        pg.evaluate("document.querySelector('#ctPop .qp-row[data-p=\"先生\"]').click()")
        ritual = ""
        for _ in range(20):
            pg.wait_for_timeout(500)
            ritual = pg.evaluate("document.getElementById('msgs-先生').innerText")
            if "哪个字让你点了" in ritual:
                break
        # ★ 修假红（时序，不改判据）：标记「哪个字让你点了」出现在句尾前 ~120ms，
        #   打字机还没打完「收藏」/「前提」就断言会读到半句。等收尾再读全文。
        pg.wait_for_timeout(600)
        ritual = pg.evaluate("document.getElementById('msgs-先生').innerText")
        check("S·先生开光仪式(前提/收藏/真实天数)",
              "前提" in ritual and "收藏" in ritual and str(gd) in ritual,
              ritual[-80:].replace("\n", " "))
        check("S·开光注入一次即清", pg.evaluate("!window._salvage"))
        # 等自动发出的开聊气泡出现（send 已启动），再等模型回复完成（input 重新可用）
        sent = False
        for _ in range(30):
            pg.wait_for_timeout(500)
            if "我想聊聊我收藏的这篇" in pg.evaluate(
                    "document.getElementById('msgs-先生').innerText"):
                sent = True
                break
        check("S·速览开聊自动发出", sent and wait_input(pg, 60))

        # 三 persona 开光文案特征词（同一篇；天数未知不编数字）
        lines = pg.evaluate("""(()=>{const t='""" + gt + """';
          const f=window.SALVAGE_OPEN;
          return {s:f['先生'](t,305), x:f['同伴'](t,305), y:f['恋人'](t,305),
                  s0:f['先生'](t,null), x0:f['同伴'](t,null), y0:f['恋人'](t,null)};})()""")
        check("S·三开光文案差异特征词",
              "前提" in lines["s"] and "收藏" in lines["s"]
              and "咱" in lines["x"] and "抠" in lines["x"] and "念" in lines["x"]
              and "念给我听" in lines["y"] and "最重" in lines["y"])
        check("S·天数未知不编数字",
              "305" not in lines["s0"] + lines["x0"] + lines["y0"]
              and "很久以前" in lines["s0"] and "不知多久" in lines["x0"])

        # httpx 驱动锚点验证（同会话）：UI 开聊已占第 1 轮 → 3 轮填充 + 第 5 轮主张
        extra = [{"role": "user", "content": "我在想收藏到底有什么用"},
                 {"role": "user", "content": "我在读《" + gt + "》这篇"},
                 {"role": "assistant", "content": INSIGHT}]
        for _ in range(3):
            chat(CID_S, "你好，随便聊聊")
        t5 = chat(CID_S, CLAIM, extra)
        check("S·第5轮产出锚点", "💡" in t5 and "认知点" in t5, t5[-80:].replace("\n", " "))
        t6 = chat(CID_S, "我觉得收藏不读知识就没进脑子，认真读一遍才算数，还要讲给别人听验证自己懂没懂", extra)
        check("S·锚点验证通过+打捞成功播报",
              "认知锚点已记录" in t6 and "⚓ 打捞成功" in t6,
              t6[-120:].replace("\n", " "))

        a1 = api(CID_S, "/api/favorites/archaeology")
        g1 = a1.get("ghost") or {}
        it1 = next((it for it in a1.get("items", []) if it.get("title") == gt), {})
        check("S·考古该篇salvaged:true", g1.get("salvaged") is True
              and it1.get("salvaged") is True and a1.get("salvaged_count") == 1,
              "ghost.salvaged=" + str(g1.get("salvaged")))
        an = api(CID_S, "/api/anchors")
        # topic 提取截断 20 字是既有机制（不改）：长标题按前缀匹配认篇
        check("S·learned新增该篇锚点",
              any(it.get("topic") and gt.startswith(it["topic"])
                  and it.get("claim") == CLAIM for it in an.get("items", [])),
              "count=" + str(an.get("count")))

        # 红线：真实收藏元数据零回写、auto_sync 未触发（前后快照全等）
        fav1 = api(CID_S, "/api/zhihu/my-favorites")
        st1 = api(CID_S, "/api/zhihu/favorites-status")
        check("S·收藏元数据零回写", json.dumps(fav0, sort_keys=True) == json.dumps(fav1, sort_keys=True)
              and json.dumps(st0, sort_keys=True) == json.dumps(st1, sort_keys=True),
              "mode=" + str(st1.get("mode")) + " count=" + str(st1.get("count")))

        # 幂等：重复 start/mark 不重复计数
        api(CID_S, "/api/salvage/start", "POST", {"title": gt})
        mk = api(CID_S, "/api/salvage/mark", "POST", {"title": gt})
        a2 = api(CID_S, "/api/favorites/archaeology")
        check("S·重复打捞幂等", mk.get("already") is True and a2.get("salvaged_count") == 1)
        mk2 = api(CID_S, "/api/salvage/mark", "POST", {"title": "不存在的篇目"})
        check("S·非目标篇目拒绝补标", mk2.get("ok") is False)

        # UI 翻转：首屏副 CTA + 考古面板「已打捞」态（ctRefreshGates 即时刷新）
        pg.evaluate("async()=>{await ctRefreshGates();}")
        pg.wait_for_timeout(800)
        hero2 = pg.evaluate("""(()=>{const b=document.getElementById('fsSalvage');
          return b?{txt:b.textContent, dis:b.disabled}:null;})()""")
        check("S·首屏副CTA翻成已打捞", hero2 and "已打捞" in hero2["txt"] and hero2["dis"],
              str(hero2))
        pg.evaluate("document.getElementById('ctArch').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        done = pg.evaluate("""(()=>{const b=document.querySelector('#ctPop .ct-salvage.done');
          return b?b.textContent:'';})()""")
        check("S·考古面板已打捞态", "已打捞" in done, done)
        pg.locator("#ctPop").screenshot(path=os.path.join(TMP, "play4_s_done.png"))
        pg.evaluate("document.getElementById('ctArch').click()")

        # 金句卡作为打捞证明（复用 P0-4 canvas）
        pg.evaluate("async()=>{await ctDoQuote();}")
        pg.wait_for_selector("#qcOverlay.show", timeout=10000)
        pg.wait_for_timeout(900)
        pix = canvas_nonzero(pg)
        check("S·打捞证明金句卡canvas", pix > 50, "nonzeroSamples=" + str(pix))
        pg.locator("#qcOverlay").screenshot(path=os.path.join(TMP, "play4_s_quote.png"))
        pg.evaluate("document.getElementById('qcClose').click()")

        # 负路径：ghost 为空 → 副 CTA 不出现（不造假入口）
        neg = pg.evaluate("""(()=>{ctRenderHeroSalvage(null);
          const b=document.getElementById('fsSalvage');
          const hidden=b.style.display==='none';
          ctRenderHeroSalvage({ok:true,ghost:{}});
          return hidden && b.style.display==='none';})()""")
        check("S·ghost空则副CTA隐藏", neg)
        pg.evaluate("async()=>{await ctHeroSalvage();}")
        check("S·零JS错误", not errs, "; ".join(errs[:3]))
        b.close()


def main():
    t0 = time.time()
    test_verdict_api()
    test_verdict_ui()
    test_salvage()
    ok_n = sum(1 for _, ok, _ in RESULTS if ok)
    print("=" * 62)
    print(f"play4 Sprint1 验证：{ok_n}/{len(RESULTS)} 通过 · 耗时 {time.time()-t0:.0f}s")
    for n, ok, d in RESULTS:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())