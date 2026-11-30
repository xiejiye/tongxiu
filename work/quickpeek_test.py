# -*- coding: utf-8 -*-
"""需求A（人格速览层）+ 需求B（chips 扩功能）真跑验证。

A: ctHot/ctFav 选文 → 速览层三人格三行（≤35字、互不相同）→ 点人格开聊
B: 今天复习/考我一下/立场地图/写成回答 —— 置灰逻辑 + 点击响应
"""
import sys
import time
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
CID = "c_qp_" + str(int(time.time()))
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + detail if detail else ""))


QP_JS = """(()=>{
  const pop=document.getElementById('ctPop');
  const rows=[...document.querySelectorAll('#ctPop .qp-row')];
  return {
    show: pop ? pop.classList.contains('show') : false,
    title: (document.querySelector('#ctPop .qp-title')||{textContent:''}).textContent,
    src: (document.querySelector('#ctPop .qp-src')||{textContent:''}).textContent,
    rows: rows.map(r=>({p:r.dataset.p,
      line:(r.querySelector('.qp-line')||{textContent:''}).textContent,
      ready:!r.disabled}))
  };
})()"""


def wait_qp_ready(pg, timeout_s=60):
    t0 = time.time()
    st = pg.evaluate(QP_JS)
    while time.time() - t0 < timeout_s:
        st = pg.evaluate(QP_JS)
        if len(st["rows"]) == 3 and all(r["ready"] for r in st["rows"]):
            return st
        pg.wait_for_timeout(500)
    return st


def check_qp(st, label):
    lines = [r["line"] for r in st["rows"]]
    check(label + "·三行齐全", len(st["rows"]) == 3
          and [r["p"] for r in st["rows"]] == ["先生", "同伴", "恋人"],
          str([r["p"] for r in st["rows"]]))
    check(label + "·每句≤35字", all(0 < len(x) <= 35 for x in lines),
          str([len(x) for x in lines]))
    check(label + "·三句互不相同", len(set(lines)) == 3, " | ".join(lines))


def gate(pg, cid):
    return pg.evaluate(
        "(()=>{const b=document.getElementById('" + cid + "');"
        "return b?{disabled:b.disabled,title:b.title}:null;})()")


def main():
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID + "');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        # ── B1：置灰逻辑对着真实数据验（首访会自动填演示数据——既有机制，不动）──
        # 先 reset 本测试会话 → 空状态必须置灰；再种数据 → 必须点亮
        pg.evaluate("async()=>{await api('/api/reset',{method:'POST',body:{}});"
                    "CUR_TOPIC=null; await ctRefreshGates();}")
        pg.wait_for_timeout(600)
        g = gate(pg, "ctReview")
        check("B·空数据今天复习置灰", g and g["disabled"] and "到期" in g["title"],
              g and g["title"])
        g = gate(pg, "ctQuiz")
        check("B·考我一下始终可用", g and not g["disabled"], g and g["title"])
        g = gate(pg, "ctMap")
        check("B·未选文立场地图置灰", g and g["disabled"] and "选一篇" in g["title"],
              g and g["title"])
        g = gate(pg, "ctPub")
        check("B·无学习记录写成回答置灰", g and g["disabled"] and "学习记录" in g["title"],
              g and g["title"])

        # ── B2：考我一下 → 出题面板 ──
        pg.evaluate("document.getElementById('ctQuiz').click()")
        pg.wait_for_timeout(2500)
        ok = pg.evaluate(
            "document.getElementById('depthOverlay').classList.contains('show')"
            " && !!document.querySelector('#depthBody .tc-q')")
        check("B·考我一下点开出题面板", ok)
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(400)

        # ── A1：热榜路径 ──
        pg.evaluate("document.getElementById('ctHot').click()")
        pg.wait_for_selector("#ctPop .ct-item", timeout=20000)
        hot_title = pg.evaluate(
            "document.querySelector('#ctPop .ct-item').textContent")
        pg.evaluate("document.querySelector('#ctPop .ct-item').click()")
        st = wait_qp_ready(pg)
        check("A·热榜速览层出现", st["show"] and "人格速览" in pg.evaluate(
            "document.querySelector('#ctPop .ct-pop-h').textContent"))
        check_qp(st, "A·热榜")
        check("A·热榜来源标注", "知乎热榜" in st["src"], st["src"])
        pg.locator("#ctPop").screenshot(path="tmp/qp_hot.png")
        # 点「同伴」→ 切人格 + 带着标题开聊
        pg.evaluate("document.querySelector('#ctPop .qp-row[data-p=\"同伴\"]').click()")
        pg.wait_for_timeout(1500)
        check("A·热榜点同伴切换人格",
              pg.evaluate("document.documentElement.dataset.persona") == "同伴")
        sent = pg.evaluate(
            "document.getElementById('msgs-同伴').innerText")
        t0 = time.time()
        while "我想聊聊这条知乎热榜" not in sent and time.time() - t0 < 10:
            pg.wait_for_timeout(500)
            sent = pg.evaluate("document.getElementById('msgs-同伴').innerText")
        check("A·热榜第一句带标题进同伴对话", "我想聊聊这条知乎热榜" in sent
              and sent.count("《") >= 1, sent[:80].replace("\n", " "))
        # 等 AI 回起来（流式第一条回复）
        t0 = time.time()
        nmsg = 0
        while time.time() - t0 < 60:
            nmsg = pg.evaluate(
                "document.querySelectorAll('#msgs-同伴 .msg').length")
            if nmsg >= 2:
                break
            pg.wait_for_timeout(1000)
        check("A·同伴开聊有回复", nmsg >= 2, "msgs=" + str(nmsg))

        # ── A2：收藏路径（挑一条有摘要的）──
        favs = pg.evaluate("async()=>{const d=await api('/api/zhihu/my-favorites');"
                           "return d.favorites||[];}")
        arr = sorted(favs, key=lambda a: a.get("days_ago")
                     if isinstance(a.get("days_ago"), (int, float)) else 99999)[:14]
        idx = next((i for i, it in enumerate(arr)
                    if (it.get("excerpt") or "").strip()), None)
        check("A·收藏里有带摘要的条目", idx is not None,
              "idx=" + str(idx) + " mode-favs=" + str(len(arr)))
        if idx is not None:
            pg.evaluate("document.getElementById('ctFav').click()")
            pg.wait_for_selector("#ctPop .ct-item", timeout=20000)
            pg.evaluate("document.querySelector('#ctPop .ct-item[data-i=\""
                        + str(idx) + "\"]').click()")
            st = wait_qp_ready(pg, 10)
            check_qp(st, "A·收藏")
            check("A·收藏来源标注摘要", "摘要速览" in st["src"], st["src"])
            check("A·收藏三句基于摘要", all(
                r["line"].startswith(("拆结构：", "我也想过：", "戳心的是："))
                for r in st["rows"]), " | ".join(r["line"] for r in st["rows"]))
            # 摘要有多个分句时，三句切入的内容本身也必须不同（不只是前缀不同）
            import re as _re
            ex0 = (arr[idx].get("excerpt") or "")[:120]
            clauses = [s for s in _re.split(r"[。！？；!?;，、,\n]", ex0) if s.strip()]
            if len(clauses) >= 2:
                payloads = [r["line"].split("：", 1)[1] for r in st["rows"]]
                check("A·收藏三句切入内容不同", len(set(payloads)) == 3,
                      " | ".join(payloads))
            pg.locator("#ctPop").screenshot(path="tmp/qp_fav.png")
        # 无摘要：诚实写「只有标题」
        pg.evaluate("ctQuickPeek({title:'一个没有摘要的收藏标题'},'fav')")
        st = wait_qp_ready(pg, 10)
        check("A·无摘要诚实说只有标题",
              all("只有标题" in r["line"] for r in st["rows"])
              and len({r["line"] for r in st["rows"]}) == 3,
              " | ".join(r["line"] for r in st["rows"]))
        pg.evaluate("_ctClose()")
        # 点「恋人」→ 切人格开聊（收藏标题进第一句）
        if idx is not None:
            pg.evaluate("document.getElementById('ctFav').click()")
            pg.wait_for_selector("#ctPop .ct-item", timeout=20000)
            pg.evaluate("document.querySelector('#ctPop .ct-item[data-i=\""
                        + str(idx) + "\"]').click()")
            wait_qp_ready(pg, 10)
            pg.evaluate("document.querySelector('#ctPop .qp-row[data-p=\"恋人\"]').click()")
            pg.wait_for_timeout(1500)
            check("A·收藏点恋人切换人格",
                  pg.evaluate("document.documentElement.dataset.persona") == "恋人")
            sent = pg.evaluate("document.getElementById('msgs-恋人').innerText")
            check("A·收藏第一句带标题进恋人对话",
                  "我想聊聊我收藏的这篇" in sent, sent[:80].replace("\n", " "))

        # ── B3：种真实演示数据后，复习/写成回答/立场地图点亮 ──
        pg.evaluate("async()=>{await api('/api/demo/seed',{method:'POST',body:{}});"
                    "let d=await api('/api/review/due');"
                    "if(!d.count){await api('/api/review/simulate-forget',"
                    "{method:'POST',body:{days:7}});}"
                    "await ctRefreshGates();}")
        pg.wait_for_timeout(1200)
        g = gate(pg, "ctReview")
        check("B·种数据后今天复习点亮", g and not g["disabled"], g and g["title"])
        g = gate(pg, "ctPub")
        check("B·种数据后写成回答点亮", g and not g["disabled"], g and g["title"])
        g = gate(pg, "ctMap")
        check("B·选文后立场地图点亮", g and not g["disabled"], g and g["title"])
        # 今天复习 → 记忆曲线面板
        pg.evaluate("document.getElementById('ctReview').click()")
        pg.wait_for_timeout(2000)
        ok = pg.evaluate("!!document.querySelector('#memPanel .mem-overview')")
        check("B·今天复习点开记忆面板", ok)
        # 写成回答 → 草稿弹层
        pg.evaluate("document.getElementById('ctPub').click()")
        pg.wait_for_timeout(800)
        ok = pg.evaluate(
            "document.getElementById('pubOverlay').classList.contains('show')")
        check("B·写成回答点开草稿弹层", ok)
        t0 = time.time()
        draft = ""
        while time.time() - t0 < 45:
            draft = pg.evaluate("document.getElementById('pubDraft').value")
            if draft and draft != "正在生成草稿…":
                break
            pg.wait_for_timeout(1000)
        check("B·草稿有内容（或诚实说明缺原料）",
              bool(draft) and draft != "正在生成草稿…", draft[:60].replace("\n", " "))
        pg.evaluate("document.getElementById('pubOverlay').classList.remove('show')")
        # 立场地图 → topic 导图弹层
        pg.evaluate("document.getElementById('ctMap').click()")
        t0 = time.time()
        ok = False
        while time.time() - t0 < 60:
            ok = pg.evaluate(
                "document.getElementById('mmOverlay').classList.contains('show')")
            if ok:
                break
            pg.wait_for_timeout(1000)
        check("B·立场地图点开出图", ok,
              pg.evaluate("document.getElementById('mmTitle').textContent"))
        pg.evaluate("document.getElementById('mmOverlay').classList.remove('show')")

        check("全程无页面 JS 报错", not errs, "; ".join(errs[:3]))
        ctx.close()
        b.close()

    npass = sum(1 for _, ok, _ in RESULTS if ok)
    print("=" * 62)
    print("QUICKPEEK_RESULT %d/%d" % (npass, len(RESULTS)))
    for name, ok, detail in RESULTS:
        if not ok:
            print("  FAIL: " + name + " — " + detail)
    return 0 if npass == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())