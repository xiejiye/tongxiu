# -*- coding: utf-8 -*-
"""zhihu_native Sprint1 真跑验证：大事① 登录入口（顶栏 #dataSrc → 登录弹窗）。

覆盖（zhihu_native_plan §2.6 验收口径 + 任务书验证项）：
  单元级：mock CLI 返回 AUTH_REQUIRED → recent_favorites / sync-from-cli 诚实失败
    （code/hint 透出，SESSION 不被写入假数据）；login/status 不回传密钥字段。
  httpx 直驱（本机 secret 场景）：login/status 聚合三路；sync-from-cli 真拉收藏；
    favorites-status mode=real / fav_source=cli_self_account。
  Playwright 荣耀 C 路（1440 + 390）：徽标点击 → loginOverlay 三路；A 已接入 +
    立即同步 → 成功 → 徽标「本人账号 · N 篇」+ favorites-status 有数据 + 洞察链预热命中。
  Playwright 无凭证场景（另起 8010 服务，不设 secret、CLI 指向不存在路径）：
    徽标「登录知乎」→ 弹窗 A 未配置三步指引 / B 缺项清单（无「用知乎账号登录」按钮）/
    C 兜底；不发起 sync；正文无「0 篇」假空；演示会话降级可用。
  Playwright 失败路径（mock sync 接口返回 AUTH_REQUIRED）：弹窗「未鉴权」+ hint +
    去处理链接，不显示「0 篇」，徽标不被假成功污染。
"""
import sys
import os
import re
import time
import json
import asyncio
import subprocess
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
BASE2 = "http://127.0.0.1:8010"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
TMP = os.path.join(ROOT, "tmp")
RESULTS = []
TS = str(int(time.time()))
CID_API = "c_zn_api_" + TS
CID_UI = "c_zn_ui_" + TS
CID_MOB = "c_zn_mob_" + TS
CID_NC = "c_zn_nc_" + TS
CID_FAIL = "c_zn_fail_" + TS


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), str(detail)))
    print(("[PASS] " if cond else "[FAIL] ") + name + (" — " + str(detail)[:110] if detail else ""))


def hdr(t):
    print("\n===== " + t + " =====")


def has_fake_zero(text):
    """「0 篇」假空检测：独立的 0 篇才算（「40 篇」包含子串「0 篇」是误报）。"""
    return bool(re.search(r"(?<![0-9])0\s*篇", text or ""))


# ── U · 单元级：失败诚实（mock CLI 子进程）─────────────────────
def unit_tests():
    hdr("U · 单元级失败诚实")
    sys.path.insert(0, os.path.join(ROOT, "server"))
    import zhihu_cli as zc
    import main as m

    orig_run = zc._run
    saved_favs = m.SESSION.get("real_favorites")
    saved_src = m.SESSION.get("fav_source")
    try:
        zc._run = lambda args, timeout=40: {
            "ok": False, "error": "未登录", "code": "AUTH_REQUIRED",
            "action_url": "https://developer.zhihu.com/profile"}
        r = zc.recent_favorites(limit=5)
        check("U·AUTH_REQUIRED 不算成功", r.get("ok") is False and r.get("code") == "AUTH_REQUIRED")
        check("U·失败带 hint", bool(r.get("hint")), r.get("hint", ""))
        rr = asyncio.run(m.zhihu_sync_from_cli({"limit": 5}))
        check("U·sync 端点透出 code", rr.get("ok") is False and rr.get("code") == "AUTH_REQUIRED")
        check("U·sync 端点透出 hint/action", bool(rr.get("hint")) and bool(rr.get("action_url")))
        check("U·失败不写 SESSION", m.SESSION.get("real_favorites") == saved_favs
              and m.SESSION.get("fav_source") == saved_src)
        zc._run = lambda args, timeout=40: {"ok": False, "error": "CLI 超时"}
        rr = asyncio.run(m.zhihu_sync_from_cli({"limit": 5}))
        check("U·CLI 超时诚实失败", rr.get("ok") is False and "超时" in (rr.get("error") or ""))
    finally:
        zc._run = orig_run


# ── H · httpx 直驱（本机 secret 场景）──────────────────────────
def http_tests():
    hdr("H · httpx 直驱")
    hd = {"X-Client-Id": CID_API}
    with httpx.Client(base_url=BASE, headers=hd, timeout=120) as c:
        st = c.get("/api/zhihu/login/status").json()
        check("H·login/status ok", st.get("ok") is True)
        sa = st.get("self_account") or {}
        check("H·A 路已配置（本机 secret）", sa.get("configured") is True, sa.get("source", ""))
        check("H·A 路只报状态不带密钥", set(sa.keys()) == {
            "configured", "cli_installed", "source", "next_action", "error"})
        oa = st.get("oauth") or {}
        check("H·B 路未配置诚实", oa.get("configured") is False
              and "ZHIHU_OAUTH_APP_ID" in (oa.get("missing") or []))
        check("H·B 路缺项带作用说明", all(x.get("why") for x in (oa.get("items") or [])))
        check("H·current 快照存在", "current" in st and "mode" in st["current"])

        r = c.post("/api/zhihu/sync-from-cli", json={"limit": 40}).json()
        check("H·sync 真拉收藏", r.get("ok") is True and (r.get("count") or 0) >= 1,
              "count=" + str(r.get("count")))
        fs = c.get("/api/zhihu/favorites-status").json()
        check("H·favorites-status real", fs.get("mode") == "real"
              and fs.get("source") == "cli_self_account", "count=" + str(fs.get("count")))
        check("H·收藏条目有真实内容", bool(fs.get("items"))
              and bool(fs["items"][0].get("title")))


# ── P1 · Playwright 荣耀 C 路（本机 secret）────────────────────
def pw_glory(p):
    hdr("P1 · 荣耀 C 路（本机 secret）")
    errs = []
    b = p.chromium.launch(headless=True, executable_path=CHROME)
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.add_init_script("localStorage.setItem('tx_guided','1');"
                       "localStorage.setItem('tx_cid','" + CID_UI + "');")
    pg.goto(BASE + "/")
    # 首访 auto_sync 会真拉收藏（CLI 上限 60s）→ 徽标翻成本人账号
    try:
        pg.wait_for_function(
            "()=>{const t=document.querySelector('.dsrc-t');"
            "return t&&t.textContent.indexOf('本人账号')>=0;}", timeout=90000)
        badge_ok = True
    except Exception:
        badge_ok = False
    check("P1·首访自动接入徽标翻本人账号", badge_ok,
          pg.locator(".dsrc-t").inner_text() if badge_ok else "timeout")

    pg.click("#dataSrc")
    pg.wait_for_selector("#loginOverlay.show", timeout=5000)
    pg.wait_for_selector("#loginSync", timeout=15000)
    body = pg.locator("#loginBody").inner_text()
    check("P1·弹窗显示已用私密令牌接入", "已用私密令牌接入本人账号" in body)
    check("P1·A 路有立即同步按钮", pg.locator("#loginSync").is_visible())
    check("P1·B 路诚实等凭证", "凭证到位即插即用" in body and "ZHIHU_OAUTH_APP_ID" in body)
    check("P1·B 路无假授权按钮", pg.locator("#loginOAuth").count() == 0)
    check("P1·C 路兜底在", pg.locator("#loginImport").is_visible())

    pg.click("#loginSync")
    try:
        pg.wait_for_function(
            "()=>{const s=document.getElementById('loginSyncSt');"
            "return s&&s.className.indexOf('ok')>=0;}", timeout=90000)
        sync_ok = True
    except Exception:
        sync_ok = False
    check("P1·点同步成功", sync_ok,
          pg.locator("#loginSyncSt").inner_text() if sync_ok else "timeout")
    # 成功后弹窗自动关闭 + 整页刷新（1.2s 后 reload）→ 徽标与收藏列表全部就位
    pg.wait_for_timeout(2600)
    pg.wait_for_load_state("load", timeout=30000)
    try:
        pg.wait_for_function(
            "()=>{const t=document.querySelector('.dsrc-t');"
            "return t&&t.textContent.indexOf('本人账号')>=0;}", timeout=90000)
    except Exception:
        pass
    badge = pg.locator(".dsrc-t").inner_text()
    fs = pg.evaluate("async()=>await api('/api/zhihu/favorites-status')")
    check("P1·徽标本人账号·N篇", "本人账号" in badge and str(fs.get("count")) in badge, badge)
    check("P1·favorites-status 有数据", fs.get("mode") == "real"
          and (fs.get("count") or 0) >= 1 and bool(fs.get("items")),
          "count=" + str(fs.get("count")))
    check("P1·弹窗已自动关闭", pg.locator("#loginOverlay.show").count() == 0)

    # 洞察链预热：sync 已触发 _prewarm_chain → /api/insight/ready 命中缓存
    ready = False
    with httpx.Client(base_url=BASE, headers={"X-Client-Id": CID_UI}, timeout=30) as c:
        for _ in range(40):
            rr = c.get("/api/insight/ready").json()
            if rr.get("ready"):
                ready = True
                break
            time.sleep(3)
    check("P1·洞察链预热命中缓存", ready)
    check("P1·零 JS 错误", not errs, ";".join(errs[:2]))
    ctx.close()

    # 390 移动端冒烟：弹窗可见、无横向溢出、Esc 可关
    errs2 = []
    ctx2 = b.new_context(viewport={"width": 390, "height": 844})
    pg2 = ctx2.new_page()
    pg2.on("pageerror", lambda e: errs2.append(str(e)[:160]))
    pg2.add_init_script("localStorage.setItem('tx_guided','1');"
                        "localStorage.setItem('tx_cid','" + CID_MOB + "');")
    pg2.goto(BASE + "/")
    pg2.wait_for_timeout(4000)
    pg2.click("#dataSrc")
    pg2.wait_for_selector("#loginOverlay.show", timeout=5000)
    ov = pg2.evaluate("()=>({sw:document.documentElement.scrollWidth,"
                      "iw:window.innerWidth})")
    check("P1·390 弹窗可见无溢出", pg2.locator("#loginOverlay.show").is_visible()
          and ov["sw"] <= ov["iw"] + 2, str(ov))
    pg2.keyboard.press("Escape")
    pg2.wait_for_timeout(400)
    check("P1·390 Esc 关闭", pg2.locator("#loginOverlay.show").count() == 0)
    check("P1·390 零 JS 错误", not errs2, ";".join(errs2[:2]))
    ctx2.close()
    b.close()


# ── P2 · 无凭证场景（8010 另起服务，不设 secret）───────────────
def pw_no_credentials(p):
    hdr("P2 · 无凭证场景")
    env = dict(os.environ)
    env.pop("ZHIHU_ACCESS_SECRET", None)
    env["ZHIHU_CLI_PATH"] = os.path.join(TMP, "_zn_no_such_cli.exe")
    logf = open(os.path.join(TMP, "uvicorn_zn8010.log"), "w", encoding="utf-8")
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8010"],
        cwd=os.path.join(ROOT, "server"), env=env, stdout=logf, stderr=logf)
    try:
        up = False
        for _ in range(30):
            try:
                if httpx.get(BASE2 + "/api/health", timeout=3).status_code == 200:
                    up = True
                    break
            except Exception:
                pass
            time.sleep(1)
        check("P2·无凭证服务起来了", up)
        if not up:
            return
        st = httpx.get(BASE2 + "/api/zhihu/login/status",
                       headers={"X-Client-Id": CID_NC}, timeout=60).json()
        check("P2·A 路未配置（真实探测）",
              (st.get("self_account") or {}).get("configured") is False)

        errs = []
        sync_calls = []
        b = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.add_init_script("localStorage.setItem('tx_guided','1');"
                           "localStorage.setItem('tx_cid','" + CID_NC + "');")

        # 页面由 8010 提供，但前端 API 常量指向 8000 → 路由重写回 8010
        def reroute(route):
            u = route.request.url
            if "sync-from-cli" in u:
                sync_calls.append(u)
            if u.startswith(BASE + "/"):
                u2 = BASE2 + u[len(BASE):]
                try:
                    resp = route.fetch(url=u2)
                    route.fulfill(response=resp)
                except Exception:
                    route.abort()
            else:
                route.continue_()
        pg.route("**/api/**", reroute)

        pg.goto(BASE2 + "/")
        try:
            pg.wait_for_function(
                "()=>{const t=document.querySelector('.dsrc-t');"
                "return t&&t.textContent.indexOf('登录知乎')>=0;}", timeout=30000)
            badge_ok = True
        except Exception:
            badge_ok = False
        check("P2·未接入徽标显示登录知乎", badge_ok,
              pg.locator(".dsrc-t").inner_text())
        pg.click("#dataSrc")
        pg.wait_for_selector("#loginOverlay.show", timeout=5000)
        # 等聚合状态渲染完成（loginMock 只在 B 路「未配置」完整态出现），避免读「检查中…」
        pg.wait_for_selector("#loginMock", timeout=15000)
        body = pg.locator("#loginBody").inner_text()
        check("P2·A 路未配置+三步指引", "未配置" in body
              and "developer.zhihu.com" in body and "zhihu-cli init" in body)
        check("P2·A 路无同步按钮（不发起 sync）", pg.locator("#loginSync").count() == 0)
        check("P2·B 路缺项清单", "ZHIHU_OAUTH_APP_ID" in body
              and "ZHIHU_OAUTH_APP_KEY" in body and "ZHIHU_OAUTH_REDIRECT_URI" in body)
        check("P2·B 路无假授权按钮", pg.locator("#loginOAuth").count() == 0)
        check("P2·弹窗无「0 篇」假空",
              not has_fake_zero(pg.locator("#loginOverlay").inner_text()))
        # 演示会话降级
        pg.click("#loginMock")
        pg.wait_for_function(
            "()=>{const s=document.getElementById('loginSt');"
            "return s&&s.textContent.indexOf('演示会话已就绪')>=0;}", timeout=10000)
        check("P2·演示会话降级可用", "非你的真实数据" in pg.locator("#loginSt").inner_text())
        # C 路 → 导入面板
        pg.click("#loginImport")
        pg.wait_for_selector("#impOverlay.show", timeout=5000)
        check("P2·C 路打开导入面板", pg.locator("#impOverlay.show").is_visible()
              and pg.locator("#loginOverlay.show").count() == 0)
        check("P2·全程未发起 sync", not sync_calls, str(len(sync_calls)))
        check("P2·零 JS 错误", not errs, ";".join(errs[:2]))
        ctx.close()
        b.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
        logf.close()


# ── P3 · 失败路径（mock sync 返回 AUTH_REQUIRED）───────────────
def pw_failure(p):
    hdr("P3 · 失败路径不假空")
    errs = []
    b = p.chromium.launch(headless=True, executable_path=CHROME)
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.add_init_script("localStorage.setItem('tx_guided','1');"
                       "localStorage.setItem('tx_cid','" + CID_FAIL + "');")

    def mock_sync(route):
        if route.request.method == "POST" and "sync-from-cli" in route.request.url:
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps({
                              "ok": False, "error": "未登录", "code": "AUTH_REQUIRED",
                              "action_url": "https://developer.zhihu.com/profile",
                              "hint": "需要先配置 Access Secret：zhihu-cli init"}))
        else:
            route.continue_()
    pg.route("**/api/zhihu/sync-from-cli", mock_sync)

    pg.goto(BASE + "/")
    pg.wait_for_timeout(6000)
    pg.click("#dataSrc")
    pg.wait_for_selector("#loginSync", timeout=20000)
    pg.click("#loginSync")
    pg.wait_for_selector("#loginErr.show", timeout=15000)
    err_text = pg.locator("#loginErr").inner_text()
    check("P3·弹窗显示未鉴权", "未鉴权" in err_text and "AUTH_REQUIRED" in err_text)
    check("P3·hint 全量透出", "zhihu-cli init" in err_text)
    check("P3·去处理链接在", pg.locator("#loginErr a").count() >= 1)
    check("P3·不显示「0 篇」",
          not has_fake_zero(pg.locator("#loginOverlay").inner_text()))
    badge = pg.locator(".dsrc-t").inner_text()
    check("P3·失败不污染徽标", not has_fake_zero(badge), badge)
    check("P3·可重试", pg.locator("#loginSync").inner_text() == "重试同步")
    check("P3·零 JS 错误", not errs, ";".join(errs[:2]))
    ctx.close()
    b.close()


def main():
    t0 = time.time()
    unit_tests()
    http_tests()
    with sync_playwright() as p:
        pw_glory(p)
        pw_no_credentials(p)
        pw_failure(p)
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    total = len(RESULTS)
    print("\n===== 结果：%d/%d 通过，墙钟 %.1fs =====" % (passed, total, time.time() - t0))
    fails = [(n, d) for n, ok, d in RESULTS if not ok]
    for n, d in fails:
        print("FAIL: " + n + " — " + d)
    with open(os.path.join(TMP, "zn_login_result.json"), "w", encoding="utf-8") as f:
        json.dump({"passed": passed, "total": total,
                   "wall_s": round(time.time() - t0, 1),
                   "results": [{"name": n, "ok": ok, "detail": d} for n, ok, d in RESULTS]},
                  f, ensure_ascii=False, indent=1)
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()