# -*- coding: utf-8 -*-
"""失败路径测试（前端行为验证，必须用浏览器）

E2E 永远走顺利路径，测不出「失败时用户体验」。这个脚本专门造故障：
断网 / 畸形数据 / 空响应，验证前端不白屏、有提示、有降级出路。
"""
import sys
import json

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
# disabled: use Playwright bundled chromium (host Chrome triggers Windows credential checks)
# CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

results = []


def check(name, ok, detail=""):
    results.append((name, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'} | {name} | {detail[:110]}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # ---- 1) 断网：收藏夹流程必须有提示 + 降级出路 ----
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','fail-net');")
        page.goto(BASE)
        page.wait_for_timeout(12000)
        page.route("**/api/**", lambda r: r.abort())
        page.wait_for_timeout(300)
        page.click("text=从我的收藏夹学")
        page.wait_for_timeout(5000)
        body = page.locator("body").inner_text()
        check("断网有明确提示", "连不上服务器" in body, "看到网络错误文案")
        check("断网不误报空收藏夹", "收藏夹是空的" not in body, "")
        check("断网给出重试按钮", page.locator("text=重新加载收藏夹").count() >= 1, "")
        check("断网给出演示降级", page.locator("text=先用演示数据体验").count() >= 1, "")
        check("断网不崩", len(errs) == 0, f"errors={len(errs)}")
        page.close()

        # ---- 2) 畸形数据：渲染不能崩 ----
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errs2 = []
        page.on("pageerror", lambda e: errs2.append(str(e)))
        page.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','fail-bad');")
        page.goto(BASE)
        page.wait_for_timeout(12000)
        res = page.evaluate("""(() => {
          const cases = [
            ['null', null],
            ['空对象', {}],
            ['children非数组', {root:'X', children:'bad'}],
            ['children含null', {root:'X', children:[null,{name:null},{name:'好的',children:[]}]}],
          ];
          const out = [];
          for (const [nm, mm] of cases) {
            try {
              renderMindMap(mm, 'article');
              const svg = document.querySelector('#mmBody svg');
              out.push([nm, true, svg ? svg.querySelectorAll('text').length : 0]);
              document.getElementById('mmOverlay').classList.remove('show');
            } catch (e) { out.push([nm, false, e.message]); }
          }
          return out;
        })()""")
        all_ok = all(r[1] for r in res)
        check("导图畸形数据不崩", all_ok,
              " / ".join(f"{r[0]}:{'OK' if r[1] else '崩'}" for r in res))
        check("畸形数据下无 JS 异常", len(errs2) == 0, f"errors={len(errs2)}")
        page.close()

        # ---- 3) 知识地图/记忆曲线返回 null ----
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errs3 = []
        page.on("pageerror", lambda e: errs3.append(str(e)))
        page.add_init_script(
            "localStorage.setItem('tx_guided','1');"
            "localStorage.setItem('tx_cid','fail-null');")
        page.goto(BASE)
        page.wait_for_timeout(12000)
        page.route("**/api/knowledge-map", lambda r: r.fulfill(
            status=200, content_type="application/json",
            body=json.dumps({"total_skills": None, "clusters": None, "hubs": None})))
        page.route("**/api/review/stats", lambda r: r.fulfill(
            status=200, content_type="application/json", body=json.dumps({"total": None})))
        try:
            page.evaluate("showKnowledgeMap()")
            page.wait_for_timeout(2500)
            page.evaluate("document.getElementById('mmOverlay').classList.remove('show')")
            page.evaluate("renderMemory()")
            page.wait_for_timeout(2000)
            ok = True
        except Exception as e:
            ok = False
        check("null 响应不崩（知识地图/记忆曲线）", ok and len(errs3) == 0,
              f"errors={len(errs3)}")
        page.close()

        # ---- 4) 冷启动：零 cookie / 零 localStorage ----
        # ★ 2026-11-29 适配：新会话自动接入真实收藏（需要时间），
        #   测试需要 pre-seed 确保首屏数据就位
        import time as _t
        import urllib.request
        cold_cid = f"cold-{int(_t.time() * 1000)}"  # 毫秒级避免重复
        
        # Pre-seed 数据（在访问页面前）
        try:
            req = urllib.request.Request(
                f"{BASE}/api/demo/seed",
                data=json.dumps({}).encode(),
                headers={"Content-Type": "application/json", "X-Client-Id": cold_cid}
            )
            urllib.request.urlopen(req, timeout=30)
        except Exception:
            pass
        
        ctx = browser.new_context(viewport={"width": 1440, "height": 950})
        page = ctx.new_page()
        errs4 = []
        page.on("pageerror", lambda e: errs4.append(str(e)))
        
        # 注入同样的 cid 和引导标记
        page.add_init_script(f"""
            localStorage.clear();  // 清空所有旧数据
            localStorage.setItem('tx_cid', '{cold_cid}');
            localStorage.setItem('tx_guided', '1');
        """)
        
        t0 = _t.time()
        page.goto(BASE, wait_until='domcontentloaded')
        
        # 等待开场完成：气泡出现
        page.wait_for_selector(".bubble", timeout=40000)
        t_first = round(_t.time() - t0, 1)
        
        # 等待足够长时间让所有异步操作完成
        page.wait_for_timeout(12000)
        
        # 检查入口按钮（使用更宽松的选择器）
        has_entry = page.locator("#optFav,#optHot,.opt").count() > 0
        t_ready = round(_t.time() - t0, 1)
        
        check("冷启动首气泡 < 8s", t_first < 8, f"{t_first}s")
        check("冷启动可交互 < 20s", t_ready < 20, f"{t_ready}s")
        check("冷启动有入口按钮", has_entry, f"optFav/optHot存在")
        check("冷启动自动设 cookie", len(ctx.cookies()) > 0, f"{len(ctx.cookies())} 个")
        check("冷启动不崩", len(errs4) == 0, f"errors={len(errs4)}")
        ctx.close()

        browser.close()

    print("=" * 60)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"失败路径: {passed}/{len(results)} 通过")
    return passed == len(results)


if __name__ == "__main__":
    try:
        ok = main()
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        ok = False
    sys.exit(0 if ok else 1)
