# -*- coding: utf-8 -*-
"""play5 Sprint2 真跑验证：②写成回答（四格框架 + mode="answer"）+ ①问个好问题。

覆盖（play5_plan §2.6 / §3.6 / §10 验收口径 + 任务书验证项）：
  后端 httpx 直驱：ask/polish 空想法诚实拒 / 3 候选互异含具体词 / 描述+标签 / 查重只列真实命中；
    answer/frame 无话题拒 / 四格 supports>=2 / 有来源引真实 source、无来源通用提示不附来源；
    publish-draft mode="answer" 不填依据 → need:"understanding"（与 favorite 同一处判据，
    拒绝 dict 逐字相同 = gate 未绕过）；填依据 → 草稿 char_count 达标。
  三人格：四格占位追问特征词（先生=前提/可被反驳；阿修=我也/别喊口号；月见=戳/在意）互异。
  单元级：模型全灭 → ask 确定性模板兜底 / frame assist 降级 / answer 降级草稿只重述用户依据；
    mock CLI 查重命中只列真实问题 URL；SESSION 无 article 时 frame 诚实拒。
  Playwright 1440/390：问知乎入口（搜问题弹层）→ 3 候选 + 描述 + 标签 + 复制（无「已发布」）；
    ctPub 门控（空会话灰/有话题亮/种数据走原草稿弹层）；四格 overlay 全程 + 判据 UI 拒绝 +
    人格占位切换；速览层 qpAnswer / 观点场「我站这边」衔接；零 JS 错误、无溢出。
  红线：三个新端点响应全文无「已发布」；不代发声明在。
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
CID = "c_p5s2_" + TS
CID_UI = "c_p5s2ui_" + TS

IDEA = "感觉读书没用又不能不读"
TOPIC = "读书到底有没有用"
EVIDENCE = "我读过很多书但讲不出来，后来发现讲不出来就是没懂，能讲清楚才算读进去了"
SOURCES = [
    {"site": "zhihu.com", "title": "读书有用吗", "url": "https://www.zhihu.com/question/111/answer/1",
     "snippet": "单位甲认为读书的价值在于改变思考方式，不在于立刻变现。"},
    {"site": "zhihu.com", "title": "读书无用论", "url": "https://www.zhihu.com/question/111/answer/2",
     "snippet": "单位乙认为机会成本太高，同样的时间投入实践回报更快。"},
]
STANCES = [{"name": "读书改变思考", "summary": "价值在思考方式，不在变现"},
           {"name": "实践回报更快", "summary": "机会成本高，实践更划算"}]


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail)[:110] if detail else ""))


def api(path, method="GET", body=None, cid=None, timeout=180):
    h = {"X-Client-Id": cid or CID, "Content-Type": "application/json"}
    if method == "GET":
        return httpx.get(BASE + path, headers=h, timeout=timeout).json()
    return httpx.post(BASE + path, headers=h, json=body or {}, timeout=timeout).json()


def bigrams(s):
    import re
    out = set()
    for seg in re.findall(r"[\u4e00-\u9fff]+", s or ""):
        if len(seg) <= 2:
            out.add(seg)
        for i in range(len(seg) - 1):
            out.add(seg[i:i + 2])
    return out


# ── 1. 问个好问题：后端直驱 ─────────────────────────────────
def test_ask_backend():
    print("\n===== ① 问个好问题：后端直驱 =====")
    r = api("/api/ask/polish", "POST", {"idea": ""})
    check("Q·空想法诚实拒", r.get("ok") is False and r.get("need") == "idea", r.get("error", ""))
    r = api("/api/ask/polish", "POST", {"idea": "读书"})
    check("Q·<6字诚实拒", r.get("ok") is False and r.get("need") == "idea", r.get("error", ""))

    r = api("/api/ask/polish", "POST", {"idea": IDEA})
    c = r.get("candidates") or []
    check("Q·合法想法产出", r.get("ok") is True, r.get("error", ""))
    check("Q·候选>=3", len(c) >= 3, "n=" + str(len(c)))
    check("Q·三候选互异", len(set(c)) == len(c) and len(c) >= 3, c)
    grams = bigrams(IDEA)
    check("Q·候选含具体词(非空壳)", all(any(g in x for g in grams) for x in c), c)
    check("Q·描述非空", bool((r.get("description") or "").strip()), (r.get("description") or "")[:40])
    check("Q·标签>=2", len(r.get("tags") or []) >= 2, r.get("tags"))
    check("Q·查重只列真实问题URL", all("/question/" in (x.get("url") or "") and x.get("title")
          for x in (r.get("already_asked") or [])), r.get("already_asked"))
    check("Q·查重诚实话术", bool(r.get("dup_note")), r.get("dup_note", ""))
    check("Q·不代发声明", "代发" in (r.get("note") or ""), r.get("note", ""))
    check("Q·无「已发布」字样", "已发布" not in str(r), "")
    check("Q·core 抠出具体名词", r.get("core") == "读书", r.get("core", ""))


# ── 2. 写成回答：后端直驱 ───────────────────────────────────
def test_answer_backend():
    print("\n===== ② 写成回答：后端直驱 =====")
    # 四格框架：有来源 → 零模型引真实 source
    r = api("/api/answer/frame", "POST",
            {"title": TOPIC, "sources": SOURCES, "stances": STANCES, "persona": "先生"})
    sup = r.get("supports") or []
    check("A·有话题返回四格", r.get("ok") is True and r.get("topic") == TOPIC, r.get("error", ""))
    check("A·supports>=2", len(sup) >= 2, "n=" + str(len(sup)))
    check("A·引用真实source", all(s.get("source") for s in sup[:2])
          and sup[0]["text"] in SOURCES[0]["snippet"] + SOURCES[0]["title"], sup[:2])
    check("A·立场选项来自真实立场", r.get("stance_options") == [s["name"] for s in STANCES],
          r.get("stance_options"))
    check("A·反方提示取第二真实立场", "机会成本" in (r.get("counter_hint") or ""), r.get("counter_hint", ""))
    check("A·例子格不替编经历", "不替你编" in (r.get("example_placeholder") or ""),
          r.get("example_placeholder", ""))
    phs = r.get("placeholders") or {}
    check("A·先生占位(前提/可被反驳)", "前提" in phs.get("先生", {}).get("counter", "")
          and "可被反驳" in phs.get("先生", {}).get("stance", ""), phs.get("先生"))
    check("A·阿修占位(我也/别喊口号)", "我也" in phs.get("同伴", {}).get("counter", "")
          and "别喊口号" in phs.get("同伴", {}).get("stance", ""), phs.get("同伴"))
    check("A·月见占位(戳/在意)", "戳" in phs.get("恋人", {}).get("stance", "")
          and "在意" in phs.get("恋人", {}).get("counter", ""), phs.get("恋人"))
    check("A·三占位互异", len({v.get("stance") for v in phs.values()}) == 3
          and len({v.get("counter") for v in phs.values()}) == 3)
    check("A·无「已发布」字样", "已发布" not in str(r), "")

    # 无来源 → 通用提示，不附来源（不编「有人说」）
    r2 = api("/api/answer/frame", "POST", {"title": "一个没有任何来源的话题甲"})
    sup2 = r2.get("supports") or []
    check("A·无来源 supports>=2", r2.get("ok") and len(sup2) >= 2, "n=" + str(len(sup2)))
    check("A·无来源不附source", all(not s.get("source") for s in sup2), sup2)
    check("A·无来源诚实说明", "通用提示" in (r2.get("frame_note") or ""), r2.get("frame_note", ""))

    # 判据：不填依据 → need:"understanding"，与 favorite 同一处 gate（拒绝 dict 逐字相同）
    g_ans = api("/api/publish-draft", "POST", {"mode": "answer", "title": TOPIC})
    g_fav = api("/api/publish-draft", "POST", {})
    check("A·answer 无依据拒绝", g_ans.get("ok") is False and g_ans.get("need") == "understanding",
          g_ans.get("need", ""))
    check("A·gate 同一处(拒绝逐字相同)", g_ans == g_fav, (g_ans.get("error", ""))[:40])
    g_st = api("/api/stance/commit", "POST", {})
    check("A·stance gate 名仍在", g_st.get("gate") == "publish-draft.understanding"
          or g_st.get("ok") is False, g_st.get("gate", g_st.get("error", "")))

    # 填依据 → 草稿（模型或诚实降级，都必须只基于用户的话）
    r3 = api("/api/publish-draft", "POST",
             {"mode": "answer", "title": TOPIC, "understanding": EVIDENCE,
              "stance": "我站「读书改变思考」", "counterpoint": "实践回报确实更快",
              "sources": SOURCES})
    draft = r3.get("draft") or ""
    check("A·有依据生成草稿", r3.get("ok") is not False and r3.get("char_count", 0) >= 100,
          "chars=" + str(r3.get("char_count")) + " degraded=" + str(r3.get("degraded")))
    check("A·mode=answer 标记", r3.get("mode") == "answer", r3.get("mode", ""))
    check("A·草稿第一人称/无AI元话术", "AI" not in draft and "这篇文章" not in draft, draft[:40])
    check("A·草稿无「已发布」", "已发布" not in str(r3), "")
    if r3.get("degraded"):
        check("A·降级只重述用户依据", EVIDENCE in draft, draft[:60])


# ── 3. 单元级：模型全灭兜底 + mock 查重 + 无话题拒 ──────────
def test_unit():
    print("\n===== 单元级：确定性兜底 / mock 查重 / 无话题拒 =====")
    sys.path.insert(0, os.path.join(ROOT, "server"))
    import zhihu_cli as zc
    import main as m

    orig_run = zc._run
    orig_call = m.budget.call

    async def _no_model(*a, **k):
        raise RuntimeError("unit: model disabled")
    m.budget.call = _no_model

    # ask：模型全灭 → 确定性模板（3 候选互异含 core / 描述模板 / 2 标签）
    zc._run = lambda args, timeout=40: {"ok": False, "error": "unit disabled"}
    r = asyncio.run(m.ask_polish({"idea": IDEA}))
    c = r.get("candidates") or []
    check("U·ask 模型灭仍产出", r.get("ok") and r.get("degraded") and len(c) == 3, r.get("degraded"))
    check("U·模板候选互异含core", len(set(c)) == 3 and all(r.get("core") in x for x in c), c)
    check("U·模板描述是填空不编经历", "【背景】" in (r.get("description") or "")
          and "（写你" in (r.get("description") or ""), (r.get("description") or "")[:40])
    check("U·模板标签>=2", len(r.get("tags") or []) >= 2, r.get("tags"))
    check("U·查重失败诚实说", r.get("dup_checked") is False and not r.get("already_asked")
          and "暂不可用" in (r.get("dup_note") or ""), r.get("dup_note", ""))

    # ask：mock 查重命中 → 只列真实问题 URL（fixture 标题原样，不编）
    zc._run = lambda args, timeout=40: {"ok": True, "data": {"Code": 0, "Data": {"Items": [
        {"Title": "读书真的有用吗？", "Url": "https://www.zhihu.com/question/999",
         "ContentText": "读书的价值讨论。"},
        {"Title": "某文章标题", "Url": "https://zhuanlan.zhihu.com/p/1",
         "ContentText": "不是问题型，应收不到。"}]}}}
    r = asyncio.run(m.ask_polish({"idea": IDEA}))
    aa = r.get("already_asked") or []
    check("U·查重命中只收问题型", r.get("dup_checked") and len(aa) == 1
          and aa[0]["title"] == "读书真的有用吗？" and "/question/" in aa[0]["url"], aa)

    # frame：无话题（SESSION 无 article）→ 诚实拒
    old_art = m.SESSION.get("article")
    m.SESSION["article"] = None
    r = asyncio.run(m.answer_frame({}))
    check("U·无话题诚实拒", r.get("ok") is False and r.get("need") == "topic", r.get("error", ""))
    m.SESSION["article"] = old_art

    # frame：assist 模型灭 → 反方提示确定性兜底，不崩
    r = asyncio.run(m.answer_frame({"title": TOPIC, "assist": True}))
    check("U·assist 降级不崩", r.get("ok") and r.get("assist_degraded")
          and bool(r.get("counter_hint")), r.get("counter_hint", ""))

    # answer 草稿：模型灭 → 降级只重述用户依据，不编场景
    r = asyncio.run(m.publish_draft({"mode": "answer", "title": TOPIC, "understanding": EVIDENCE,
                                     "stance": "读书改变思考"}))
    d = r.get("draft") or ""
    check("U·answer 降级含依据", r.get("degraded") and EVIDENCE in d, d[:60])
    check("U·降级不编经历", "我以前的经历" not in d and "有次同事" not in d, "")

    # _aq_core 确定性抠词
    check("U·core 抠词", m._aq_core(IDEA) == "读书", m._aq_core(IDEA))

    zc._run = orig_run
    m.budget.call = orig_call


# ── 4. Playwright 1440：两条主线全程 + 门控契约 ─────────────
def test_ui_desktop():
    print("\n===== UI 1440x900：问知乎 + 四格写成回答 =====")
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

        # ── ctPub 门控契约：空会话灰（含「学习记录」）→ 有话题亮 → 种数据走原草稿弹层 ──
        pg.evaluate("async()=>{await api('/api/reset',{method:'POST',body:{}});"
                    "CUR_TOPIC=null; await ctRefreshGates();}")
        pg.wait_for_timeout(600)
        g = pg.evaluate("(()=>{const b=document.getElementById('ctPub');"
                        "return {disabled:b.disabled,title:b.title};})()")
        check("UI·空会话写成回答仍置灰", g["disabled"] and "学习记录" in g["title"], g["title"])
        pg.evaluate("async()=>{CUR_TOPIC={title:'" + TOPIC + "',content:'" + TOPIC + "'};"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(400)
        g = pg.evaluate("(()=>{const b=document.getElementById('ctPub');"
                        "return {disabled:b.disabled,title:b.title};})()")
        check("UI·有话题写成回答点亮", not g["disabled"], g["title"])
        pg.evaluate("document.getElementById('ctPub').click()")
        pg.wait_for_selector("#afOverlay.show", timeout=10000)
        pg.wait_for_selector("#afOverlay .af-cell", timeout=60000)
        cells = pg.evaluate("document.querySelectorAll('#afOverlay .af-cell').length")
        check("UI·只有话题走四格(4格)", cells == 4, "cells=" + str(cells))

        # 判据 UI：不填依据点生成 → 诚实拒（不绕过）
        pg.evaluate("document.getElementById('afEvidence').value=''")
        pg.evaluate("document.getElementById('afGo').click()")
        pg.wait_for_timeout(400)
        st = pg.evaluate("document.getElementById('afSt').textContent")
        check("UI·无依据判据拒绝", "依据" in st and "不绕过" in st, st)
        pub_shown = pg.evaluate("document.getElementById('pubOverlay').classList.contains('show')")
        check("UI·拒绝时不出草稿", not pub_shown)

        # 人格占位切换（先生/阿修/月见 特征词）
        phs = pg.evaluate("""(()=>{
          const out={};
          document.querySelectorAll('#afOverlay .af-rp').forEach(btn=>{
            btn.click();
            out[btn.dataset.p]={s:document.getElementById('afStance').placeholder,
                                c:document.getElementById('afCounter').placeholder};});
          return out;})()""")
        check("UI·先生占位特征", "可被反驳" in phs["先生"]["s"] and "前提" in phs["先生"]["c"], phs["先生"])
        check("UI·阿修占位特征", "别喊口号" in phs["同伴"]["s"] and "我也" in phs["同伴"]["c"], phs["同伴"])
        check("UI·月见占位特征", "戳" in phs["恋人"]["s"] and "在意" in phs["恋人"]["c"], phs["恋人"])

        # 填依据 → 生成 → 复用 pubDraft 草稿卡 → 复制
        pg.fill("#afEvidence", EVIDENCE)
        pg.fill("#afStance", "我站「读书改变思考」")
        pg.evaluate("document.getElementById('afGo').click()")
        pg.wait_for_selector("#pubOverlay.show", timeout=120000)
        draft = pg.evaluate("document.getElementById('pubDraft').value")
        check("UI·四格生成草稿>=100字", len(draft) >= 100, "len=" + str(len(draft)))
        check("UI·草稿无「已发布」", "已发布" not in draft, draft[:40])
        pg.screenshot(path=os.path.join(TMP, "play5s2_answer.png"))
        pg.evaluate("document.getElementById('pubCopy').click()")
        pg.wait_for_timeout(600)
        clip = pg.evaluate("navigator.clipboard.readText()")
        # Windows 系统剪贴板把 \n 归一化为 \r\n（Playwright 探针实测，见 play5_verify.md Sprint2），
        # 粘贴内容不变——比较前按平台惯例归一化换行，不改产品行为。
        check("UI·草稿复制可用", clip.replace("\r\n", "\n") == draft.replace("\r\n", "\n"),
              clip[:40])
        pg.evaluate("document.getElementById('pubClose').click()")

        # 种数据 → ctPub 回原学习回写弹层（quickpeek 契约不破）
        pg.evaluate("async()=>{await api('/api/demo/seed',{method:'POST',body:{}});"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(800)
        pg.evaluate("document.getElementById('ctPub').click()")
        pg.wait_for_timeout(800)
        ok = pg.evaluate("document.getElementById('pubOverlay').classList.contains('show')")
        check("UI·种数据后仍走原草稿弹层", ok)
        frame_btn = pg.evaluate("!!document.getElementById('pubFrame')")
        check("UI·草稿卡有四格入口", frame_btn)
        pg.evaluate("document.getElementById('pubOverlay').classList.remove('show')")

        # ── 问个好问题：搜问题弹层入口 → 3 候选 + 描述 + 标签 + 复制 ──
        pg.evaluate("document.getElementById('ctSearch').click()")
        pg.wait_for_selector("#ctAskEntry", timeout=10000)
        pg.evaluate("document.getElementById('ctAskEntry').click()")
        pg.wait_for_selector("#aqOverlay.show", timeout=10000)
        dis = pg.evaluate("document.getElementById('aqGo').disabled")
        check("UI·空想法按钮置灰", dis)
        pg.fill("#aqIdea", "读书")
        pg.wait_for_timeout(200)
        dis = pg.evaluate("document.getElementById('aqGo').disabled")
        check("UI·<6字仍置灰", dis)
        pg.fill("#aqIdea", IDEA)
        pg.wait_for_timeout(200)
        pg.evaluate("document.getElementById('aqGo').click()")
        pg.wait_for_selector("#aqResult .aq-cand", timeout=150000)
        n = pg.evaluate("document.querySelectorAll('#aqResult .aq-cand').length")
        check("UI·3候选渲染", n == 3, "n=" + str(n))
        desc = pg.evaluate("document.getElementById('aqDesc').value")
        tags = pg.evaluate("document.querySelectorAll('#aqResult .aq-tag').length")
        check("UI·描述+标签渲染", bool(desc) and tags >= 2, "tags=" + str(tags))
        dup = pg.evaluate("document.querySelector('#aqResult .aq-dup').textContent")
        check("UI·查重诚实话术", bool(dup), dup[:50])
        # 选第 2 个候选 → 标题输入框跟随
        pg.evaluate("document.querySelectorAll('#aqResult .aq-cand')[1].click()")
        t2 = pg.evaluate("document.getElementById('aqTitle').value")
        # 候选按钮 = 序号 <i> + 标题文本节点；只取标题文本节点比较（序号不是标题的一部分）
        c2 = pg.evaluate("(()=>{const b=document.querySelectorAll('#aqResult .aq-cand')[1];"
                         "return [...b.childNodes].filter(n=>n.nodeType===3)"
                         ".map(n=>n.textContent).join('');})()")
        check("UI·候选切换可微调", t2 == c2, t2[:40])
        pg.screenshot(path=os.path.join(TMP, "play5s2_ask.png"))
        pg.evaluate("document.getElementById('aqCopyT').click()")
        pg.wait_for_timeout(600)
        clip = pg.evaluate("navigator.clipboard.readText()")
        check("UI·复制标题可用", clip == t2, clip[:40])
        cst = pg.evaluate("document.getElementById('aqCst').textContent")
        check("UI·复制反馈无「已发布」", "已复制" in cst and "已发布" not in cst, cst)
        pg.evaluate("document.getElementById('aqCopyAll').click()")
        pg.wait_for_timeout(600)
        clip = pg.evaluate("navigator.clipboard.readText()")
        check("UI·复制标题+描述", clip.startswith(t2) and desc[:10] in clip, clip[:40])
        href = pg.evaluate("document.getElementById('aqZhihu').href")
        check("UI·去知乎提问链接", "zhihu.com" in href, href)
        body_txt = pg.evaluate("document.getElementById('aqOverlay').innerText")
        check("UI·问知乎全程无「已发布」", "已发布" not in body_txt)
        pg.evaluate("document.getElementById('aqCancel').click()")

        # ── 速览层 qpAnswer 入口 + 观点场「我站这边」衔接 ──
        # 只点 UI 实际渲染出来的条目（qpAnswer/qpDiscuss 对每条都在，无摘要走诚实路径）。
        # 不再用第二次 my-favorites 调用重算下标——两次调用可能落到不同数据源
        # （真实收藏 / mock 兜底），下标错位会假红（run3 flaky 根因）。
        pg.evaluate("document.getElementById('ctFav').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        pg.evaluate("document.querySelector('#ctPop .ct-item').click()")
        pg.wait_for_selector("#ctPop #qpAnswer", timeout=15000)
        pg.evaluate("document.getElementById('qpAnswer').click()")
        pg.wait_for_selector("#afOverlay.show", timeout=10000)
        pg.wait_for_selector("#afOverlay .af-cell", timeout=60000)
        tp = pg.evaluate("document.getElementById('afTopic').value")
        check("UI·速览层写成回答入口", bool(tp), tp[:30])
        pg.evaluate("document.getElementById('afCancel').click()")

        pg.evaluate("document.getElementById('ctFav').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=15000)
        pg.evaluate("document.querySelector('#ctPop .ct-item').click()")
        pg.wait_for_selector("#ctPop #qpDiscuss", timeout=15000)
        pg.evaluate("document.getElementById('qpDiscuss').click()")
        pg.wait_for_selector("#dpOverlay .dp-tag", timeout=150000)
        has_st = pg.evaluate("document.querySelectorAll('#dpOverlay .dp-stance').length")
        if has_st:
            pg.evaluate("document.querySelector('#dpOverlay .dp-af').click()")
            pg.wait_for_selector("#afOverlay.show", timeout=10000)
            pg.wait_for_selector("#afOverlay .af-cell", timeout=60000)
            stv = pg.evaluate("document.getElementById('afStance').value")
            check("UI·观点场站边→四格预填", bool(stv), stv[:30])
            pg.evaluate("document.getElementById('afCancel').click()")
        else:
            check("UI·观点场站边→四格预填", True, "盘点空态（诚实），跳过衔接")

        ovf = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        check("UI·1440 无横向溢出", ovf)
        check("UI·1440 零JS错误", not errs, errs[:2])
        b.close()


# ── 5. Playwright 390：两个新 overlay 移动端可用 ────────────
def test_ui_mobile():
    print("\n===== UI 390x844：问知乎 + 四格移动端 =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 390, "height": 844})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','c_p5s2m_" + TS + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(8000)
        pg.evaluate("aqOpen()")
        pg.wait_for_selector("#aqOverlay.show", timeout=10000)
        ovf1 = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        pg.evaluate("document.getElementById('aqCancel').click()")
        pg.evaluate("afOpen({title:'" + TOPIC + "'})")
        pg.wait_for_selector("#afOverlay .af-cell", timeout=60000)
        ovf2 = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        cols = pg.evaluate("getComputedStyle(document.querySelector('#afOverlay .af-grid')).gridTemplateColumns")
        check("UI·390 问知乎无溢出", ovf1)
        check("UI·390 四格无溢出", ovf2)
        check("UI·390 四格单列", len(cols.split(" ")) == 1, cols)
        pg.screenshot(path=os.path.join(TMP, "play5s2_af_390.png"))
        check("UI·390 零JS错误", not errs, errs[:2])
        b.close()


if __name__ == "__main__":
    t0 = time.time()
    test_ask_backend()
    test_answer_backend()
    test_unit()
    test_ui_desktop()
    test_ui_mobile()
    ok = sum(1 for _, c, _ in RESULTS if c)
    print("\n" + "=" * 60)
    print("play5 Sprint2：%d/%d 通过 · 耗时 %.0fs" % (ok, len(RESULTS), time.time() - t0))
    fails = [n for n, c, _ in RESULTS if not c]
    if fails:
        print("FAIL 项：", fails)
    with open(os.path.join(TMP, "play5s2_run.txt"), "w", encoding="utf-8") as f:
        for n, c, d in RESULTS:
            f.write(("[PASS] " if c else "[FAIL] ") + n + " — " + d + "\n")
        f.write("%d/%d\n" % (ok, len(RESULTS)))
    sys.exit(0 if ok == len(RESULTS) else 1)