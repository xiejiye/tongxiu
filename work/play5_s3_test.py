# -*- coding: utf-8 -*-
"""play5 Sprint3 真跑验证：P2 三件 —— ①②声线补齐 + 本人创作下的评论 + 选题推荐。

覆盖（play5_plan §2.4 / §3.4 / §7.2 Sprint3 + 任务书红线）：
  ①声线：ask/polish 三人格「提问开场」特征词（先生=前提/定义；阿修=我也/卡；月见=在意）
    互异、随 persona 变、非法 persona 回落；S2 候选/描述/标签/查重契约不回退。
  ②声线：answer/frame 返回 draft_voices 三档互异；publish-draft mode=answer 草稿声线
    随 persona（prompt 单元级 + 降级开场真跑）；_publish_gate 拒绝 dict 与 favorite 逐字相同。
  本人评论：me comments CLI 实测存在（0.6.3 `me --help` 列出「comments 查看本人创作下的评论」）→ 接线：
    GET /api/zhihu/my-comments（任务书点名：不带 url 列本人创作 / 带 url 读评论，失败透出 code/hint）
    + POST /api/me/comments + GET /api/zhihu/my-contents 同一套逻辑；返回所属创作（标题来自列表真实命中）；
    第三方 URL Code=10001 / 未配置 AUTH_REQUIRED / 额度 30002 三种诚实失败 + 能力边界 + 引导，绝不假数据；
    creator 配额耗尽（自然日 10 次）时测试走诚实分支，两条路都全绿；单元级 mock 真实 CLI 形状
    （Comment/Children/Paging/HTML Content/Code=10001）。
  选题推荐：官方推荐（画像/收藏话题）+ 热榜，每条标来源；三档降级 recommend → hot_only（标非个性化）
    → empty；只列 /question/ 真实命中；热榜 api.zhihu.com/questions/<id> 归一化为 www.zhihu.com/question/<id>
    （否则被问题型过滤整组丢掉）；「你能写」3 个 picks 每条附为什么适合你（_qr_picks 确定性：收藏话题优先、
    每档 2 席、单档补齐到 3、去重、零命中空）；10 分钟缓存。
  Playwright 1440/390：工具区两个新入口、选题推荐 overlay（picks 3 条「为什么适合你」主区 + 来源明细折叠
    + 搭四格衔接 / 零数据置灰）、我的评论区 overlay（列表/评论含所属创作/诚实引导三分支）、aq 人格开场切换、
    af 草稿声线标注；零 JS 错误、无「已发布」、390 无溢出。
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
CID = "c_p5s3_" + TS
CID_UI = "c_p5s3ui_" + TS

IDEA = "感觉读书没用又不能不读"
TOPIC = "读书到底有没有用"
EVIDENCE = "我读过很多书但讲不出来，后来发现讲不出来就是没懂，能讲清楚才算读进去了"
THIRD_PARTY_URL = "https://zhuanlan.zhihu.com/p/680593222"  # 别人的文章（实测 Code=10001）


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail)[:110] if detail else ""))


def api(path, method="GET", body=None, cid=None, timeout=180):
    h = {"X-Client-Id": cid or CID, "Content-Type": "application/json"}
    if method == "GET":
        return httpx.get(BASE + path, headers=h, timeout=timeout).json()
    return httpx.post(BASE + path, headers=h, json=body or {}, timeout=timeout).json()


# ── 1. ①声线补齐：ask/polish 三人格提问开场 ─────────────────
def test_ask_voice():
    print("\n===== ①声线：ask/polish 三人格提问开场 =====")
    feats = {"先生": ("前提", "定义"), "同伴": ("我也", "卡"), "恋人": ("在意",)}
    names = {"先生": "先生", "同伴": "阿修", "恋人": "月见"}
    openings = {}
    for p in ("先生", "同伴", "恋人"):
        r = api("/api/ask/polish", "POST", {"idea": IDEA, "persona": p})
        check("Q3·" + p + " 产出", r.get("ok") is True, r.get("error", ""))
        check("Q3·" + p + " persona 回传", r.get("persona") == p
              and r.get("persona_name") == names[p], (r.get("persona"), r.get("persona_name")))
        op = r.get("opening") or ""
        openings[p] = op
        check("Q3·" + p + " 开场特征词", all(w in op for w in feats[p]), op)
        check("Q3·" + p + " 开场引用 core", (r.get("core") or "读书") in op, op)
        ops = r.get("openings") or {}
        check("Q3·" + p + " openings 三档齐", set(ops.keys()) == {"先生", "同伴", "恋人"}
              and len(set(ops.values())) == 3, list(ops.keys()))
        check("Q3·" + p + " openings 与 opening 一致", ops.get(p) == op, "")
        # S2 契约不回退
        c = r.get("candidates") or []
        check("Q3·" + p + " S2 候选契约在", len(c) >= 3 and len(set(c)) == len(c)
              and bool(r.get("description")) and len(r.get("tags") or []) >= 2, "n=" + str(len(c)))
        check("Q3·" + p + " 无「已发布」", "已发布" not in str(r), "")
    check("Q3·三开场互异", len(set(openings.values())) == 3, "")
    r = api("/api/ask/polish", "POST", {"idea": IDEA, "persona": "不存在的人格"})
    check("Q3·非法 persona 回落先生", r.get("ok") and r.get("persona") == "先生", r.get("persona"))
    r = api("/api/ask/polish", "POST", {"idea": "读书"})
    check("Q3·<6字仍诚实拒(S2)", r.get("ok") is False and r.get("need") == "idea", r.get("error", ""))


# ── 2. ②声线补齐：frame 声线标注 + 草稿声线 + gate 不动 ──────
def test_answer_voice():
    print("\n===== ②声线：四格草稿声线 + gate 不动 =====")
    r = api("/api/answer/frame", "POST", {"title": TOPIC, "persona": "同伴"})
    dv = r.get("draft_voices") or {}
    check("A3·frame 返回 draft_voices", r.get("ok") and set(dv.keys()) == {"先生", "同伴", "恋人"}
          and len(set(dv.values())) == 3, dv)
    check("A3·draft_voice 随 persona", "平实" in (r.get("draft_voice") or "")
          and r.get("draft_voice") == dv.get("同伴"), r.get("draft_voice", ""))
    check("A3·先生声线=前提/边界", "前提" in dv.get("先生", "") and "边界" in dv.get("先生", ""), dv.get("先生"))
    check("A3·月见声线=在意", "在意" in dv.get("恋人", ""), dv.get("恋人"))
    # S2 四格契约不回退
    check("A3·S2 四格契约在", len(r.get("supports") or []) >= 2
          and bool((r.get("placeholders") or {}).get("先生", {}).get("stance")), "")

    # gate：不填依据 → 与 favorite 逐字相同（声线改动在 gate 之后，不可绕过）
    g_ans = api("/api/publish-draft", "POST", {"mode": "answer", "title": TOPIC, "persona": "恋人"})
    g_fav = api("/api/publish-draft", "POST", {})
    check("A3·gate 同一处(拒绝逐字相同)", g_ans == g_fav
          and g_ans.get("need") == "understanding", g_ans.get("need", ""))

    r = api("/api/publish-draft", "POST",
            {"mode": "answer", "title": TOPIC, "understanding": EVIDENCE,
             "stance": "我站「读书改变思考」", "persona": "恋人"})
    check("A3·恋人草稿产出", r.get("ok") is not False and r.get("char_count", 0) >= 100,
          "chars=" + str(r.get("char_count")) + " degraded=" + str(r.get("degraded")))
    check("A3·persona/voice_note 回传", r.get("persona") == "恋人"
          and r.get("persona_name") == "月见" and "在意" in (r.get("voice_note") or ""),
          (r.get("persona"), r.get("voice_note")))
    d = r.get("draft") or ""
    if r.get("degraded"):
        check("A3·降级开场含月见声线", "戳" in d and "在意" in d, d[:60])
        check("A3·降级仍只重述依据", EVIDENCE in d, d[:60])
    check("A3·草稿无「已发布」", "已发布" not in str(r), "")


# ── 3. 本人创作下的评论：真跑（诚实分支双验）─────────────────
def test_me_comments():
    print("\n===== 本人创作下的评论（me comments 接线）=====")
    r = api("/api/me/comments", "POST", {})
    check("MC·缺 URL 诚实拒", r.get("ok") is False and r.get("need") == "url"
          and "能力边界" in (r.get("capability_note") or ""), r.get("error", ""))
    r = api("/api/me/comments", "POST", {"url": "https://example.com/p/1"})
    check("MC·非知乎 URL 拒", r.get("ok") is False and r.get("need") == "url", r.get("error", ""))

    r = api("/api/me/comments", "POST", {"url": THIRD_PARTY_URL})
    third_code = str(r.get("code") or "")
    quota_out = third_code == "30002"
    check("MC·第三方创作诚实失败", r.get("ok") is False and not r.get("items"),
          (r.get("code"), r.get("error")))
    check("MC·第三方失败带边界+引导", "本人" in (r.get("capability_note") or "")
          or "你自己创作" in (r.get("capability_note") or ""), r.get("guide", ""))
    check("MC·第三方失败不冒充评论区", "已发布" not in str(r), "")
    if quota_out:
        check("MC·第三方30002给额度引导(不装)", "额度" in (r.get("hint") or "")
              or "额度" in (r.get("guide") or ""), r.get("hint", ""))

    c = api("/api/zhihu/my-contents?limit=20")
    if quota_out and not c.get("ok"):
        # creator 与列表额度都耗尽 → 诚实失败分支：code 透出、无假条目、带引导
        # （真跑通过证据见 run3：本人评论读出 6 条 + 第三方 10001，均在配额内完成）
        check("MC·额度耗尽诚实失败(30002)", c.get("ok") is False and not c.get("items")
              and bool(c.get("hint")) and "能力边界" in (c.get("capability_note") or ""),
              (c.get("code"), str(c.get("error"))[:40]))
        g0 = api("/api/zhihu/my-comments?limit=5")
        check("MC·GET端点同诚实(30002)", g0.get("ok") is False and not g0.get("items")
              and bool(g0.get("hint")), (g0.get("code"), str(g0.get("error"))[:40]))
    elif c.get("ok"):
        items = c.get("items") or []
        check("MC·创作列表真跑", c.get("data_mode") == "own_contents" and len(items) > 0,
              "n=" + str(len(items)))
        check("MC·列表全是知乎 URL", all((x.get("url") or "").startswith("https://")
              and "zhihu.com" in x.get("url", "") and x.get("title") for x in items), "")
        check("MC·列表诚实标注本人", "本人" in (c.get("honest_note") or "")
              and "能力边界" in (c.get("capability_note") or ""), c.get("honest_note", ""))
        # GET /api/zhihu/my-comments（任务书点名端点：不带 url 列创作 / 带 url 读评论）
        g0 = api("/api/zhihu/my-comments?limit=20")
        check("MC·GET无url=创作列表", g0.get("ok") is True and g0.get("data_mode") == "own_contents"
              and len(g0.get("items") or []) == len(items), g0.get("data_mode", ""))
        g3 = api("/api/zhihu/my-comments?url=https%3A%2F%2Fexample.com%2Fp%2F1")
        check("MC·GET非知乎url拒", g3.get("ok") is False and g3.get("need") == "url", g3.get("error", ""))
        g1 = api("/api/zhihu/my-comments?url=" + THIRD_PARTY_URL.replace("/", "%2F").replace(":", "%3A"))
        if quota_out:
            check("MC·GET第三方额度态诚实(30002)", g1.get("ok") is False
                  and str(g1.get("code")) == "30002" and not g1.get("items")
                  and "额度" in (g1.get("hint") or ""), (g1.get("code"), g1.get("hint", "")[:36]))
        else:
            check("MC·GET第三方诚实失败(10001)", g1.get("ok") is False and g1.get("code") == "10001"
                  and bool(g1.get("hint")) and "能力边界" in (g1.get("capability_note") or "")
                  and not g1.get("items"), g1.get("code"))
        pick = next((x for x in items if (x.get("comment_count") or 0) > 0), items[0])
        r = api("/api/me/comments", "POST", {"url": pick["url"], "limit": 10})
        if quota_out or r.get("ok") is not True:
            # creator 额度耗尽：读评论诚实失败（code 透出 + 额度引导），列表路径不受影响
            check("MC·额度态读评论诚实失败", r.get("ok") is False and not r.get("items")
                  and bool(r.get("code")) and "额度" in (r.get("hint") or ""),
                  (r.get("code"), r.get("hint", "")[:36]))
        else:
            check("MC·本人创作评论真跑", r.get("data_mode") == "own_comments",
                  (r.get("code"), r.get("error")))
            check("MC·诚实标注+不代发", "你自己创作" in (r.get("honest_note") or "")
                  and "代发" in (r.get("honest_note") or ""), r.get("honest_note", ""))
            its = r.get("items") or []
            if (pick.get("comment_count") or 0) > 0:
                check("MC·有评论篇真有条目", len(its) > 0, "n=" + str(len(its)))
            check("MC·条目字段洗净", all(x.get("text") and "<p>" not in x.get("text", "")
                  and x.get("author") for x in its), its[:1])
            check("MC·paging 官方口径", "is_end" in (r.get("paging") or {}), r.get("paging"))
            check("MC·无「已发布」", "已发布" not in str(r), "")
            g2 = api("/api/zhihu/my-comments?url=" + pick["url"].replace("/", "%2F").replace(":", "%3A"))
            check("MC·GET带url=读评论", g2.get("ok") is True and g2.get("data_mode") == "own_comments"
                  and len(g2.get("items") or []) == len(its), g2.get("data_mode", ""))
            cmeta = g2.get("content") or {}
            check("MC·GET返回所属创作", cmeta.get("url") == pick["url"]
                  and isinstance(cmeta.get("title"), str), cmeta)
    else:
        # 未配置/CLI 不可用：诚实引导分支（不编数据）
        check("MC·列表失败诚实引导", bool(r.get("error")) is False and c.get("error")
              and "能力边界" in (c.get("capability_note") or "")
              and bool(c.get("guide")) and bool(c.get("action_url")),
              (c.get("code"), c.get("error")))
        check("MC·失败无假条目", not c.get("items"), "")
        # GET 端点同一路径诚实失败
        g0 = api("/api/zhihu/my-comments?limit=5")
        check("MC·GET未配置同诚实", g0.get("ok") is False and bool(g0.get("hint"))
              and not g0.get("items"), (g0.get("code"), str(g0.get("error"))[:40]))


# ── 4. 选题推荐：三档降级 + 来源标签 + 缓存 ──────────────────
def test_recommend():
    print("\n===== 选题推荐（question recommend 接线）=====")
    r = api("/api/question/recommend", "POST", {})
    mode = r.get("data_mode")
    check("QR·真跑产出", r.get("ok") is True and mode in ("recommend", "hot_only", "empty"),
          mode)
    check("QR·诚实说明在", bool(r.get("honest_note")), r.get("honest_note", ""))
    groups = r.get("groups") or []
    allit = [it for g in groups for it in (g.get("items") or [])]
    check("QR·只列问题型真实命中", all("/question/" in (it.get("url") or "")
          and it.get("title") and it.get("basis") and it.get("from") for it in allit),
          "n=" + str(len(allit)))
    check("QR·URL 互异", len({it["url"] for it in allit}) == len(allit), "")
    if mode == "recommend":
        check("QR·recommend 档有官方推荐组", any(g.get("from", "").startswith("recommend")
              for g in groups), [g.get("from") for g in groups])
        check("QR·热榜组标注非个性化", all("非个性化" in g.get("basis", "")
              for g in groups if g.get("from") == "hot"), "")
    elif mode == "hot_only":
        check("QR·hot_only 全是热榜+标注", all(g.get("from") == "hot" for g in groups)
              and "不是个性化推荐" in (r.get("honest_note") or ""), r.get("honest_note", ""))
    else:
        check("QR·empty 档不编题", groups == [], "")
    # 「你能写」3 选题（_qr_picks 确定性挑选）：每条附 why；零数据 picks=[]
    picks = r.get("picks") or []
    if groups:
        check("QR·picks 恰 3 条", len(picks) == 3, "n=" + str(len(picks)))
        check("QR·picks 每条有为什么适合你", all(p.get("why") and len(p.get("why") or "") >= 10
              and p.get("title") and "/question/" in (p.get("url") or "") for p in picks),
              [p.get("why", "")[:20] for p in picks])
        check("QR·picks 来源可核对", all(p.get("from") in ("recommend_topic", "recommend_profile", "hot")
              and p.get("basis") for p in picks), [p.get("from") for p in picks])
        hot_grp = next((g for g in groups if g.get("from") == "hot"), None)
        if hot_grp:
            check("QR·热榜URL已归一化为question型",
                  all("/question/" in (it.get("url") or "") and "api.zhihu.com" not in it.get("url", "")
                      for it in hot_grp.get("items") or []), [it.get("url") for it in hot_grp.get("items")[:2]])
            check("QR·picks含why引用收藏话题或来源", all(
                ("收藏" in p.get("why", "") or "画像" in p.get("why", "") or "主题" in p.get("why", "")
                 or "热榜" in p.get("why", "")) for p in picks), "")
    else:
        check("QR·零数据picks空(置灰)", picks == [], "n=" + str(len(picks)))
    check("QR·无「已发布」", "已发布" not in str(r), "")
    # 缓存：二次调用同数据
    r2 = api("/api/question/recommend", "POST", {})
    check("QR·10分钟缓存命中", r2.get("data_mode") == mode and r2.get("groups") == groups, "")
    # query 路径
    rq = api("/api/question/recommend", "POST", {"query": "读书"})
    check("QR·query 路径产出", rq.get("ok") is True
          and rq.get("data_mode") in ("recommend", "hot_only", "empty"), rq.get("data_mode"))
    if rq.get("data_mode") == "recommend":
        check("QR·query 组标主题来源", any("读书" in g.get("basis", "")
              for g in rq.get("groups") or []), [g.get("basis") for g in rq.get("groups") or []])


# ── 5. 单元级：CLI 形状解析 / 诚实失败 / 三档降级 / 声线确定性 ──
def test_unit():
    print("\n===== 单元级：mock CLI 形状 / 降级 / 声线 =====")
    sys.path.insert(0, os.path.join(ROOT, "server"))
    import zhihu_cli as zc
    import main as m

    orig_run = zc._run
    orig_call = m.budget.call
    orig_rec = zc.question_recommend
    orig_hot = m.zhihu_hot
    orig_mc = zc.me_comments

    # me_comments：真实 CLI 形状（2026-12-01 实测）→ 洗净 HTML / Children / Paging
    zc._run = lambda args, timeout=40: {"ok": True, "data": {"Code": 0, "Data": {"Items": [
        {"Comment": {"ID": 1, "Content": "<p>第一条</p>", "LikeCount": 8,
                     "AuthorToken": "u1", "CreatedAt": int(time.time()) - 86400},
         "Children": [{"Comment": {"ID": 2, "Content": "子评论", "LikeCount": 1,
                                   "AuthorToken": "u2", "CreatedAt": 0}}]},
        {"Comment": {"ID": 3, "Content": "", "AuthorToken": "u3"}}],
        "Paging": {"IsEnd": False, "NextOffset": 5}}}}
    r = zc.me_comments("https://zhuanlan.zhihu.com/p/1")
    check("U·评论解析洗净", r.get("ok") and r.get("count") == 1
          and r["items"][0]["text"] == "第一条" and r["items"][0]["like_count"] == 8
          and r["items"][0]["days_ago"] == 1, r.get("items"))
    check("U·Children 解析", r["items"][0]["children"][0]["text"] == "子评论", "")
    check("U·paging NextOffset", r.get("paging") == {"is_end": False, "next_offset": 5}, r.get("paging"))
    # Code=10001（第三方/不可访问实测）→ 诚实失败
    zc._run = lambda args, timeout=40: {"ok": True, "data": {
        "Code": 10001, "Message": "content is unavailable", "Data": None}}
    r = zc.me_comments("https://zhuanlan.zhihu.com/p/1")
    check("U·Code!=0 诚实失败", r.get("ok") is False and r.get("code") == "10001"
          and "unavailable" in (r.get("error") or ""), r)
    r = zc.me_comments("http://example.com/x")
    check("U·非 HTTPS 知乎 URL 拦下", r.get("ok") is False, r.get("error", ""))

    # me_contents：NextOffset 字符串 → int；字段归一
    zc._run = lambda args, timeout=40: {"ok": True, "data": {"Code": 0, "Data": {"Items": [
        {"ContentType": "article", "Url": "https://zhuanlan.zhihu.com/p/9",
         "Title": "我的文章", "Summary": "摘要", "CreatedAt": 1794624788,
         "LikeCount": 2, "CommentCount": 6}],
        "Paging": {"IsEnd": False, "NextOffset": "5", "Totals": 38}}}}
    r = zc.me_contents()
    check("U·创作列表归一", r.get("ok") and r["items"][0]["comment_count"] == 6
          and r["items"][0]["type"] == "article" and r["paging"]["next_offset"] == 5
          and r["paging"]["totals"] == 38, r.get("items"))

    # question_recommend：只收问题型；空 query 拦下；不传 query 走画像
    captured = {}
    def _cap(args, timeout=40):
        captured["args"] = args
        return {"ok": True, "data": {"Code": 0, "Data": {"Items": [
            {"Title": "问题甲", "Url": "https://www.zhihu.com/question/1"},
            {"Title": "文章乙", "Url": "https://zhuanlan.zhihu.com/p/2"}]}}}
    zc._run = _cap
    r = zc.question_recommend(None, 5)
    check("U·推荐只收问题型", r.get("ok") and r.get("count") == 1
          and r["items"][0]["url"].endswith("/question/1"), r.get("items"))
    check("U·不传 query 无 --query", "--query" not in captured["args"], captured["args"])
    r = zc.question_recommend("  ", 5)
    check("U·空白 query 拦下", r.get("ok") is False, r.get("error", ""))
    zc.question_recommend("读书", 5)
    check("U·传 query 带 --query", "--query" in captured["args"]
          and "读书" in captured["args"], captured["args"])

    # 端点级三档降级：推荐全灭 + 热榜灭 → empty；热榜活 → hot_only（标非个性化）
    zc.question_recommend = lambda query=None, count=5: {"ok": False, "error": "unit disabled"}
    async def _hot_dead():
        raise RuntimeError("unit: hot disabled")
    m.zhihu_hot = _hot_dead
    m._CACHE.pop("qr:", None)
    old_favs = m.SESSION.get("real_favorites")
    m.SESSION["real_favorites"] = []
    r = asyncio.run(m.question_recommend_view({}))
    check("U·全灭→empty 不编题", r.get("ok") and r.get("data_mode") == "empty"
          and r.get("groups") == [] and "不装" in (r.get("honest_note") or ""), r.get("honest_note", ""))
    async def _hot_ok():
        return {"items": [{"title": "热榜问题甲", "url": "https://www.zhihu.com/question/77"}]}
    m.zhihu_hot = _hot_ok
    m._CACHE.pop("qr:", None)
    r = asyncio.run(m.question_recommend_view({}))
    check("U·推荐灭热榜活→hot_only", r.get("data_mode") == "hot_only"
          and r["groups"][0]["from"] == "hot"
          and "非个性化" in r["groups"][0]["basis"]
          and "不是个性化推荐" in r["honest_note"], r.get("honest_note", ""))
    # 收藏话题路径：topics.profile 单一事实来源 → basis 标「收藏话题」
    zc.question_recommend = lambda query=None, count=5: {"ok": True, "items": [
        {"title": "推荐问题" + str(query or "画像"), "url": "https://www.zhihu.com/question/"
         + str(abs(hash(str(query))) % 99999)}]}
    m.SESSION["real_favorites"] = [
        {"title": "考研学习方法总结", "url": "https://www.zhihu.com/question/1/answer/1"},
        {"title": "大学读书教育思考", "url": "https://www.zhihu.com/question/2/answer/2"}]
    m._CACHE.pop("qr:", None)
    r = asyncio.run(m.question_recommend_view({}))
    check("U·收藏话题进 basis", r.get("data_mode") == "recommend"
          and any("收藏话题" in g.get("basis", "") for g in r.get("groups") or []),
          [g.get("basis") for g in r.get("groups") or []])
    m.SESSION["real_favorites"] = old_favs
    m._CACHE.pop("qr:", None)

    # _qr_picks 纯函数：优先收藏话题档、每档 2 席、单档补齐到 3、去重、零命中空
    g = [{"basis": "知乎官方推荐 · 你的收藏话题「AI 与大模型」（37 篇）", "from": "recommend_topic",
          "items": [{"title": "t1", "url": "https://www.zhihu.com/question/1"},
                    {"title": "t2", "url": "https://www.zhihu.com/question/2"},
                    {"title": "t3", "url": "https://www.zhihu.com/question/3"}]},
         {"basis": "知乎官方推荐 · 按你账号画像", "from": "recommend_profile",
          "items": [{"title": "p1", "url": "https://www.zhihu.com/question/4"}]},
         {"basis": "今日热榜话题（非个性化推荐）", "from": "hot",
          "items": [{"title": "h1", "url": "https://www.zhihu.com/question/5"}]}]
    picks, tb = m._qr_picks(g, "")
    check("U·picks收藏话题档优先+why含篇数", len(picks) == 3
          and picks[0]["title"] == "t1" and picks[0]["topic_tag"] == "AI 与大模型"
          and "37 篇" in picks[0]["why"], picks[0]["why"] if picks else "")
    check("U·picks每档2席(第3席画像非热榜)", picks[2]["title"] == "p1"
          and picks[2]["from"] == "recommend_profile", [p["from"] for p in picks])
    check("U·picks topic_basis", tb == {"AI 与大模型": 3}, tb)
    picks, _ = m._qr_picks([{"basis": "今日热榜话题（非个性化推荐）", "from": "hot",
                             "items": [{"title": "h%d" % i, "url": "https://www.zhihu.com/question/%d" % (100 + i)}
                                       for i in range(3)]}], "")
    check("U·单档补齐到3", len(picks) == 3 and all("热榜" in p["why"] for p in picks),
          [p["title"] for p in picks])
    picks, _ = m._qr_picks([], "")
    check("U·零命中picks空", picks == [], "")
    # hot URL 归一化：api.zhihu.com/questions/<id> → www.zhihu.com/question/<id>
    async def _hot_api():
        return {"items": [{"title": "热榜甲", "url": "https://api.zhihu.com/questions/2110676979896809184"},
                          {"title": "热榜乙", "url": "https://www.zhihu.com/question/12345"},
                          {"title": "热榜丙", "url": "https://api.zhihu.com/questions/999888777"}]}
    m.zhihu_hot = _hot_api
    zc.question_recommend = lambda query=None, count=5: {"ok": False, "error": "unit disabled"}
    m._CACHE.pop("qr:", None)
    r = asyncio.run(m.question_recommend_view({}))
    hots = [it["url"] for g2 in r.get("groups") or [] for it in (g2.get("items") or [])]
    check("U·hot_only+URL归一化", r.get("data_mode") == "hot_only"
          and len(hots) == 3 and all(u.startswith("https://www.zhihu.com/question/") for u in hots), hots)
    check("U·hot_only picks仍3条含热榜why", len(r.get("picks") or []) == 3
          and all("热榜" in p.get("why", "") for p in r.get("picks") or []),
          [p["title"] for p in r.get("picks") or []])

    # me/comments 端点：AUTH_REQUIRED → 引导 zhihu-cli init；不编数据
    zc.me_comments = lambda *a, **k: {"ok": False, "error": "请登录知乎开放平台", "code": "AUTH_REQUIRED"}
    r = asyncio.run(m.me_comments_view({"url": "https://zhuanlan.zhihu.com/p/1"}))
    check("U·未配置→init 引导", r.get("ok") is False and "zhihu-cli init" in (r.get("guide") or "")
          and "能力边界" in (r.get("capability_note") or "") and not r.get("items"), r.get("guide", ""))

    # 声线确定性：_aq_opening 三档互异含特征词；_pub_answer_prompt 声线行 + 判据不动
    ops = {p: m._aq_opening(p, "读书") for p in ("先生", "同伴", "恋人")}
    check("U·提问开场三档互异", len(set(ops.values())) == 3
          and "前提" in ops["先生"] and "定义" in ops["先生"]
          and "我也" in ops["同伴"] and "卡" in ops["同伴"] and "在意" in ops["恋人"], ops)
    prompts = {p: m._pub_answer_prompt(TOPIC, "", "立场", EVIDENCE, "", "", persona=p)
               for p in ("先生", "同伴", "恋人")}
    check("U·草稿 prompt 声线互异", len(set(prompts.values())) == 3
          and "前提" in prompts["先生"] and "我也" in prompts["同伴"] and "在意" in prompts["恋人"], "")
    check("U·七条判据一字未动", all("400-600 字" in t and "结尾留一个能引发讨论的问题" in t
          and "他没写就不编个人经历" in t for t in prompts.values()), "")
    fav_prompt = m._pub_fav_prompt("t", "s", "u", "b")
    check("U·favorite prompt 未动", "400-600 字" in fav_prompt and "【声线】" not in fav_prompt, "")
    for p, w in (("先生", "前提"), ("同伴", "我也"), ("恋人", "在意")):
        d = m._pub_answer_fallback(TOPIC, "立场", EVIDENCE, p)
        check("U·降级开场·" + p, w in d and EVIDENCE in d and "我以前的经历" not in d, d[:40])

    # ask 模型全灭：开场仍在（零模型），S2 兜底契约不回退
    async def _no_model(*a, **k):
        raise RuntimeError("unit: model disabled")
    m.budget.call = _no_model
    zc._run = lambda args, timeout=40: {"ok": False, "error": "unit disabled"}
    r = asyncio.run(m.ask_polish({"idea": IDEA, "persona": "同伴"}))
    check("U·模型灭开场仍在", r.get("ok") and r.get("degraded")
          and "我也" in (r.get("opening") or ""), r.get("opening", ""))

    zc._run = orig_run
    zc.question_recommend = orig_rec
    zc.me_comments = orig_mc
    m.zhihu_hot = orig_hot
    m.budget.call = orig_call


# ── 6. Playwright 1440：新入口 + 三 overlay + 声线切换 ────────
def test_ui_desktop():
    print("\n===== UI 1440x900：选题推荐 / 我的评论区 / 声线切换 =====")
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

        # 工具区默认折叠（S1 契约）→ 展开后两个新入口在
        collapsed = pg.evaluate("document.getElementById('toolsBody').style.display === 'none'")
        check("UI·工具区默认折叠(S1)", collapsed, "")
        pg.evaluate("sideOpenTools(true)")
        check("UI·知乎参与两入口", pg.evaluate(
            "!!document.getElementById('btnQr') && !!document.getElementById('btnMc')"), "")

        # 选题推荐 overlay
        pg.click("#btnQr")
        pg.wait_for_selector("#qrOverlay.show", timeout=5000)
        pg.wait_for_function(
            "()=>{const o=document.getElementById('qrOverlay');"
            "return o && !o.innerText.includes('正在取推荐');}", timeout=90000)
        qr = pg.evaluate("(()=>{const o=document.getElementById('qrOverlay');"
                         "return {text:o.innerText, items:o.querySelectorAll('.qr-item').length,"
                         "picks:o.querySelectorAll('#qrPicks .qr-pick').length,"
                         "whys:Array.from(o.querySelectorAll('#qrPicks .qr-why')).map(x=>x.textContent),"
                         "zero:!!o.querySelector('.qr-zero'),"
                         "basis:Array.from(o.querySelectorAll('.qr-basis')).map(x=>x.textContent)};})()")
        check("UI·推荐渲染(条目或诚实空态)", qr["items"] > 0 or "不装" in qr["text"]
              or "暂不可用" in qr["text"] or "没取到" in qr["text"], "n=" + str(qr["items"]))
        if qr["items"] > 0:
            check("UI·来源标签在", len(qr["basis"]) > 0 and all(x for x in qr["basis"]), qr["basis"])
            check("UI·picks主区3条", qr["picks"] == 3, "n=" + str(qr["picks"]))
            check("UI·每条为什么适合你", len(qr["whys"]) == 3 and all("为什么适合你" in w and len(w) > 15
                  for w in qr["whys"]), qr["whys"][:1])
            check("UI·明细默认折叠", pg.evaluate(
                "document.getElementById('qrAll') && document.getElementById('qrAll').style.display === 'none'"), "")
            pg.click("#qrOverlay #qrMore")
            check("UI·明细可展开", pg.evaluate(
                "document.getElementById('qrAll').style.display !== 'none'"), "")
            check("UI·无「已发布」", "已发布" not in qr["text"], "")
            pg.screenshot(path=os.path.join(TMP, "play5s3_qr.png"))
            pg.click("#qrOverlay #qrPicks .qr-go")
            pg.wait_for_selector("#afOverlay.show", timeout=5000)
            pg.wait_for_selector("#afOverlay #afStance", timeout=60000)
            t = pg.evaluate("document.getElementById('afTopic').value")
            check("UI·搭四格衔接", bool(t), t)
            pg.evaluate("document.getElementById('afOverlay').classList.remove('show')")
        else:
            check("UI·零数据置灰态", qr["zero"], qr["text"][:60])
        pg.evaluate("document.getElementById('qrOverlay').classList.remove('show')")

        # 我的评论区 overlay（三分支：列表 / 引导 / 空态，都必须诚实）
        pg.click("#btnMc")
        pg.wait_for_selector("#mcOverlay.show", timeout=5000)
        pg.wait_for_function(
            "()=>{const o=document.getElementById('mcOverlay');"
            "return o && !o.innerText.includes('正在取你的创作列表');}", timeout=60000)
        mc = pg.evaluate("(()=>{const o=document.getElementById('mcOverlay');"
                         "return {text:o.innerText, rows:o.querySelectorAll('.mc-go').length};})()")
        check("UI·边界声明常驻", "能力边界" in mc["text"] or "拿不到" in mc["text"], mc["text"][:80])
        honest = (mc["rows"] > 0 or "Access Secret" in mc["text"]
                  or "还没有公开创作" in mc["text"] or "取不到" in mc["text"])
        check("UI·列表或诚实引导(不编数据)", honest, "rows=" + str(mc["rows"]))
        check("UI·MC 无「已发布」", "已发布" not in mc["text"], "")
        pg.screenshot(path=os.path.join(TMP, "play5s3_mc.png"))
        if mc["rows"] > 0:
            pg.click("#mcOverlay .mc-go")
            pg.wait_for_function(
                "()=>{const o=document.getElementById('mcOverlay');"
                "return o && !o.innerText.includes('正在取《');}", timeout=60000)
            cm = pg.evaluate("(()=>{const o=document.getElementById('mcOverlay');"
                             "return {text:o.innerText, n:o.querySelectorAll('.mc-cm').length};})()")
            check("UI·评论或诚实空态", cm["n"] > 0 or "还没有评论" in cm["text"]
                  or "取不到" in cm["text"] or "额度" in cm["text"], "n=" + str(cm["n"]))
            check("UI·所属创作行在", "所属创作" in cm["text"] or "额度" in cm["text"], cm["text"][:100])
            check("UI·只读+不代发声明", "只读" in cm["text"] and "代发" in cm["text"], "")
            pg.click("#mcOverlay #mcBack")
            pg.wait_for_timeout(400)
            back = pg.evaluate("document.getElementById('mcOverlay').innerText")
            check("UI·返回创作列表", "创作" in back, back[:60])
        pg.evaluate("document.getElementById('mcOverlay').classList.remove('show')")

        # aq 声线：磨想法 → 开场随人格切换（零模型、即时）
        pg.evaluate("aqOpen()")
        pg.wait_for_selector("#aqOverlay.show", timeout=5000)
        check("UI·aq 人格行在", pg.evaluate(
            "document.querySelectorAll('#aqOverlay .aq-rp').length === 3"), "")
        check("UI·aq 选题推荐入口", pg.evaluate("!!document.getElementById('aqQrEntry')"), "")
        pg.fill("#aqIdea", IDEA)
        pg.click("#aqGo")
        pg.wait_for_selector("#aqVoice", timeout=120000)
        v1 = pg.evaluate("document.getElementById('aqVoice').textContent")
        check("UI·先生开场(前提/定义)", "前提" in v1 and "定义" in v1, v1)
        pg.click("#aqOverlay .aq-rp[data-p='同伴']")
        pg.wait_for_timeout(200)
        v2 = pg.evaluate("document.getElementById('aqVoice').textContent")
        check("UI·切阿修开场(我也/卡)", "我也" in v2 and "卡" in v2 and v2 != v1, v2)
        pg.click("#aqOverlay .aq-rp[data-p='恋人']")
        pg.wait_for_timeout(200)
        v3 = pg.evaluate("document.getElementById('aqVoice').textContent")
        check("UI·切月见开场(在意)", "在意" in v3 and v3 != v2, v3)
        cands = pg.evaluate("document.querySelectorAll('#aqOverlay .aq-cand').length")
        check("UI·S2 候选契约在", cands >= 3, "n=" + str(cands))
        pg.screenshot(path=os.path.join(TMP, "play5s3_aq_voice.png"))
        pg.evaluate("document.getElementById('aqOverlay').classList.remove('show')")

        # af 草稿声线标注：随人格切换
        pg.evaluate("afOpen({title:'" + TOPIC + "'})")
        pg.wait_for_selector("#afVoice", timeout=60000)
        f1 = pg.evaluate("document.getElementById('afVoice').textContent")
        check("UI·af 声线标注在", "草稿声线" in f1, f1)
        pg.click("#afOverlay .af-rp[data-p='恋人']")
        pg.wait_for_timeout(200)
        f2 = pg.evaluate("document.getElementById('afVoice').textContent")
        check("UI·af 声线随人格变", f2 != f1 and "在意" in f2, f2)
        pg.evaluate("document.getElementById('afOverlay').classList.remove('show')")

        check("UI·全程零 JS 错误", not errs, errs[:2])
        b.close()


# ── 7. Playwright 390：单列无溢出 ────────────────────────────
def test_ui_mobile():
    print("\n===== UI 390x844：新 overlay 单列无溢出 =====")
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 390, "height": 844})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','" + CID_UI + "m');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)
        pg.evaluate("qrOpen()")
        pg.wait_for_selector("#qrOverlay.show", timeout=5000)
        pg.wait_for_function(
            "()=>{const o=document.getElementById('qrOverlay');"
            "return o && !o.innerText.includes('正在取推荐');}", timeout=90000)
        ow = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        check("UI390·推荐无横向溢出", ow, "")
        pg.screenshot(path=os.path.join(TMP, "play5s3_qr_390.png"))
        pg.evaluate("document.getElementById('qrOverlay').classList.remove('show')")
        pg.evaluate("mcOpen()")
        pg.wait_for_selector("#mcOverlay.show", timeout=5000)
        pg.wait_for_function(
            "()=>{const o=document.getElementById('mcOverlay');"
            "return o && !o.innerText.includes('正在取你的创作列表');}", timeout=60000)
        ow = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        check("UI390·评论区无横向溢出", ow, "")
        check("UI390·零 JS 错误", not errs, errs[:2])
        b.close()


def main():
    t0 = time.time()
    test_ask_voice()
    test_answer_voice()
    test_me_comments()
    test_recommend()
    test_unit()
    test_ui_desktop()
    test_ui_mobile()
    n_pass = sum(1 for _, ok, _ in RESULTS if ok)
    print("\n" + "=" * 50)
    print("play5 Sprint3: %d/%d PASS (%.0fs)" % (n_pass, len(RESULTS), time.time() - t0))
    for name, ok, detail in RESULTS:
        if not ok:
            print("  FAIL: " + name + " — " + detail[:120])
    sys.exit(0 if n_pass == len(RESULTS) else 1)


if __name__ == "__main__":
    main()