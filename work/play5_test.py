# -*- coding: utf-8 -*-
"""play5 Sprint1 真跑验证：⑤侧栏三区整理 + ③磨评论 + ④观点场盘点（P0 三件）。

覆盖（play5_plan §10 验收口径）：
  后端 httpx 直驱：comment/polish 拒绝路径 + 三人格三声线 + 60~160 字 + 不照抄摘要；
    discuss/panel 三档降级（A 问题回答摘要 / B 可溯源搜索 / C 诚实空态）+
    搜索档 honest_note 无「评论区」+ 三人格读法提示特征词 + 10 分钟缓存。
  单元级路由：mock CLI 子进程返回固定 JSON，三档各走一遍（含聚类失败诚实直陈）。
  Playwright 1440/820/390 三档：三区标题 / 技能树+星图首屏零滚动 / 工具折叠展开 /
    轨迹并入记忆曲线 tab / 抽屉顺序 / 磨评论与盘点 overlay 全程 / 复制 / 零 JS 错误 / 无溢出。
  红线抽查：publish-draft 判据未绕过（need:"understanding"）。
"""
import sys
import os
import time
import asyncio
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
TMP = os.path.join(ROOT, "tmp")
RESULTS = []
TS = str(int(time.time()))
CID = "c_p5_" + TS
CID_UI = "c_p5ui_" + TS

EXCERPT = "如果你不能向一个孩子解释清楚，说明你自己也没懂。教别人会逼你发现自己理解的漏洞。"
IDEA = "我试过讲给别人听，确实卡住了"
QURL = "https://www.zhihu.com/question/1960626583770497554"


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail)[:110] if detail else ""))


def api(path, method="GET", body=None, cid=None, timeout=180):
    h = {"X-Client-Id": cid or CID, "Content-Type": "application/json"}
    if method == "GET":
        return httpx.get(BASE + path, headers=h, timeout=timeout).json()
    return httpx.post(BASE + path, headers=h, json=body or {}, timeout=timeout).json()


def lcs(a, b):
    if not a or not b:
        return 0
    prev = [0] * (len(b) + 1)
    best = 0
    for i in range(1, len(a) + 1):
        cur = [0] * (len(b) + 1)
        for j in range(1, len(b) + 1):
            if a[i - 1] == b[j - 1]:
                cur[j] = prev[j - 1] + 1
                best = max(best, cur[j])
        prev = cur
    return best


# ── 1. 磨评论：后端直驱 ─────────────────────────────────────
def test_comment_backend():
    print("\n===== ③ 磨评论：后端直驱 =====")
    r = api("/api/comment/polish", "POST", {"title": "t", "excerpt": EXCERPT, "idea": "好"})
    check("C·想法<4字拒绝", r.get("ok") is False, r.get("error", ""))
    r = api("/api/comment/polish", "POST", {"title": "只有标题的一篇", "excerpt": "", "idea": IDEA})
    check("C·无摘要诚实拒", r.get("ok") is False and r.get("need") == "excerpt", r.get("error", ""))
    r = api("/api/comment/polish", "POST", {"title": "t", "excerpt": EXCERPT, "idea": "想骂作者一顿"})
    check("C·想骂作者拒绝", r.get("ok") is False and r.get("need") == "neutral", r.get("error", ""))

    words = {"先生": ("前提", "成立", "反例"),
             "同伴": ("我也", "咱", "笨办法", "不一定对"),
             "恋人": ("戳到", "谢谢", "让我想起")}
    modes = {"先生": "question", "同伴": "solidarity", "恋人": "respectful"}
    texts = {}
    for p in ("先生", "同伴", "恋人"):
        r = api("/api/comment/polish", "POST",
                {"title": "费曼学习法", "excerpt": EXCERPT, "idea": IDEA, "persona": p})
        c = (r.get("candidates") or [""])[0]
        texts[p] = c
        check("C·" + p + " 产出合法", r.get("ok") and r.get("mode") == modes[p] and len(r.get("candidates") or []) >= 1,
              "mode=" + str(r.get("mode")) + " degraded=" + str(r.get("degraded")))
        check("C·" + p + " 60~160字", 60 <= len(c) <= 160, "len=" + str(len(c)))
        check("C·" + p + " 声线特征词", any(w in c for w in words[p]), c[:50])
        check("C·" + p + " 语气自评", bool(r.get("tone")), r.get("tone", ""))
        ratio = lcs(c, EXCERPT) / max(1, len(EXCERPT))
        check("C·" + p + " 不照抄摘要(<30%)", ratio < 0.30, "lcs_ratio=%.2f" % ratio)
        check("C·" + p + " 无侮辱词", not any(w in c for w in ("傻逼", "垃圾", "废物", "去死", "脑残")), c[:40])
    check("C·三条声线互异", len(set(texts.values())) == 3)
    r = api("/api/comment/polish", "POST", {"title": "t", "excerpt": EXCERPT, "idea": IDEA})
    check("C·不代发声明", "代发" in (r.get("note") or "") and "已发布" not in str(r), r.get("note", ""))


# ── 2. 观点场盘点：后端直驱（三档真跑） ─────────────────────
def test_discuss_backend():
    print("\n===== ④ 观点场盘点：后端直驱 =====")
    r = api("/api/discuss/panel", "POST", {"title": "", "url": ""})
    check("D·缺标题拒绝", r.get("ok") is False)

    r = api("/api/discuss/panel", "POST",
            {"title": "怎样拥有自己的老师傅", "url": QURL, "persona": "先生"})
    st = r.get("stances") or []
    check("D·A档 question_answers", r.get("ok") and r.get("data_mode") == "question_answers",
          r.get("data_mode"))
    check("D·A档 stances>=2", len(st) >= 2, "n=" + str(len(st)))
    check("D·A档 引文可溯源", all((s.get("quotes") or [{}])[0].get("source") for s in st) and bool(st),
          (st[0]["quotes"][0]["source"][:50] if st and st[0].get("quotes") else ""))
    check("D·A档 诚实标签", "回答摘要" in (r.get("honest_note") or ""), r.get("honest_note", ""))
    tips = r.get("reading_tips") or {}
    check("D·先生读法(前提/同源)", "前提" in tips.get("先生", "") and "同源" in tips.get("先生", ""), tips.get("先生", ""))
    check("D·阿修读法(复述/说得响)", "复述" in tips.get("同伴", "") and "说得响" in tips.get("同伴", ""), tips.get("同伴", ""))
    check("D·月见读法(戳/怕)", "戳" in tips.get("恋人", "") and "怕" in tips.get("恋人", ""), tips.get("恋人", ""))
    check("D·三读法互异", len(set(tips.values())) == 3)

    t0 = time.time()
    r2 = api("/api/discuss/panel", "POST",
             {"title": "怎样拥有自己的老师傅", "url": QURL, "persona": "同伴"})
    dt = time.time() - t0
    check("D·10分钟缓存命中", r2.get("data_mode") == "question_answers" and dt < 3, "dt=%.2fs" % dt)
    check("D·缓存不锁人格读法", r2.get("reading_tip") == tips.get("同伴"), r2.get("reading_tip", "")[:30])

    r = api("/api/discuss/panel", "POST",
            {"title": "费曼学习法：为什么教是最好的学",
             "url": "https://zhuanlan.zhihu.com/p/demo-feynman", "persona": "同伴"})
    check("D·B档 search", r.get("ok") and r.get("data_mode") == "search", r.get("data_mode"))
    check("D·B档 stances>=2", len(r.get("stances") or []) >= 2, "n=" + str(len(r.get("stances") or [])))
    check("D·B档 标签无「评论区」", "评论区" not in (r.get("honest_note") or ""), r.get("honest_note", ""))
    check("D·B档 标签可溯源", "可溯源" in (r.get("honest_note") or ""), r.get("honest_note", ""))

        # C 档夹具：随机串题名，防止被搜索引擎真实命中（生僻字标题曾被真实搜到）
    r = api("/api/discuss/panel", "POST", {"title": "xkq9v7z2m4p8w3j6", "url": "", "persona": "恋人"})
    check("D·C档 诚实空态", r.get("ok") is True and r.get("data_mode") == "empty", r.get("data_mode"))
    check("D·C档 honest_note 非空", bool(r.get("honest_note")), r.get("honest_note", ""))
    check("D·C档 不硬凑立场", len(r.get("stances") or []) == 0)


# ── 3. 单元级：mock 子进程三档路由（确定性 fixture） ─────────
def test_discuss_unit():
    print("\n===== ④ 单元级三档路由（mock CLI 子进程） =====")
    sys.path.insert(0, os.path.join(ROOT, "server"))
    import zhihu_cli as zc
    import main as m
    import models as md

    orig_run = zc._run
    orig_ws = md.web_search

    async def _no_model(*a, **k):
        raise RuntimeError("unit: model disabled")
    m.budget.call = _no_model  # 聚类失败 → 诚实直陈（_dp_direct）

    async def _ws_fail(*a, **k):
        raise RuntimeError("unit: web_search disabled")

    def run_case(body):
        for k in list(m._CACHE.keys()):
            if k.startswith("dp:"):
                del m._CACHE[k]
        return asyncio.run(m.discuss_panel(body))

    # A档 fixture：问题 URL + 固定两条回答摘要
    zc._run = lambda args, timeout=40: {"ok": True, "data": {"Code": 0, "Data": {"Items": [
        {"Url": "https://www.zhihu.com/question/999/answer/1", "Summary": "单位甲认为应急金优先，收益后置。"},
        {"Url": "https://www.zhihu.com/question/999/answer/2", "Summary": "单位乙认为先投自己，回报最高。"}]}}}
    r = run_case({"title": "单元甲话题", "url": "https://www.zhihu.com/question/999/answer/1"})
    check("U·A档 fixture 路由", r.get("ok") and r.get("data_mode") == "question_answers", r.get("data_mode"))
    check("U·A档 stances>=2 且引文带源", len(r.get("stances") or []) >= 2
          and all(s["quotes"][0]["source"] for s in r["stances"]))
    check("U·A档 引文逐字来自摘要", all(s["quotes"][0]["text"] in ("单位甲认为应急金优先，收益后置。", "单位乙认为先投自己，回报最高。")
          for s in r["stances"]))

    # B档 fixture：非问题 URL + 搜索命中（标题相关）
    zc._run = lambda args, timeout=40: {"ok": True, "data": {"Code": 0, "Data": {"Items": [
        {"Title": "费曼学习法 unit", "Url": "https://u1", "ContentText": "教是最好的学，输出倒逼输入。"},
        {"Title": "费曼技巧争议 unit", "Url": "https://u2", "ContentText": "有人觉得费曼被高估了。"}]}}}
    r = run_case({"title": "费曼学习法 unit", "url": "https://zhuanlan.zhihu.com/p/x"})
    check("U·B档 fixture 路由", r.get("ok") and r.get("data_mode") == "search", r.get("data_mode"))
    check("U·B档 标签无「评论区」", "评论区" not in (r.get("honest_note") or ""), r.get("honest_note", ""))

    # C档 fixture：两路数据源全失败
    zc._run = lambda args, timeout=40: {"ok": False, "error": "AUTH_REQUIRED", "code": "AUTH_REQUIRED"}
    md.web_search = _ws_fail
    r = run_case({"title": "单元丙话题全失败", "url": "https://www.zhihu.com/question/999"})
    check("U·C档 全失败不崩", r.get("ok") is True and r.get("data_mode") == "empty", r.get("data_mode"))
    check("U·C档 honest_note 非空", bool(r.get("honest_note")))

    # 包装诚实失败：CLI 退 0 但 ok:false 不算成功
    zc._run = lambda args, timeout=40: {"ok": False, "error": "未登录", "code": "AUTH_REQUIRED"}
    rr = zc.question_answers("https://www.zhihu.com/question/1")
    check("U·包装诚实失败", rr.get("ok") is False and rr.get("code") == "AUTH_REQUIRED")
    rr = zc.question_answers("https://zhuanlan.zhihu.com/p/1")
    check("U·非问题URL拒走A档", rr.get("ok") is False)

    # 磨评论降级模板：极短/极长想法都压进 60~160 字
    for p in ("先生", "同伴", "恋人"):
        for idea in ("卡住了", "这个说法在我身上完全不成立因为我试过很多次每次都是另一种结果而且我还有很多很多话想说"):
            t = m._cm_fit(p, m._cm_frag(EXCERPT), idea)
            check("U·模板60~160字 " + p + "/" + str(len(idea)), 60 <= len(t) <= 160, "len=" + str(len(t)))

    zc._run = orig_run
    md.web_search = orig_ws
    for k in list(m._CACHE.keys()):
        if k.startswith("dp:"):
            del m._CACHE[k]


# ── 4. 红线抽查：回写判据未绕过 ─────────────────────────────
def test_redline():
    print("\n===== 红线抽查 =====")
    r = api("/api/publish-draft", "POST", {})
    check("R·publish-draft 判据未绕过", r.get("ok") is False and r.get("need") == "understanding",
          r.get("need", ""))


# ── 5. Playwright：1440 桌面三区 + 两个 overlay 全程 ─────────
def test_ui_desktop():
    print("\n===== ⑤ 侧栏三区 + ③④ overlay：1440x900 =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID_UI + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        zones = pg.evaluate("""(()=>{
          const t=id=>{const n=document.querySelector('#'+id+' .zone-h');return n?n.innerText.replace(/\\s+/g,' ').trim():'';};
          return {now:t('secNow'), assets:t('secAssets'), tools:t('secTools')};})()""")
        check("UI·01 此刻区标题", "01" in zones["now"] and "此刻" in zones["now"], zones["now"])
        check("UI·02 认知资产区标题", "02" in zones["assets"] and "认知资产" in zones["assets"], zones["assets"])
        check("UI·03 进阶工具区标题", "03" in zones["tools"] and "进阶工具" in zones["tools"], zones["tools"])

        first = pg.evaluate("""(()=>{
          const side=document.querySelector('.side');
          const r=id=>{const n=document.getElementById(id);if(!n)return null;
            const b=n.getBoundingClientRect();return {y:b.y,h:b.height,w:b.width,vis:b.width>0&&b.height>0};};
          return {scroll:side.scrollTop, tree:r('treeWrap'), star:r('btnStarMap'),
                  tools:getComputedStyle(document.getElementById('toolsBody')).display,
                  vh:window.innerHeight};})()""")
        check("UI·侧栏零滚动", first["scroll"] == 0, "scrollTop=" + str(first["scroll"]))
        check("UI·星图 hero 首屏可见", first["star"] and first["star"]["vis"]
              and 0 <= first["star"]["y"] <= first["vh"] * 0.9, first["star"])
        check("UI·技能树首屏可见", first["tree"] and first["tree"]["vis"]
              and 0 <= first["tree"]["y"] <= first["vh"] * 0.9, first["tree"])
        check("UI·工具区默认折叠", first["tools"] == "none", first["tools"])
        pg.screenshot(path=os.path.join(TMP, "play5_side_1440.png"))

        pg.evaluate("document.getElementById('toolsToggle').click()")
        pg.wait_for_timeout(200)
        d1 = pg.evaluate("getComputedStyle(document.getElementById('toolsBody')).display")
        pg.evaluate("document.getElementById('toolsToggle').click()")
        pg.wait_for_timeout(200)
        d2 = pg.evaluate("getComputedStyle(document.getElementById('toolsBody')).display")
        check("UI·工具折叠可展开/收起", d1 != "none" and d2 == "none", d1 + "→" + d2)

        tabs = pg.evaluate("""(()=>{
          const click=t=>document.querySelector('#assetTabs .asset-tab[data-t='+t+']').click();
          click('mem');
          const memOn=document.getElementById('apMem').classList.contains('on');
          const logIn=document.getElementById('apMem').contains(document.getElementById('learnLog'));
          const memIn=document.getElementById('apMem').contains(document.getElementById('memPanel'));
          click('cards');
          const cardsOn=document.getElementById('apCards').classList.contains('on');
          const cardsIn=document.getElementById('apCards').contains(document.getElementById('cards'));
          click('tree');
          const treeOn=document.getElementById('apTree').classList.contains('on');
          return {memOn,logIn,memIn,cardsOn,cardsIn,treeOn};})()""")
        check("UI·记忆曲线tab含轨迹", tabs["memOn"] and tabs["logIn"] and tabs["memIn"], tabs)
        check("UI·技能卡tab切换", tabs["cardsOn"] and tabs["cardsIn"])
        check("UI·技能树tab回切", tabs["treeOn"])

        ovf = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        check("UI·1440 无横向溢出", ovf)

        # ── 磨评论 overlay 全程 ──
        pg.evaluate("document.getElementById('ctFav').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        idx = pg.evaluate("""async()=>{
          const d=await api('/api/zhihu/my-favorites');
          const arr=(d.favorites||[]).slice().sort((a,b)=>(a.days_ago??99999)-(b.days_ago??99999)).slice(0,14);
          return arr.findIndex(x=>(x.excerpt||'').trim());}""")
        pg.evaluate("document.querySelector('#ctPop .ct-item[data-i=\"" + str(idx) + "\"]').click()")
        pg.wait_for_selector("#ctPop .qp-row", timeout=15000)
        btns = pg.evaluate("""(()=>{
          const c=document.getElementById('qpComment'), d=document.getElementById('qpDiscuss');
          return {c:c?c.textContent:'', d:d?d.textContent:''};})()""")
        check("UI·速览层磨评论入口", "磨评论" in btns["c"], btns["c"])
        check("UI·速览层盘点入口", "看大家怎么看" in btns["d"], btns["d"])

        pg.evaluate("document.getElementById('qpComment').click()")
        pg.wait_for_selector("#cmOverlay.show", timeout=10000)
        pg.fill("#cmIdea", IDEA)
        pg.wait_for_timeout(200)
        go_on = pg.evaluate("!document.getElementById('cmGo').disabled")
        check("UI·想法≥4字解锁打磨", go_on)
        pg.evaluate("document.getElementById('cmGo').click()")
        pg.wait_for_selector("#cmGrid .cm-cell", timeout=90000)
        pg.wait_for_function("document.querySelectorAll('#cmGrid .cm-copy').length===3", timeout=90000)
        cells = pg.evaluate("""(()=>[...document.querySelectorAll('#cmGrid .cm-cell')].map(c=>({
          name:c.querySelector('.cm-name').textContent, text:c.querySelector('.cm-text').textContent})))()""")
        check("UI·三条声线并排", len(cells) == 3, [c["name"][:8] for c in cells])
        check("UI·三声线互异", len(set(c["text"] for c in cells)) == 3)
        feat = [("前提", "成立", "反例"), ("我也", "咱", "笨办法", "不一定对"), ("戳到", "谢谢", "让我想起")]
        for i, c in enumerate(cells):
            check("UI·声线特征词 " + c["name"][:2], any(w in c["text"] for w in feat[i]), c["text"][:40])
        pg.screenshot(path=os.path.join(TMP, "play5_comment.png"))
        pg.evaluate("document.querySelector('#cmGrid .cm-copy').click()")
        pg.wait_for_timeout(600)
        clip = pg.evaluate("navigator.clipboard.readText()")
        check("UI·复制可用", clip == cells[0]["text"], clip[:40])
        cst = pg.evaluate("document.querySelector('#cmGrid .cm-cst').textContent")
        check("UI·复制反馈不含已发布", "已复制" in cst and "已发布" not in cst, cst)
        pg.evaluate("document.getElementById('cmCancel').click()")
        pg.wait_for_timeout(200)
        closed = pg.evaluate("!document.getElementById('cmOverlay').classList.contains('show')")
        check("UI·磨评论弹层收起", closed)

        # 无摘要诚实拒（UI 态）
        pg.evaluate("cmOpen({title:'只有标题的一篇', excerpt:'', url:''}, 'fav')")
        pg.wait_for_timeout(300)
        noex = pg.evaluate("""(()=>({
          none:!!document.querySelector('#cmOverlay .cm-none'),
          dis:document.getElementById('cmIdea').disabled}))()""")
        check("UI·无摘要诚实拒态", noex["none"] and noex["dis"], noex)
        pg.evaluate("document.getElementById('cmCancel').click()")

        # ── 观点场盘点 overlay 全程 ──
        pg.evaluate("document.getElementById('ctFav').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        pg.evaluate("document.querySelector('#ctPop .ct-item[data-i=\"" + str(idx) + "\"]').click()")
        pg.wait_for_selector("#ctPop #qpDiscuss", timeout=15000)
        pg.evaluate("document.getElementById('qpDiscuss').click()")
        pg.wait_for_selector("#dpOverlay.show", timeout=10000)
        pg.wait_for_selector("#dpOverlay .dp-tag", timeout=120000)
        panel = pg.evaluate("""(()=>{
          const tag=document.querySelector('#dpOverlay .dp-tag');
          return {tag:tag.textContent, cls:tag.className,
                  stances:document.querySelectorAll('#dpOverlay .dp-stance').length,
                  srcs:document.querySelectorAll('#dpOverlay .dp-quote a').length,
                  tip:document.getElementById('dpReadTip').textContent};})()""")
        check("UI·盘点来源标签渲染", bool(panel["tag"]) and "dp-tag-" in panel["cls"], panel["tag"][:60])
        if "dp-tag-search" in panel["cls"]:
            check("UI·搜索档标签无「评论区」", "评论区" not in panel["tag"], panel["tag"])
        check("UI·立场卡或诚实空态", panel["stances"] >= 2 or "dp-tag-empty" in panel["cls"],
              "stances=" + str(panel["stances"]))
        if panel["stances"]:
            check("UI·引文可溯源链接", panel["srcs"] >= panel["stances"], "srcs=" + str(panel["srcs"]))
        tips = pg.evaluate("""(()=>{
          const out={};
          document.querySelectorAll('#dpOverlay .dp-rp').forEach(btn=>{
            btn.click(); out[btn.dataset.p]=document.getElementById('dpReadTip').textContent;});
          return out;})()""")
        check("UI·三读法切换互异", len(set(tips.values())) == 3, list(tips.values())[0][:30])
        check("UI·先生读法特征", "前提" in tips.get("先生", "") and "同源" in tips.get("先生", ""))
        check("UI·阿修读法特征", "复述" in tips.get("同伴", "") and "说得响" in tips.get("同伴", ""))
        check("UI·月见读法特征", "戳" in tips.get("恋人", "") and "怕" in tips.get("恋人", ""))
        pg.screenshot(path=os.path.join(TMP, "play5_discuss.png"))
        if panel["stances"]:
            pg.evaluate("document.querySelector('#dpOverlay .dp-cm').click()")
            pg.wait_for_selector("#cmOverlay.show", timeout=10000)
            seed = pg.evaluate("!!document.querySelector('#cmOverlay .cm-seed')")
            check("UI·立场→磨评论衔接", seed)
            pg.evaluate("document.getElementById('cmCancel').click()")
        pg.evaluate("document.getElementById('dpOverlay').classList.remove('show')")

        check("UI·1440 零JS错误", not errs, errs[:2])
        b.close()


# ── 6. Playwright：820 / 390 抽屉三区顺序 + 交互 ─────────────
def test_ui_mobile(width, height, tag):
    print("\n===== ⑤ 侧栏三区：" + str(width) + "x" + str(height) + " =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": width, "height": height})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','c_p5m" + tag + "_" + TS + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(8000)

        ovf = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        check("UI·" + tag + " 无横向溢出", ovf)

        pg.evaluate("document.getElementById('mobFab').click()")
        pg.wait_for_selector("#mobDrawer.show", timeout=10000)
        pg.wait_for_timeout(500)
        order = pg.evaluate("""(()=>{
          const body=document.getElementById('mobDrawerBody');
          const ids=['mob_secNow','mob_secAssets','mob_secTools'].map(id=>{
            const n=body.querySelector('#'+id); return n?n.getBoundingClientRect().y:null;});
          const zones=[...body.querySelectorAll('.zone-h')].map(n=>n.innerText.replace(/\\s+/g,' ').trim());
          return {ids, zones,
                  tools:getComputedStyle(body.querySelector('#mob_toolsBody')).display,
                  star:(()=>{const n=body.querySelector('#mob_btnStarMap');const r=n.getBoundingClientRect();
                        return {y:r.y,h:r.height,vis:r.width>0};})(),
                  tree:(()=>{const n=body.querySelector('#mob_treeWrap');const r=n.getBoundingClientRect();
                        return {y:r.y,h:r.height,vis:r.width>0};})()};})()""")
        ys = order["ids"]
        check("UI·" + tag + " 抽屉三区顺序", all(y is not None for y in ys) and ys[0] < ys[1] < ys[2], ys)
        check("UI·" + tag + " 三区标题齐", len(order["zones"]) == 3 and "01" in order["zones"][0]
              and "02" in order["zones"][1] and "03" in order["zones"][2], order["zones"])
        check("UI·" + tag + " 工具默认折叠", order["tools"] == "none")
        check("UI·" + tag + " 星图入口可见", order["star"]["vis"] and order["star"]["y"] < height, order["star"])
        check("UI·" + tag + " 技能树可见", order["tree"]["vis"] and order["tree"]["y"] < height, order["tree"])
        pg.screenshot(path=os.path.join(TMP, "play5_drawer_" + tag + ".png"))

        inter = pg.evaluate("""(()=>{
          const body=document.getElementById('mobDrawerBody');
          body.querySelector('#mob_toolsToggle').click();
          const open=getComputedStyle(body.querySelector('#mob_toolsBody')).display;
          body.querySelector('#mob_toolsToggle').click();
          const shut=getComputedStyle(body.querySelector('#mob_toolsBody')).display;
          body.querySelector('#mob_assetTabs .asset-tab[data-t=mem]').click();
          const memOn=body.querySelector('#mob_apMem').classList.contains('on');
          const logIn=body.querySelector('#mob_apMem').contains(body.querySelector('#mob_learnLog'));
          body.querySelector('#mob_assetTabs .asset-tab[data-t=tree]').click();
          return {open,shut,memOn,logIn};})()""")
        check("UI·" + tag + " 抽屉工具折叠交互", inter["open"] != "none" and inter["shut"] == "none", inter)
        check("UI·" + tag + " 抽屉记忆tab含轨迹", inter["memOn"] and inter["logIn"])
        check("UI·" + tag + " 零JS错误", not errs, errs[:2])
        b.close()


if __name__ == "__main__":
    t0 = time.time()
    test_comment_backend()
    test_discuss_backend()
    test_discuss_unit()
    test_redline()
    test_ui_desktop()
    test_ui_mobile(820, 1180, "820")
    test_ui_mobile(390, 844, "390")
    ok = sum(1 for _, c, _ in RESULTS if c)
    print("\n" + "=" * 60)
    print("play5 Sprint1：%d/%d 通过 · 耗时 %.0fs" % (ok, len(RESULTS), time.time() - t0))
    fails = [n for n, c, _ in RESULTS if not c]
    if fails:
        print("FAIL 项：", fails)
    with open(os.path.join(TMP, "play5_run.txt"), "w", encoding="utf-8") as f:
        for n, c, d in RESULTS:
            f.write(("[PASS] " if c else "[FAIL] ") + n + " — " + d + "\n")
        f.write("%d/%d\n" % (ok, len(RESULTS)))
    sys.exit(0 if ok == len(RESULTS) else 1)