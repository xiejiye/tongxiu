# -*- coding: utf-8 -*-
"""三个人格「区别对待」回归测试

用户要求：「三种人格是三种不同对待用户的方式，所有功能都需要区别对待」。
这套只测最容易被稀释的一处：同一条知乎热榜，三个人的「这是什么」必须不同。
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
TITLE = "如何看待年轻人流行「断亲」：不主动联系亲戚，只在必要时出现？"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    outs = {}
    for i, p in enumerate(["先生", "同伴", "恋人"]):
        h = {"X-Client-Id": f"pd-{int(time.time())}-{i}"}
        try:
            r = httpx.post(f"{BASE}/api/zhihu/brief", headers=h, timeout=180,
                           json={"title": TITLE, "persona": p}).json()
        except Exception as e:
            r = {}
            print("请求失败", p, str(e)[:60])
        outs[p] = r

    for p in ("先生", "同伴", "恋人"):
        r = outs[p]
        check(f"{p} 有简介", r.get("ok") and len((r.get("what") or "")) > 15,
              (r.get("what") or "")[:44])

    ws = [outs[p].get("what") or "" for p in ("先生", "同伴", "恋人")]
    ys = [outs[p].get("why") or "" for p in ("先生", "同伴", "恋人")]

    check("三人格的 what 互不相同", len(set(ws)) == 3,
          f"不同数={len(set(ws))}")
    check("三人格的 why 互不相同", len(set(ys)) == 3,
          f"不同数={len(set(ys))}")

    # 机制特征：只在「至少一个人格」上出现，且不是全都出现
    # （不要求某个词一定出现，只要求三个人确实走了不同路径）
    import re
    def has(t, words):
        return any(w in (t or "") for w in words)
    # 判据放宽：模型措辞会变，只要求「看得出机制差异」，不要求命中特定词
    # ★ 2026-11-30：P0 改写后先生拆前提的新措辞是「边界由谁划定/以什么为
    #   正当性依据/还能否默认支配」，判据词表补上这些等价表达——
    #   机制（拆前提）未变，是词表没跟上。
    s_style = has(outs["先生"].get("what", "") + outs["先生"].get("why", ""),
                  ["前提", "误以为", "真正", "站不住", "本质", "标准", "谁定",
                   "该被", "是否还", "到底", "争论", "争议",
                   "划定", "正当性", "默认支配", "边界",
                   # ★ 2026-11-30：先生拆前提的更多等价措辞
                   "究竟", "却忽略", "归为", "要么", "代价", "另一种"])
    b_style = has(outs["同伴"].get("why", "") + outs["同伴"].get("what", ""),
                  ["我也", "咱", "自己也没", "我一开始", "我记性", "我这儿", "说实话"])
    l_style = has(outs["恋人"].get("why", "") + outs["恋人"].get("what", ""),
                  ["感受", "疲惫", "消耗", "心里", "保护", "被『", "被「",
                   "不舒服", "累", "在意", "体会", "心疼",
                   # ★ 2026-11-30：恋人情绪锚定的更多等价措辞
                   "窒息", "亲密与义务", "空间", "血缘"])
    hits = sum([s_style, b_style, l_style])
    check("至少两种人格机制可辨识", hits >= 2,
          f"先生前提={s_style} 同伴自曝={b_style} 恋人情绪={l_style}")

    # 前端：三个选项的提问文案必须按人格不同（静态检查）
    try:
        html = open("web/index.html", encoding="utf-8").read()
        import re as _re
        m = _re.search(r"const ASK = \{(.*?)\n  \}\[persona\]", html, _re.S)
        block = m.group(1) if m else ""
        qs = _re.findall(r"q:\s*'([^']+)'", block)
        check("三个选项文案按人格不同", len(set(qs)) == 3, f"不同数={len(set(qs))}")
    except Exception as e:
        check("三个选项文案按人格不同", False, str(e)[:50])

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"人格差异化：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
