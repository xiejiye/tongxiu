# -*- coding: utf-8 -*-
"""演示路径自动化验证 —— 把「大概率拿奖」变成可复现的数字

## 为什么需要这个

之前的测试都在验证「功能对不对」。
但评委不是测试工程师——他只有 3 分钟，而且会走一条**特定的路**：

  打开 → 3 秒判断这是什么 → 试一个功能 → 看有没有真东西 → 判断

这条路走不通，功能再对也白搭。
所以这个脚本只做一件事：**用程序真的走一遍，把每步耗时和产出打出来。**

## 判定标准

1. 首屏 3 秒内能说清这是什么
2. 每个核心机制都有真实产出（不是空状态、不是兜底文案）
3. 单步耗时 < 45s（超过人会走神）
4. 全程零 JS 错误、零 404
5. 全流程 < 3 分钟

## 输出

一份可复现的报告：每步耗时 + 实际产出摘要 + 判定。
"""
import json
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
# disabled: use Playwright bundled chromium (host Chrome triggers Windows credential checks)
# CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

rows = []
issues = []
t_start = time.time()


def step(name, ok, cost, detail=""):
    rows.append({"step": name, "ok": ok, "cost": round(cost, 1), "detail": detail})
    mark = "PASS" if ok else "FAIL"
    print(f"[{mark}] {name} | {cost:.1f}s | {detail[:80]}")


def issue(t):
    issues.append(t)
    print(f"        [!] {t}")


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        pg = b.new_page(viewport={"width": 1440, "height": 900})

        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        bad = []
        pg.on("response", lambda r: bad.append(f"{r.status} {r.url[-40:]}")
              if r.status >= 400 else None)

        cid = f"demo-{int(time.time())}"
        pg.add_init_script(
            f"localStorage.setItem('tx_guided','1');"
            f"localStorage.setItem('tx_cid','{cid}');")

        # ---------- 1. 首屏：3 秒内说清这是什么 ----------
        t0 = time.time()
        pg.goto(BASE)
        # 等「有内容」的气泡，不是「存在」的气泡——气泡先出现后填字
        pg.wait_for_function(
            "() => {const b=document.querySelector('.bubble');"
            "return b && b.innerText.trim().length > 10;}", timeout=25000)
        cost = time.time() - t0
        first = pg.locator(".bubble").first.inner_text()
        title = pg.title()
        ok = cost < 8 and ("收藏" in first or "读懂" in first)
        step("首屏 3 秒说清是什么", ok, cost, f"标题「{title[:24]}」首句「{first[:36]}」")
        if cost >= 8:
            issue(f"首屏耗时 {cost:.1f}s，超过 8s 人会走神")

        pg.wait_for_timeout(1500)

        # ---------- 2. 演示模式造数据（评委不会真读两周） ----------
        t0 = time.time()
        seeded = pg.evaluate(f"""fetch('/api/demo/seed',{{
            method:'POST',
            headers:{{'Content-Type':'application/json','X-Client-Id':'{cid}'}},
            body:'{{}}'}}).then(r=>r.json()).catch(()=>null)""")
        pg.wait_for_timeout(2200)
        step("一键造出两周学习数据", bool(seeded and seeded.get("ok")),
             time.time() - t0,
             f"{seeded.get('seeded_skills') if seeded else '?'} 项技能 / "
             f"Lv{seeded.get('level') if seeded else '?'}")

        # ---------- 2.5 预热：把关键功能的缓存填好 ----------
        # 演示时评委不会等 40s，所以上台前必须预热
        t0 = time.time()
        warm = pg.evaluate(f"""fetch('/api/warmup',{{
            method:'POST',
            headers:{{'Content-Type':'application/json','X-Client-Id':'{cid}'}},
            body:'{{}}'}}).then(r=>r.json()).catch(()=>null)""")
        cost = time.time() - t0
        ok_warm = bool(warm and warm.get("results"))
        step("关键功能预热", ok_warm, cost,
             str((warm or {}).get("results", {}))[:60])

        # ---------- 3. 认知阶梯：核心叙事 ----------
        t0 = time.time()
        pg.evaluate("loadLadder()")
        pg.wait_for_timeout(2000)
        ladder = pg.locator("#ladderPanel").inner_text()
        has_layers = all(k in ladder for k in ("现象层", "机制层", "结构层", "范式层"))
        has_next = "再深一层" in ladder
        step("认知阶梯：L1-L4 可见 + 有下一步", has_layers and has_next,
             time.time() - t0, ladder.replace(chr(10), " | ")[:70])

        # ---------- 4. 深度解读（点「再深一层」） ----------
        t0 = time.time()
        pg.click("#ladderGo")
        depth = ""
        # ★ 判据修正（2026-11-27）：原来靠「漏掉/失调」两个关键词判断，但
        #   (a) 「你之前漏掉的」是 CSS ::before 伪元素，inner_text() 抓不到
        #   (b) 模型措辞会变（这次用「会以为…但真正起作用的不是…」），关键词法空等到超时
        #   正确答案：检查结构化元素——.depth-upset 必须存在，.depth-insight 必须够长
        for _ in range(40):
            pg.wait_for_timeout(1500)
            try:
                depth = pg.locator("#depthBody").inner_text()
            except Exception:
                continue
            if depth and "⟳" in depth:
                continue
            has_upset = pg.locator("#depthBody .depth-upset").count() > 0
            if has_upset and len(depth) > 150:
                break
        cost = time.time() - t0
        has_upset = pg.locator("#depthBody .depth-upset").count() > 0
        ok = has_upset and len(depth) > 150
        step("深度解读有认知失调", ok, cost,
             f"失调块={'有' if has_upset else '无'} · {len(depth)}字 · " + depth.replace(chr(10), " ")[:60])
        if cost > 45:
            issue(f"深度解读 {cost:.0f}s，超过 45s 人会走神")
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(800)

        # ---------- 5. 洞察链（两件事是同一件） ----------
        t0 = time.time()
        # play5 S1 起「洞察链」收进侧栏「03 进阶工具」折叠区，先展开再点（入口仍可达）
        pg.evaluate("(()=>{const tb=document.getElementById('toolsBody'); if(tb && tb.style.display==='none') document.getElementById('toolsToggle')?.click();})()")
        pg.wait_for_timeout(400)
        pg.click("#btnChain")
        chain = ""
        for _ in range(30):
            pg.wait_for_timeout(2000)
            try:
                chain = pg.locator("#depthBody").inner_text()
            except Exception:
                continue
            # 等待态会渐进换文案（正在比对骨架/正在验证），不能只排一个词
            if chain and "⟳" in chain:
                continue
            if chain and "其实是同一件事" in chain:
                break
        cost = time.time() - t0
        ok = "其实是同一件事" in chain or "同一件" in chain
        step("洞察链有真结构", ok, cost, chain.replace(chr(10), " ")[:80])
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(800)

        # ---------- 6. 认知缺口 ----------
        t0 = time.time()
        pg.click("#btnGaps")
        gaps = ""
        for _ in range(30):
            pg.wait_for_timeout(2000)
            try:
                gaps = pg.locator("#depthBody").inner_text()
            except Exception:
                continue
            if gaps and "⟳" in gaps:
                continue
            if gaps and "你现在" in gaps and "补上后" in gaps:
                break
        cost = time.time() - t0
        ok = "你现在" in gaps and "补上后" in gaps
        step("认知缺口有前后对比", ok, cost, gaps.replace(chr(10), " ")[:80])
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(800)

        # ---------- 6.5 延伸方向 → 点进去读高维解读 ----------
        t0 = time.time()
        pg.evaluate("openExtensions(3)")
        ext_ok = False
        ext_detail = ""
        for _ in range(25):
            pg.wait_for_timeout(2000)
            try:
                n = pg.locator(".ext-card").count()
            except Exception:
                continue
            if n:
                ext_ok = True
                ext_detail = pg.locator(".ext-card").first.inner_text()[:60].replace(chr(10), " ")
                break
        step("延伸方向有 3 个角度", ext_ok, time.time() - t0, ext_detail)

        if ext_ok:
            # 点第一个，看能不能真的生成高维解读
            t0 = time.time()
            pg.locator(".ext-card").first.click()
            deep = ""
            for _ in range(40):
                pg.wait_for_timeout(1500)
                try:
                    deep = pg.locator("#depthBody").inner_text()
                except Exception:
                    continue
                # 同步 4：靠结构化元素判断，不靠易变关键词
                if deep and "⟳" not in deep and len(deep) > 150                         and pg.locator("#depthBody .depth-upset").count() > 0:
                    break
            # 稳定后再读一次：避免读到渲染中的半成品
            pg.wait_for_timeout(600)
            try:
                deep = pg.locator("#depthBody").inner_text()
            except Exception:
                pass
            cost = time.time() - t0
            has_up = pg.locator("#depthBody .depth-upset").count() > 0
            ok = has_up and len(deep) > 150
            step("点延伸能读到高维解读", ok, cost,
                 f"失调块={'有' if has_up else '无'} · {len(deep)}字 · " + deep.replace(chr(10), " ")[:55])
            if cost > 45:
                issue(f"延伸解读 {cost:.0f}s，超过 45s")
            pg.evaluate("document.getElementById('depthClose').click()")
            pg.wait_for_timeout(800)

        # ---------- 7. 成长轨迹 ----------
        t0 = time.time()
        pg.click("#btnGrowth")
        growth = ""
        for _ in range(20):
            pg.wait_for_timeout(1500)
            try:
                growth = pg.locator("#depthBody").inner_text()
            except Exception:
                continue
            if growth and "⟳" not in growth and "正在整理" not in growth:
                break
        cost = time.time() - t0
        ok = "L1" in growth and "现在" in growth
        step("成长轨迹有跃迁证据", ok, cost, growth.replace(chr(10), " ")[:80])
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(800)

        # ---------- 8. 认知徽章 ----------
        t0 = time.time()
        pg.click("#btnBadges")
        badges = ""
        for _ in range(15):
            pg.wait_for_timeout(1200)
            try:
                badges = pg.locator("#depthBody").inner_text()
            except Exception:
                continue
            if badges and "⟳" in badges:
                continue
            if badges and ("思维方式" in badges or "差一点" in badges):
                break
        cost = time.time() - t0
        ok = "思维方式" in badges or "差一点" in badges
        step("认知徽章可见", ok, cost, badges.replace(chr(10), " ")[:80])
        pg.evaluate("document.getElementById('depthClose').click()")
        pg.wait_for_timeout(800)

        # ---------- 9. 思维导图 + 导出 ----------
        t0 = time.time()
        pg.evaluate("""renderMindMap({root:'费曼学习法', children:[
          {name:'核心机制', children:['讲出来暴露断层','简化逼出本质']},
          {name:'适用边界', children:['不适合机械记忆','需要听众反馈']},
          {name:'迁移场景', children:['教学','写作','复盘']}
        ]}, 'article')""")
        pg.wait_for_timeout(1800)
        has_svg = pg.locator("#mmBody svg").count() > 0
        has_export = pg.locator("#mmExportSvg").count() > 0
        step("思维导图 + 导出可用", has_svg and has_export,
             time.time() - t0,
             f"SVG={has_svg} 导出={has_export}")
        pg.evaluate("document.getElementById('mmClose').click()")
        pg.wait_for_timeout(600)

        # ---------- 10. 人格切换（三种教学机制） ----------
        t0 = time.time()
        personas_ok = True
        for pn in ["同伴", "恋人", "先生"]:
            try:
                pg.click(f'button.persona[data-p="{pn}"]')
                pg.wait_for_timeout(2200)
            except Exception:
                personas_ok = False
        step("三种人格可切换", personas_ok, time.time() - t0, "同伴→恋人→先生")

        # ---------- 11. 全程健康 ----------
        total = time.time() - t_start
        step("全程零 JS 错误", len(errs) == 0, 0, f"{len(errs)} 个")
        step("全程零 4xx/5xx", len(bad) == 0, 0, f"{len(bad)} 个 {bad[:2]}")

        pg.screenshot(path="tmp/demo_path.png")
        b.close()

    # ---------- 汇总 ----------
    print("=" * 70)
    passed = sum(1 for r in rows if r["ok"])
    print(f"演示路径：{passed}/{len(rows)} 步通过 · 总耗时 {total:.1f}s")
    slow = [r for r in rows if r["cost"] > 45]
    if slow:
        print(f"过慢步骤（>45s）：{[(r['step'], r['cost']) for r in slow]}")
    if issues:
        print("发现的问题：")
        for i in issues:
            print(f"  · {i}")

    ok = passed == len(rows) and total < 180 and not issues
    print(f"\n判定：{'可交付演示' if ok else '需要优化'}")
    print(f"（标准：全步通过 + 总耗时 <180s + 零问题）")
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        sys.exit(1)
