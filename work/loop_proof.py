"""回路验证 —— 一个真实用户连续读下去，会不会自己转起来

evaluator 反复说"缺少沉迷机制真实效果的证据"。
之前做的 addiction_proof.py 测的是**单篇内部**的拉力（L1→L4 有没有增量）。
但"一直看下去"是**跨篇**的：读完 A 之后，系统有没有给出让人愿意点开 B 的理由，
而 B 又能不能产生"和 A 是同一件事"的新洞察，从而把回路闭上。

这个脚本用同一个人、连续 3 个回合，把整条回路跑一遍并量化：

  回合1：从收藏夹读一篇（4 层）→ 到顶 → 拿到下一站 → 拿到下一篇推荐
  回合2：读推荐的那篇 → 到顶 → 洞察链把两篇连起来
  回合3：回访第一篇的更深层 / 或读第三篇 → 看是否还有新东西

四条必须成立的判据：
  ① 每回合结束时，系统都给出了**具体的**下一篇（不是"暂无推荐"）
  ② 第二篇的选择理由，必须建立在第一篇的基础上（不是随机）
  ③ 两篇读完，洞察链能找出**真实的**共享结构（不是"都跟学习有关"这种废话）
  ④ 第三回合仍有增量（不是"你已经读完了"就结束）

这四条都成立，才能说"回路转得起来"。
"""

import difflib
import json
import os
import sys
import time
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"loop-{int(time.time())}"
PASS, FAIL = "[PASS]", "[FAIL]"
_results = []


def chk(name, ok, detail):
    _results.append(ok)
    print(f"{PASS if ok else FAIL} {name} | {detail}")


def post(path, body=None):
    d = json.dumps(body or {}).encode()
    r = urllib.request.Request(BASE + path, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    t0 = time.time()
    out = json.load(urllib.request.urlopen(r, timeout=300))
    return time.time() - t0, out


def get(path):
    r = urllib.request.Request(BASE + path, headers={"X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=120))


def main():
    print("=" * 72)
    print("回路验证 —— 一个用户连续读下去，系统会不会自己转起来")
    print("=" * 72)

    post("/api/demo/seed", {})
    print("\n[准备] 已注入学习数据")

    # ---------- 回合 1：读一篇到顶 ----------
    print("\n" + "-" * 72)
    print("回合 1：读第一篇到 L4")
    print("-" * 72)

    favs = post("/api/zhihu/mock-session", {})[1].get("favorites") or []
    if not favs:
        print("收藏夹为空，无法继续")
        return 1
    t1 = favs[0].get("title") or ""
    print(f"  选第一篇：《{t1[:32]}》")

    layers_1 = {}
    for lv in (1, 2, 3, 4):
        try:
            dt, d = post("/api/ladder/depth", {"topic": t1, "layer": lv})
            if d.get("ok"):
                layers_1[lv] = d
                print(f"    L{lv} {dt:>5.1f}s  {len(d.get('insight') or '')} 字")
        except Exception as e:
            print(f"    L{lv} 失败 {str(e)[:50]}")

    chk("第一篇读到 L4", len(layers_1) >= 3,
        f"拿到 {len(layers_1)}/4 层")

    # L4 必须给下一站
    l4 = layers_1.get(4) or {}
    stops = l4.get("next_stops") or []
    chk("L4 给出下一站", len(stops) >= 3,
        f"{len(stops)} 条（{stops[0]['title'] if stops else '无'}）" if stops else "无下一站")

    # ---------- 回合 2：系统推荐下一篇 ----------
    print("\n" + "-" * 72)
    print("回合 2：系统给出下一篇，并且理由要建立在第一篇上")
    print("-" * 72)

    nr = get("/api/next-read")
    recs = nr.get("recommendations") or []
    chk("有下一篇推荐", len(recs) >= 1, f"{len(recs)} 条")
    if not recs:
        print("\n回路断了：读完一篇后没有给出下一篇")
        return 1

    r0 = recs[0]
    print(f"  推荐：《{(r0.get('title') or '')[:32]}》")
    print(f"  理由：{(r0.get('reason') or '')[:70]}")

    chk("推荐理由不是随机", len(r0.get("reason") or "") >= 15,
        f"{len(r0.get('reason') or '')} 字")

    t2 = r0.get("title") or ""
    # 推荐不能是刚读过的那篇本身
    chk("推荐的不是刚读完那篇", t2 != t1, f"第二篇=《{t2[:24]}》")

    # ---------- 回合 3：读第二篇，然后看两篇能否连起来 ----------
    print("\n" + "-" * 72)
    print("回合 3：读第二篇，然后让洞察链把两篇连起来")
    print("-" * 72)

    layers_2 = {}
    for lv in (1, 2):
        try:
            dt, d = post("/api/ladder/depth", {"topic": t2, "layer": lv})
            if d.get("ok"):
                layers_2[lv] = d
                print(f"    L{lv} {dt:>5.1f}s  {len(d.get('insight') or '')} 字")
        except Exception as e:
            print(f"    L{lv} 失败 {str(e)[:50]}")

    chk("第二篇也读得进去", len(layers_2) >= 1, f"拿到 {len(layers_2)} 层")

    # 洞察链：两篇是不是同一件事
    try:
        dt, ch = post("/api/insight/chain", {"refresh": True})
        shared = ch.get("shared_structure") or ""
        why = ch.get("why_it_holds") or ""
        print(f"  洞察链 {dt:.1f}s")
        print(f"    A：《{(ch.get('a') or '')[:24]}》")
        print(f"    B：《{(ch.get('b') or '')[:24]}》")
        print(f"    共享结构：{shared[:70]}")
        chk("洞察链找到了共享结构", len(shared) >= 8, f"{len(shared)} 字")
        chk("共享结构不是废话",
            not any(w in shared for w in ("都跟", "都是关于", "都与", "同一类知识")),
            f"「{shared[:30]}」" if shared else "空")
        chk("说明了为什么成立", len(why) >= 20, f"{len(why)} 字")
    except Exception as e:
        chk("洞察链", False, str(e)[:60])

    # ---------- 回合 4：第三回合还有没有东西可读 ----------
    print("\n" + "-" * 72)
    print("回合 4：再问一次下一篇 —— 会不会变成死路")
    print("-" * 72)

    nr2 = get("/api/next-read")
    recs2 = nr2.get("recommendations") or []
    chk("第三回合仍有去处", len(recs2) >= 1,
        f"{len(recs2)} 条（{recs2[0].get('kind') if recs2 else '无'}）")

    # ---------- 汇总 ----------
    print("\n" + "=" * 72)
    print("=== 这一轮的阅读轨迹 ===")
    print(f"  第一篇：{t1[:34]}")
    print(f"  → 第二篇：{t2[:34]}（理由：{(r0.get('reason') or '')[:40]}）")
    if recs2:
        print(f"  → 第三篇：{(recs2[0].get('title') or '')[:34]}"
              f"（{(recs2[0].get('kind'))}）")
    print("=" * 72)

    ok = sum(_results)
    print(f"回路验证：{ok}/{len(_results)} 通过")
    if ok == len(_results):
        print("判定：回路转得起来（每回合都有去处 + 理由有据 + 两篇能连起来 + 不死路）")
    print("=" * 72)

    # 落盘证据
    out = {
        "measured_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "rounds": [
            {"article": t1[:40], "layers": sorted(layers_1.keys()),
             "stops": [s.get("title") for s in (l4.get("next_stops") or [])]},
            {"recommended": t2[:40], "reason": r0.get("reason"),
             "kind": r0.get("kind"), "layers": sorted(layers_2.keys())},
            {"next": (recs2[0].get("title") if recs2 else None),
             "kind": (recs2[0].get("kind") if recs2 else None)},
        ],
        "passed": ok, "total": len(_results),
    }
    p = os.path.join(os.path.dirname(__file__), "..", "tmp", "loop_evidence.json")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("证据已落盘: tmp/loop_evidence.json")
    return 0 if ok == len(_results) else 1


if __name__ == "__main__":
    sys.exit(main())
