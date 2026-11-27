# -*- coding: utf-8 -*-
"""L4 稳定性压测 —— 把「依赖模型，无法自动断言」变成可测的数字

## 为什么必须做

评分自检里我写了三条「无法自动断言」的扣分项，其中一条是：
  「L4 产出稳定性（依赖模型，已加 3 次重试）」

「无法测」是个借口。L4 稳不稳定，跑 10 次就知道了。

## 判定标准

- 成功率 ≥ 80% 算可接受（模型层偶发波动是常态）
- 每次必须有 upset + insight + caveat（L4 的三要件）
- 记录 P50 / P90 耗时，超过 45s 的比例不能 > 20%

## 为什么要测 caveat

L4 是「推翻旧认知」的层，最容易被模型写成武断断言。
caveat 缺失说明诚实性闸门失效——这比「产出空」更危险，
因为用户会信一个不该信的断言。
"""
import statistics
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import httpx

BASE = "http://127.0.0.1:8000"
RUNS = 10
TOPICS = [
    "费曼学习法", "为什么越努力越焦虑", "沉没成本", "为什么商场一楼卖化妆品",
    "第一笔储蓄怎么配置", "认知偏差", "如何搭建知识体系", "为什么聪明人会做蠢事",
    "复利思维", "为什么我们都害怕开始",
]


def main():
    rows = []
    print(f"L4 稳定性压测 · {RUNS} 次\n")

    for i in range(RUNS):
        cid = f"l4stab-{int(time.time())}-{i}"
        H = {"X-Client-Id": cid}
        # 每次用新会话 + seed（L4 需要等级/试读）
        try:
            httpx.post(f"{BASE}/api/demo/seed", json={}, headers=H, timeout=90)
        except Exception:
            pass

        topic = TOPICS[i % len(TOPICS)]
        t0 = time.time()
        try:
            d = httpx.post(f"{BASE}/api/ladder/depth",
                           json={"topic": topic, "layer": 4},
                           headers=H, timeout=420).json()
        except Exception as e:
            d = {"ok": False, "error": f"{type(e).__name__}"}
        cost = round(time.time() - t0, 1)

        ok = bool(d.get("ok")
                  and d.get("insight") and len(d.get("insight") or "") >= 60
                  and d.get("upset")
                  and d.get("caveat"))
        has_caveat = bool(d.get("caveat"))
        basis = d.get("basis") or ""
        conf = d.get("confidence") or ""

        rows.append({"i": i + 1, "topic": topic, "ok": ok, "cost": cost,
                     "caveat": has_caveat, "basis": basis, "conf": conf,
                     "err": d.get("error") or ""})
        mark = "OK  " if ok else "FAIL"
        print(f"[{mark}] #{i+1:2d} {topic[:12]:<14} {cost:>5.1f}s "
              f"caveat={has_caveat} basis={basis or '-':<9}")

    # ---------- 统计 ----------
    costs = [r["cost"] for r in rows]
    okn = sum(1 for r in rows if r["ok"])
    rate = okn / len(rows)
    caveat_n = sum(1 for r in rows if r["caveat"])
    slow = sum(1 for r in rows if r["cost"] > 45)

    print()
    print("=" * 70)
    print(f"成功率        {okn}/{len(rows)} = {round(rate*100)}%   （阈值 ≥80%）")
    print(f"caveat 覆盖   {caveat_n}/{len(rows)} = {round(caveat_n/len(rows)*100)}%   （阈值 100%）")
    print(f"P50 耗时      {round(statistics.median(costs), 1)}s")
    print(f"P90 耗时      {round(statistics.quantiles(costs, n=10)[8], 1) if len(costs) >= 10 else max(costs)}s")
    print(f"超 45s 次数   {slow}/{len(rows)}   （阈值 ≤20%）")

    fails = [r for r in rows if not r["ok"]]
    if fails:
        print("\n失败明细：")
        for r in fails:
            print(f"  #{r['i']} {r['topic']} — {r['err'] or '缺字段'}")

    ok_final = rate >= 0.8 and caveat_n == len(rows) and slow <= len(rows) * 0.2
    print()
    print(f"判定：{'L4 稳定，可以写进交付证据' if ok_final else 'L4 不稳定，需要加固'}")

    # 写机器可读结果，供 score_check 引用
    try:
        import json
        with open("work/l4_stability_result.json", "w", encoding="utf-8") as f:
            json.dump({"runs": len(rows), "ok": okn, "rate": rate,
                       "caveat_rate": caveat_n / len(rows),
                       "p50": statistics.median(costs), "slow": slow,
                       "rows": rows}, f, ensure_ascii=False, indent=1)
    except Exception:
        pass

    return 0 if ok_final else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        sys.exit(2)
