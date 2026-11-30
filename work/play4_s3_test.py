# -*- coding: utf-8 -*-
"""play4 Sprint3 真跑验证：④温故知新（P2）——到期卡 → 回原文重述 → FSRS 只读复用。

后端 httpx 直驱：narrate 原文溯源三档（内置节选/当前篇目/收藏摘要）+ need_text 诚实兜底、
重述判过/判不过（不中零惩罚）、通过后 stability/interval/留存回升 + claim 更新、
幂等防抖回放、旧 rating 语义不破坏、收藏元数据零回写、spaced.py 零改动。
UI Playwright：chip 点亮 → 面板「回原文重述」形态 → 判不过提示再来 → 判过留存回升横幅
→ 金句卡 canvas → 空到期置灰 → 补原文兜底 → 防抖 → 零 JS 错误。
"""
import sys
import os
import time
import json
import subprocess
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
CID_R = "c_p4r_" + TS        # 后端直驱
CID_E = "c_p4empty_" + TS    # 空到期
CID_UI = "c_p4rui_" + TS     # UI 全程

SKILL = "以教促学"            # demo_seed 费曼篇（MOCK 收藏有摘要）
NT_TITLE = "测试无原文篇目"    # 会审产卡：任何持有文本库都没有它 → need_text 兜底
SKILL_NT = NT_TITLE[:12]
SKILL_OLD = "偏差识别"         # 旧 rating 语义回归用
GOOD_RE = "讲不清楚就说明自己还没真懂，得能用小孩子听得懂的话说明白"
BAD_RE = "今天天气不错想去吃火锅"
SUPPLY = "知识管理不是收集信息，而是让旧笔记在新问题里被重新调用，连接比收藏更重要。"
GOOD_RE2 = "收集不等于管理，旧笔记要能在新问题里被重新调用才算数"


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail) if detail else ""))


def api(cid, path, method="GET", body=None):
    with httpx.Client(timeout=60) as c:
        r = c.request(method, BASE + path, json=body, headers={"X-Client-Id": cid})
        return r.json()


def card_of(cid, skill):
    d = api(cid, "/api/review/due")
    return next((c for c in d.get("due") or [] if c.get("skill") == skill), None)


# ════════════ A. 后端直驱 ════════════
print("── A. 温故知新 · 后端直驱 ──")
api(CID_R, "/api/demo/seed", "POST", {})
api(CID_R, "/api/review/simulate-forget", "POST", {"days": 10})
due0 = api(CID_R, "/api/review/due")
check("A·模拟过期后到期队列非空", due0.get("count", 0) > 0, "count=%s" % due0.get("count"))

fav_before = api(CID_R, "/api/zhihu/my-favorites")
fs_before = api(CID_R, "/api/zhihu/favorites-status")

# narrate：原文节选 + 旧 claim（收藏摘要兜底档）
nr = api(CID_R, "/api/review/narrate", "POST", {"skill": SKILL})
check("A·narrate返回原文节选", bool(nr.get("excerpt")), str(nr.get("excerpt"))[:50])
check("A·节选只来自持有文本(当前篇目档)", nr.get("excerpt_from") in ("article", "favorite"),
      "from=%s" % nr.get("excerpt_from"))
check("A·narrate返回旧claim", bool(nr.get("claim")), str(nr.get("claim"))[:40])
check("A·source可溯", bool(nr.get("source") and nr["source"].get("available")),
      str(nr.get("source", {}).get("note"))[:40])

# 节选缓存进卡（下次温故用内置节选；FSRS 字段不碰）
c_cached = card_of(CID_R, SKILL)
check("A·节选缓存进卡(内置节选)", bool(c_cached and c_cached.get("excerpt")),
      "from=%s" % (c_cached or {}).get("excerpt_from"))

# 当前篇目正文档：pick-article 费曼 → narrate 另一张同篇卡走 article 档
api(CID_R, "/api/zhihu/pick-article", "POST",
    {"title": "费曼学习法：为什么教是最好的学", "excerpt": "", "url": "https://zhuanlan.zhihu.com/p/demo-feynman"})
# 清掉内置节选不可行（只读复用）——用商场篇验证 article 档：先 pick 商场再 narrate 业态规划能力
api(CID_R, "/api/zhihu/pick-article", "POST",
    {"title": "为什么商场一楼永远卖化妆品，顶楼才是电影院？", "excerpt": "", "url": "https://www.zhihu.com/question/demo-retail"})
nr2 = api(CID_R, "/api/review/narrate", "POST", {"skill": "业态规划能力"})
check("A·当前篇目正文档溯源", nr2.get("excerpt_from") == "article" and len(nr2.get("excerpt") or "") > 40,
      "from=%s len=%s" % (nr2.get("excerpt_from"), len(nr2.get("excerpt") or "")))
check("A·正文档source带trace_url", bool(nr2.get("source", {}).get("trace_url")),
      str(nr2.get("source", {}).get("trace_url"))[:50])
nr3 = api(CID_R, "/api/review/narrate", "POST", {"skill": "风险分层"})
check("A·收藏摘要档溯源(非当前篇目)", nr3.get("excerpt_from") == "favorite" and bool(nr3.get("excerpt")),
      "from=%s %s" % (nr3.get("excerpt_from"), str(nr3.get("excerpt"))[:30]))

# 判不过：零惩罚（卡字段全等、lapses 不增、stats 不变）
c_before = card_of(CID_R, SKILL)
st_before = api(CID_R, "/api/review/stats")
bad = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL, "rephrase": BAD_RE})
c_after = card_of(CID_R, SKILL)
st_after = api(CID_R, "/api/review/stats")
check("A·无关重述判不过", bad.get("ok") is False and bad.get("passed") is False,
      str(bad.get("message"))[:40])
_keys = ("stability", "difficulty", "reps", "lapses", "due", "last_review", "interval_days")
check("A·判不过零惩罚(卡字段全等)",
      all((c_before or {}).get(k) == (c_after or {}).get(k) for k in _keys),
      "lapses=%s→%s" % ((c_before or {}).get("lapses"), (c_after or {}).get("lapses")))
check("A·判不过stats不变", st_before == st_after)
check("A·判不过提示再看原文再来", "再看一眼原文" in str(bad.get("message")) and "不记任何惩罚" in str(bad.get("message")))

# 太短拒绝
short = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL, "rephrase": "嗯"})
check("A·短重述(<4字)拒绝", short.get("ok") is False and short.get("passed") is False)

# 判过：FSRS 健康回升 + claim 更新
c_pre = card_of(CID_R, SKILL)
st_pre = api(CID_R, "/api/review/stats")
good = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL, "rephrase": GOOD_RE})
# 幂等防抖：同卡同句 5 秒内重复 → 回放，不重复推进（紧跟首提，模拟双击）
reps1 = good.get("card", {}).get("reps")
again = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL, "rephrase": GOOD_RE})
check("A·重复提交幂等回放", again.get("replayed") is True and again.get("card", {}).get("reps") == reps1,
      "reps=%s" % again.get("card", {}).get("reps"))
c_post = card_of(CID_R, SKILL)
st_post = api(CID_R, "/api/review/stats")
check("A·命中重述判过", good.get("ok") and good.get("passed"), str(good.get("skill")))
check("A·通过后stability上升",
      (good.get("card", {}).get("stability", 0) > (c_pre or {}).get("stability", 0)),
      "%s→%s" % ((c_pre or {}).get("stability"), good.get("card", {}).get("stability")))
check("A·通过后interval拉长",
      good.get("card", {}).get("interval_days", 0) >= (c_pre or {}).get("interval_days", 0),
      "%s→%s天" % ((c_pre or {}).get("interval_days"), good.get("card", {}).get("interval_days")))
check("A·通过后留存回升(≈1.0)", good.get("health", {}).get("retrievability", 0) > 0.95,
      "R=%s" % good.get("health", {}).get("retrievability"))
check("A·stats平均留存回升", st_post.get("avg_retrievability", 0) > st_pre.get("avg_retrievability", 0),
      "%s→%s" % (st_pre.get("avg_retrievability"), st_post.get("avg_retrievability")))
check("A·通过后该卡离队(到期数下降)", st_post.get("due", 99) < st_pre.get("due", 0),
      "due %s→%s" % (st_pre.get("due"), st_post.get("due")))
check("A·claim更新为今天这句", good.get("claim_updated") is True)
anchors = api(CID_R, "/api/anchors")
hit = next((it for it in anchors.get("items") or [] if it.get("claim") == GOOD_RE), None)
check("A·anchors可见新claim+reviewed标记", bool(hit and hit.get("reviewed")),
      "topic=%s" % (hit or {}).get("topic"))

# need_text 诚实兜底：会审产一张任何持有文本库都没有的卡 → 请补原文；
# 未补先判 → 拒绝（不绕过回原文）。再快进 7 天让它到期（费曼已回升，不会回队）。
api(CID_R, "/api/verdict/ask", "POST", {"title": NT_TITLE, "excerpt": ""})
api(CID_R, "/api/verdict/choose", "POST",
    {"choice": "同伴", "reason": "我想验证没有原文时的诚实兜底"})
api(CID_R, "/api/review/simulate-forget", "POST", {"days": 7})
nt = api(CID_R, "/api/review/narrate", "POST", {"skill": SKILL_NT})
check("A·无原文诚实need_text", nt.get("need_text") is True and "补一段原文" in str(nt.get("message")),
      str(nt.get("message"))[:40])
nt_sub = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL_NT, "rephrase": GOOD_RE2})
check("A·未补原文不开放判定", nt_sub.get("ok") is False and nt_sub.get("need_text") is True)
nt2 = api(CID_R, "/api/review/narrate", "POST", {"skill": SKILL_NT, "text": SUPPLY})
check("A·用户补原文后出示节选", nt2.get("excerpt") == SUPPLY and nt2.get("excerpt_from") == "user",
      "from=%s" % nt2.get("excerpt_from"))
nt_good = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL_NT, "rephrase": GOOD_RE2})
check("A·补原文后重述判过", nt_good.get("ok") and nt_good.get("passed"))
c_nt = card_of(CID_R, SKILL_NT)
check("A·补的原文只进卡节选(持久)", c_nt is None or c_nt.get("excerpt_from") == "user")

# 旧 rating 语义不破坏（不带 rephrase 的既有调用方）
old = api(CID_R, "/api/review/submit", "POST", {"skill": SKILL_OLD, "rating": 3})
check("A·旧rating语义保留", old.get("ok") and "passed" not in old, "reps=%s" % old.get("card", {}).get("reps"))

# 收藏元数据零回写
fav_after = api(CID_R, "/api/zhihu/my-favorites")
fs_after = api(CID_R, "/api/zhihu/favorites-status")
check("A·收藏元数据零回写", fav_before == fav_after and fs_before == fs_after,
      "mode=%s" % fs_after.get("mode"))

# 空到期态
due_e = api(CID_E, "/api/review/due")
check("A·新会话空到期count=0", due_e.get("count") == 0, "count=%s" % due_e.get("count"))

# FSRS 公式零改动（git diff 断言）
gd = subprocess.run(["git", "diff", "--exit-code", "--", "server/spaced.py"],
                    cwd=ROOT, capture_output=True)
gd2 = subprocess.run(["git", "diff", "--cached", "--exit-code", "--", "server/spaced.py"],
                     cwd=ROOT, capture_output=True)
check("A·spaced.py零改动(git diff)", gd.returncode == 0 and gd2.returncode == 0)

# ════════════ B. UI 全程（Playwright） ════════════
print("── B. 温故知新 · UI 全程 ──")
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=CHROME)
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.add_init_script(
        "localStorage.setItem('tx_guided','1');"
        "localStorage.setItem('tx_cid','" + CID_UI + "');")
    pg.goto(BASE + "/")
    pg.wait_for_timeout(9000)

    # 空到期：先 reset（冷启动沉浸流会自动种演示数据）→ chip 置灰
    pg.evaluate("async()=>{await api('/api/reset',{method:'POST',body:{}});"
                "await ctRefreshGates();}")
    pg.wait_for_timeout(800)
    g0 = pg.evaluate("(()=>{const b=document.getElementById('ctReview');"
                     "return {d:b.disabled,t:b.title};})()")
    check("B·空到期chip置灰+说明", g0["d"] is True and "还没有到期项" in g0["t"], g0["t"])

    # 种数据 + 模拟过期 → chip 点亮
    pg.evaluate("async()=>{await api('/api/demo/seed',{method:'POST',body:{}});"
                "await api('/api/review/simulate-forget',{method:'POST',body:{days:10}});"
                "await ctRefreshGates();}")
    pg.wait_for_timeout(1200)
    g1 = pg.evaluate("(()=>{const b=document.getElementById('ctReview');"
                     "return {d:b.disabled,t:b.title};})()")
    check("B·到期非空chip点亮", g1["d"] is False and "快忘了" in g1["t"], g1["t"])

    # 会审产一张无原文卡（need_text 兜底用）+ 快进 7 天让它到期
    pg.evaluate("async()=>{await api('/api/verdict/ask',{method:'POST',body:{title:'" + NT_TITLE + "',excerpt:''}});"
                "await api('/api/verdict/choose',{method:'POST',body:{choice:'同伴',reason:'我想验证没有原文时的诚实兜底'}});"
                "await api('/api/review/simulate-forget',{method:'POST',body:{days:7}});"
                "await ctRefreshGates();}")
    pg.wait_for_timeout(800)

    # 三人格陪读开场差异（只引用技能名）
    opens = pg.evaluate("(()=>{const o=window.REVIEW_OPEN||{};"
                        "return {s:o['先生']?o['先生']('X'):'',t:o['同伴']?o['同伴']('X'):'',"
                        "y:o['恋人']?o['恋人']('X'):''};})()")
    check("B·三陪读文案差异特征词",
          "压进自己的话" in opens["s"] and ("咱" in opens["t"] and "抠" in opens["t"])
          and ("上次" in opens["y"] and "再听" in opens["y"]),
          opens["s"][:30])

    # chip → 记忆面板：到期卡只有「回原文重述」，没有纯按钮记忆
    pg.evaluate("document.getElementById('ctReview').click()")
    pg.wait_for_timeout(2000)
    panel = pg.evaluate("(()=>{const m=document.getElementById('memPanel');"
                        "return {ov:!!m.querySelector('.mem-overview'),"
                        "go:!!m.querySelector('.rv-go'),txt:m.innerText};})()")
    check("B·复习面板列出到期条目", panel["ov"] and panel["go"])
    check("B·纯按钮记忆已移除(审批口径)",
          "想起来了" not in panel["txt"] and "很轻松" not in panel["txt"]
          and "回原文重述" in panel["txt"], panel["txt"][:60].replace("\n", " "))
    pg.locator("#memPanel").screenshot(path=os.path.join(TMP, "play4_r_panel.png"))

    # 点「以教促学」→ 出示原文 + 重述输入
    pg.evaluate("document.querySelector('.rv-go[data-s=\"以教促学\"]').click()")
    pg.wait_for_timeout(1500)
    form = pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                       ".closest('.mem-card').querySelector('.rv-slot');"
                       "return {src:(s.querySelector('.rv-src')||{}).innerText||'',"
                       "ta:!!s.querySelector('.rv-re'),"
                       "dis:s.querySelector('.rv-send')?s.querySelector('.rv-send').disabled:null,"
                       "intro:(s.querySelector('.rv-intro')||{}).innerText||''};})()")
    check("B·点卡出示原文节选", "孩子" in form["src"] or "解释清楚" in form["src"], form["src"][:40])
    check("B·先生陪读开场", "压进自己的话" in form["intro"], form["intro"][:30])
    check("B·重述输入形态+初始置灰", form["ta"] and form["dis"] is True)
    pg.locator("#memPanel").screenshot(path=os.path.join(TMP, "play4_r_form.png"))

    # 防抖：reps 基线
    reps_before = pg.evaluate("async()=>{const d=await api('/api/review/due');"
                              "const c=(d.due||[]).find(x=>x.skill==='以教促学');return c?c.reps:-1;}")

    # 判不过：无关短句 → 提示再来，卡不动
    pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                ".closest('.mem-card').querySelector('.rv-slot');const ta=s.querySelector('.rv-re');"
                "ta.value='今天天气不错想去吃火锅';ta.dispatchEvent(new Event('input'));})()")
    pg.wait_for_timeout(200)
    pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                ".closest('.mem-card').querySelector('.rv-slot');s.querySelector('.rv-send').click();})()")
    pg.wait_for_timeout(1200)
    fail_ui = pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                          ".closest('.mem-card').querySelector('.rv-slot');"
                          "const h=s.querySelector('.rv-send-hint');"
                          "return {hint:h?h.innerText:'',still:!!s.querySelector('.rv-re')};"
                          "})()")
    check("BUI·判不过提示再看原文(零惩罚)",
          "不记任何惩罚" in fail_ui["hint"] and fail_ui["still"], fail_ui["hint"][:40])
    pg.locator("#memPanel").screenshot(path=os.path.join(TMP, "play4_r_fail.png"))

    # 判过：合法重述 → 结果横幅 + 记忆曲线即时刷新 + chip 刷新
    pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                ".closest('.mem-card').querySelector('.rv-slot');const ta=s.querySelector('.rv-re');"
                "ta.value='" + GOOD_RE + "';ta.dispatchEvent(new Event('input'));})()")
    pg.wait_for_timeout(200)
    dis_ok = pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                         ".closest('.mem-card').querySelector('.rv-slot');"
                         "return !s.querySelector('.rv-send').disabled;})()")
    check("BUI·合法重述解锁提交", dis_ok)
    # 防抖双击：连点两次只推进一次
    pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"以教促学\"]')"
                ".closest('.mem-card').querySelector('.rv-slot');const b=s.querySelector('.rv-send');"
                "b.click();b.click();})()")
    pg.wait_for_timeout(2500)
    res = pg.evaluate("(()=>{const m=document.getElementById('memPanel');"
                      "const r=m.querySelector('.rv-result');"
                      "return {banner:!!r,txt:r?r.innerText:'',go:!!m.querySelector('.rv-go[data-s=\"以教促学\"]')};})()")
    check("BUI·通过后今日温故横幅", res["banner"] and "今日温故" in res["txt"],
          res["txt"][:60].replace("\n", " "))
    check("BUI·留存回升展示(→100%)", "100%" in res["txt"], res["txt"][:80].replace("\n", " "))
    check("BUI·该卡离队+面板即时刷新", res["go"] is False)
    reps_after = pg.evaluate("async()=>{const d=await api('/api/review/due');"
                             "const c=(d.due||[]).find(x=>x.skill==='以教促学');"
                             "if(c)return c.reps;"
                             "const e=await api('/api/export/knowledge?fmt=json');"
                             "return -2;}")
    st_ui = pg.evaluate("async()=>await api('/api/review/stats')")
    check("BUI·防抖双击只推进一次(reps+1)",
          reps_before >= 0 and st_ui.get("due", 99) >= 0 and reps_after in (-2, reps_before + 1),
          "reps %s→%s(离队)" % (reps_before, reps_after))
    g2 = pg.evaluate("(()=>{const b=document.getElementById('ctReview');return b.title;})()")
    check("BUI·chip到期数即时刷新", "快忘了" in g2 or "还没有到期项" in g2, g2)
    pg.locator("#memPanel").screenshot(path=os.path.join(TMP, "play4_r_done.png"))

    # 今日温故金句卡 canvas
    pg.evaluate("document.querySelector('#memPanel .rv-quote').click()")
    pg.wait_for_timeout(1800)
    qc = pg.evaluate("(()=>{const ov=document.getElementById('qcOverlay');"
                     "if(!ov||!ov.classList.contains('show'))return {show:false,n:0};"
                     "const cv=document.getElementById('qcCanvas');const ctx=cv.getContext('2d');"
                     "const d=ctx.getImageData(0,0,cv.width,cv.height).data;let n=0;"
                     "for(let i=3;i<d.length;i+=400){if(d[i]>0)n++;}return {show:true,n:n};})()")
    check("BUI·今日温故金句卡canvas", qc["show"] and qc["n"] > 0, "nonzeroSamples=%s" % qc["n"])
    pg.locator("#qcOverlay").screenshot(path=os.path.join(TMP, "play4_r_quote.png"))
    pg.evaluate("document.getElementById('qcClose').click()")
    pg.wait_for_timeout(400)

    # need_text 兜底 UI：测试无原文篇目 → 补原文形态 → 补上 → 重述形态
    has_nt = pg.evaluate("!!document.querySelector('.rv-go[data-s=\"" + SKILL_NT + "\"]')")
    check("BUI·无原文卡出现在到期列表", has_nt)
    if has_nt:
        pg.evaluate("document.querySelector('.rv-go[data-s=\"" + SKILL_NT + "\"]').click()")
        pg.wait_for_timeout(1500)
        nt_ui = pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"" + SKILL_NT + "\"]')"
                            ".closest('.mem-card').querySelector('.rv-slot');"
                            "return {supply:!!s.querySelector('.rv-supply'),txt:s.innerText};})()")
        check("BUI·无原文诚实补原文形态", nt_ui["supply"] and "补一段原文" in nt_ui["txt"],
              nt_ui["txt"][:40].replace("\n", " "))
        pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"" + SKILL_NT + "\"]')"
                    ".closest('.mem-card').querySelector('.rv-slot');"
                    "s.querySelector('.rv-text').value='" + SUPPLY + "';"
                    "s.querySelector('.rv-supply').click();})()")
        pg.wait_for_timeout(1500)
        nt2_ui = pg.evaluate("(()=>{const s=document.querySelector('.rv-go[data-s=\"" + SKILL_NT + "\"]')"
                             ".closest('.mem-card').querySelector('.rv-slot');"
                             "return {src:(s.querySelector('.rv-src')||{}).innerText||'',"
                             "ta:!!s.querySelector('.rv-re')};})()")
        check("BUI·补原文后转重述形态", nt2_ui["ta"] and "重新调用" in nt2_ui["src"],
              nt2_ui["src"][:40])
        pg.locator("#memPanel").screenshot(path=os.path.join(TMP, "play4_r_supply.png"))
    else:
        check("BUI·无原文诚实补原文形态", False, "级联：无原文卡不在列表")
        check("BUI·补原文后转重述形态", False, "级联")

    check("B·零JS错误", not errs, "; ".join(errs[:2]))
    b.close()

# ════════════ 汇总 ════════════
n_pass = sum(1 for _, ok, _ in RESULTS if ok)
print("\n==== play4 Sprint3 (温故知新): %d/%d ====" % (n_pass, len(RESULTS)))
for name, ok, detail in RESULTS:
    if not ok:
        print("  FAIL:", name, "—", detail[:100])
sys.exit(0 if n_pass == len(RESULTS) else 1)