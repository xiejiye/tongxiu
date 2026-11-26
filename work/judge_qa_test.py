# -*- coding: utf-8 -*-
"""评委刁钻问题压力测试

每个问题都用真实 API 数据回答。答不上的，就是产品缺口。

问题来源：黑客松决赛现场评委最容易问的 10 类质疑。
判定标准：不是「接口返回 200」，而是「能不能拿出可验证的数据/证据」。
"""
import json
import sys
import time

import httpx

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = "http://127.0.0.1:8000"
results = []


def check(q, ok, answer=""):
    results.append((q, ok, answer))
    print(f"{'PASS' if ok else 'FAIL'} | {q}")
    if answer:
        print(f"       答: {answer[:150]}")


def main():
    H = {"X-Client-Id": f"qa-{int(time.time())}"}

    # 先填演示数据，让所有问题都有数据可答
    httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=60)

    # ---- Q1 遗忘曲线 ----
    st = httpx.get(f"{BASE}/api/review/stats", headers=H, timeout=30).json()
    ok = (st.get("total", 0) >= 3 and isinstance(st.get("distribution"), dict)
          and 0 < st.get("avg_retrievability", 0) <= 1)
    check("Q1「遗忘曲线现在什么样？」", ok,
          f"平均留存 {round(st.get('avg_retrievability',0)*100)}% · {st.get('total')}项 "
          f"· {st.get('due')}项待复习 · 分布 {st.get('distribution')}")

    # ---- Q2 知识地图枢纽 ----
    km = httpx.get(f"{BASE}/api/knowledge-map", headers=H, timeout=30).json()
    hub = (km.get("hubs") or [{}])[0]
    ok = bool(hub.get("skill")) and hub.get("cross", 0) >= 2
    check("Q2「知识地图的枢纽技能是哪个？」", ok,
          f"「{hub.get('skill')}」连接 {hub.get('cross')} 个领域 {hub.get('domains')}")

    # ---- Q3 三种人格差异（要有实际输出）----
    replies = {}
    for p in ["先生", "同伴", "恋人"]:
        try:
            d = httpx.post(f"{BASE}/api/judge/heavy",
                           json={"persona": p, "answer": "费曼就是讲给别人听，卡壳了回去重读",
                                 "backend": "kanshan"}, headers=H, timeout=200).json()
            rp = d.get("reply") or ""
            is_fb = any(m in rp for m in ("连不上模型", "模型暂不可用"))
            replies[p] = "" if is_fb else rp
        except Exception:
            replies[p] = ""
    got = [p for p, t in replies.items() if t]
    uniq = len(set(replies[p][:40] for p in got))
    ok = len(got) >= 2 and uniq >= 2
    check("Q3「三种人格差在哪？给我看输出」", ok,
          f"{len(got)}/3 有内容，{uniq} 种不同表达 | 先生: {replies.get('先生','')[:40]}")

    # ---- Q4 AI 成本 ----
    bs = httpx.get(f"{BASE}/api/budget/stats", timeout=30).json()
    ok = bs.get("calls", 0) > 0 and "tokens_est" in bs and "paid" in bs
    check("Q4「你们 AI 成本多少？」", ok,
          f"调用 {bs.get('calls')} 次 · 免费 {bs.get('free')} · 付费 {bs.get('paid')} "
          f"· tokens {bs.get('tokens_est')} · 缓存命中 {bs.get('cache_hits')}")

    # ---- Q5 数据持久化 ----
    ss = httpx.get(f"{BASE}/api/store/stats", timeout=30).json()
    ok = ss.get("enabled") and ss.get("users", 0) >= 1
    check("Q5「数据存哪？重启会丢吗？」", ok,
          f"SQLite {ss.get('db_kb')}KB · {ss.get('users')} 个用户落盘")

    # ---- Q6 防幻觉（段落锚点）----
    r = httpx.post(f"{BASE}/api/judge/light",
                   json={"persona": "先生", "answer": "讲出来能发现哪里没懂",
                         "backend": "kanshan"}, headers=H, timeout=200).json()
    qp = r.get("quote_para")
    ok = isinstance(qp, int) and 1 <= qp <= 20
    check("Q6「怎么防幻觉？」", ok,
          f"quote_para={qp}(int) 锚定原文 · 引用「{(r.get('quote') or '')[:40]}」")

    # ---- Q7 防刷（乱码输入）----
    bad_inputs = ["asdfghjkl", "。。。", "1", "qwertyuiop", ""]
    rejected = 0
    for b in bad_inputs:
        try:
            d = httpx.post(f"{BASE}/api/judge/light",
                           json={"persona": "先生", "answer": b, "backend": "kanshan"},
                           headers=H, timeout=180).json()
            if d.get("pass") is False and d.get("rejected"):
                rejected += 1
        except Exception:
            pass
    ok = rejected == len(bad_inputs)
    check("Q7「学生乱答会不会被判通过？」", ok,
          f"{rejected}/{len(bad_inputs)} 被程序拦下（asdfghjkl/。。。/1/qwerty/空）")

    # ---- Q8 防刷不能误伤正常答案 ----
    good = httpx.post(f"{BASE}/api/judge/light",
                      json={"persona": "先生",
                            "answer": "因为讲给别人听的时候，卡壳的地方就是我没真懂的地方",
                            "backend": "kanshan"}, headers=H, timeout=200).json()
    ok = not good.get("rejected")
    check("Q8「正常答案不会被误拦」", ok,
          f"rejected={good.get('rejected')} pass={good.get('pass')}")

    # ---- Q9 超长输入 ----
    try:
        long_ans = "费曼学习法就是讲给别人听，讲到卡壳回去重读再简化。" * 60
        rr = httpx.post(f"{BASE}/api/judge/light",
                        json={"persona": "先生", "answer": long_ans, "backend": "kanshan"},
                        headers=H, timeout=240)
        ok = rr.status_code == 200
        check("Q9「粘贴超长文本会崩吗？」", ok, f"{len(long_ans)} 字 → HTTP {rr.status_code}")
    except Exception as e:
        check("Q9「粘贴超长文本会崩吗？」", False, f"{type(e).__name__}")

    # ---- Q10 不存在的资源 ----
    rr = httpx.post(f"{BASE}/api/review/submit",
                    json={"skill": "不存在的技能XYZ", "rating": 3},
                    headers=H, timeout=30)
    ok = rr.status_code == 404
    check("Q10「请求不存在的资源？」", ok, f"HTTP {rr.status_code}（404 合理）")

    print("=" * 66)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"评委 10 问：{passed}/{len(results)} 能用真实数据回答")
    if passed < len(results):
        print("答不上来的：")
        for q, ok, _ in results:
            if not ok:
                print(f"  · {q}")
    return passed == len(results)


if __name__ == "__main__":
    try:
        ok = main()
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        ok = False
    sys.exit(0 if ok else 1)
