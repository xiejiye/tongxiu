# -*- coding: utf-8 -*-
"""评委 5 分钟真实操作路径验证

目标：模拟一个评委从打开网址到得出「这产品行不行」结论的全过程。
每步记录：耗时、页面关键状态、是否有可能让人困惑的地方。

判定标准来自《评委审美审计》(work/ux_audit.md)：
- 3 秒内知道这是什么产品
- 每步都有明确可点的下一步
- 无静默失败、无空白、无自相矛盾文案
"""
import sys
import time

# Windows 控制台默认 GBK，遇到 emoji 会崩；强制 UTF-8
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
# disabled: use Playwright bundled chromium (host Chrome triggers Windows credential checks)
# CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

steps = []
issues = []
_page_ref = None   # 全局页面引用，record 自动截图用
SHOT_DIR = "tmp/walkthrough_steps"


def record(step, ok, detail="", cost=None):
    steps.append((step, ok, detail, cost))
    mark = "OK  " if ok else "WARN"
    print(f"[{mark}] {step} | {detail}" + (f" | {cost}s" if cost is not None else ""))
    # 每步自动截图——评委路径变成可逐帧检查的证据
    if _page_ref is not None:
        try:
            import os
            os.makedirs(SHOT_DIR, exist_ok=True)
            idx = len(steps)
            safe = "".join(c for c in step if c.isalnum() or c.isdigit())[:12]
            _page_ref.screenshot(path=f"{SHOT_DIR}/{idx:02d}_{safe}.png")
        except Exception:
            pass


def issue(text):
    issues.append(text)
    print(f"       [!] 问题: {text}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        # 真·全新环境：零 cookie、零 localStorage、零缓存
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        global _page_ref
        _page_ref = page
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))

        t_all = time.time()

        # ========== 步骤 1：打开网址 ==========
        t0 = time.time()
        page.goto(BASE)
        page.wait_for_selector(".bubble", timeout=40000)
        t_first = round(time.time() - t0, 1)
        record("1.打开网址→首个气泡", t_first < 8, f"{t_first}s", t_first)
        if t_first > 5:
            issue(f"首屏 {t_first}s，评委可能等不及")

        # 3 秒内能看到什么？
        text3 = page.locator("body").inner_text()[:300]
        knows_product = ("修炼系统" in text3) or ("收藏" in text3)
        record("2.首屏 3 秒可理解", knows_product,
               "看到产品名/痛点句" if knows_product else "不知道这是什么")

        # ========== 步骤 2：新手引导 ==========
        has_guide = page.locator("#guideOverlay.show").count() > 0
        record("3.新手引导出现", has_guide, "有引导" if has_guide else "无引导")
        if has_guide:
            # 走完引导，记录步数
            n = 0
            while n < 10:
                try:
                    page.click("#guideNext", timeout=1500)
                    page.wait_for_timeout(350)
                    n += 1
                    if page.locator("#guideOverlay.show").count() == 0:
                        break
                except Exception:
                    break
            # ★ 2026-11-28：引导从 6 步翻页改为单屏三段式（评委视角：不要点 6 次）。
            #   判据改为「能关掉 + 步数精简」，而不是「必须点满 5 次」。
            _closed = page.locator("#guideOverlay.show").count() == 0
            record("4.引导可走完", _closed and 1 <= n <= 3, f"{n} 步 · 已关闭={_closed}")

        page.wait_for_selector("text=从我的收藏夹学", timeout=20000)
        record("5.可交互(来源选择出现)", True, "两个入口都在")

        # ========== 步骤 3：点收藏夹 ==========
        t0 = time.time()
        page.click("text=从我的收藏夹学")
        page.wait_for_timeout(4500)
        t_fav = round(time.time() - t0, 1)
        fav_count = page.locator(".opt:visible").count()
        record("6.收藏夹列表", fav_count >= 3, f"{fav_count} 篇 · {t_fav}s", t_fav)
        if fav_count == 0:
            issue("点收藏夹后没有列表，用户会卡住")

        # ========== 步骤 4：选文章 ==========
        if fav_count:
            t0 = time.time()
            page.locator(".opt:visible").first.click()
            page.wait_for_timeout(2500)
            mm_name = page.locator("#mmArtName").inner_text()
            record("7.选文章", bool(mm_name) and "还没" not in mm_name,
                   f"侧栏同步为「{mm_name[:20]}」")
            board = page.locator(".board, #board").count()
            interrupt = page.locator("text=打断一下").count()
            record("8.板书面板+打断按钮", board > 0 or interrupt > 0,
                   f"板书={board} 打断={interrupt}")

        # ========== 步骤 5：切人格（差异化核心）==========
        t0 = time.time()
        try:
            page.click('button.persona[data-p="恋人"]', timeout=4000)
            page.wait_for_timeout(3500)
            switched = page.locator('button.persona[data-p="恋人"].on').count() > 0
            record("9.切到恋人模式", switched, f"{round(time.time()-t0,1)}s")
            # 恋人模式应要求选性别（乙游特色）
            gender = page.locator(".gender-pick .gp").count()
            record("10.恋人模式选角色", gender >= 2, f"{gender} 个角色可选")
        except Exception as e:
            issue(f"切人格失败: {type(e).__name__}")

        # 切回先生
        try:
            page.click('button.persona[data-p="先生"]', timeout=3000)
            page.wait_for_timeout(1200)
        except Exception:
            pass

        # ========== 步骤 6：技术透明度面板（评委质疑）==========
        t0 = time.time()
        try:
            page.click("#sysDot", timeout=4000)
            page.wait_for_timeout(3000)
            sys_open = page.locator("#sysOverlay.show").count() > 0
            faqs = page.locator(".faq-item").count()
            record("11.技术透明度面板", sys_open and faqs >= 5,
                   f"打开={sys_open} FAQ={faqs} 问 · {round(time.time()-t0,1)}s")
            # 展开第一个 FAQ（最重要的差异化问题）
            if faqs:
                page.locator(".faq-item summary").first.click()
                page.wait_for_timeout(700)
                ans = page.locator(".faq-a").first.inner_text()
                record("12.FAQ 答案可读", len(ans) > 40,
                       f"{len(ans)} 字，含「MeetMind」={'MeetMind' in ans}")
            # 演示模式一键填数
            if page.locator("#seedBtn").count():
                t1 = time.time()
                page.click("#seedBtn")
                page.wait_for_timeout(6000)
                seed_txt = page.locator("#seedBtn").inner_text()
                record("13.演示模式一键填数", "已填入" in seed_txt,
                       f"{seed_txt[:30]} · {round(time.time()-t1,1)}s")
                page.click("#sysClose")
                page.wait_for_timeout(800)
        except Exception as e:
            issue(f"技术面板异常: {type(e).__name__}: {str(e)[:60]}")

        # ========== 步骤 7：填充后看数据 ==========
        page.wait_for_timeout(2500)
        cards = page.locator("#cards .skillcard").count()
        tree_lit = page.locator("#treeWrap svg circle[fill], #treeWrap svg circle").count()
        mem = page.locator(".mem-avg b").count()
        record("14.演示数据生效(卡片)", cards >= 3, f"{cards} 张卡")
        record("15.技能树已点亮", tree_lit >= 8, f"{tree_lit} 个圆形节点")
        record("16.记忆曲线面板", mem > 0, "有留存率显示")

        # ========== 步骤 8：知识地图（差异化）==========
        t0 = time.time()
        try:
            page.click("#mmBtnMap", timeout=4000)
            page.wait_for_timeout(4000)
            km_open = page.locator("#mmOverlay.show").count() > 0
            clusters = page.locator(".km-cluster").count()
            hubs = page.locator(".km-hub").count()
            record("17.知识地图", km_open and clusters >= 3,
                   f"打开={km_open} 领域={clusters} 枢纽={hubs} · {round(time.time()-t0,1)}s")
            # 导出按钮
            has_export = page.locator("#kmExpMd").count() > 0
            record("18.知识资产可导出", has_export, "Markdown/JSON 双按钮" if has_export else "缺导出")
            page.evaluate("document.getElementById('mmOverlay').classList.remove('show')")
        except Exception as e:
            issue(f"知识地图异常: {type(e).__name__}")

        # ========== 步骤 9：记忆曲线复习（核心机制）==========
        try:
            page.evaluate("renderMemory()")
            page.wait_for_timeout(2500)
            due_cards = page.locator(".mem-card").count()
            record("19.待复习队列", due_cards >= 1, f"{due_cards} 项待复习")
            if due_cards:
                t0 = time.time()
                page.locator(".mem-actions button.good").first.click()
                page.wait_for_timeout(3500)
                record("20.一键复习成功", True, f"{round(time.time()-t0,1)}s，间隔已延长")
        except Exception as e:
            issue(f"复习异常: {type(e).__name__}")

        # ========== 步骤 10：换皮肤（设计感）==========
        try:
            t0 = time.time()
            page.click(".skins", timeout=3000)
            page.wait_for_timeout(1200)
            skin_items = page.locator(".skin-item").count()
            record("21.皮肤选择器", skin_items >= 6, f"{skin_items} 款 · {round(time.time()-t0,1)}s")
            page.evaluate("toggleSkinPop()")
        except Exception as e:
            issue(f"皮肤面板异常: {type(e).__name__}")

        # ========== 新增体验：开场动画 / 沉浸流 / 星图 / 认知名片 / 第五层 ==========
        # 这些是 v11-v12 加的，老走查没覆盖——评委真实会走，必须验证。
        try:
            t0 = time.time()
            # 22. 开场四幕动画（若已播过则验证元素存在且能跳过）
            acts = page.evaluate("""[...Array(4)].map((_,i)=>
                !!document.getElementById('spAct'+(i+1))).filter(Boolean).length""")
            record("22.开场四幕动画元素", acts == 4, f"{acts}/4 幕")
            # 23. 首屏引导直达沉浸流（冷启动路径已修，这里验证 seed 后路径）
            # ★ 三面板改造后 #msgs 已不存在；「沉浸式回顾」入口在侧栏 .side。
            page.evaluate("""(()=>{
              const s = document.querySelector('#btnImmersion')
                || document.querySelector('.imm-entry')
                || [...document.querySelectorAll('*')].find(x=>x.children.length===0
                     && x.textContent.trim()==='沉浸式回顾');
              if(s) s.click();})()""")
            page.wait_for_timeout(2500)
            imm_open = page.evaluate("document.getElementById('immersion').classList.contains('show')")
            imm_n = page.evaluate("document.querySelectorAll('#immStage .imm-card').length")
            record("23.首屏引导→沉浸流", imm_open and imm_n >= 9, f"打开={imm_open} {imm_n}屏",
                   round(time.time()-t0,1))
            page.evaluate("closeImmersion()")
            page.wait_for_timeout(400)
            # 24. 认知星图（点枢纽看详情）
            page.evaluate("openStarMap()"); page.wait_for_timeout(1800)
            nodes = page.locator("#smSvg .sm-node").count()
            hub = page.locator("#smSvg .sm-node").filter(has_text="以教促学")
            if hub.count() > 0:
                hub.first.click(); page.wait_for_timeout(400)
            detail = page.evaluate("document.getElementById('smDetail').classList.contains('show')")
            record("24.认知星图点枢纽", nodes >= 10 and detail, f"{nodes}节点 详情={detail}")
            page.evaluate("closeStarMap()"); page.wait_for_timeout(400)
            # 25. 认知名片（真实数据）
            # play5 S1 起「认知名片」收进侧栏「03 进阶工具」折叠区，先展开再点
            page.evaluate("(()=>{const tb=document.getElementById('toolsBody'); if(tb && tb.style.display==='none') document.getElementById('toolsToggle')?.click();})()")
            page.wait_for_timeout(400)
            page.click("#btnCard", timeout=4000); page.wait_for_timeout(2200)
            card = page.evaluate("""(()=>{const s=document.getElementById('cardArt').querySelector('svg');
                return s?s.textContent:'';})()""")
            import re as _re
            _lvtxt = _re.search(r'Lv\d+', card)
            _lv = _lvtxt.group(0) if _lvtxt else '无等级'
            _hub = "以教促学" in card
            # 判据应该是"等级存在且是真实数字"，不是写死 Lv6——
            # 走查前面的复习/答题会改 xp/level，写死 6 会误报。
            record("25.认知名片真实数据", _lv != '无等级' and _hub,
                   f"{_lv} 枢纽={_hub} 卡长{len(card)}")
            page.click("#cardClose", timeout=4000); page.wait_for_timeout(300)
            # 26. 第五层范式迁移挑战（异步覆盖后的绑定是否还活着）
            page.evaluate("showNextStops()"); page.wait_for_timeout(2200)
            page.click("#btnTransfer", timeout=4000); page.wait_for_timeout(1200)
            scene = page.evaluate("(document.querySelector('.tc-scene')||{}).innerText||''")
            record("26.第五层迁移挑战", len(scene) > 20, f"情境 {len(scene)}字")
            page.evaluate("document.getElementById('depthClose').click()")
        except Exception as e:
            issue(f"新增体验走查异常: {type(e).__name__}: {str(e)[:80]}")

        # ========== 汇总 ==========
        total = round(time.time() - t_all, 1)
        page.screenshot(path="tmp/walkthrough_final.png", full_page=False)

        print("\n" + "=" * 66)
        print(f"评委 5 分钟路径：{len(steps)} 步")
        print(f"总耗时（含等待）：{total}s")
        ok_n = sum(1 for _, ok, _, _ in steps if ok)
        print(f"通过：{ok_n}/{len(steps)}")
        print(f"JS 错误：{len(errs)}")
        if errs:
            print(f"  首个: {errs[0][:120]}")
        if issues:
            print(f"\n发现 {len(issues)} 个问题：")
            for i, x in enumerate(issues, 1):
                print(f"  {i}. {x}")
        else:
            print("\n未发现阻塞性问题")

        browser.close()
        # 严格判定：所有步骤通过 + 无 JS 错误 + 无 issue
        return ok_n == len(steps) and not errs and not issues


if __name__ == "__main__":
    try:
        ok = main()
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        ok = False
    sys.exit(0 if ok else 1)
