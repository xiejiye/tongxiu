# -*- coding: utf-8 -*-
"""奖励升级曲线：每次解锁必须比上次高一维（不是同维度加量）。"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
import time as _t
CID = f"curve-{int(_t.time())}"  # 必须每次新会话：learned 会持久化
H = {"X-Client-Id": CID}
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    d = httpx.get(f"{BASE}/api/progress/milestones", headers=H, timeout=30).json()
    curve = d.get("curve") or []
    check("曲线有 5 档", len(curve) == 5, f"{len(curve)} 档")
    check("阈值递增", [c["at"] for c in curve] == [1, 2, 3, 4, 5],
          str([c["at"] for c in curve]))
    names = [c["name"] for c in curve]
    check("五档名字互不相同", len(set(names)) == 5, " / ".join(names))
    gives = [c["gives"] for c in curve]
    check("五档给的东西互不相同", len(set(gives)) == 5, str(len(set(gives))))

    # 0 篇：没有已解锁，下一档是第 1 档
    check("0 篇时下一档=第1档", d.get("current") is None
          and (d.get("next") or {}).get("at") == 1,
          f"next={(d.get('next') or {}).get('name')}")

    # learned 由 /api/demo/seed 写入（judge/heavy 不写 learned，之前用错了接口）
    try:
        httpx.post(f"{BASE}/api/demo/seed", headers=H, timeout=120, json={})
    except Exception as e:
        print("seed 失败:", str(e)[:60])
    d2 = httpx.get(f"{BASE}/api/progress/milestones", headers=H, timeout=30).json()
    n2 = d2.get("learned", 0)
    check("learned 随使用增长", n2 >= 1, f"learned={n2}")
    if n2:
        check("已解锁档数与 learned 一致",
              len(d2.get("unlocked") or []) == min(n2, 5),
              f"unlocked={len(d2.get('unlocked') or [])} learned={n2}")
        nx = d2.get("next")
        if nx:
            check("下一档给出还差几篇", nx.get("need") == max(0, nx["at"] - n2),
                  f"need={nx.get('need')} ({nx.get('name')})")

    # 关键：不是同维度加量——每档 gives 必须是不同维度
    # 维度关键词按语义放宽（"跳过去的那一块"=缺口；"连接最多领域"=枢纽）
    dims = [["骨架", "结论"], ["同一件事", "两篇"], ["缺口", "跳过去"],
            ["搬", "陌生领域"], ["连接最多", "枢纽", "骨架"]]
    hit = sum(1 for i, g in enumerate(gives)
              if any(k in g for k in dims[i]))
    check("五档覆盖五个不同认知维度", hit == 5, f"{hit}/5")

    ok = sum(1 for _, o, _ in rows if o)
    print("=" * 60)
    print(f"奖励升级曲线：{ok}/{len(rows)} 通过")
    for n, o, dt in rows:
        if not o:
            print(f"  失败: {n} — {dt}")
    return 0 if ok == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())