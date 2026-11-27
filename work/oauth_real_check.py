# -*- coding: utf-8 -*-
"""真 OAuth 一键验证 —— 凭证到手后，一条命令确认全链路接通

## 背景

赛事 12.05 才发 App ID/Key，所以真 OAuth 一直是「无法验证」状态。
这个脚本把「届时怎么验」提前写好：

  1. 检查环境变量是否齐全
  2. 检查授权 URL 是否能正确构造
  3. 检查 openapi.zhihu.com 是否可达（网络层）
  4. 检查后端是否已识别凭证（oauth_configured）
  5. 给出下一步该做什么

## 用法

    # 先设置凭证（PowerShell）
    $env:ZHIHU_OAUTH_APP_ID="your_app_id"
    $env:ZHIHU_OAUTH_APP_KEY="your_app_key"
    $env:ZHIHU_OAUTH_REDIRECT_URI="https://your-domain/api/zhihu/oauth-callback"

    # 再跑
    python work/oauth_real_check.py

如果全绿，说明可以真实登录了；任何一项红，脚本会告诉你去哪一步补。
"""
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import httpx

BASE = "http://127.0.0.1:8000"
rows = []


def check(name, ok, detail, fix=""):
    rows.append({"name": name, "ok": ok, "detail": detail, "fix": fix})
    print(f"[{'PASS' if ok else 'MISS'}] {name}")
    print(f"        {detail}")
    if not ok and fix:
        print(f"        → {fix}")


def main():
    print("=" * 72)
    print("真 OAuth 一键验证")
    print("=" * 72)

    # ---------- 1. 环境变量 ----------
    print("\n【1/5】凭证是否配置")
    app_id = os.environ.get("ZHIHU_OAUTH_APP_ID", "").strip()
    app_key = os.environ.get("ZHIHU_OAUTH_APP_KEY", "").strip()
    redirect = os.environ.get("ZHIHU_OAUTH_REDIRECT_URI", "").strip()

    check("ZHIHU_OAUTH_APP_ID", bool(app_id),
          f"{'已设置（' + app_id[:4] + '****）' if app_id else '未设置'}",
          'PowerShell: $env:ZHIHU_OAUTH_APP_ID="..."')
    check("ZHIHU_OAUTH_APP_KEY", bool(app_key),
          f"{'已设置（长度 ' + str(len(app_key)) + '）' if app_key else '未设置'}",
          'PowerShell: $env:ZHIHU_OAUTH_APP_KEY="..."')
    check("ZHIHU_OAUTH_REDIRECT_URI", bool(redirect),
          redirect or "未设置",
          'PowerShell: $env:ZHIHU_OAUTH_REDIRECT_URI="https://.../api/zhihu/oauth-callback"')

    if redirect:
        ok_scheme = redirect.startswith("https://") or redirect.startswith("http://")
        check("回调地址格式", ok_scheme, redirect,
              "必须是 http(s):// 开头的完整地址")

    # ---------- 2. 网络可达性 ----------
    print("\n【2/5】知乎开放平台是否可达")
    for name, url in [("authorize", "https://openapi.zhihu.com/authorize"),
                      ("access_token", "https://openapi.zhihu.com/access_token")]:
        try:
            r = httpx.get(url, timeout=15, follow_redirects=False)
            # 400/405 也算可达（说明域名通，只是参数不对）
            ok = r.status_code < 500
            check(f"{name} 可达", ok, f"HTTP {r.status_code}")
        except Exception as e:
            check(f"{name} 可达", False, f"{type(e).__name__}: {str(e)[:60]}",
                  "检查网络或代理")

    # ---------- 3. 后端是否识别凭证 ----------
    print("\n【3/5】后端是否已识别凭证")
    try:
        d = httpx.get(f"{BASE}/api/zhihu/favorites-status", timeout=20).json()
        ready = bool(d.get("oauth_ready"))
        check("后端 oauth_ready", ready,
              f"oauth_ready={ready} mode={d.get('mode')} count={d.get('count')}",
              "设置环境变量后必须重启服务（uvicorn 不会热读 env）")
    except Exception as e:
        check("后端 oauth_ready", False, f"{type(e).__name__}",
              "确认服务在 127.0.0.1:8000 运行")

    # ---------- 4. 授权 URL 构造 ----------
    print("\n【4/5】授权 URL 能否正确生成")
    try:
        r = httpx.get(f"{BASE}/api/zhihu/login", timeout=20, follow_redirects=False)
        ok = r.status_code in (200, 302, 307)
        loc = r.headers.get("location", "")
        detail = f"HTTP {r.status_code}" + (f" · location={loc[:60]}" if loc else "")
        check("登录入口可用", ok, detail,
              "若 503 说明凭证未就绪")
        if loc:
            check("授权 URL 含 app_id", "app_id=" in loc, loc[:80],
                  "检查 build_authorize_url 的参数拼接")
    except Exception as e:
        check("登录入口可用", False, f"{type(e).__name__}")

    # ---------- 5. Mock 兜底仍在 ----------
    print("\n【5/5】Mock 兜底是否仍然可用（评委无凭证也能体验）")
    try:
        r = httpx.post(f"{BASE}/api/zhihu/mock-session", timeout=30)
        d = r.json()
        n = len(d.get("favorites") or [])
        check("Mock 会话可用", r.status_code == 200 and n >= 3,
              f"HTTP {r.status_code} · {n} 篇模拟收藏")
    except Exception as e:
        check("Mock 会话可用", False, f"{type(e).__name__}")

    # ---------- 汇总 ----------
    passed = sum(1 for x in rows if x["ok"])
    print()
    print("=" * 72)
    print(f"结果：{passed}/{len(rows)} 项通过")

    misses = [x for x in rows if not x["ok"]]
    if not misses:
        print("\n✅ 全链路就绪 —— 可以真实登录知乎、拉真实收藏夹")
    else:
        print("\n待补齐：")
        for x in misses:
            print(f"  · {x['name']}")
            if x["fix"]:
                print(f"    {x['fix']}")
        print("\n注：Mock 模式的 5 篇模拟收藏仍可正常演示，不影响当前交付。")

    return 0 if not misses else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"脚本异常: {type(e).__name__}: {e}")
        sys.exit(2)
