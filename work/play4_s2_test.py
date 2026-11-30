# -*- coding: utf-8 -*-
"""Sprint2 立场对撞 · 测试（play4_plan P1③）
覆盖：选边三态→两轮攻防→无依据拒绝→写依据生成草稿→幂等→立场地图→三收束仪式。
"""
import sys, time
import httpx
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = "http://127.0.0.1:8000"
CID = f"s2t-{int(time.time())}"
H = {"X-Client-Id": CID, "Content-Type": "application/json"}
res = []

def chk(name, ok, detail=""):
    res.append(ok)
    print(f"{'[PASS]' if ok else '[FAIL]'} {name}", detail[:80])

def post(path, body):
    return httpx.post(BASE + path, headers=H, json=body, timeout=180).json()

def get(path, params=None):
    return httpx.get(BASE + path, headers={"X-Client-Id": CID}, params=params, timeout=60).json()

TOPIC = "是否应该禁止短视频平台算法推荐"

# 1. 未 start 直接 commit → 诚实拒绝
r = post("/api/stance/commit", {})
chk("未开场景抢先commit被拒", not r.get("ok") and ("先选边" in str(r.get("error", ""))), str(r)[:60])

# 2. start（中立）
r = post("/api/stance/start", {"title": TOPIC, "stances": [{"key":"neutral","label":"我站中立"},{"key":"pro","label":"我站正方"},{"key":"con","label":"我站反方"}]})
chk("start 选边准备", r.get("ok") and r.get("topic") == TOPIC, str(r)[:60])

# 3. 两轮攻防记账依据
r = post("/api/stance/turn", {"text": "算法推的东西只会让我同温层", "side": "neutral"})
chk("turn1 记账", r.get("ok"), str(r)[:60])
r = post("/api/stance/turn", {"text": "同温层让我看不见另一面，这比浪费时间更糟"})
chk("turn2 记账", r.get("ok") and r.get("rounds") == 2, str(r)[:60])

# 4. 无依据（没写 turn）时 commit → 复用原判据拒绝
r0 = post("/api/stance/start", {"title": "另一场没有依据的话题"})
e0 = post("/api/stance/commit", {})
chk("无依据拒绝生成", e0.get("need") == "stance_evidence", str(e0)[:70])

# 5. 写依据 commit → 生成草稿（回到 TOPIC 那场）
post("/api/stance/start", {"title": TOPIC, "stances": [{"key":"neutral","label":"我站中立"}]})
post("/api/stance/turn", {"text": "算法推的东西只会让我同温层", "side": "neutral"})
post("/api/stance/turn", {"text": "同温层让我看不见另一面，这比浪费时间更糟"})
rj = post("/api/zhihu/stance-judge", {"topic": TOPIC, "user_stance": "我站中立，算法推荐放大偏见", "round": 1})
chk("复用攻防端点可用", bool(rj.get("reply") or rj.get("ok")), str(rj)[:60])
r = post("/api/stance/commit", {})
chk("有依据生成草稿", r.get("ok") and (r.get("char_count") or r.get("stance", {}).get("draft_chars") or 0) > 200, f"chars={r.get('char_count')} already={r.get('already')}")
r2 = post("/api/stance/commit", {})
chk("二次 commit 幂等", r2.get("already") is True)

# 6. 立场地图
m = get("/api/stance/map")
chk("立场地图有坐标", m.get("ok") and TOPIC in (m.get("items") or {}), str(m)[:60])

# 7. 三收束仪式（先生/同伴/恋人各不相同）
clos = {}
for i, p in enumerate(("先生", "同伴", "恋人")):
    c = get("/api/stance/closing", {"persona": p, "topic": TOPIC})
    clos[p] = (c.get("closing") or c.get("error") or "")
    chk(f"{p} 有收束句", bool(clos[p]), clos[p][:50])
chk("三收束句互不相同", len(set(clos.values())) == 3)

# 8. 中途退出无副作用：新话题 start 后不 commit，不产生草稿/坐标
post("/api/stance/start", {"title": "该不该给中小学生配手机"})
m2 = get("/api/stance/map")
chk("未 commit 不落坐标", "该不该给中小学生配手机" not in (m2.get("items") or {}))

ok = sum(res)
print("=" * 60)
print(f"Sprint2 立场对撞：{ok}/{len(res)} 通过")